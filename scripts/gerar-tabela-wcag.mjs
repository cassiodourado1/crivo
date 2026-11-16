// Gera packages/core/src/contracts/wcag22-table.ts a partir do texto oficial da
// WCAG 2.2 (HTML de https://www.w3.org/TR/WCAG22/, baixado manualmente).
// Uso: node scripts/gerar-tabela-wcag.mjs <caminho-do-html> <data-da-extração AAAA-MM-DD>
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const [source, extractedAt] = process.argv.slice(2);
if (!source || !/^\d{4}-\d{2}-\d{2}$/.test(extractedAt ?? '')) {
  console.error('Uso: node scripts/gerar-tabela-wcag.mjs <html> <AAAA-MM-DD>');
  process.exit(2);
}
const html = await readFile(source, 'utf8');
const sha256 = createHash('sha256').update(html).digest('hex');
const version = /W3C Recommendation (\d+ \w+ \d{4})/.exec(html)?.[1] ?? 'desconhecida';
const section =
  /<section id="([a-z0-9-]+)" class="guideline"><div class="header-wrapper"><h4[^>]*><bdi class="secno">Success Criterion ([0-9.]+) <\/bdi>([^<]+)<\/h4>([\s\S]*?)<\/section>/g;
const rows = [];
const removed = [];
for (const m of html.matchAll(section)) {
  const level = /<p class="conformance-level">\(Level (A|AA|AAA)\)<\/p>/.exec(m[4])?.[1];
  const title = m[3].trim().replace(/&amp;/g, '&');
  if (level) rows.push([m[2], level, title]);
  else removed.push([m[2], title]);
}
const counts = { A: 0, AA: 0, AAA: 0 };
for (const [, level] of rows) counts[level] += 1;

const ts = `// Arquivo gerado por scripts/gerar-tabela-wcag.mjs. Não editar manualmente.
// Fonte: texto oficial da WCAG 2.2 (https://www.w3.org/TR/WCAG22/).

export const WCAG22_SOURCE = {
  url: 'https://www.w3.org/TR/WCAG22/',
  recommendation: ${JSON.stringify(version)},
  extractedAt: ${JSON.stringify(extractedAt)},
  sha256: ${JSON.stringify(sha256)},
  counts: ${JSON.stringify(counts)},
} as const;

export type WcagLevel = 'A' | 'AA' | 'AAA';

/** [critério, nível, título em inglês] — ${rows.length} critérios com nível. */
export const WCAG22_CRITERIA: readonly (readonly [string, WcagLevel, string])[] = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];

/** Critérios presentes no texto sem nível de conformidade (removidos). */
export const WCAG22_REMOVED: readonly (readonly [string, string])[] = [
${removed.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
`;
await writeFile(new URL('../packages/core/src/contracts/wcag22-table.ts', import.meta.url), ts);
console.log(
  `Gerado: ${rows.length} critérios ${JSON.stringify(counts)}, removidos ${removed.length}, sha256 ${sha256}`,
);
