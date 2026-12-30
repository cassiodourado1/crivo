import { describe, expect, it } from 'vitest';
import { etapasDoAndamento, tempoDesde } from '../lib/ui/paginas/detalhe.ts';

/** Estados da tela de andamento: a etapa mostrada tem de corresponder ao que o worker registrou. */
describe('etapas da tela de andamento', () => {
  it('na fila, a primeira etapa é a atual e nada foi iniciado', () => {
    const r = etapasDoAndamento('fila', null);
    expect(r.atual).toBe(1);
    expect(r.estados).toEqual(['feito', 'pendente', 'pendente', 'pendente']);
  });

  it('em execução sem registro, a etapa de leitura das páginas é a atual', () => {
    const r = etapasDoAndamento('executando', null);
    expect(r.atual).toBe(2);
    expect(r.estados).toEqual(['feito', 'atual', 'pendente', 'pendente']);
  });

  it('com páginas lidas e nenhuma verificação, ainda está na leitura', () => {
    const r = etapasDoAndamento('executando', { navegacoes: 3, verificacoes: 0 });
    expect(r.atual).toBe(2);
    expect(r.estados).toEqual(['feito', 'atual', 'pendente', 'pendente']);
  });

  it('com verificações registradas, a verificação é a etapa atual', () => {
    const r = etapasDoAndamento('executando', { navegacoes: 4, verificacoes: 137 });
    expect(r.atual).toBe(3);
    expect(r.estados).toEqual(['feito', 'feito', 'atual', 'pendente']);
  });

  it('o relatório nunca aparece como concluído nesta tela', () => {
    for (const p of [null, { navegacoes: 1, verificacoes: 1 }]) {
      for (const status of ['fila', 'executando'] as const) {
        expect(etapasDoAndamento(status, p).estados[3]).toBe('pendente');
      }
    }
  });

  it('na finalização, a etapa 4 é a atual (nunca feita) e as anteriores estão feitas', () => {
    for (const fase of ['finalizacao', 'desempenho', 'diagnostico', 'relatorio']) {
      const r = etapasDoAndamento('executando', { navegacoes: 4, verificacoes: 84, fase });
      expect(r.atual).toBe(4);
      expect(r.estados).toEqual(['feito', 'feito', 'feito', 'atual']);
    }
  });
});

describe('tempo desde o último registro', () => {
  const agora = Date.parse('2026-12-02T23:22:31.000Z');
  it('mostra segundos, depois minutos, sem horário técnico', () => {
    expect(tempoDesde('2026-12-02T23:22:20.000Z', agora)).toBe('há 11 s');
    expect(tempoDesde('2026-12-02T23:19:31.000Z', agora)).toBe('há 3 min');
  });
  it('não quebra com data inválida', () => {
    expect(tempoDesde('isso-nao-e-data', agora)).toBe('há pouco');
  });
});
