// Prints do relatório gerado (desktop e celular), por seção, para a documentação do M4.
// Uso: node scripts/prints.ts <pasta-do-relatorio> <prefixo-de-saida>
import { chromium } from 'playwright';
import { serveDirectory } from '../lib/static-server.ts';

const [dir, out] = process.argv.slice(2);
if (!dir || !out) {
  console.error('Uso: node scripts/prints.ts <pasta-do-relatorio> <prefixo-de-saida>');
  process.exit(2);
}
const server = await serveDirectory(dir);
const browser = await chromium.launch();
const errors: string[] = [];
const sections: [string, string][] = [
  ['capa', '#resumo'],
  ['barreiras', '#barreiras'],
  ['evidencias', '#evidencias'],
  ['plano', '#plano'],
  ['problema', 'article.problema'],
];
for (const [name, viewport] of [
  ['desktop', { width: 1366, height: 900 }],
  ['celular', { width: 390, height: 844 }],
] as const) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.url);
  await page.screenshot({ path: `${out}-${name}-inicio.png` });
  for (const [label, selector] of sections) {
    const el = page.locator(selector).first();
    if ((await el.count()) === 0) continue;
    await el.screenshot({ path: `${out}-${name}-${label}.png` });
  }
  await page.close();
}
console.log('erros de console:', errors);
await browser.close();
await server.close();
