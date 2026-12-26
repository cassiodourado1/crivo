import { constants } from 'node:fs';
import { link, mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  compararAuditorias,
  criarPastaDeSaida,
  ErroOrcamentoComparacao,
  ErroRedacaoComparacao,
  LIMITES_COMPARACAO_PADRAO,
  MOTIVOS,
  serializarComparacao,
  type Comparacao,
} from '@validador/core';
import type { CliIo, EXIT } from './cli.js';

export type Lado = 'base' | 'atual';

/** Entrada inválida (arquivo não regular, UTF-8 inválido, mudança durante a leitura): erro de uso. */
export class ErroEntradaComparacao extends Error {}

/**
 * Lê um findings.json de comparação com as mesmas validações de comparar: arquivo regular, teto de
 * bytes e UTF-8 estrito. Lança ErroEntradaComparacao ou ErroOrcamentoComparacao.
 */
export async function lerArquivo(caminho: string, lado: Lado): Promise<string> {
  const teto = LIMITES_COMPARACAO_PADRAO.maxBytesPorArquivo;
  try {
    // O descritor usado para medir é o mesmo usado para ler. O_NONBLOCK evita espera em FIFO.
    const arquivo = await open(caminho, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const info = await arquivo.stat();
      if (!info.isFile())
        throw new ErroEntradaComparacao(`A entrada ${lado} deve ser um arquivo regular.`);
      if (info.size > teto) {
        throw new ErroOrcamentoComparacao('bytes por arquivo', info.size, teto, lado);
      }
      // Um byte adicional detecta crescimento sem carregar o restante do arquivo.
      const dados = Buffer.alloc(info.size + 1);
      let total = 0;
      while (total < dados.length) {
        const { bytesRead } = await arquivo.read(dados, total, dados.length - total, total);
        if (bytesRead === 0) break;
        total += bytesRead;
      }
      if (total > teto) throw new ErroOrcamentoComparacao('bytes por arquivo', total, teto, lado);
      if (total !== info.size) {
        throw new ErroEntradaComparacao(`O tamanho do arquivo ${lado} mudou durante a leitura.`);
      }
      try {
        return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
          dados.subarray(0, total),
        );
      } catch {
        throw new ErroEntradaComparacao(`O arquivo ${lado} deve estar em UTF-8 válido.`);
      }
    } finally {
      await arquivo.close();
    }
  } catch (erro) {
    if (erro instanceof ErroEntradaComparacao || erro instanceof ErroOrcamentoComparacao)
      throw erro;
    throw new ErroEntradaComparacao(`Não foi possível ler o arquivo ${lado}.`);
  }
}

/** Resultado da publicação. `avisos` lista limpezas que falharam sem afetar o artefato publicado. */
export interface Publicacao {
  destino: string;
  avisos: string[];
}

/**
 * Grava o conteúdo num temporário da pasta de saída e publica com um link físico, que falha se o
 * destino já existir. A limpeza do temporário roda no `finally`, mas não pode alterar o resultado:
 * depois do link o arquivo já está publicado, e uma falha de remoção lançada ali faria a CLI
 * reportar erro para uma publicação bem-sucedida. Por isso ela vira aviso.
 */
export async function publicar(
  dir: string,
  conteudo: string,
  limpar: (caminho: string) => Promise<void> = (caminho) =>
    rm(caminho, { recursive: true, force: true }),
): Promise<Publicacao> {
  const destino = join(dir, 'comparison.json');
  await criarPastaDeSaida(dir);
  const temporario = await mkdtemp(join(dir, '.comparison-'));
  const avisos: string[] = [];
  try {
    const arquivo = join(temporario, 'comparison.json');
    await writeFile(arquivo, conteudo, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    // O link publica o arquivo completo em uma operação e falha se o destino já existir.
    await link(arquivo, destino);
  } finally {
    try {
      await limpar(temporario);
    } catch {
      avisos.push(`pasta temporária não removida: ${temporario}`);
    }
  }
  return { destino, avisos };
}

const textoTerminal = (texto: string) => texto.replace(/[\p{Cc}\p{Cf}]/gu, '�');

function imprimirResumo(comparacao: Comparacao, arquivo: string, io: CliIo): void {
  const { resumo, escopo, ambiente } = comparacao;
  io.out(`Comparação gravada em ${textoTerminal(arquivo)}.`);
  io.out(
    `Itens: ${resumo.itens} · resolvidos: ${resumo.resolvidos} · novos: ${resumo.novos} · persistentes: ${resumo.persistentes} · não comparáveis: ${resumo.naoComparaveis} · não verificados: ${resumo.naoVerificados}.`,
  );
  io.out(
    `Transições confirmadas: ${resumo.transicoesConfirmadas} · unidades verificadas nos dois lados: ${escopo.unidadesVerificadasNosDoisLados} de ${escopo.unidadesCruzadas} cruzadas.`,
  );
  const dimensoes = ['paginas', 'regras', 'viewports', 'estados'] as const;
  const rotulos = {
    paginas: 'Páginas',
    regras: 'Regras avaliativas',
    viewports: 'Viewports',
    estados: 'Estados',
  };
  for (const dimensao of dimensoes) {
    const { somenteBase, somenteAtual } = escopo[dimensao];
    if (somenteBase.length || somenteAtual.length) {
      io.out(
        `${rotulos[dimensao]} presentes em um só lado: ${somenteBase.length} na base · ${somenteAtual.length} na atual.`,
      );
    }
  }
  if (!ambiente.comparavel) {
    io.out(`Diferenças de ambiente: ${ambiente.diferencas.length}. Consulte o artefato.`);
  }
  if (escopo.unidadesVerificadasNosDoisLados === 0) {
    io.out('Comparação inteiramente inconclusiva.');
  }
  for (const lado of ['base', 'atual'] as const) {
    const migracao = comparacao.execucoes[lado].migracao;
    if (migracao) {
      io.out(
        `Execução ${lado} migrada de ${migracao.esquemaOrigem} (migração ${migracao.versao}). Limitações em comparison.json.`,
      );
    }
  }
  for (const { lado, motivo, unidades } of comparacao.lacunas) {
    io.out(`Lacuna na execução ${lado} (${unidades} unidade(s)). ${MOTIVOS[motivo].mensagem}`);
  }
}

export async function comparar(
  caminhos: { base: string; atual: string; saida: string },
  io: CliIo,
  exit: typeof EXIT,
): Promise<number> {
  let conteudo: string;
  let comparacao: Comparacao;
  try {
    const base = await lerArquivo(caminhos.base, 'base');
    const atual = await lerArquivo(caminhos.atual, 'atual');
    const resultado = compararAuditorias({ base, atual });
    if (!resultado.ok) {
      for (const { lado, mensagem } of resultado.diagnosticos) {
        io.err(`Erro (${lado}): ${textoTerminal(mensagem.slice(0, 1000))}`);
      }
      return exit.uso;
    }
    comparacao = resultado.comparacao;
    conteudo = serializarComparacao(comparacao, resultado.identidades);
  } catch (erro) {
    if (
      erro instanceof ErroEntradaComparacao ||
      erro instanceof ErroOrcamentoComparacao ||
      erro instanceof ErroRedacaoComparacao
    ) {
      io.err(`Erro: ${erro.message}`);
      return exit.uso;
    }
    io.err('Erro operacional ao validar a comparação.');
    return exit.erro;
  }

  try {
    const { destino, avisos } = await publicar(resolve(caminhos.saida), conteudo);
    imprimirResumo(comparacao, destino, io);
    for (const aviso of avisos) io.err(`Aviso: ${textoTerminal(aviso)}`);
    return exit.ok;
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === 'EEXIST') {
      io.err('Erro: caminho de saída em conflito. Escolha uma pasta sem comparison.json.');
      return exit.uso;
    }
    io.err('Erro operacional ao gravar comparison.json.');
    return exit.erro;
  }
}
