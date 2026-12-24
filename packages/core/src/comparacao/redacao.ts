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
 * mesclada para contornar isso. A única exceção é a variante por query (ver construirIdentidades).
 */
export class ErroRedacaoComparacao extends Error {}

/** Identidade pública de uma página: a URL que aparece no artefato, nos filtros e na tela. */
export interface IdentidadePublica {
  /** Forma redigida ou, em colisão elegível, alias de apresentação `<caminho>/~variante-N`. */
  readonly url: string;
  /** Ordinal da variante (1, 2…) quando a página recebeu alias; null quando a URL redigida basta. */
  readonly variante: number | null;
}

/**
 * Mapa interno → público: a chave é a URL HTTP(S) normalizada completa de cada página amostrada
 * (inclusive páginas sem itens). Construído uma vez por par; a serialização e o recálculo do
 * relatório consomem o mesmo mapa.
 */
export type MapaIdentidades = ReadonlyMap<string, IdentidadePublica>;

const comparaTexto = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const mensagemColisao = (saida: string) =>
  `Páginas distintas ficariam com a mesma URL (${saida}) depois de remover query, fragmento ou dados sensíveis. A comparação compartilhável exige páginas identificáveis; não é possível gravá-la sem ambiguidade.`;

/** Sufixo de apresentação de uma variante: acrescentado ao caminho já redigido (nunca à query). */
const aliasDe = (redigida: string, ordinal: number): string => {
  const url = new URL(redigida);
  const sufixo = `~variante-${ordinal}`;
  url.pathname = url.pathname.endsWith('/')
    ? `${url.pathname}${sufixo}`
    : `${url.pathname}/${sufixo}`;
  return url.href;
};

/**
 * Forma da URL sem query, mantendo origem, caminho e fragmento exatamente como o WHATWG serializa
 * (inclusive `#` vazio e `?` vazio, que são removidos pela redução, ver elegivel).
 */
const semQuery = (url: string): string => {
  const sem = new URL(url);
  sem.search = '';
  return sem.href;
};

/**
 * Colisão elegível: todas as URLs originais têm a mesma origem, o mesmo caminho e o mesmo fragmento,
 * e diferem apenas pela query serializada. Query vazia presente (`?`) e ausente contam como
 * diferentes, porque as URLs completas são diferentes.
 */
function elegivel(membros: readonly string[]): boolean {
  const formas = membros.map(semQuery);
  const origens = new Set(membros.map((m) => new URL(m).origin));
  return (
    origens.size === 1 && new Set(formas).size === 1 && new Set(membros).size === membros.length
  );
}

/**
 * Identidade pública das páginas, sobre a sequência de URLs normalizadas na ordem de primeira aparição
 * (a chamada define essa ordem: base por pageId, depois páginas exclusivas da atual). A sequência
 * pode conter repetições e deve incluir todas as páginas amostradas.
 *
 * Agrupa pela forma redigida. Grupo unitário recebe a forma redigida. Grupo elegível (só diferem na
 * query) recebe um alias por página, `<caminho>/~variante-N`, numerado na ordem de primeira aparição.
 * Todas as formas redigidas e todos os aliases já alocados são reservados: um caminho legítimo
 * igual a um alias avança o ordinal. Colisão não elegível lança ErroRedacaoComparacao.
 */
export function construirIdentidades(sequencia: readonly string[]): MapaIdentidades {
  const grupos = new Map<string, string[]>();
  for (const url of new Set(sequencia)) {
    let redigida: string;
    try {
      redigida = redigirUrlCompartilhavel(url);
    } catch {
      throw new ErroRedacaoComparacao('URL de página fora de HTTP(S) não pode ser redigida.');
    }
    const grupo = grupos.get(redigida);
    if (grupo) grupo.push(url);
    else grupos.set(redigida, [url]);
  }

  // Formas redigidas de todas as páginas são URLs reais reservadas antes de alocar qualquer alias.
  const reservadas = new Set(grupos.keys());
  const identidades = new Map<string, IdentidadePublica>();
  for (const [redigida, membros] of grupos) {
    if (membros.length === 1) {
      identidades.set(membros[0] ?? '', { url: redigida, variante: null });
      continue;
    }
    if (!elegivel(membros)) throw new ErroRedacaoComparacao(mensagemColisao(redigida));
    let proximo = 1;
    for (const url of membros) {
      while (reservadas.has(aliasDe(redigida, proximo))) proximo += 1;
      const alias = aliasDe(redigida, proximo);
      reservadas.add(alias);
      identidades.set(url, { url: alias, variante: proximo });
      proximo += 1;
    }
  }
  return identidades;
}

/**
 * Versão compartilhável de uma comparação: troca cada URL de página pela identidade pública do mapa
 * (forma redigida ou alias). Status, motivos, referências, escopo, resumo e ambiente não mudam. Os
 * itens são reordenados pela URL pública. Uma URL ausente do mapa lança erro: alias e URLs já
 * redigidas não são entrada original.
 */
export function redigirComparacao(
  comparacao: Comparacao,
  identidades: MapaIdentidades,
): Comparacao {
  const publica = (url: string): string => {
    const identidade = identidades.get(url);
    if (identidade === undefined) {
      throw new ErroRedacaoComparacao('URL de página ausente do mapa de identidades.');
    }
    return identidade.url;
  };

  const itens = comparacao.itens
    .map((item) => ({ ...item, pageUrl: publica(item.pageUrl) }) as ItemComparacao)
    .sort(compararChaveItem);
  const { paginas } = comparacao.escopo;
  const somenteBase = paginas.somenteBase.map(publica).sort(comparaTexto);
  const somenteAtual = paginas.somenteAtual.map(publica).sort(comparaTexto);

  return ComparacaoCompartilhavelSchema.parse({
    ...comparacao,
    policyVersion: VERSAO_POLITICA_COMPARACAO,
    itens,
    escopo: { ...comparacao.escopo, paginas: { ...paginas, somenteBase, somenteAtual } },
  });
}

/**
 * Serialização do comparison.json. É o único caminho de escrita: sempre grava a forma pública, mesmo
 * quando recebe a comparação interna com URLs completas. Mesma entrada, mesmos bytes.
 */
export function serializarComparacao(comparacao: Comparacao, identidades: MapaIdentidades): string {
  return `${JSON.stringify(redigirComparacao(comparacao, identidades), null, 2)}\n`;
}
