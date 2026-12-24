/**
 * Redação e identificadores de página como aparecem na tela (M11.2).
 *
 * Para URLs de página, o identificador exibido é o do núcleo (mapa de identidades, o mesmo valor do
 * comparison.json): não passa por nova redação. Para outras URLs (origem, URL final, texto livre),
 * urlApresentada faz dois passos: o núcleo (redigirUrlCompartilhavel) e o sanitizador de URL
 * (higienizarUrl), como rede de segurança. Esse sanitizador troca um segmento com letras e dígitos de 20
 * caracteres ou mais por marcador de segredo; aplicado a um identificador já redigido, ele faria páginas
 * distintas coincidirem (ex.: catalogo-…-redigido-cpf → redigido-segredo).
 */
import { higienizarUrl, type Registro } from '../prompt-correcao.ts';
import { redigirUrlCompartilhavel } from '@validador/core';

export const novoRegistro = (): Registro => ({ redacoes: 0 });

/**
 * Marcas do sanitizador anterior (higienizarUrl) com a grafia do núcleo (`redigido-*`). Sem
 * colchetes nem espaço: uma URL segue como um token só dentro de um texto, e o texto trata `[...]`
 * como atributo. Mesmo vocabulário do comparison.json, para que a tela e o artefato digam a mesma coisa.
 */
const MARCAS_EM_URL: Readonly<Record<string, string>> = {
  '[e-mail omitido]': 'redigido-email',
  '[CPF omitido]': 'redigido-cpf',
  '[telefone omitido]': 'redigido-telefone',
  '[número omitido]': 'redigido-numero',
  '[segredo omitido]': 'redigido-segredo',
};

/**
 * URL como aparece na tela, nos três pontos que a expõem: tabela, filtro/data-pagina e texto.
 * Duas redações em sequência:
 * 1. núcleo (redigirUrlCompartilhavel, política 1.5.0): remove query, fragmento e credenciais e troca
 *    o dado sensível do caminho (CPF, telefone, e-mail, segredo, inclusive com hífen) pelo mesmo
 *    marcador do comparison.json;
 * 2. sanitizador anterior (higienizarUrl), sobre o resultado do núcleo, como rede de segurança; as
 *    marcas dele são trocadas pela grafia do núcleo.
 * Assim a tela, o filtro e o artefato mostram a mesma página. Esquema que não é http(s) vira marcador.
 * Limite conhecido: segmento com hífen, de 20 caracteres ou mais, com bloco de 8 ou mais dígitos e
 * letras, sai como redigido-segredo mesmo quando é slug legível com código longo.
 */
export function urlApresentada(valor: string): string {
  try {
    const nucleo = redigirUrlCompartilhavel(valor);
    const marcada = higienizarUrl(nucleo, novoRegistro()).replace(
      /\[[^\]]* omitido\]/g,
      (marca) => MARCAS_EM_URL[marca] ?? marca,
    );
    return new URL(marcada).href;
  } catch {
    return '[URL omitida]';
  }
}

const comparaTexto = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Forma com sufixo de desambiguação: acrescentado ao caminho exibido, nunca à query. */
const comSufixo = (exibida: string, ordinal: number): string => {
  const sufixo = `~apresentacao-${ordinal}`;
  try {
    const url = new URL(exibida);
    url.pathname = url.pathname.endsWith('/')
      ? `${url.pathname}${sufixo}`
      : `${url.pathname}/${sufixo}`;
    return url.href;
  } catch {
    return `${exibida}/${sufixo}`;
  }
};

/**
 * Identificador exibido de cada página pública, calculado sobre o conjunto inteiro (tabela, filtro,
 * escopo, prompt e evidências usam o mesmo mapa). Páginas cuja forma exibida coincide recebem um
 * sufixo `~apresentacao-N`, numerado na ordem lexical da URL pública e sem reutilizar nenhuma forma
 * exibida (inclusive a de caminhos legítimos). Sem colisão, o identificador é a forma exibida.
 */
export function identificadoresDeApresentacao(
  publicas: Iterable<string>,
  exibir: (url: string) => string = (url) => url,
): Map<string, string> {
  const unicas = [...new Set(publicas)].sort(comparaTexto);
  const exibidaDe = new Map(unicas.map((u) => [u, exibir(u)] as const));
  const grupos = new Map<string, string[]>();
  for (const u of unicas) {
    const forma = exibidaDe.get(u) ?? '';
    grupos.set(forma, [...(grupos.get(forma) ?? []), u]);
  }
  const reservadas = new Set(exibidaDe.values());
  const saida = new Map<string, string>();
  for (const [forma, membros] of grupos) {
    if (membros.length === 1) {
      saida.set(membros[0] ?? '', forma);
      continue;
    }
    let proximo = 1;
    for (const membro of membros) {
      while (reservadas.has(comSufixo(forma, proximo))) proximo += 1;
      const escolhida = comSufixo(forma, proximo);
      reservadas.add(escolhida);
      saida.set(membro, escolhida);
      proximo += 1;
    }
  }
  return saida;
}
