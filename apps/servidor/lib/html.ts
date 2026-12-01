/**
 * Escapa texto para HTML puro. Os componentes Vue escapam automaticamente; esta função existe
 * para contextos fora de templates (testes e textos montados à mão).
 */
export function esc(v: unknown): string {
  return String(v).replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`);
}
