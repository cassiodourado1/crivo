import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../lib/config.ts';
import { criarRegistradorProgresso } from '../lib/progresso.ts';
import { auditDir, lerProgresso } from '../lib/servico.ts';
import { etapasDoAndamento } from '../lib/ui/paginas/detalhe.ts';

/**
 * Progresso por fase (caso 03): heartbeat sem avançar contadores, fase de
 * finalização explícita e polling com prazo que não morre em silêncio.
 */

const dir = mkdtempSync(join(tmpdir(), 'caso03-progresso-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('heartbeat e fase do worker', () => {
  it('heartbeat avança atualizado sem avançar contadores; fase é publicada', async () => {
    const cfg = { ...loadConfig({ VALIDADOR_DADOS: dir }) };
    const pasta = auditDir(cfg, 'x');
    mkdirSync(pasta, { recursive: true });
    const progresso = criarRegistradorProgresso(pasta, { heartbeatMs: 40 });
    try {
      progresso.evento({ kind: 'navigation', label: 'loaded' });
      progresso.evento({ kind: 'check', label: 'regra' });
      await progresso.final();
      const primeiro = await lerProgresso(cfg, 'x');
      expect(primeiro).toMatchObject({ navegacoes: 1, verificacoes: 1, fase: 'acessibilidade' });

      await progresso.fase('finalizacao', 'finalizando');
      const bruto1 = JSON.parse(readFileSync(join(pasta, 'progresso.json'), 'utf8')) as {
        atualizado: string;
        navegacoes: number;
        verificacoes: number;
        fase: string;
      };
      expect(bruto1.fase).toBe('finalizacao');
      await new Promise((r) => setTimeout(r, 150));
      const bruto2 = JSON.parse(
        readFileSync(join(pasta, 'progresso.json'), 'utf8'),
      ) as typeof bruto1;
      expect(Date.parse(bruto2.atualizado)).toBeGreaterThan(Date.parse(bruto1.atualizado));
      expect(bruto2.navegacoes).toBe(bruto1.navegacoes);
      expect(bruto2.verificacoes).toBe(bruto1.verificacoes);
    } finally {
      progresso.parar();
    }
  });

  it('fase de finalização mostra a etapa 4 como atual, nunca feita', () => {
    for (const fase of ['finalizacao', 'desempenho', 'diagnostico', 'relatorio']) {
      const r = etapasDoAndamento('executando', { navegacoes: 4, verificacoes: 84, fase });
      expect(r.atual).toBe(4);
      expect(r.estados).toEqual(['feito', 'feito', 'feito', 'atual']);
    }
    const acessibilidade = etapasDoAndamento('executando', {
      navegacoes: 4,
      verificacoes: 84,
      fase: 'acessibilidade',
    });
    expect(acessibilidade.atual).toBe(3);
  });
});

describe('polling da tela de andamento', () => {
  it('fetch pendurado estoura o prazo, reagenda e avisa perda de acompanhamento', async () => {
    vi.useFakeTimers();
    try {
      const fonte = readFileSync(
        new URL('../lib/ui/paginas/progresso.js', import.meta.url),
        'utf8',
      );
      const aviso = { textContent: '', hidden: true };
      const barra = {
        getAttribute: (nome: string) =>
          nome === 'data-progresso-url' ? '/auditorias/x/progresso.json' : 'executando',
      };
      const documento = {
        readyState: 'complete',
        querySelector: (seletor: string) => {
          if (seletor === '[data-progresso-url]') return barra;
          if (seletor === '[data-acompanhamento]') return aviso;
          return null;
        },
        querySelectorAll: () => [],
        addEventListener: () => undefined,
      };
      let chamadas = 0;
      const fetchPendente = (_url: string, opcoes: { signal?: AbortSignal }) => {
        chamadas += 1;
        return new Promise((_resolve, reject) => {
          opcoes.signal?.addEventListener('abort', () => reject(new Error('abortado')));
        });
      };
      const sandbox = {
        document: documento,
        matchMedia: () => ({ matches: true }),
        sessionStorage: { getItem: () => null, setItem: () => undefined },
        location: { pathname: '/auditorias/x', reload: () => undefined },
        performance: { now: () => 0 },
        Date,
        setTimeout,
        clearTimeout,
        setInterval,
        AbortController,
        fetch: fetchPendente,
      };
      new Function('globalThis', fonte)(sandbox);
      // Intervalo inicial, depois ciclos de prazo da sondagem + reagendamento.
      for (let ciclo = 0; ciclo < 4; ciclo += 1) {
        await vi.advanceTimersByTimeAsync(5_000);
        await vi.advanceTimersByTimeAsync(4_000);
      }
      expect(chamadas).toBeGreaterThanOrEqual(3);
      expect(aviso.hidden).toBe(false);
      expect(aviso.textContent).toContain('não é o resultado final');
    } finally {
      vi.useRealTimers();
    }
  });
});
