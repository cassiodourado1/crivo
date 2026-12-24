import { parseArgs } from 'node:util';
import { caminhoDoUsuario } from '../lib/caminhos.ts';
import {
  ErroEntradaRelatorioComparacao,
  gerarRelatorioComparacao,
} from '../lib/comparacao/gerar.ts';

const USAGE = `Uso: pnpm --filter @validador/report comparar --comparacao <comparison.json> --base <findings.json> --atual <findings.json> --saida <pasta>

Gera o relatório estático do comparativo (index.html) a partir do comparison.json da CLI e das
duas execuções. Recalcula a comparação pelo núcleo a partir dos dois findings.json e recusa o
comparison.json se ele não for exatamente esse resultado (itens, resumo, escopo e versões) antes
de gravar. Não acessa o site auditado. Caminhos relativos partem da pasta onde o
comando foi chamado.`;

async function main(): Promise<number> {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        comparacao: { type: 'string' },
        base: { type: 'string' },
        atual: { type: 'string' },
        saida: { type: 'string' },
        ajuda: { type: 'boolean' },
      },
    }));
  } catch (error) {
    console.error(`Erro: ${String(error)}\n\n${USAGE}`);
    return 2;
  }
  if (values.ajuda || !values.comparacao || !values.base || !values.atual || !values.saida) {
    (values.ajuda ? console.log : console.error)(USAGE);
    return values.ajuda ? 0 : 2;
  }
  try {
    const r = await gerarRelatorioComparacao({
      comparacao: caminhoDoUsuario(values.comparacao),
      base: caminhoDoUsuario(values.base),
      atual: caminhoDoUsuario(values.atual),
      saida: caminhoDoUsuario(values.saida),
    });
    console.log(`Comparativo: ${r.index}`);
    console.log(
      `Itens: ${r.itens}; capturas copiadas: ${r.capturasCopiadas}; indisponíveis: ${r.capturasIndisponiveis}.`,
    );
    return 0;
  } catch (error) {
    // Entrada incoerente ou inválida: código 2, como na CLI. Demais falhas: código 1 (operacional).
    if (error instanceof ErroEntradaRelatorioComparacao) {
      console.error(`Erro de entrada: ${error.message}`);
      return 2;
    }
    console.error(
      `Erro operacional ao gerar o comparativo: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  }
}

process.exitCode = await main();
