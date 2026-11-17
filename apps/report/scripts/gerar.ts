import { parseArgs } from 'node:util';
import { generateReport } from '../lib/generate.ts';

const USAGE = `Uso: pnpm --filter @validador/report gerar --findings <findings.json> --saida <pasta> [--marca <marca.json>] [--sem-pdf]

Gera o relatório local (index.html estático e relatorio.pdf) a partir de um findings.json
validado. Não acessa o site auditado. marca.json: { "nome", "subtitulo", "corPrimaria": "#rrggbb" }.`;

async function main(): Promise<number> {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        findings: { type: 'string' },
        saida: { type: 'string' },
        marca: { type: 'string' },
        'sem-pdf': { type: 'boolean' },
        ajuda: { type: 'boolean' },
      },
    }));
  } catch (error) {
    console.error(`Erro: ${String(error)}\n\n${USAGE}`);
    return 2;
  }
  if (values.ajuda || !values.findings || !values.saida) {
    (values.ajuda ? console.log : console.error)(USAGE);
    return values.ajuda ? 0 : 2;
  }
  try {
    const t0 = Date.now();
    const r = await generateReport({
      findingsPath: values.findings,
      outDir: values.saida,
      ...(values.marca ? { brandingPath: values.marca } : {}),
      pdf: !values['sem-pdf'],
    });
    for (const w of r.warnings) console.log(`Aviso: ${w}`);
    console.log(`Relatório: ${r.html}`);
    if (r.pdf) console.log(`PDF: ${r.pdf}`);
    console.log(
      `Problemas: ${r.view.totals.issues} (falhas ${r.view.totals.byGroup.falha}, revisão ${r.view.totals.byGroup.revisao}, boa prática ${r.view.totals.byGroup['boa-pratica']}); capturas copiadas: ${r.capturesCopied}; ${Date.now() - t0} ms.`,
    );
    return 0;
  } catch (error) {
    console.error(
      `Erro ao gerar o relatório: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  }
}

process.exitCode = await main();
