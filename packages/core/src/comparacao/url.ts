/**
 * Normalização de URL pelo parser WHATWG (o mesmo da plataforma). Aceita apenas HTTP(S) sem
 * credenciais. O resultado serializa esquema e host em minúsculas, porta padrão omitida e caminho
 * vazio como `/`. Ordem, repetição e caixa dos parâmetros, o fragmento e escapes como `%2F` são
 * preservados: nada é removido sem equivalência explícita. Devolve null quando a URL é recusada.
 */
export function normalizarUrlHttp(texto: string): string | null {
  let url: URL;
  try {
    url = new URL(texto);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username !== '' || url.password !== '') return null;
  return url.href;
}

/** Origem normalizada (esquema://host[:porta]) de uma URL HTTP(S), ou null se for recusada. */
export function origemHttp(texto: string): string | null {
  const normalizada = normalizarUrlHttp(texto);
  return normalizada === null ? null : new URL(normalizada).origin;
}

/*
 * Redação para o comparison.json compartilhável. Remove query, fragmento e credenciais, e troca
 * segmentos de caminho com forma de dado sensível por um marcador URL-seguro. Os padrões seguem a
 * família do HTML (e-mail, CPF, telefone, número longo, JWT e segredo), mas aqui valem para o
 * segmento inteiro: o segredo precisa ser um segmento só, sem hífen, para que slugs legíveis
 * (ex.: camiseta-azul-42-algodao) não sejam tratados como segredo.
 */

/*
 * Telefone: só dígitos e separadores comuns (espaço, hífen, ponto e parênteses), com `+` de país
 * no início. Conta dígitos, não formato: cobre o número corrido, o formatado e o internacional.
 * Sem `+` nem `00`, aceita 10 ou 11 dígitos (DDD mais número) e 12 ou 13 quando começam por 55
 * (país) ou 0 (tronco). Onze dígitos corridos têm forma de CPF e saem como CPF, porque o padrão de
 * CPF é checado antes. Número de 10 ou 11 dígitos sozinho no segmento também sai como telefone:
 * é um falso positivo conhecido e aceito, porque o artefato é compartilhável.
 */
const CARACTERES_TELEFONE = /^\+?[\d\s().-]+$/;

function pareceTelefone(texto: string): boolean {
  if (!CARACTERES_TELEFONE.test(texto)) return false;
  const digitos = texto.replace(/\D/g, '');
  const n = digitos.length;
  if (texto.startsWith('+')) return n >= 8 && n <= 15;
  if (digitos.startsWith('00')) return n >= 10 && n <= 17;
  if (n === 10 || n === 11) return true;
  return (n === 12 || n === 13) && (digitos.startsWith('55') || digitos.startsWith('0'));
}

interface PadraoSegmento {
  teste: (segmento: string) => boolean;
  marca: string;
}

const PADROES_DE_SEGMENTO: readonly PadraoSegmento[] = [
  { teste: (s) => /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.test(s), marca: 'redigido-email' },
  { teste: (s) => /^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/.test(s), marca: 'redigido-cpf' },
  { teste: pareceTelefone, marca: 'redigido-telefone' },
  { teste: (s) => /^\d{13,19}$/.test(s), marca: 'redigido-numero' },
  { teste: (s) => /^eyJ[\w-]{5,}\.[\w-]+\.[\w-]+$/.test(s), marca: 'redigido-segredo' },
  {
    teste: (s) => /^(?=[A-Za-z0-9_]*\d)(?=[A-Za-z0-9_]*[A-Za-z])[A-Za-z0-9_]{20,}$/.test(s),
    marca: 'redigido-segredo',
  },
];

/**
 * Decodifica percent-escapes até estabilizar (limite de três rodadas), porque um dado pode chegar
 * codificado duas ou três vezes (%252B). Escape inválido interrompe a decodificação: vale o que já
 * foi decodificado.
 */
function decodificarSegmento(segmento: string): string {
  let atual = segmento;
  for (let rodada = 0; rodada < 3; rodada += 1) {
    if (!atual.includes('%')) break;
    try {
      const proximo = decodeURIComponent(atual);
      if (proximo === atual) break;
      atual = proximo;
    } catch {
      break;
    }
  }
  return atual;
}

/*
 * Segredo com hífen (política 1.3.0): segmento só com letras, dígitos e hífens, de mais de 20 caracteres,
 * com um bloco de 8 ou mais dígitos e alguma letra (ex.: secret-1234567890-abcd). Slugs com
 * número curto (camiseta-azul-42-algodao-premium-2026) não casam. Falso positivo conhecido: slug
 * com código numérico longo, como produto-codigo-12345678-azul, sai como segredo.
 */
function pareceSegredoComHifen(texto: string): boolean {
  if (texto.length <= 20 || !/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+$/.test(texto)) return false;
  const partes = texto.split('-');
  return partes.some((p) => /^\d{8,}$/.test(p)) && partes.some((p) => /[A-Za-z]/.test(p));
}

/** Janela máxima de blocos separados por hífen, para um telefone com separadores (ex.: +55-11-91234-5678). */
const JANELA_MAXIMA = 4;

/*
 * Separador entre blocos: hífen literal ou hífen codificado (%2D, em qualquer caixa e com a codificação
 * repetida, como %252D). Ao navegar, o hífen codificado é o mesmo separador; por isso conta como tal.
 */
const SEPARADOR_DE_BLOCO = /(-|%(?:25)*2[dD])/;

/**
 * Dado sensível formado por blocos separados por hífen (política 1.3.0): troca só a janela de blocos
 * que casa com um padrão (ex.: `telefone-1191234-5678` → `telefone-redigido-telefone`) e mantém o
 * resto do segmento, inclusive o separador como veio (`telefone%2D1191234%2D5678` →
 * `telefone%2Dredigido-telefone`). Cada janela é testada decodificada e normalizada, como o segmento inteiro.
 */
function redigirJanelas(segmento: string): string {
  // split com grupo de captura: posições pares são blocos, ímpares são os separadores.
  const pedacos = segmento.split(SEPARADOR_DE_BLOCO);
  if (pedacos.length < 3) return segmento;
  const blocos = pedacos.filter((_, k) => k % 2 === 0);
  const separadores = pedacos.filter((_, k) => k % 2 === 1);
  const decodificados = blocos.map((b) => decodificarSegmento(b).normalize('NFKC'));
  let saida = '';
  let i = 0;
  while (i < blocos.length) {
    let marca: string | undefined;
    let fim = i;
    for (let j = Math.min(blocos.length - 1, i + JANELA_MAXIMA - 1); j >= i && !marca; j -= 1) {
      const janela = decodificados.slice(i, j + 1).join('-');
      marca = PADROES_DE_SEGMENTO.find((p) => p.teste(janela))?.marca;
      fim = j;
    }
    const separador = i === 0 ? '' : (separadores[i - 1] ?? '-');
    if (marca !== undefined) {
      saida += separador + marca;
      i = fim + 1;
    } else {
      saida += separador + (blocos[i] ?? '');
      i += 1;
    }
  }
  return saida;
}

/*
 * CPF formatado (ddd.ddd.ddd-dd) dentro de um trecho com outros caracteres, como
 * `catalogo-2026-123.456.789-00.foo`: o padrão de segmento inteiro não o pega, porque o `.foo` fica
 * depois do CPF, e a janela de blocos também não, porque a extensão muda o último bloco. Separadores
 * podem vir percent-encoded (%2E, %2D e as formas duplas %252E, %252D), e cada dígito pode vir
 * percent-encoded também (%31 para `1`, inclusive duplo, %2531), totalmente ou em parte. A fronteira
 * é um não dígito, literal ou codificado, então um número maior não é tratado como CPF. Só o CPF é
 * trocado: o resto do segmento fica como veio.
 */
const DIGITO_CPF = '(?:[0-9]|%(?:25)*3[0-9])';
const SEPARADOR_PONTO = '(?:\\.|%(?:25)*2[eE])';
const SEPARADOR_HIFEN_CPF = '(?:-|%(?:25)*2[dD])';
const CPF_EM_TRECHO = new RegExp(
  `(?<!${DIGITO_CPF})${DIGITO_CPF}{3}${SEPARADOR_PONTO}${DIGITO_CPF}{3}${SEPARADOR_PONTO}${DIGITO_CPF}{3}${SEPARADOR_HIFEN_CPF}${DIGITO_CPF}{2}(?!${DIGITO_CPF})`,
  'g',
);

/**
 * Troca o CPF formatado que aparece dentro do segmento. NFKC só é aplicado quando há troca, para que
 * dígitos de largura total também saiam; segmento sem CPF volta como veio. Idempotente: a forma já
 * trocada não tem mais o padrão.
 */
function redigirCpfEmTrecho(segmento: string): string {
  const normal = segmento.normalize('NFKC');
  const trocado = normal.replace(CPF_EM_TRECHO, 'redigido-cpf');
  return trocado === normal ? segmento : trocado;
}

function segmentoRedigido(segmentoOriginal: string): string {
  const segmento = redigirCpfEmTrecho(segmentoOriginal);
  const decodificado = decodificarSegmento(segmento);
  // Forma bruta, decodificada e normalizada (NFKC converte dígitos de largura total em ASCII).
  const candidatos = new Set([
    segmento,
    decodificado,
    segmento.normalize('NFKC'),
    decodificado.normalize('NFKC'),
  ]);
  for (const candidato of candidatos) {
    const achado = PADROES_DE_SEGMENTO.find((p) => p.teste(candidato));
    if (achado) return achado.marca;
  }
  for (const candidato of candidatos) {
    if (pareceSegredoComHifen(candidato)) return 'redigido-segredo';
  }
  return redigirJanelas(segmento);
}

/**
 * URL de página para o comparison.json compartilhável. Recebe uma URL já normalizada (HTTP(S),
 * sem credenciais) e devolve outra URL válida, sem query nem fragmento. Idempotente: redigir o
 * resultado não o altera. Lança erro para esquema que não é HTTP(S).
 */
export function redigirUrlCompartilhavel(texto: string): string {
  const url = new URL(texto);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('URL fora de HTTP(S) não pode ser redigida para o comparison.json');
  }
  url.search = '';
  url.hash = '';
  url.username = '';
  url.password = '';
  url.pathname = url.pathname.split('/').map(segmentoRedigido).join('/');
  return url.href;
}
