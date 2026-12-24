import { describe, expect, it } from 'vitest';
import {
  compararAuditorias,
  parseComparacao,
  type AuditRun,
  type Comparacao,
  type MapaIdentidades,
} from '@validador/core';
import { lerRun, lerTexto, EXECUCOES } from '../../../packages/core/test/comparacao-helpers.ts';
import {
  contarPorStatus,
  ErroVisaoComparacao,
  filtrarItens,
  montarVisaoComparacao,
} from '../lib/comparacao/visao.ts';

/** Compara dois arquivos de execução reais (pares controlados) pela função pura do core. */
function comparar(
  base: string,
  atual: string,
): {
  comparacao: Comparacao;
  runs: Record<'base' | 'atual', AuditRun>;
  identidades: MapaIdentidades;
} {
  const resultado = compararAuditorias({ base: lerTexto(base), atual: lerTexto(atual) });
  if (!resultado.ok)
    throw new Error(`par controlado recusado: ${JSON.stringify(resultado.diagnosticos)}`);
  return {
    comparacao: parseComparacao(JSON.parse(JSON.stringify(resultado.comparacao))),
    runs: { base: lerRun(base), atual: lerRun(atual) },
    identidades: resultado.identidades,
  };
}

const AB = () => comparar(EXECUCOES.defeitoA, EXECUCOES.corrigidoB);
const CD = () => comparar(EXECUCOES.defeitoC, EXECUCOES.defeitoD);
const AF = () => comparar(EXECUCOES.defeitoA, EXECUCOES.amostraReduzidaF);
const BE = () => comparar(EXECUCOES.corrigidoB, EXECUCOES.corrigidoE);

describe('visão do comparativo: transições com pares controlados', () => {
  it('A→B: dois resolvidos (um por viewport), ausência documental com prova na atual', () => {
    const { comparacao, runs, identidades } = AB();
    const visao = montarVisaoComparacao(comparacao, runs, identidades);

    expect(visao.resumo).toMatchObject({ itens: 4, resolvidos: 2, transicoesConfirmadas: 2 });
    const resolvidos = filtrarItens(visao.itens, { status: 'resolved' });
    expect(resolvidos).toHaveLength(2);
    for (const item of resolvidos) {
      expect(item.checkId).toBe('content-page-language');
      expect(item.motivos[0]).toMatchObject({
        codigo: 'documentary-absence-proved',
        categoria: 'transicao',
      });
      // Lado base com a falha (ocorrência); lado atual aprovado, sem ocorrências.
      expect(item.base?.ocorrencias.length).toBeGreaterThan(0);
      expect(item.base?.statusUnidade).toBe('failed');
      expect(item.atual?.ocorrencias).toEqual([]);
      expect(item.atual?.statusUnidade).toBe('passed');
      expect(item.presenca).toBe('so-base');
    }
  });

  it('C→D: dois persistentes com ocorrências nos dois lados', () => {
    const { comparacao, runs, identidades } = CD();
    const visao = montarVisaoComparacao(comparacao, runs, identidades);

    expect(visao.resumo).toMatchObject({
      resolvidos: 0,
      persistentes: 2,
      transicoesConfirmadas: 2,
    });
    for (const item of filtrarItens(visao.itens, { status: 'persistent' })) {
      expect(item.presenca).toBe('ambos');
      expect(item.base?.ocorrencias.length).toBeGreaterThan(0);
      expect(item.atual?.ocorrencias.length).toBeGreaterThan(0);
      expect(item.motivos[0]?.codigo).toBe('documentary-failure-paired');
    }
  });

  it('A→B: nenhum item resolvido sem prova de ausência; não comparáveis preservam o motivo', () => {
    const { comparacao, runs, identidades } = AB();
    const visao = montarVisaoComparacao(comparacao, runs, identidades);
    const naoComparaveis = filtrarItens(visao.itens, { status: 'not-comparable' });

    expect(naoComparaveis).toHaveLength(2);
    for (const item of naoComparaveis) {
      expect(item.checkId).toBe('content-image-alternative');
      expect(item.motivos.map((m) => m.codigo)).toContain('element-identity-unproven');
      expect(item.motivos.every((m) => m.categoria === 'incompativel')).toBe(true);
    }
  });
});

describe('visão do comparativo: abstenções com pares controlados', () => {
  it('A→F: página ausente na amostra atual gera não verificado, sem transição', () => {
    const { comparacao, runs, identidades } = AF();
    const visao = montarVisaoComparacao(comparacao, runs, identidades);

    expect(visao.resumo).toMatchObject({
      resolvidos: 0,
      novos: 0,
      persistentes: 0,
      transicoesConfirmadas: 0,
      naoVerificados: 4,
    });
    for (const item of visao.itens) {
      expect(item.status).toBe('not-verified');
      expect(item.rotuloStatus).toBe('Não verificado');
      expect(item.motivos.map((m) => m.codigo)).toContain('page-not-sampled');
    }
    expect(visao.lacunas.some((l) => l.lado === 'atual' && l.motivo === 'page-not-sampled')).toBe(
      true,
    );
  });

  it('B→E: totalmente inconclusivo nas lacunas, sem resolvido', () => {
    const { comparacao, runs, identidades } = BE();
    const visao = montarVisaoComparacao(comparacao, runs, identidades);

    expect(visao.resumo.transicoesConfirmadas).toBe(0);
    expect(visao.escopo.unidadesVerificadasNosDoisLados).toBe(8);
    expect(contarPorStatus(visao.itens)).toMatchObject({ resolved: 0, new: 0, persistent: 0 });
  });
});

describe('visão do comparativo: validação contra as execuções entregues', () => {
  it('recusa execuções trocadas (base e atual invertidas)', () => {
    const { comparacao, runs, identidades } = AB();
    expect(() =>
      montarVisaoComparacao(comparacao, { base: runs.atual, atual: runs.base }, identidades),
    ).toThrow(ErroVisaoComparacao);
  });

  it('recusa execução de outro par (runId diferente)', () => {
    const { comparacao, runs, identidades } = AB();
    const outra = CD().runs.base;
    expect(() =>
      montarVisaoComparacao(comparacao, { base: outra, atual: runs.atual }, identidades),
    ).toThrow(/runId .* diverge/);
  });

  it('recusa referência a ocorrência inexistente na execução', () => {
    const { comparacao, runs, identidades } = CD();
    const adulterado = structuredClone(comparacao);
    const item = adulterado.itens.find((i) => i.status === 'persistent');
    if (!item || !('baseRef' in item) || !item.baseRef) throw new Error('fixture sem persistente');
    item.baseRef = { ...item.baseRef, occurrenceIds: ['ocorrencia-que-nao-existe'] };
    expect(() => montarVisaoComparacao(adulterado, runs, identidades)).toThrow(
      /ocorrência ocorrencia-que-nao-existe/,
    );
  });

  it('recusa referência de unidade que não corresponde à página ou regra do item', () => {
    const { comparacao, runs, identidades } = CD();
    const adulterado = structuredClone(comparacao);
    const item = adulterado.itens.find((i) => i.status === 'persistent');
    if (!item || !('atualRef' in item) || !item.atualRef)
      throw new Error('fixture sem persistente');
    item.pageUrl = 'http://127.0.0.1:4187/outra-pagina.html';
    expect(() => montarVisaoComparacao(adulterado, runs, identidades)).toThrow(
      /não corresponde ao item/,
    );
  });

  it('recusa resumo que não confere com os itens', () => {
    const { comparacao, runs, identidades } = AB();
    const adulterado = { ...comparacao, resumo: { ...comparacao.resumo, resolvidos: 9 } };
    expect(() => montarVisaoComparacao(adulterado, runs, identidades)).toThrow(
      /resumo\.resolvidos diverge/,
    );
  });

  it('não expõe captura com caminho inseguro (fora de capturas/ ou com ..)', () => {
    const { comparacao, runs, identidades } = CD();
    const base = structuredClone(runs.base);
    for (const unidade of base.results) {
      for (const o of unidade.occurrences) {
        o.evidence.screenshot = { path: '../segredo.png', highlight: null };
      }
    }
    const visao = montarVisaoComparacao(comparacao, { base, atual: runs.atual }, identidades);
    const comCaptura = visao.itens.flatMap((i) => i.base?.ocorrencias ?? []);
    expect(comCaptura.length).toBeGreaterThan(0);
    expect(comCaptura.every((o) => o.evidencia.captura === null)).toBe(true);
  });
});

describe('visão do comparativo: filtros e opções', () => {
  it('filtra por status, página, regra e presença de ocorrência em A→B', () => {
    const { comparacao, runs, identidades } = AB();
    const visao = montarVisaoComparacao(comparacao, runs, identidades);
    const pagina = 'http://127.0.0.1:4187/idioma/sem-lang.html';

    expect(filtrarItens(visao.itens, { pagina })).toHaveLength(2);
    expect(filtrarItens(visao.itens, { regra: 'content-image-alternative' })).toHaveLength(2);
    expect(filtrarItens(visao.itens, { status: 'resolved', presenca: 'so-base' })).toHaveLength(2);
    expect(filtrarItens(visao.itens, { status: 'resolved', presenca: 'ambos' })).toHaveLength(0);
    expect(filtrarItens(visao.itens, { status: 'persistent' })).toHaveLength(0);
  });

  it('opções são determinísticas e o período fica indisponível com motivo', () => {
    const { comparacao, runs, identidades } = AB();
    const visao = montarVisaoComparacao(comparacao, runs, identidades);

    expect(visao.opcoes.regras.map((r) => r.checkId)).toEqual([
      'content-image-alternative',
      'content-page-language',
    ]);
    expect(visao.opcoes.paginas).toHaveLength(2);
    expect(visao.opcoes.status).toEqual(['not-comparable', 'resolved']);
    expect(visao.periodo.filtroDisponivel).toBe(false);
    expect(visao.periodo.motivo).toContain('série');
  });

  it('mantém versões e proveniência da comparação', () => {
    const { comparacao, runs, identidades } = AB();
    const visao = montarVisaoComparacao(comparacao, runs, identidades);
    expect(visao.versoes).toEqual({
      esquema: comparacao.schemaVersion,
      politica: comparacao.policyVersion,
      mapaCompatibilidade: comparacao.compatibilityMapVersion,
    });
    expect(visao.execucoes.base.migracao).toBeNull();
  });
});
