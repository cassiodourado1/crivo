/**
 * Log mínimo (M7): tipo de evento e IDs internos. Nunca URLs, IPs, user-agent, e-mails, tokens
 * ou senhas. Os campos aceitos são restritos por tipo.
 */
export type LogFields = Record<string, string | number | boolean>;

const ALLOWED = new Set([
  'auditoria',
  'usuario',
  'compartilhamento',
  'contato',
  'removidas',
  'status',
  'rota',
]);

export function log(evento: string, fields: LogFields = {}): void {
  const safe: LogFields = {};
  for (const [k, v] of Object.entries(fields)) if (ALLOWED.has(k)) safe[k] = v;
  process.stdout.write(`${JSON.stringify({ em: new Date().toISOString(), evento, ...safe })}\n`);
}
