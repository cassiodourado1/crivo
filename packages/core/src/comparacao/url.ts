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
