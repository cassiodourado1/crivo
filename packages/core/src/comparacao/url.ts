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
const PADROES_DE_SEGMENTO: readonly { re: RegExp; marca: string }[] = [
  { re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/, marca: 'redigido-email' },
  { re: /^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/, marca: 'redigido-cpf' },
  { re: /^\(?\d{2}\)?\s?9?\d{4}-\d{4}$/, marca: 'redigido-telefone' },
  { re: /^\d{13,19}$/, marca: 'redigido-numero' },
  { re: /^eyJ[\w-]{5,}\.[\w-]+\.[\w-]+$/, marca: 'redigido-segredo' },
  {
    re: /^(?=[A-Za-z0-9_]*\d)(?=[A-Za-z0-9_]*[A-Za-z])[A-Za-z0-9_]{20,}$/,
    marca: 'redigido-segredo',
  },
];

function segmentoRedigido(segmento: string): string {
  let decodificado = segmento;
  try {
    decodificado = decodeURIComponent(segmento);
  } catch {
    // Sequência de escape inválida: vale o texto bruto, que já foi testado.
  }
  for (const candidato of new Set([segmento, decodificado.normalize('NFKC')])) {
    const achado = PADROES_DE_SEGMENTO.find((p) => p.re.test(candidato));
    if (achado) return achado.marca;
  }
  return segmento;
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
