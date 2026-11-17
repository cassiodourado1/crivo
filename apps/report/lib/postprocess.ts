/**
 * Pós-processamento do HTML gerado pelo Nuxt: o relatório é estático e não usa o JavaScript do
 * framework. Remove todos os scripts e pré-carregamentos do Nuxt, injeta a CSP e o único
 * script permitido (filtros.js, mesmo diretório).
 */
export const REPORT_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');

export const FILTER_SCRIPT = '<script src="./filtros.js" defer></script>';

export function postprocessHtml(html: string): string {
  let out = html
    // Todos os <script> (inline, módulo, dados do Nuxt).
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    // Pré-carregamentos e folhas de estilo do diretório de build do Nuxt.
    .replace(/<link\b[^>]*\/_nuxt\/[^>]*>/gi, '')
    .replace(/<link\b[^>]*rel="(?:modulepreload|prefetch|preload)"[^>]*>/gi, '');
  if (!/<head[^>]*>/i.test(out) || !/<\/body>/i.test(out)) {
    throw new Error('HTML gerado sem <head> ou </body>: geração do Nuxt inesperada.');
  }
  out = out.replace(
    /<head([^>]*)>/i,
    `<head$1><meta http-equiv="Content-Security-Policy" content="${REPORT_CSP}">`,
  );
  out = out.replace(/<\/body>/i, `${FILTER_SCRIPT}</body>`);
  return out;
}

/** Verificações de segurança do HTML final (também usadas nos testes). */
export function securityProblems(html: string): string[] {
  const problems: string[] = [];
  const scripts = html.match(/<script\b[^>]*>/gi) ?? [];
  if (scripts.length !== 1 || scripts[0] !== '<script src="./filtros.js" defer>') {
    problems.push(`scripts inesperados: ${scripts.join(' ')}`);
  }
  // Só tags reais: dados do site aparecem escapados (&lt;…) e nunca formam tags.
  const tags = html.match(/<[a-zA-Z][^>]*>/g) ?? [];
  for (const tag of tags) {
    if (/\son[a-z]+\s*=/i.test(tag)) problems.push(`atributo de evento: ${tag.slice(0, 80)}`);
    if (/\b(?:href|src|action|formaction)\s*=\s*"\s*(?:javascript|data|vbscript):/i.test(tag))
      problems.push(`URL perigosa: ${tag.slice(0, 80)}`);
    if (/\sstyle\s*=/i.test(tag))
      problems.push(`atributo style (bloqueado pela CSP): ${tag.slice(0, 80)}`);
    if (/^<(?:iframe|object|embed|base|form\b[^>]*\saction)/i.test(tag))
      problems.push(`elemento não permitido: ${tag.slice(0, 80)}`);
  }
  if (!html.includes(`content="${REPORT_CSP}"`)) problems.push('CSP ausente');
  return problems;
}
