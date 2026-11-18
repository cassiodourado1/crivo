// Gera packages/core/src/contracts/nbr17225-table.ts a partir do texto oficial da
// ABNT NBR 17225:2025 (PDF da edição de lançamento, baixado manualmente). Extrai do Anexo C
// (checklist, informativo) só o número, o título curto, a classificação (requisito ou
// recomendação) e os critérios de sucesso WCAG 2.2 indicados para cada item. Nenhum texto dos
// requisitos é copiado. O sumário serve de conferência de títulos e classificações.
//
// Uso:
//   pdftotext -layout <nbr17225.pdf> <nbr.txt>
//   node scripts/gerar-tabela-nbr.mjs <nbr17225.pdf> <nbr.txt> <AAAA-MM-DD>
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const [pdf, txtPath, extractedAt] = process.argv.slice(2);
if (!pdf || !txtPath || !/^\d{4}-\d{2}-\d{2}$/.test(extractedAt ?? '')) {
  console.error('Uso: node scripts/gerar-tabela-nbr.mjs <pdf> <texto do pdftotext> <AAAA-MM-DD>');
  process.exit(2);
}
const sha256 = createHash('sha256')
  .update(await readFile(pdf))
  .digest('hex');
const lines = (await readFile(txtPath, 'utf8')).split('\n');

// Sumário: itens 5.x.y com classificação.
const toc = new Map();
const sections = new Map();
for (const l of lines.slice(0, 400)) {
  const m = /^(5\.\d+\.\d+)\s+(.*?)\s+–\s+(Requisito|Recomendação)/.exec(l);
  if (m)
    toc.set(m[1], {
      titulo: m[2].trim(),
      classificacao: m[3] === 'Requisito' ? 'requisito' : 'recomendacao',
    });
  const s = /^(5\.\d+)\s+([^.\d].*?)\s*\.{3,}/.exec(l);
  if (s) sections.set(s[1], s[2].replace(/[\s.]+$/, ''));
}

// Anexo C: item, classificação e critérios.
const start = lines.findIndex((l) => l.trim() === 'Anexo C');
if (start < 0) throw new Error('Anexo C não encontrado.');
const header = /^\s{0,3}(5\.\d+\.\d+)\s+(\S.*?)\s*$/;
const sc = /(\d\.\d+\.?\s?\d+)\s*\((AAA|AA|A)\)/g;
const items = [];
let cur = null;
for (const l of lines.slice(start)) {
  const h = header.exec(l);
  if (h && !/\((A|AA|AAA)\)/.test(l) && !/Requisito|Recomenda/.test(l)) {
    cur = { id: h[1], titulo: h[2], classificacao: null, wcag: [], correcoes: [] };
    items.push(cur);
    continue;
  }
  if (!cur) continue;
  if (!cur.classificacao) {
    if (/\bRequisito\b/.test(l)) cur.classificacao = 'requisito';
    else if (/Recomendação/.test(l)) cur.classificacao = 'recomendacao';
  }
  if (/NOTA/.test(l)) continue;
  for (const m of l.matchAll(sc)) {
    let criterion = m[1];
    if (!/^\d\.\d+\.\d+$/.test(criterion)) {
      const fixed = criterion.replace(/\s/g, '.').replace(/\.\.+/g, '.');
      cur.correcoes.push(`Anexo C imprime "${criterion}"; lido como ${fixed}.`);
      criterion = fixed;
    }
    if (!cur.wcag.some((w) => w.criterion === criterion)) cur.wcag.push({ criterion, level: m[2] });
  }
}

// Conferência com o sumário; corrige números trocados pelo título.
for (const it of items) {
  const t = toc.get(it.id);
  if (t && t.titulo.slice(0, 20) === it.titulo.slice(0, 20)) continue;
  const byTitle = [...toc.entries()].find(
    ([, v]) => v.titulo.slice(0, 20) === it.titulo.slice(0, 20),
  );
  if (!byTitle) throw new Error(`Item ${it.id} (${it.titulo}) sem correspondência no sumário.`);
  it.correcoes.push(`Anexo C imprime ${it.id}; sumário e corpo: ${byTitle[0]}.`);
  it.id = byTitle[0];
}
for (const it of items) {
  const t = toc.get(it.id);
  if (!t) throw new Error(`Item ${it.id} ausente do sumário.`);
  if (t.classificacao !== it.classificacao)
    throw new Error(`Classificação divergente em ${it.id}.`);
  if (!it.wcag.length) throw new Error(`Item ${it.id} sem critério WCAG.`);
  it.titulo = t.titulo;
}
if (items.length !== toc.size || new Set(items.map((i) => i.id)).size !== toc.size)
  throw new Error(`Itens do Anexo C (${items.length}) não conferem com o sumário (${toc.size}).`);
const key = (id) => id.split('.').map(Number);
items.sort((a, b) => {
  const [x, y] = [key(a.id), key(b.id)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
});

const ts = `// Arquivo gerado por scripts/gerar-tabela-nbr.mjs. Não editar manualmente.
// Fonte: ABNT NBR 17225:2025, Anexo C (checklist, informativo). Só número, título curto,
// classificação e critérios WCAG 2.2 indicados; nenhum texto dos requisitos.

export const NBR17225_SOURCE = {
  norma: 'ABNT NBR 17225:2025 — Acessibilidade em conteúdo e aplicações web — Requisitos',
  edicao: 'Primeira edição, 11.03.2025 (edição de lançamento)',
  url: 'https://www2.camara.leg.br/a-camara/estruturaadm/gestao-na-camara-dos-deputados/responsabilidade-social-e-ambiental/acessibilidade/pdfs/ABNTNBR17225AcessibilidadeDigitalparaWeb.pdf',
  extractedAt: ${JSON.stringify(extractedAt)},
  sha256: ${JSON.stringify(sha256)},
  itens: ${items.length},
} as const;

export type NbrClassificacao = 'requisito' | 'recomendacao';

export interface NbrItem {
  id: string;
  titulo: string;
  classificacao: NbrClassificacao;
  wcag: readonly { criterion: string; level: 'A' | 'AA' | 'AAA' }[];
  /** Correções de impressão do Anexo C, conferidas no sumário e no corpo. */
  correcoes: readonly string[];
}

export const NBR17225_SECOES: Readonly<Record<string, string>> = ${JSON.stringify(Object.fromEntries(sections), null, 2)};

export const NBR17225_ITEMS: readonly NbrItem[] = ${JSON.stringify(items, null, 2)};
`;
await writeFile(new URL('../packages/core/src/contracts/nbr17225-table.ts', import.meta.url), ts);
console.log(
  `Gerado: ${items.length} itens; correções: ${items
    .filter((i) => i.correcoes.length)
    .map((i) => i.id)
    .join(', ')}`,
);
