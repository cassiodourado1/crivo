/**
 * Orçamento do worker (caso 03): a fila passa VALIDADOR_PRAZO_MS com o
 * restante útil já sem a reserva de fechamento do proxy e persistência do
 * terminal. Zero (ou negativo) é prazo vencido, não ausência de prazo: a
 * fila grava `String(Math.max(0, restante))`, então 0 chega de verdade
 * quando o orçamento acaba antes do spawn. Só variável ausente/vazia
 * (execução manual fora da fila) significa sem limite; valor presente e
 * inválido falha fechado como vencido.
 */
export function orcamentoWorkerMs(valor: string | undefined): number | null {
  if (valor === undefined || valor.trim() === '') return null;
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : 0;
}

/** Restante do orçamento; Infinity só quando não há orçamento (manual). */
export function restanteWorkerMs(
  orcamentoMs: number | null,
  inicioMs: number,
  agoraMs: number,
): number {
  return orcamentoMs === null ? Number.POSITIVE_INFINITY : orcamentoMs - (agoraMs - inicioMs);
}
