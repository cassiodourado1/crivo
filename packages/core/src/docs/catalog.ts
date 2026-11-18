import { z } from 'zod';
import type { CheckMeta } from '../contracts/check-meta.js';
import { AuditRunSchema, SCHEMA_VERSION } from '../contracts/findings.js';
import { NBR17225_ITEMS, NBR17225_SECOES, NBR17225_SOURCE } from '../contracts/nbr17225-table.js';
import { WCAG22_CRITERIA, WCAG22_SOURCE } from '../contracts/wcag22-table.js';

const KIND = { assertion: 'Avaliativa (assertion)', informational: 'Informativa (informational)' };
const AUTOMATION = {
  'conclusive-capable': 'Pode concluir sozinha (conclusive-capable)',
  'human-review-required': 'Exige julgamento humano (human-review-required)',
};
const NORMATIVE = {
  wcag: 'WCAG (entra na cobertura se conclusive-capable)',
  'best-practice': 'Boa prática (sem critério WCAG; fora da cobertura WCAG)',
};
const SEVERITY = { critical: 'Crítica', serious: 'Grave', moderate: 'Moderada', minor: 'Leve' };
const CONFIDENCE = { high: 'Alta', medium: 'Média', low: 'Baixa' };
const STATUS = {
  'conclusive-capable': 'passed, failed, needs-review, not-verified, not-applicable',
  'human-review-required': 'needs-review, not-applicable, not-verified (nunca passed nem failed)',
  informational: 'observed, not-observed, not-verified',
};

const wcagList = (c: CheckMeta) =>
  c.wcag.length ? c.wcag.map((w) => `${w.criterion} (${w.level})`).join(', ') : '—';

const list = (items: readonly string[], empty: string): string =>
  items.length === 0 ? `- ${empty}` : items.map((i) => `- ${i}`).join('\n');

/** Gera docs/catalogo.md a partir dos metadados das regras (determinístico). */
export function renderCatalogMarkdown(checks: readonly CheckMeta[]): string {
  const sorted = [...checks].sort((a, b) => a.id.localeCompare(b.id));
  const rows = sorted.map((c) => {
    const automation = c.kind === 'assertion' ? c.automationLevel : '—';
    const wcag = c.wcag.length > 4 ? `${c.wcag.length} critérios (ver seção)` : wcagList(c);
    return `| \`${c.id}\` | ${c.title} | ${c.kind} | ${automation} | ${c.normative} | ${wcag} | ${c.version} |`;
  });

  const sections = sorted.map((c) => {
    const lines = [
      `## \`${c.id}\` — ${c.title}`,
      '',
      c.description,
      '',
      `- **Tipo:** ${KIND[c.kind]}`,
    ];
    if (c.kind === 'assertion') {
      lines.push(
        `- **Nível de automação:** ${AUTOMATION[c.automationLevel]}`,
        `- **Severidade:** ${SEVERITY[c.severity]}`,
      );
    }
    lines.push(
      `- **Classificação normativa:** ${NORMATIVE[c.normative]}`,
      `- **Critérios WCAG 2.2 (nível oficial):** ${wcagList(c)}`,
      `- **Família:** ${c.family}`,
      `- **Confiança:** ${CONFIDENCE[c.confidence]}`,
      `- **ABNT NBR 17225 (itens relacionados):** ${c.nbr.length ? c.nbr.join(', ') : 'nenhum item (ver docs/mapeamento-nbr.md)'}`,
      `- **Versão da regra:** ${c.version}`,
      `- **Status aceitos pelo contrato:** ${STATUS[c.kind === 'assertion' ? c.automationLevel : 'informational']}`,
      '',
      '### Método',
      '',
      c.method,
      '',
      '### Aplicabilidade',
      '',
      c.applicability,
      '',
      '### Exceções consideradas',
      '',
      list(c.exceptions, 'Nenhuma.'),
      '',
      '### Exige revisão manual',
      '',
      list(c.manualReview, 'Nada declarado.'),
      '',
      '### Referências',
      '',
      c.references.map((r) => `- [${r.title}](${r.url})`).join('\n'),
    );
    return lines.join('\n');
  });

  return [
    '# Catálogo de regras',
    '',
    '<!-- Arquivo gerado por `pnpm docs:gerar`. Não editar manualmente. -->',
    '',
    `Contrato do findings.json: versão \`${SCHEMA_VERSION}\` (esquema em [findings.schema.json](findings.schema.json)).`,
    '',
    `Total de regras no catálogo de produção: **${checks.length}**.`,
    '',
    'Resultados de regras informativas são descritivos: `observed` não é aprovação e',
    '`not-observed` não é violação. Eles não entram em cobertura nem em nota.',
    'Nenhum resultado automático equivale a declarar conformidade com a WCAG.',
    'Em regras avaliativas, `passed` significa que a verificação automatizada descrita',
    'no método foi aprovada; não significa atendimento integral do critério WCAG citado.',
    '',
    '| ID | Título | Tipo | Automação | Normativa | WCAG (nível) | Versão |',
    '|---|---|---|---|---|---|---|',
    ...rows,
    '',
    ...sections.flatMap((s) => [s, '']),
  ].join('\n');
}

/**
 * JSON Schema do findings.json (forma estrutural). As validações cruzadas
 * (unicidade de unidades, coerência de indicadores) existem apenas no Zod.
 */
export function renderFindingsJsonSchema(): string {
  const schema = z.toJSONSchema(AuditRunSchema, { target: 'draft-2020-12', io: 'output' });
  return `${JSON.stringify(schema, null, 2)}\n`;
}

/** Âncora do critério na Recomendação WCAG 2.2 (derivada do título oficial em inglês). */
export function wcagAnchor(title: string): string {
  return title.toLowerCase().replace(/[(),]/g, '').replace(/\s+/g, '-');
}

/**
 * Gera docs/mapeamento-wcag.md: todos os critérios da WCAG 2.2 (tabela extraída do texto
 * oficial) e as regras do catálogo que os verificam. Critérios sem regra ficam explícitos.
 */
export function renderWcagMappingMarkdown(checks: readonly CheckMeta[]): string {
  const rows = WCAG22_CRITERIA.map(([criterion, level, title]) => {
    const covering = checks
      .filter((c) => c.wcag.some((w) => w.criterion === criterion))
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((c) =>
        c.kind === 'assertion'
          ? `\`${c.id}\` (${c.automationLevel === 'conclusive-capable' ? 'conclusiva' : 'revisão humana'})`
          : `\`${c.id}\` (informativa)`,
      );
    const source = `[${title}](${WCAG22_SOURCE.url}#${wcagAnchor(title)})`;
    const nbr = NBR17225_ITEMS.filter((i) => i.wcag.some((w) => w.criterion === criterion)).map(
      (i) => i.id,
    );
    return `| ${criterion} | ${level} | ${source} | ${covering.length ? covering.join(', ') : 'sem regra no catálogo'} | ${nbr.length ? nbr.join(', ') : '—'} |`;
  });
  const covered = WCAG22_CRITERIA.filter(([c]) =>
    checks.some((m) => m.wcag.some((w) => w.criterion === c)),
  ).length;
  return [
    '# Mapeamento WCAG 2.2 → regras',
    '',
    '> Gerado por `pnpm docs:gerar` a partir dos metadados das regras. Não edite à mão.',
    '',
    `Fonte: ${WCAG22_SOURCE.url} (Recomendação de ${WCAG22_SOURCE.recommendation}), tabela extraída em ${WCAG22_SOURCE.extractedAt}, SHA-256 do documento \`${WCAG22_SOURCE.sha256}\`. Os links apontam para a âncora do critério na Recomendação, derivada do título oficial.`,
    '',
    `Critérios com ao menos uma regra: ${covered} de ${WCAG22_CRITERIA.length}. **Isso não é cobertura de conformidade**: uma regra pode verificar só parte do critério, e regras de revisão humana nunca aprovam. Regras de boa prática e informativas não aparecem aqui (wcag vazio).`,
    '',
    '**NBR 17225:** a coluna lista os itens da ABNT NBR 17225:2025 que o Anexo C da norma liga ao critério (informativo). As regras relacionadas a cada item estão em `docs/mapeamento-nbr.md`.',
    '',
    '| Critério | Nível | Título oficial (fonte) | Regras | NBR 17225 |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

const NBR_CLASS = { requisito: 'Requisito', recomendacao: 'Recomendação' } as const;

/**
 * Gera docs/mapeamento-nbr.md: todos os itens da seção 5 da ABNT NBR 17225:2025 (tabela extraída
 * do Anexo C do texto oficial), os critérios WCAG 2.2 indicados pela norma e as regras que citam
 * cada item no campo `nbr`. Itens sem regra ficam explícitos. Não é cobertura nem conformidade.
 */
export function renderNbrMappingMarkdown(
  checks: readonly CheckMeta[],
  limites: Readonly<Record<string, string>> = {},
): string {
  const label = (c: CheckMeta) =>
    c.kind === 'assertion'
      ? `\`${c.id}\` (${c.automationLevel === 'conclusive-capable' ? 'conclusiva' : 'revisão humana'})`
      : `\`${c.id}\` (informativa)`;
  const rulesFor = (id: string) =>
    checks
      .filter((c) => c.nbr.includes(id))
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(label);
  const count = (cls: 'requisito' | 'recomendacao') => {
    const all = NBR17225_ITEMS.filter((i) => i.classificacao === cls);
    return `${all.filter((i) => rulesFor(i.id).length > 0).length} de ${all.length}`;
  };
  const sections = Object.entries(NBR17225_SECOES).flatMap(([sec, name]) => [
    `## ${sec} ${name}`,
    '',
    '| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |',
    '| --- | --- | --- | --- | --- |',
    ...NBR17225_ITEMS.filter((i) => i.id.startsWith(`${sec}.`)).map((i) => {
      const r = rulesFor(i.id);
      return `| ${i.id} | ${i.titulo} | ${NBR_CLASS[i.classificacao]} | ${i.wcag.map((w) => `${w.criterion} (${w.level})`).join(', ')} | ${r.length ? r.join(', ') : 'sem regra'} |`;
    }),
    '',
  ]);
  const corrections = NBR17225_ITEMS.flatMap((i) => i.correcoes.map((c) => `- ${i.id}: ${c}`));
  const divergences = NBR17225_ITEMS.flatMap((i) =>
    i.wcag
      .filter((w) => {
        const official = WCAG22_CRITERIA.find(([c]) => c === w.criterion);
        return official && official[1] !== w.level;
      })
      .map((w) => {
        const official = WCAG22_CRITERIA.find(([c]) => c === w.criterion) as readonly [
          string,
          string,
          string,
        ];
        return `- ${i.id}: o Anexo C indica ${w.criterion} (${w.level}); na WCAG 2.2, ${w.criterion} é ${official[1]}.`;
      }),
  );
  return [
    '# Mapeamento ABNT NBR 17225:2025 → regras',
    '',
    '> Gerado por `pnpm docs:gerar` a partir da tabela da norma e dos metadados das regras. Não edite à mão.',
    '',
    `Fonte: ${NBR17225_SOURCE.norma}, ${NBR17225_SOURCE.edicao}. Texto oficial (© ABNT) em ${NBR17225_SOURCE.url}, SHA-256 do PDF \`${NBR17225_SOURCE.sha256}\`, extraído em ${NBR17225_SOURCE.extractedAt} por \`scripts/gerar-tabela-nbr.mjs\`. Da norma vêm só o número, o título curto, a classificação e os critérios WCAG 2.2 do Anexo C (checklist, informativo); o texto dos requisitos não é reproduzido. Consulte a norma para o conteúdo de cada item.`,
    '',
    '**Isto não é cobertura nem conformidade com a NBR 17225.** Uma regra relacionada a um item pode verificar só parte dele; regras de revisão humana nunca aprovam. Critério de atribuição: o Anexo C liga o item a um critério WCAG que a regra cita, e o item trata do que a regra efetivamente verifica. A classificação é sujeita a revisão técnica.',
    '',
    `- Itens: ${NBR17225_ITEMS.length}.`,
    `- Requisitos com ao menos uma regra relacionada: ${count('requisito')}.`,
    `- Recomendações com ao menos uma regra relacionada: ${count('recomendacao')}.`,
    '',
    ...sections,
    '## Revisão técnica das relações (18/11/2026)',
    '',
    'Cada par regra → item foi conferido contra o método real da regra e o texto do item na norma. Os pares abaixo têm limite conhecido: a regra verifica só parte do que o item pede. Os pares não listados têm correspondência direta, como a declaração programática do idioma em 5.13.2. Mesmo assim, nenhum par declara o item atendido.',
    '',
    ...(Object.keys(limites).length
      ? Object.entries(limites)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([par, nota]) => `- \`${par}\`: ${nota}.`)
      : ['- nenhum limite registrado']),
    '',
    '## Situação da edição',
    '',
    '- **Lançamento:** a página de lançamento da ABNT (https://abnt.org.br/lancamento-da-abnt-nbr-17225/) confirma o evento de 11/03/2025, mas não informa a situação da norma.',
    '- **Catálogo:** o catálogo da ABNT (https://www.abntcolecao.com.br/mpf/grid.aspx) não abriu (laço de redirecionamento, em 18/11/2026). A situação "Em Vigor" aparece só num trecho indexado por mecanismo de busca e **não foi confirmada diretamente**.',
    '- **Sem compra:** nenhuma norma foi comprada e nenhum acesso foi criado.',
    '',
    '## Correções e divergências do Anexo C',
    '',
    'Erros de impressão corrigidos pelo sumário e pelo corpo da norma:',
    '',
    ...corrections,
    '',
    'Nível divergente da WCAG 2.2 (registrado como está na norma; a cobertura WCAG do validador usa o nível oficial da WCAG):',
    '',
    ...(divergences.length ? divergences : ['- nenhuma']),
    '',
  ].join('\n');
}
