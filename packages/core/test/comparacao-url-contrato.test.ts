import { describe, expect, it } from 'vitest';
import {
  compararAuditorias,
  ComparacaoSchema,
  MAPA_COMPATIBILIDADE_PADRAO,
  MapaCompatibilidadeSchema,
  MOTIVOS,
  normalizarUrlHttp,
  origemHttp,
  parseComparacao,
  REGRAS_DOCUMENTAIS,
  serializarComparacao,
  VERSAO_ESQUEMA_COMPARACAO,
  VERSAO_MAPA_COMPATIBILIDADE,
  VERSAO_POLITICA_COMPARACAO,
  type Comparacao,
} from '@validador/core';
import { EXECUCOES, lerTexto } from './comparacao-helpers.js';

/* Vetores de normalização de URL (parser WHATWG com política versionada). */
describe('normalização de URL solicitada', () => {
  it.each([
    ['https://EXEMPLO.test', 'https://exemplo.test/'],
    ['https://exemplo.test:443/a', 'https://exemplo.test/a'],
    ['http://exemplo.test:80/', 'http://exemplo.test/'],
    ['https://exemplo.test:8443/a', 'https://exemplo.test:8443/a'],
    ['https://exemplo.test/a/%2F/b', 'https://exemplo.test/a/%2F/b'],
    ['https://exemplo.test/Caminho', 'https://exemplo.test/Caminho'],
    ['https://exemplo.test/a?b=2&a=1&a=0', 'https://exemplo.test/a?b=2&a=1&a=0'],
    ['https://exemplo.test/a?Q=x', 'https://exemplo.test/a?Q=x'],
    ['https://exemplo.test/rota#/secao', 'https://exemplo.test/rota#/secao'],
    ['https://café.example/', 'https://xn--caf-dma.example/'],
  ])('%s → %s', (entrada, esperada) => {
    expect(normalizarUrlHttp(entrada)).toBe(esperada);
  });

  it('barra final é diferença real: /a e /a/ não são a mesma URL', () => {
    expect(normalizarUrlHttp('https://exemplo.test/a')).not.toBe(
      normalizarUrlHttp('https://exemplo.test/a/'),
    );
  });

  it('esquema diferente é diferença real: http e https não se igualam', () => {
    expect(normalizarUrlHttp('http://exemplo.test/')).not.toBe(
      normalizarUrlHttp('https://exemplo.test/'),
    );
  });

  it.each([
    'ftp://exemplo.test/arquivo',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://usuario:senha@exemplo.test/',
    'https://usuario@exemplo.test/',
    'não é uma URL',
  ])('recusa %s', (entrada) => {
    expect(normalizarUrlHttp(entrada)).toBeNull();
  });

  it('origem normalizada ignora caminho, query e fragmento', () => {
    expect(origemHttp('https://Exemplo.test:443/a?b#c')).toBe('https://exemplo.test');
    expect(origemHttp('ftp://exemplo.test/')).toBeNull();
  });
});

describe('mapa de compatibilidade e registro documental são versionados', () => {
  it('o mapa padrão é válido, vazio e com versão própria', () => {
    expect(MapaCompatibilidadeSchema.parse(MAPA_COMPATIBILIDADE_PADRAO)).toEqual(
      MAPA_COMPATIBILIDADE_PADRAO,
    );
    expect(MAPA_COMPATIBILIDADE_PADRAO.equivalencias).toEqual([]);
    expect(MAPA_COMPATIBILIDADE_PADRAO.versao).toBe(VERSAO_MAPA_COMPATIBILIDADE);
  });

  it('equivalência repetida no mapa é rejeitada', () => {
    const e = {
      checkId: 'content-page-language',
      versaoBase: '1.2.0',
      versaoAtual: '1.1.0',
      justificativa: 'x',
    };
    expect(() =>
      MapaCompatibilidadeSchema.parse({ versao: '1.0.0', equivalencias: [e, { ...e }] }),
    ).toThrow();
  });

  it('mapa com versão de regra não-semver é rejeitado', () => {
    expect(() =>
      MapaCompatibilidadeSchema.parse({
        versao: '1.0.0',
        equivalencias: [
          {
            checkId: 'content-page-language',
            versaoBase: 'v1',
            versaoAtual: '1.0.0',
            justificativa: 'x',
          },
        ],
      }),
    ).toThrow();
  });

  it('o registro documental atual cita só a regra de idioma com versão revisada', () => {
    expect(REGRAS_DOCUMENTAIS.map((r) => r.checkId)).toEqual(['content-page-language']);
    expect(REGRAS_DOCUMENTAIS[0]?.versoesComProvaDeAusencia).toEqual(['1.2.0']);
  });
});

describe('contrato do comparison.json', () => {
  const ok = (r: ReturnType<typeof compararAuditorias>): Comparacao => {
    if (!r.ok) throw new Error(JSON.stringify(r.diagnosticos));
    return r.comparacao;
  };
  const real = () =>
    ok(
      compararAuditorias({
        base: lerTexto(EXECUCOES.defeitoA),
        atual: lerTexto(EXECUCOES.corrigidoB),
      }),
    );

  it('versões independentes de esquema, política e mapa', () => {
    const c = real();
    expect(c).toMatchObject({
      schemaVersion: VERSAO_ESQUEMA_COMPARACAO,
      policyVersion: VERSAO_POLITICA_COMPARACAO,
      compatibilityMapVersion: VERSAO_MAPA_COMPATIBILIDADE,
    });
  });

  it('a saída real é válida pelo contrato e reserializa igual', () => {
    const c = real();
    expect(() => parseComparacao(c)).not.toThrow();
    const mapa = new Map(
      c.itens.map((i) => [i.pageUrl, { url: i.pageUrl, variante: null }] as const),
    );
    expect(
      serializarComparacao(
        parseComparacao(JSON.parse(serializarComparacao(c, mapa))),
        new Map(c.itens.map((i) => [i.pageUrl, { url: i.pageUrl, variante: null }] as const)),
      ),
    ).toBe(serializarComparacao(c, mapa));
  });

  it('rejeita transição resolvida sem ocorrência na base', () => {
    const c = structuredClone(real());
    const resolvido = c.itens.find((i) => i.status === 'resolved');
    if (!resolvido || !resolvido.baseRef) throw new Error('fixture sem resolvido');
    resolvido.baseRef.occurrenceIds = [];
    expect(ComparacaoSchema.safeParse(c).success).toBe(false);
  });

  it('rejeita resolvido com ocorrência no lado atual aprovado', () => {
    const c = structuredClone(real());
    const resolvido = c.itens.find((i) => i.status === 'resolved');
    if (!resolvido || !resolvido.atualRef) throw new Error('fixture sem resolvido');
    resolvido.atualRef.occurrenceIds = ['x'];
    expect(ComparacaoSchema.safeParse(c).success).toBe(false);
  });

  it('rejeita motivo principal de outra categoria (transição com motivo de incompatibilidade)', () => {
    const c = structuredClone(real());
    const resolvido = c.itens.find((i) => i.status === 'resolved');
    if (!resolvido) throw new Error('fixture sem resolvido');
    resolvido.motivos = ['environment-mismatch'];
    expect(ComparacaoSchema.safeParse(c).success).toBe(false);
  });

  describe('cada transição exige o seu motivo principal, não só a categoria', () => {
    // Pares reais em ordem cronológica: A→B resolve, B→C introduz, C→D persiste.
    const PRINCIPAL = {
      resolved: 'documentary-absence-proved',
      new: 'documentary-absence-in-base',
      persistent: 'documentary-failure-paired',
    } as const;
    const pares = {
      resolved: ok(
        compararAuditorias({
          base: lerTexto(EXECUCOES.defeitoA),
          atual: lerTexto(EXECUCOES.corrigidoB),
        }),
      ),
      new: ok(
        compararAuditorias({
          base: lerTexto(EXECUCOES.corrigidoB),
          atual: lerTexto(EXECUCOES.defeitoC),
        }),
      ),
      persistent: ok(
        compararAuditorias({
          base: lerTexto(EXECUCOES.defeitoC),
          atual: lerTexto(EXECUCOES.defeitoD),
        }),
      ),
    } as const;

    for (const status of ['resolved', 'new', 'persistent'] as const) {
      it(`${status}: o par real é válido e o motivo principal é ${PRINCIPAL[status]}`, () => {
        const c = pares[status];
        const item = c.itens.find((i) => i.status === status);
        expect(item?.motivos[0]).toBe(PRINCIPAL[status]);
        expect(ComparacaoSchema.safeParse(c).success).toBe(true);
      });

      it(`${status}: qualquer outro motivo de transição é rejeitado no motivo principal`, () => {
        const original = pares[status];
        const idx = original.itens.findIndex((i) => i.status === status);
        const outros = (Object.values(PRINCIPAL) as string[]).filter(
          (m) => m !== PRINCIPAL[status],
        );
        expect(outros.length).toBe(2);
        for (const outro of outros) {
          const c = structuredClone(original);
          c.itens[idx]!.motivos = [outro as (typeof c.itens)[number]['motivos'][number]];
          const r = ComparacaoSchema.safeParse(c);
          expect(r.success).toBe(false);
          expect(r.error?.issues.map((i) => i.path.join('.'))).toContain(`itens.${idx}.motivos.0`);
        }
      });
    }
  });

  it('rejeita resumo que diverge dos itens', () => {
    const c = structuredClone(real());
    c.resumo.resolvidos += 1;
    const r = ComparacaoSchema.safeParse(c);
    expect(r.success).toBe(false);
  });

  it('rejeita item sem nenhuma referência', () => {
    const c = structuredClone(real());
    const item = c.itens.find((i) => i.status === 'not-comparable');
    if (!item) throw new Error('fixture sem not-comparable');
    item.baseRef = null;
    item.atualRef = null;
    expect(ComparacaoSchema.safeParse(c).success).toBe(false);
  });

  it('rejeita itens fora da ordem canônica', () => {
    const c = structuredClone(real());
    c.itens.reverse();
    expect(ComparacaoSchema.safeParse(c).success).toBe(false);
  });

  it('rejeita referência a outra execução', () => {
    const c = structuredClone(real());
    const resolvido = c.itens.find((i) => i.status === 'resolved');
    if (!resolvido || !resolvido.baseRef) throw new Error('fixture sem resolvido');
    resolvido.baseRef.runId = c.execucoes.atual.runId;
    expect(ComparacaoSchema.safeParse(c).success).toBe(false);
  });

  it('rejeita base e atual com o mesmo runId', () => {
    const c = structuredClone(real());
    c.execucoes.atual.runId = c.execucoes.base.runId;
    expect(ComparacaoSchema.safeParse(c).success).toBe(false);
  });

  it('rejeita ambiente comparável que contradiz as diferenças', () => {
    const c = structuredClone(real());
    c.ambiente = {
      comparavel: true,
      diferencas: [{ campo: 'node', base: 'v22', atual: 'v24' }],
    };
    expect(ComparacaoSchema.safeParse(c).success).toBe(false);
  });

  it('rejeita transições acima das unidades verificadas nos dois lados', () => {
    const c = structuredClone(real());
    c.escopo.unidadesVerificadasNosDoisLados = 0;
    expect(ComparacaoSchema.safeParse(c).success).toBe(false);
  });

  it('rejeita motivos fora do catálogo codificado', () => {
    const c = structuredClone(real());
    const item = c.itens[0];
    if (!item) throw new Error('fixture vazia');
    (item as { motivos: string[] }).motivos = ['motivo-inventado'];
    expect(ComparacaoSchema.safeParse(c).success).toBe(false);
  });
});

describe('catálogo de motivos (texto em pt-BR, código estável)', () => {
  it('cada código tem categoria e mensagem não vazia; códigos são kebab-case', () => {
    const categorias = new Set(['transicao', 'incompativel', 'nao-verificado']);
    for (const [codigo, { categoria, mensagem }] of Object.entries(MOTIVOS)) {
      expect(codigo).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(categorias.has(categoria)).toBe(true);
      expect(mensagem.length).toBeGreaterThan(20);
    }
  });

  it('há ao menos um motivo em cada categoria', () => {
    const cats = new Set(Object.values(MOTIVOS).map((m) => m.categoria));
    expect(cats).toEqual(new Set(['transicao', 'incompativel', 'nao-verificado']));
  });
});
