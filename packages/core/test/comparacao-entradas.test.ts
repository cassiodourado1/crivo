import { describe, expect, it } from 'vitest';
import {
  compararAuditorias,
  ErroOrcamentoComparacao,
  type CodigoDiagnostico,
  type Diagnostico,
  type ResultadoComparacao,
} from '@validador/core';
import type { AuditRun } from '@validador/core';
import { EXECUCOES, lerRun, lerTexto, trocar, zerarExecucao } from './comparacao-helpers.js';

const { defeitoA, corrigidoB, defeitoC, defeitoD } = EXECUCOES;

function diagnosticosDe(resultado: ResultadoComparacao): Diagnostico[] {
  if (resultado.ok) throw new Error('esperava diagnóstico e recebeu comparação');
  return [...resultado.diagnosticos];
}

const codigos = (resultado: ResultadoComparacao): CodigoDiagnostico[] =>
  diagnosticosDe(resultado).map((d) => d.codigo);

describe('entradas: validação e diagnósticos', () => {
  it('aceita duas execuções 0.4.0 válidas da mesma origem, em ordem cronológica', () => {
    const r = compararAuditorias({ base: lerTexto(defeitoA), atual: lerTexto(corrigidoB) });
    expect(r.ok).toBe(true);
  });

  it('recusa JSON inválido, com o lado indicado', () => {
    const r = compararAuditorias({ base: '{ não é json', atual: lerTexto(corrigidoB) });
    expect(diagnosticosDe(r)).toEqual([
      expect.objectContaining({ codigo: 'json-invalido', lado: 'base' }),
    ]);
  });

  it('recusa conteúdo que não é objeto', () => {
    const r = compararAuditorias({ base: lerTexto(defeitoA), atual: '[1, 2, 3]' });
    expect(diagnosticosDe(r)).toEqual([
      expect.objectContaining({ codigo: 'arquivo-invalido', lado: 'atual' }),
    ]);
  });

  it('recusa esquema fora do recorte (9.0.0) sem tentar validar o restante', () => {
    const r = compararAuditorias({
      base: lerTexto(defeitoA),
      atual: trocar(lerTexto(corrigidoB), '"schemaVersion": "0.4.0"', '"schemaVersion": "9.0.0"'),
    });
    expect(diagnosticosDe(r)).toEqual([
      expect.objectContaining({ codigo: 'esquema-fora-do-recorte', lado: 'atual' }),
    ]);
  });

  it('esquema com valor não textual vira diagnóstico, sem lançar erro ao formatar a mensagem', () => {
    // String(objeto com toString nulo) lança TypeError: a mensagem não pode depender de String().
    const entradas = [
      '{"schemaVersion":{"toString":null}}',
      '{"schemaVersion":{"toString":null,"valueOf":null}}',
      '{"schemaVersion":[1,2,3]}',
      '{"schemaVersion":null}',
    ];
    for (const atual of entradas) {
      let r: ResultadoComparacao | undefined;
      expect(() => {
        r = compararAuditorias({ base: lerTexto(defeitoA), atual });
      }).not.toThrow();
      expect(codigos(r!)).toEqual(['esquema-fora-do-recorte']);
      expect(diagnosticosDe(r!)[0]?.lado).toBe('atual');
    }
  });

  it('recusa arquivo que não cumpre o contrato 0.4.0, citando o campo', () => {
    const quebrado = lerRun(corrigidoB);
    delete (quebrado as unknown as Record<string, unknown>).summary;
    const r = compararAuditorias({
      base: lerTexto(defeitoA),
      atual: JSON.stringify(quebrado),
    });
    const [d] = diagnosticosDe(r);
    expect(d).toMatchObject({ codigo: 'arquivo-invalido', lado: 'atual' });
    expect(d?.mensagem).toContain('summary');
  });

  it('recusa URL solicitada com credenciais, sem comparar', () => {
    const run = lerRun(corrigidoB);
    run.sampledPages[0]!.requestedUrl = run.sampledPages[0]!.requestedUrl.replace(
      'http://',
      'http://usuario:senha@',
    );
    const r = compararAuditorias({ base: lerTexto(defeitoA), atual: JSON.stringify(run) });
    expect(codigos(r)).toEqual(['arquivo-invalido']);
  });

  it('recusa página fora da origem declarada do alvo', () => {
    const run = lerRun(corrigidoB);
    run.target.origin = 'http://127.0.0.1:4999';
    const r = compararAuditorias({ base: lerTexto(defeitoA), atual: JSON.stringify(run) });
    expect(diagnosticosDe(r)).toEqual([
      expect.objectContaining({ codigo: 'arquivo-invalido', lado: 'atual' }),
    ]);
  });

  it('recusa origens diferentes entre as duas execuções', () => {
    // Execução inteira em outra porta (alvo e páginas), tão consistente quanto a original.
    const outra = lerTexto(corrigidoB).replaceAll('127.0.0.1:4187', '127.0.0.1:4188');
    const r = compararAuditorias({ base: lerTexto(defeitoA), atual: outra });
    expect(codigos(r)).toEqual(['origem-diferente']);
  });

  it('um trecho de origem trocado só numa parte do arquivo é inválido, não origem diferente', () => {
    const parcial = trocar(lerTexto(corrigidoB), '127.0.0.1:4187', '127.0.0.1:4188');
    const r = compararAuditorias({ base: lerTexto(defeitoA), atual: parcial });
    expect(codigos(r)).toEqual(['arquivo-invalido']);
  });

  it('recusa o mesmo runId nas duas entradas e também aponta data empatada', () => {
    const texto = lerTexto(defeitoA);
    const r = compararAuditorias({ base: texto, atual: texto });
    expect(codigos(r)).toEqual(['run-id-repetido', 'data-empatada']);
  });

  it('recusa instantes de criação iguais com runIds distintos', () => {
    const base = lerRun(defeitoA);
    const atual = lerRun(corrigidoB);
    atual.createdAt = base.createdAt;
    const r = compararAuditorias({ base: JSON.stringify(base), atual: JSON.stringify(atual) });
    expect(codigos(r)).toEqual(['data-empatada']);
  });

  it('compara instantes com offset: o mesmo instante escrito em outro fuso conta como empate', () => {
    const base = lerRun(defeitoA);
    const atual = lerRun(corrigidoB);
    // O mesmo instante de base, escrito com offset -03:00 (horário de Brasília).
    const instante = Date.parse(base.createdAt);
    const paredeLocal = new Date(instante - 3 * 60 * 60 * 1000).toISOString().slice(0, -1);
    atual.createdAt = `${paredeLocal}-03:00`;
    expect(Date.parse(atual.createdAt)).toBe(instante);
    const r = compararAuditorias({ base: JSON.stringify(base), atual: JSON.stringify(atual) });
    expect(codigos(r)).toEqual(['data-empatada']);
  });

  it('recusa ordem invertida: a declarada como atual é anterior à base', () => {
    const r = compararAuditorias({ base: lerTexto(corrigidoB), atual: lerTexto(defeitoA) });
    expect(codigos(r)).toEqual(['ordem-invertida']);
  });
});

describe('orçamentos: erro explícito, nunca resumo parcial', () => {
  const par = { base: lerTexto(defeitoA), atual: lerTexto(corrigidoB) };

  it('limita bytes antes do parse', () => {
    expect(() => compararAuditorias(par, { limites: { maxBytesPorArquivo: 1000 } })).toThrow(
      ErroOrcamentoComparacao,
    );
    try {
      compararAuditorias(par, { limites: { maxBytesPorArquivo: 1000 } });
    } catch (e) {
      expect(e).toBeInstanceOf(ErroOrcamentoComparacao);
      expect((e as ErroOrcamentoComparacao).limite).toBe('bytes por arquivo');
      expect((e as ErroOrcamentoComparacao).teto).toBe(1000);
      expect((e as ErroOrcamentoComparacao).message).toContain('nenhum resultado parcial');
    }
  });

  it('limita páginas por arquivo', () => {
    expect(() => compararAuditorias(par, { limites: { maxPaginasPorArquivo: 2 } })).toThrow(
      /páginas por arquivo/,
    );
  });

  it('limita unidades por arquivo', () => {
    expect(() => compararAuditorias(par, { limites: { maxUnidadesPorArquivo: 5 } })).toThrow(
      /unidades por arquivo/,
    );
  });

  it('limita a cardinalidade da união de unidades comparadas', () => {
    expect(() => compararAuditorias(par, { limites: { maxChavesComparadas: 3 } })).toThrow(
      /unidades comparadas/,
    );
  });

  it('rejeita limites inválidos antes de comparar', () => {
    expect(() => compararAuditorias(par, { limites: { maxBytesPorArquivo: 0 } })).toThrow();
  });

  it('com limites suficientes, a mesma entrada passa', () => {
    const r = compararAuditorias(par, {
      limites: { maxBytesPorArquivo: 10_000_000, maxUnidadesPorArquivo: 1000 },
    });
    expect(r.ok).toBe(true);
  });
});

describe('execução sem unidades verificadas', () => {
  it('a base sem unidades executadas gera lacuna explícita e zero transições', () => {
    const base = zerarExecucao(lerRun(defeitoA));
    const r = compararAuditorias({
      base: JSON.stringify(base),
      atual: lerTexto(corrigidoB),
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const c = r.comparacao;
    expect(c.lacunas).toContainEqual({ lado: 'base', motivo: 'zero-executed-units', unidades: 0 });
    expect(c.execucoes.base.unidadesExecutadas).toBe(0);
    expect(c.resumo.transicoesConfirmadas).toBe(0);
    expect(c.resumo.resolvidos).toBe(0);
    expect(c.escopo.unidadesVerificadasNosDoisLados).toBe(0);
    // A falha da base não confirma nada: a unidade não foi verificada do outro lado.
    expect(c.itens.every((i) => i.status !== 'resolved')).toBe(true);
  });

  it('a atual sem unidades executadas não confirma correção', () => {
    const atual = zerarExecucao(lerRun(corrigidoB));
    const r = compararAuditorias({ base: lerTexto(defeitoA), atual: JSON.stringify(atual) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.comparacao.lacunas).toContainEqual({
      lado: 'atual',
      motivo: 'zero-executed-units',
      unidades: 0,
    });
    expect(r.comparacao.resumo.resolvidos).toBe(0);
    expect(r.comparacao.resumo.transicoesConfirmadas).toBe(0);
  });
});

describe('ordem de entrada e iteração não alteram o resultado', () => {
  it('reordenar planos, resultados e checks produz os mesmos bytes', () => {
    const base = lerRun(defeitoC);
    const atual = lerRun(defeitoD);
    const embaralhada = (run: typeof base) => {
      const c = structuredClone(run);
      c.executionPlan.units.reverse();
      c.results.reverse();
      c.checks.reverse();
      return JSON.stringify(c);
    };
    const r1 = compararAuditorias({ base: JSON.stringify(base), atual: JSON.stringify(atual) });
    const r2 = compararAuditorias({ base: embaralhada(base), atual: embaralhada(atual) });
    expect(r1.ok && r2.ok).toBe(true);
    if (!r1.ok || !r2.ok) return;
    expect(JSON.stringify(r2.comparacao)).toBe(JSON.stringify(r1.comparacao));
  });

  it('a mesma entrada, repetida, produz a mesma saída', () => {
    const par = { base: lerTexto(defeitoA), atual: lerTexto(corrigidoB) };
    const a = compararAuditorias(par);
    const b = compararAuditorias(par);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('a comparação não usa rede nem relógio', () => {
  it('roda com fetch e Date.now bloqueados', async () => {
    const { vi } = await import('vitest');
    const fetchEspiao = vi.fn(() => {
      throw new Error('rede usada pelo comparador');
    });
    vi.stubGlobal('fetch', fetchEspiao);
    const agora = vi.spyOn(Date, 'now').mockImplementation(() => {
      throw new Error('relógio usado pelo comparador');
    });
    try {
      const r = compararAuditorias({ base: lerTexto(defeitoA), atual: lerTexto(corrigidoB) });
      expect(r.ok).toBe(true);
      expect(fetchEspiao).not.toHaveBeenCalled();
    } finally {
      agora.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

describe('diagnósticos têm texto para pessoas em pt-BR', () => {
  it('cada código aparece com mensagem não vazia', () => {
    const r = compararAuditorias({ base: lerTexto(corrigidoB), atual: lerTexto(defeitoA) });
    for (const d of diagnosticosDe(r)) expect(d.mensagem.length).toBeGreaterThan(10);
  });
});

describe('registros duplicados são recusados: a decisão não depende da ordem do JSON', () => {
  type Mutacao = (run: AuditRun, invertida: boolean) => void;
  const P1 = 'p1';
  const pagina1 = (run: AuditRun) => {
    const p = run.sampledPages.find((x) => x.pageId === P1);
    if (!p) throw new Error('página p1 ausente no fixture');
    return p;
  };

  const casos: readonly (readonly [string, Mutacao])[] = [
    [
      'dois carregamentos para o mesmo viewport (ready e não pronto)',
      (run, invertida) => {
        const p = pagina1(run);
        const original = p.loads.find((l) => l.viewportId === 'desktop');
        if (!original?.readiness) throw new Error('carregamento sem prontidão');
        const naoPronta = structuredClone(original);
        naoPronta.readiness = { ...original.readiness, status: 'not-ready' };
        p.loads = invertida ? [naoPronta, ...p.loads] : [...p.loads, naoPronta];
      },
    ],
    [
      'dois registros de estado para o mesmo viewport e estado',
      (run, invertida) => {
        const p = pagina1(run);
        const alcancado = {
          viewportId: 'desktop',
          stateId: 'menu-open',
          status: 'reached',
          trigger: '#menu',
          detail: 'Menu aberto.',
        } as const;
        const nao = { ...alcancado, status: 'not-reached', detail: 'Menu não abriu.' } as const;
        p.states = invertida ? [nao, alcancado] : [alcancado, nao];
      },
    ],
    [
      'duas especificações do mesmo viewport no plano',
      (run) => {
        const v = run.executionPlan.viewports[0];
        if (!v) throw new Error('plano sem viewport');
        run.executionPlan.viewports.push({ ...v, width: v.width + 1 });
      },
    ],
    [
      'duas unidades planejadas com o mesmo id',
      (run) => {
        const u = run.executionPlan.units.find((x) => x.pageId === P1);
        if (!u) throw new Error('unidade ausente');
        run.executionPlan.units.push({ ...u });
      },
    ],
    [
      'dois resultados para a mesma unidade',
      (run) => {
        const r = run.results.find((x) => x.unitId.startsWith('content-page-language::p1'));
        if (!r) throw new Error('resultado ausente');
        run.results.push(structuredClone(r));
      },
    ],
    [
      'duas páginas com o mesmo pageId',
      (run) => {
        run.sampledPages.push(structuredClone(pagina1(run)));
      },
    ],
  ];

  for (const [nome, mutar] of casos) {
    for (const invertida of [false, true]) {
      it(`${nome} (${invertida ? 'ordem invertida' : 'ordem original'}): recusa com diagnóstico do lado base`, () => {
        const base = lerRun(defeitoA);
        mutar(base, invertida);
        const r = compararAuditorias({ base: JSON.stringify(base), atual: lerTexto(corrigidoB) });
        expect(codigos(r)).toEqual(['arquivo-invalido']);
        expect(diagnosticosDe(r)[0]).toMatchObject({ lado: 'base' });
        expect(diagnosticosDe(r)[0]?.mensagem).toContain('duplicado');
      });
    }
  }
});
