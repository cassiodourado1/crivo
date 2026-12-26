import { copyFile, lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  criarPastaDeSaida,
  parseComparacao,
  parseFindingsJson,
  type AuditRun,
} from '@validador/core';
import {
  conferirComparacaoContraInsumos,
  ErroVisaoComparacao,
  montarVisaoComparacao,
  type EvidenciaVisao,
  type Lado,
  type VisaoComparacao,
} from './visao.ts';
import { chaveCaptura, renderizarComparacao } from './html.ts';
import { renderizarSecaoCorrecao } from './correcao.ts';

const ESTATICO = fileURLToPath(new URL('../../estatico/', import.meta.url));

export interface OpcoesRelatorioComparacao {
  /** comparison.json gerado pela CLI (M10.2). */
  comparacao: string;
  /** findings.json da execução anterior (base). */
  base: string;
  /** findings.json da execução posterior (atual). */
  atual: string;
  /** Pasta de saída. */
  saida: string;
}

/** Entrada inválida (JSON, contrato ou arquivo ilegível): erro de uso, não operacional. */
export class ErroEntradaRelatorioComparacao extends Error {}

export interface ResultadoRelatorioComparacao {
  index: string;
  itens: number;
  capturasCopiadas: number;
  capturasIndisponiveis: number;
}

function evidenciasDoLado(visao: VisaoComparacao, lado: Lado): EvidenciaVisao[] {
  return visao.itens.flatMap((item) => {
    const dados = item[lado];
    if (!dados) return [];
    return [...dados.evidencias, ...dados.ocorrencias.map((o) => o.evidencia)];
  });
}

/**
 * Caminho de origem da captura, só quando ele continua dentro da pasta da execução. Cada parte do
 * caminho relativo (inclusive diretórios intermediários, como `capturas/`) é conferida com lstat:
 * link simbólico em qualquer nível recusa. Por fim, o caminho real precisa estar dentro da pasta
 * real da execução. Devolve null quando não há arquivo regular seguro.
 */
async function origemDaCaptura(pasta: string, relativo: string): Promise<string | null> {
  let atual = pasta;
  for (const parte of relativo.split('/')) {
    atual = join(atual, parte);
    const info = await lstat(atual);
    if (info.isSymbolicLink()) return null;
  }
  const info = await lstat(atual);
  if (!info.isFile()) return null;
  const raiz = await realpath(pasta);
  const real = await realpath(atual);
  return real.startsWith(raiz + sep) ? atual : null;
}

/**
 * Copia para a saída só as capturas referenciadas e existentes como arquivo regular dentro da
 * pasta do findings.json de origem. Não segue links simbólicos em nenhum nível do caminho.
 * Caminhos já foram validados pela visão.
 */
async function copiarCapturas(
  visao: VisaoComparacao,
  origens: Record<Lado, string>,
  saida: string,
): Promise<{ disponiveis: Set<string>; copiadas: number; indisponiveis: number }> {
  const disponiveis = new Set<string>();
  const tentadas = new Set<string>();
  let copiadas = 0;
  let indisponiveis = 0;
  for (const lado of ['base', 'atual'] as const) {
    const pasta = dirname(origens[lado]);
    for (const ev of evidenciasDoLado(visao, lado)) {
      if (!ev.captura) continue;
      const chave = chaveCaptura(lado, ev.captura.src);
      if (tentadas.has(chave)) continue;
      tentadas.add(chave);
      try {
        const origem = await origemDaCaptura(pasta, ev.captura.src);
        if (origem === null) throw new Error('captura fora da pasta da execução ou não regular');
        const destino = join(saida, 'evidencias', lado, ev.captura.src);
        await mkdir(dirname(destino), { recursive: true });
        await copyFile(origem, destino);
        disponiveis.add(chave);
        copiadas += 1;
      } catch {
        indisponiveis += 1;
      }
    }
  }
  return { disponiveis, copiadas, indisponiveis };
}

async function lerAuditoria(
  caminho: string,
  lado: Lado,
): Promise<{ run: AuditRun; texto: string }> {
  try {
    const texto = await readFile(resolve(caminho), 'utf8');
    return { run: parseFindingsJson(texto), texto };
  } catch (erro) {
    throw new ErroEntradaRelatorioComparacao(
      `findings.json da execução ${lado} inválido: ${erro instanceof Error ? erro.message.slice(0, 300) : 'erro desconhecido'}`,
    );
  }
}

/**
 * Gera o relatório estático do comparativo: lê o comparison.json e as duas execuções, valida que
 * o artefato descreve exatamente essas execuções e grava index.html, CSS, script de filtros,
 * cópia do comparison.json e as capturas referenciadas. Não acessa rede nem o site auditado.
 */
export async function gerarRelatorioComparacao(
  opcoes: OpcoesRelatorioComparacao,
): Promise<ResultadoRelatorioComparacao> {
  const textoComparacao = await readFile(resolve(opcoes.comparacao), 'utf8');
  let comparacao;
  try {
    comparacao = parseComparacao(JSON.parse(textoComparacao) as unknown);
  } catch (erro) {
    throw new ErroEntradaRelatorioComparacao(
      `comparison.json inválido: ${erro instanceof Error ? erro.message.slice(0, 300) : 'erro desconhecido'}`,
    );
  }
  const lidas = {
    base: await lerAuditoria(opcoes.base, 'base'),
    atual: await lerAuditoria(opcoes.atual, 'atual'),
  };
  let visao: VisaoComparacao;
  try {
    // Conclusões ligadas aos insumos: o núcleo recalcula a comparação e precisa reproduzir o artefato
    // redigido. A visão usa o recálculo com URLs completas, para casar cada item com sua página.
    const conferida = conferirComparacaoContraInsumos(comparacao, {
      base: lidas.base.texto,
      atual: lidas.atual.texto,
    });
    visao = montarVisaoComparacao(
      conferida.comparacao,
      { base: lidas.base.run, atual: lidas.atual.run },
      conferida.identidades,
    );
  } catch (erro) {
    if (erro instanceof ErroVisaoComparacao) {
      throw new ErroEntradaRelatorioComparacao(erro.message);
    }
    throw erro;
  }

  const saida = resolve(opcoes.saida);
  await criarPastaDeSaida(saida);
  const origens = {
    base: resolve(opcoes.base),
    atual: resolve(opcoes.atual),
  };
  const capturas = await copiarCapturas(visao, origens, saida);

  const html = renderizarComparacao(visao, {
    capturasDisponiveis: capturas.disponiveis,
    correcao: renderizarSecaoCorrecao(visao),
  });
  await writeFile(join(saida, 'index.html'), html, 'utf8');
  await writeFile(join(saida, 'comparacao.css'), await readFile(join(ESTATICO, 'comparacao.css')));
  await writeFile(join(saida, 'comparacao.js'), await readFile(join(ESTATICO, 'comparacao.js')));
  // Serialização canônica do objeto validado, não o texto recebido. JSON.parse fica com o último valor
  // de um campo repetido; o texto original ainda teria o primeiro, e nele podem estar query, fragmento
  // ou credencial já descartados pelo parser. Mesma forma que a CLI grava para o mesmo comparativo.
  await writeFile(
    join(saida, 'comparison.json'),
    `${JSON.stringify(comparacao, null, 2)}\n`,
    'utf8',
  );

  return {
    index: join(saida, 'index.html'),
    itens: visao.itens.length,
    capturasCopiadas: capturas.copiadas,
    capturasIndisponiveis: capturas.indisponiveis,
  };
}
