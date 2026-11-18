import { parseArgs } from 'node:util';
import { caminhoDoUsuario } from '../lib/caminhos.ts';
import { generateReport } from '../lib/generate.ts';

const USAGE = `Uso: pnpm relatorio --findings <findings.json> --saida <pasta> [--marca <marca.json>] [--sem-pdf] [--pdf-tecnico] [--desempenho <desempenho.json>] [--diagnostico <diagnostico.json>]

Gera o relatório local a partir de um findings.json validado: apresentacao.pdf (slides para o
cliente), index.html completo,
relatorio-executivo.pdf (resumo para o cliente) e, com --pdf-tecnico, relatorio-tecnico.pdf
(anexo completo por elemento). Não acessa o site auditado. Caminhos relativos partem da pasta
onde o comando foi chamado. marca.json: { "nome", "subtitulo", "corPrimaria": "#rrggbb" }.`;

async function main(): Promise<number> {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        findings: { type: 'string' },
        saida: { type: 'string' },
        marca: { type: 'string' },
        'sem-pdf': { type: 'boolean' },
        'pdf-tecnico': { type: 'boolean' },
        desempenho: { type: 'string' },
        diagnostico: { type: 'string' },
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
      findingsPath: caminhoDoUsuario(values.findings),
      outDir: caminhoDoUsuario(values.saida),
      ...(values.marca ? { brandingPath: caminhoDoUsuario(values.marca) } : {}),
      pdf: !values['sem-pdf'],
      pdfTecnico: values['pdf-tecnico'] === true,
      ...(values.desempenho ? { desempenhoPath: caminhoDoUsuario(values.desempenho) } : {}),
      ...(values.diagnostico ? { diagnosticoPath: caminhoDoUsuario(values.diagnostico) } : {}),
    });
    for (const w of r.warnings) console.log(`Aviso: ${w}`);
    console.log(`Relatório: ${r.html}`);
    if (r.apresentacao) console.log(`Apresentação para o cliente: ${r.apresentacao}`);
    if (r.pdf) console.log(`PDF executivo: ${r.pdf}`);
    if (r.pdfTecnico) console.log(`PDF técnico (anexo completo): ${r.pdfTecnico}`);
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
