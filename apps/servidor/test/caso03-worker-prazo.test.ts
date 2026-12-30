import { describe, expect, it } from 'vitest';
import { orcamentoWorkerMs, restanteWorkerMs } from '../lib/prazo-worker.ts';

/**
 * Regressão do parecer Codex 2026-12-29 (PR #104): a fila grava
 * VALIDADOR_PRAZO_MS=String(Math.max(0, restante)); 0 é prazo vencido e o
 * worker falha explícito, não orçamento infinito. Só variável ausente/vazia
 * (execução manual fora da fila) é sem limite.
 */
describe('orçamento do worker (caso 03)', () => {
  it('0 e negativo são prazo vencido, não infinito', () => {
    expect(orcamentoWorkerMs('0')).toBe(0);
    expect(restanteWorkerMs(orcamentoWorkerMs('0'), 1_000, 1_000)).toBe(0);
    expect(restanteWorkerMs(orcamentoWorkerMs('0'), 1_000, 1_500)).toBe(-500);
    expect(restanteWorkerMs(orcamentoWorkerMs('-5'), 1_000, 1_000)).toBe(-5);
  });

  it('ausente ou vazio é sem limite (manual); inválido falha fechado como vencido', () => {
    expect(orcamentoWorkerMs(undefined)).toBeNull();
    expect(orcamentoWorkerMs('')).toBeNull();
    expect(restanteWorkerMs(orcamentoWorkerMs(undefined), 1_000, 999_000)).toBe(
      Number.POSITIVE_INFINITY,
    );
    expect(orcamentoWorkerMs('abc')).toBe(0);
    expect(restanteWorkerMs(orcamentoWorkerMs('abc'), 1_000, 1_000)).toBe(0);
  });

  it('orçamento positivo desconta o tempo decorrido', () => {
    expect(restanteWorkerMs(orcamentoWorkerMs('60000'), 1_000, 11_000)).toBe(50_000);
  });
});
