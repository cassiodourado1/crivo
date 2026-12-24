import {
  ComparacaoCompartilhavelSchema,
  compararChaveItem,
  type Comparacao,
  type ItemComparacao,
} from './contrato.js';
import { VERSAO_POLITICA_COMPARACAO } from './politica.js';
import { redigirUrlCompartilhavel } from './url.js';

/**
 * Páginas distintas ficariam com a mesma URL depois da redação, ou uma URL não pode ser redigida.
 * O artefato compartilhável exige identidade única de página: a comparação não é resumida nem
 * mesclada para contornar isso.
 */
export class ErroRedacaoComparacao extends Error {}

const comparaTexto = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const mensagemColisao = (saida: string) =>
  `Páginas distintas ficariam com a mesma URL (${saida}) depois de remover query, fragmento ou dados sensíveis. A comparação compartilhável exige páginas identificáveis; não é possível gravá-la sem ambiguidade.`;

/**
 * Verifica a identidade das páginas depois da redação, sobre o conjunto completo de URLs normalizadas
 * das páginas amostradas das duas execuções. Inclui as páginas comuns sem itens, que o artefato guarda
 * só como contagem: uma colisão com elas também torna o artefato ambíguo. Lança ErroRedacaoComparacao.
 */
export function verificarIdentidadesDePagina(urls: Iterable<string>): void {
  const originalDe = new Map<string, string>();
  for (const url of urls) {
    let saida: string;
    try {
      saida = redigirUrlCompartilhavel(url);
    } catch {
      throw new ErroRedacaoComparacao('URL de página fora de HTTP(S) não pode ser redigida.');
    }
    const outra = originalDe.get(saida);
    if (outra !== undefined && outra !== url)
      throw new ErroRedacaoComparacao(mensagemColisao(saida));
    originalDe.set(saida, url);
  }
}

/**
 * Versão compartilhável de uma comparação: troca cada URL de página pela forma redigida (sem query,
 * fragmento, credenciais e dados sensíveis no caminho). Status, motivos, referências, escopo,
 * resumo e ambiente não mudam; só as URLs. Os itens são reordenados, porque a ordem canônica
 * depende da URL. Se duas páginas distintas ficarem iguais, lança ErroRedacaoComparacao.
 */
export function redigirComparacao(comparacao: Comparacao): Comparacao {
  const redigidaPara = new Map<string, string>();
  const originalDe = new Map<string, string>();
  const redigir = (url: string): string => {
    const existente = redigidaPara.get(url);
    if (existente !== undefined) return existente;
    let saida: string;
    try {
      saida = redigirUrlCompartilhavel(url);
    } catch {
      throw new ErroRedacaoComparacao('URL de página fora de HTTP(S) não pode ser redigida.');
    }
    const outra = originalDe.get(saida);
    if (outra !== undefined && outra !== url) {
      throw new ErroRedacaoComparacao(mensagemColisao(saida));
    }
    originalDe.set(saida, url);
    redigidaPara.set(url, saida);
    return saida;
  };

  const itens = comparacao.itens
    .map((item) => ({ ...item, pageUrl: redigir(item.pageUrl) }) as ItemComparacao)
    .sort(compararChaveItem);
  const { paginas } = comparacao.escopo;
  const somenteBase = paginas.somenteBase.map(redigir).sort(comparaTexto);
  const somenteAtual = paginas.somenteAtual.map(redigir).sort(comparaTexto);

  return ComparacaoCompartilhavelSchema.parse({
    ...comparacao,
    policyVersion: VERSAO_POLITICA_COMPARACAO,
    itens,
    escopo: { ...comparacao.escopo, paginas: { ...paginas, somenteBase, somenteAtual } },
  });
}

/**
 * Serialização do comparison.json. É o único caminho de escrita: sempre grava a forma redigida,
 * mesmo quando recebe a comparação interna com URLs completas. Mesma entrada, mesmos bytes.
 */
export function serializarComparacao(comparacao: Comparacao): string {
  return `${JSON.stringify(redigirComparacao(comparacao), null, 2)}\n`;
}
