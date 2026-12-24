import { describe, expect, it } from 'vitest';
import {
  compararAuditorias,
  serializarComparacao,
  type AuditRun,
  type Comparacao,
  type ItemComparacao,
  type MapaCompatibilidade,
} from '@validador/core';
import {
  duplicarPagina,
  EXECUCOES,
  lerRun,
  lerTexto,
  recalcular,
  removerPagina,
  removerRegra,
} from './comparacao-helpers.js';

const { defeitoA, corrigidoB, defeitoC, defeitoD, corrigidoE, amostraReduzidaF } = EXECUCOES;

interface Par {
  base: AuditRun;
  atual: AuditRun;
}

const paraTexto = (run: AuditRun) => JSON.stringify(run);

/** Serialização do par, com o mesmo mapa de identidades que a CLI usaria. */
function serializarPar(base: AuditRun, atual: AuditRun): string {
  const r = compararAuditorias({ base: paraTexto(base), atual: paraTexto(atual) });
  if (!r.ok) throw new Error('par inválido no teste');
  return serializarComparacao(r.comparacao, r.identidades);
}

function comparar(base: AuditRun, atual: AuditRun, mapa?: MapaCompatibilidade): Comparacao {
  const r = compararAuditorias(
    { base: paraTexto(base), atual: paraTexto(atual) },
    mapa ? { mapa } : {},
  );
  if (!r.ok) throw new Error(`par inválido no teste: ${JSON.stringify(r.diagnosticos)}`);
  return r.comparacao;
}

const par = (nomeBase: string, nomeAtual: string): Par => ({
  base: lerRun(nomeBase),
  atual: lerRun(nomeAtual),
});

/** Itens de uma regra, de uma página (pelo final da URL) e de um viewport. */
function item(c: Comparacao, checkId: string, caminho: string, viewportId: string): ItemComparacao {
  const achado = c.itens.find(
    (i) => i.checkId === checkId && i.pageUrl.endsWith(caminho) && i.viewportId === viewportId,
  );
  if (!achado) throw new Error(`item não encontrado: ${checkId} ${caminho} ${viewportId}`);
  return achado;
}

const PAGINA_SEM_LANG = '/idioma/sem-lang.html';
const REGRA_IDIOMA = 'content-page-language';

/** Página sem lang na execução, pelo caminho da URL. */
function paginaPorCaminho(run: AuditRun, caminho: string) {
  const p = run.sampledPages.find((s) => s.requestedUrl.endsWith(caminho));
  if (!p) throw new Error(`página ausente: ${caminho}`);
  return p;
}

/** Recebe a execução atual e altera apenas o carregamento da página sem lang. */
function ajustarCarregamento(
  run: AuditRun,
  ajuste: (carregamento: AuditRun['sampledPages'][number]['loads'][number]) => void,
  viewportId?: string,
): AuditRun {
  const c = structuredClone(run);
  for (const carregamento of paginaPorCaminho(c, PAGINA_SEM_LANG).loads) {
    if (viewportId === undefined || carregamento.viewportId === viewportId) ajuste(carregamento);
  }
  return c;
}

describe('pares reais: transições confirmadas e lacunas explícitas', () => {
  it('correção comprovada: sem-lang resolve nos dois viewports com prova documental', () => {
    const { base, atual } = par(defeitoA, corrigidoB);
    const c = comparar(base, atual);
    for (const vp of ['desktop', 'mobile']) {
      const i = item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, vp);
      expect(i.status).toBe('resolved');
      expect(i.motivos).toEqual(['documentary-absence-proved']);
      expect(i.baseRef?.runId).toBe(base.runId);
      expect(i.atualRef?.runId).toBe(atual.runId);
      expect(i.baseRef?.occurrenceIds).toEqual([`content-page-language::p1::loaded::${vp}#1`]);
      expect(i.atualRef?.occurrenceIds).toEqual([]);
      expect(i.atualRef?.unitId).toBe(`content-page-language::p1::loaded::${vp}`);
    }
  });

  it('inversão cronológica: a mesma barreira aparece na atual e é nova', () => {
    const { base, atual } = par(corrigidoB, defeitoC);
    const c = comparar(base, atual);
    for (const vp of ['desktop', 'mobile']) {
      const i = item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, vp);
      expect(i.status).toBe('new');
      expect(i.motivos).toEqual(['documentary-absence-in-base']);
      expect(i.baseRef?.occurrenceIds).toEqual([]);
      expect(i.atualRef?.occurrenceIds).toEqual([`content-page-language::p1::loaded::${vp}#1`]);
    }
    expect(c.resumo.novos).toBe(2);
  });

  it('mesmo defeito com IDs locais diferentes (p1 vira p3) é persistente, com referências distintas', () => {
    const { base, atual } = par(defeitoC, defeitoD);
    const c = comparar(base, atual);
    for (const vp of ['desktop', 'mobile']) {
      const i = item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, vp);
      expect(i.status).toBe('persistent');
      expect(i.motivos).toEqual(['documentary-failure-paired']);
      expect(i.baseRef?.unitId).toBe(`content-page-language::p1::loaded::${vp}`);
      expect(i.atualRef?.unitId).toBe(`content-page-language::p3::loaded::${vp}`);
      expect(i.atualRef?.occurrenceIds).toEqual([`content-page-language::p3::loaded::${vp}#1`]);
    }
  });

  it('elemento com mesma causa nos dois lados não é pareado: identidade não demonstrada', () => {
    const { base, atual } = par(defeitoC, corrigidoE);
    const c = comparar(base, atual);
    const img = item(c, 'content-image-alternative', '/m1/imagens-sem-alt.html', 'desktop');
    expect(img.status).toBe('not-comparable');
    expect(img.motivos).toEqual(['element-identity-unproven']);
    expect(img.baseRef).not.toBeNull();
    expect(img.atualRef).not.toBeNull();
    // Nenhuma transição a partir de elemento sem identidade.
    expect(
      c.itens
        .filter((i) => i.checkId === 'content-image-alternative')
        .every((i) => i.status === 'not-comparable'),
    ).toBe(true);
  });

  it('página presente só na base sem verificação atual: not-verified com page-not-sampled', () => {
    const { base, atual } = par(defeitoD, amostraReduzidaF);
    const c = comparar(base, atual);
    const i = item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop');
    expect(i.status).toBe('not-verified');
    expect(i.motivos).toEqual(['page-not-sampled']);
    expect(i.atualRef).toBeNull();
    expect(i.baseRef?.occurrenceIds).toEqual([`content-page-language::p3::loaded::desktop#1`]);
    expect(c.resumo.transicoesConfirmadas).toBe(0);
    expect(c.lacunas).toContainEqual({ lado: 'atual', motivo: 'page-not-sampled', unidades: 12 });
    expect(c.escopo.paginas.somenteBase.length).toBe(3);
  });

  it('página presente só na atual: falha sem base não é nova, é página adicional', () => {
    // Base sintética: a execução D sem a página sem-lang, anterior à original.
    const base = removerPagina(lerRun(defeitoD), 'p3', '00000000-0000-4000-8000-0000000000aa');
    const atual = lerRun(defeitoD);
    const c = comparar(base, atual);
    const i = item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop');
    expect(i.status).toBe('not-comparable');
    expect(i.motivos).toEqual(['page-additional-in-sample']);
    expect(i.baseRef).toBeNull();
    expect(c.resumo.novos).toBe(0);
  });

  it('página de erro HTTP 404 não é comparada como documento: lacuna page-load-failed', () => {
    const { base, atual } = par(defeitoA, corrigidoB);
    const c = comparar(base, atual);
    expect(c.lacunas).toContainEqual({ lado: 'base', motivo: 'page-load-failed', unidades: 4 });
    expect(c.lacunas).toContainEqual({ lado: 'atual', motivo: 'page-load-failed', unidades: 4 });
    expect(c.itens.some((i) => i.pageUrl.endsWith('/nao-existe.html'))).toBe(false);
  });

  it('atualização contínua (prontidão) é lacuna e nunca aprovação', () => {
    const { base, atual } = par(defeitoA, corrigidoB);
    const c = comparar(base, atual);
    expect(c.lacunas).toContainEqual({
      lado: 'atual',
      motivo: 'readiness-continuous-updates',
      unidades: 2,
    });
  });

  it('escopo e contagens: ambas as execuções cruzam as 20 unidades e 8 têm prova nos dois lados', () => {
    const { base, atual } = par(defeitoA, corrigidoB);
    const c = comparar(base, atual);
    expect(c.escopo.unidadesCruzadas).toBe(20);
    expect(c.escopo.unidadesVerificadasNosDoisLados).toBe(8);
    expect(c.escopo.regras.comuns).toEqual(['content-image-alternative', 'content-page-language']);
    // 5 páginas × 2 regras × 2 viewports; a página 404 não executa suas 4 unidades.
    expect(c.execucoes.base).toMatchObject({
      unidadesPlanejadas: 20,
      unidadesExecutadas: 16,
      paginasAmostradas: 5,
    });
  });
});

describe('referências apontam unidades e ocorrências existentes nos dois lados', () => {
  it('toda referência tem unitId no plano da execução e ocorrências existentes nela', () => {
    const { base, atual } = par(defeitoC, corrigidoE);
    const c = comparar(base, atual);
    const porRun = new Map([
      [base.runId, base],
      [atual.runId, atual],
    ]);
    for (const i of c.itens) {
      for (const ref of [i.baseRef, i.atualRef]) {
        if (!ref) continue;
        const run = porRun.get(ref.runId);
        expect(run, 'runId da referência pertence a uma das execuções').toBeDefined();
        expect(run?.executionPlan.units.some((u) => u.unitId === ref.unitId)).toBe(true);
        const resultado = run?.results.find((r) => r.unitId === ref.unitId);
        const existentes = new Set(resultado?.occurrences.map((o) => o.occurrenceId));
        for (const oid of ref.occurrenceIds) expect(existentes.has(oid)).toBe(true);
      }
    }
  });
});

describe('regressão: resolved exige unidade comparável verificada no lado atual', () => {
  // Cada caso altera só a condição do lado atual. Sem ela, a correção seria confirmada.
  const base = lerRun(defeitoA);

  /** Nenhuma transição confirmada no viewport alterado (o outro viewport pode resolver). */
  const semResolvido = (atual: AuditRun, viewportId?: string) => {
    const c = comparar(base, atual);
    const alvos = c.itens.filter(
      (i) =>
        i.checkId === REGRA_IDIOMA &&
        i.pageUrl.endsWith(PAGINA_SEM_LANG) &&
        (viewportId === undefined || i.viewportId === viewportId),
    );
    expect(alvos.length).toBeGreaterThan(0);
    expect(alvos.every((i) => i.status !== 'resolved')).toBe(true);
    return c;
  };

  it('controle: a correção real resolve', () => {
    expect(comparar(base, lerRun(corrigidoB)).resumo.resolvidos).toBe(2);
  });

  it('prontidão em atualização contínua não confirma ausência', () => {
    const atual = ajustarCarregamento(lerRun(corrigidoB), (l) => {
      if (l.readiness) l.readiness.status = 'continuous-updates';
    });
    const c = semResolvido(atual);
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop').motivos).toContain(
      'readiness-continuous-updates',
    );
  });

  it('prontidão ausente não confirma ausência', () => {
    const atual = ajustarCarregamento(lerRun(corrigidoB), (l) => {
      l.readiness = null;
    });
    const c = semResolvido(atual);
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'mobile').motivos).toContain('readiness-missing');
  });

  it('resposta HTTP de erro no lado atual não confirma ausência', () => {
    const atual = ajustarCarregamento(lerRun(corrigidoB), (l) => {
      l.httpStatus = 404;
    });
    const c = semResolvido(atual);
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop').motivos).toContain(
      'http-status-unsuccessful',
    );
  });

  it('conteúdo que não é HTML não confirma ausência', () => {
    const atual = ajustarCarregamento(lerRun(corrigidoB), (l) => {
      l.contentType = 'application/json';
    });
    const c = semResolvido(atual);
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop').motivos).toContain(
      'content-type-not-html',
    );
  });

  it('carregamento que falhou no lado atual não confirma ausência', () => {
    const atual = ajustarCarregamento(
      lerRun(corrigidoB),
      (l) => {
        l.status = 'failed';
        l.httpStatus = null;
        l.finalUrl = null;
        l.readiness = null;
      },
      'mobile',
    );
    const c = semResolvido(atual, 'mobile');
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'mobile').status).toBe('not-verified');
  });

  it('resultado que exige revisão humana não confirma ausência', () => {
    const atual = lerRun(corrigidoB);
    const resultado = atual.results.find(
      (r) => r.unitId === 'content-page-language::p1::loaded::desktop',
    );
    if (!resultado || resultado.kind !== 'assertion') throw new Error('unidade ausente');
    resultado.status = 'needs-review';
    resultado.completeness = 'partial';
    const c = semResolvido(recalcular(atual), 'desktop');
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop').motivos).toContain('review-pending');
  });

  it('unidade não executada no lado atual não confirma ausência', () => {
    const atual = lerRun(corrigidoB);
    const unidade = atual.executionPlan.units.find(
      (u) => u.unitId === 'content-page-language::p1::loaded::mobile',
    );
    const resultado = atual.results.find(
      (r) => r.unitId === 'content-page-language::p1::loaded::mobile',
    );
    if (!unidade || !resultado || resultado.kind !== 'assertion')
      throw new Error('unidade ausente');
    unidade.executed = false;
    unidade.notExecutedReason = 'simulado';
    resultado.status = 'not-verified';
    resultado.completeness = 'not-executed';
    resultado.occurrences = [];
    const c = comparar(base, recalcular(atual));
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'mobile').motivos).toContain('unit-not-executed');
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop').status).toBe('resolved');
  });

  it('aprovação de método sem prova revisada (versão fora do registro) não confirma ausência', () => {
    const atual = lerRun(corrigidoB);
    atual.checks.find((c) => c.id === REGRA_IDIOMA)!.version = '1.1.0';
    const c = semResolvido(atual);
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop').motivos[0]).toBe(
      'rule-version-mismatch',
    );
  });

  it('mesmo com equivalência de versão no mapa, versão sem prova não confirma ausência', () => {
    const atual = lerRun(corrigidoB);
    atual.checks.find((c) => c.id === REGRA_IDIOMA)!.version = '1.1.0';
    const mapa: MapaCompatibilidade = {
      versao: '1.0.0',
      equivalencias: [
        {
          checkId: REGRA_IDIOMA,
          versaoBase: '1.2.0',
          versaoAtual: '1.1.0',
          justificativa: 'Teste: equivalência declarada sem revisão de método.',
        },
      ],
    };
    const c = comparar(base, atual, mapa);
    expect(c.resumo.resolvidos).toBe(0);
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop').motivos[0]).toBe(
      'method-without-absence-proof',
    );
  });

  it('destino final divergente não confirma ausência', () => {
    const atual = ajustarCarregamento(
      lerRun(corrigidoB),
      (l) => {
        if (l.finalUrl) l.finalUrl = l.finalUrl.replace('sem-lang.html', 'outra.html');
      },
      'desktop',
    );
    const c = semResolvido(atual, 'desktop');
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop').motivos).toContain(
      'destination-mismatch',
    );
  });

  it('política de prontidão diferente não é comparável', () => {
    const atual = ajustarCarregamento(
      lerRun(corrigidoB),
      (l) => {
        if (l.readiness) l.readiness.policy = '0.0.1';
      },
      'desktop',
    );
    const c = semResolvido(atual, 'desktop');
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop').motivos).toContain(
      'readiness-policy-mismatch',
    );
  });

  it('viewport com configuração diferente não é comparável', () => {
    const atual = lerRun(corrigidoB);
    const vp = atual.executionPlan.viewports.find((v) => v.viewportId === 'desktop');
    if (!vp) throw new Error('viewport ausente');
    vp.width = vp.width + 1;
    const c = semResolvido(atual, 'desktop');
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop').motivos).toContain(
      'viewport-config-mismatch',
    );
  });

  it('ambiente divergente (navegador) torna todo o par não comparável para conclusões', () => {
    const atual = lerRun(corrigidoB);
    atual.environment.browser.version = '999.0.0.0';
    const c = semResolvido(atual);
    expect(c.ambiente.comparavel).toBe(false);
    expect(c.ambiente.diferencas).toContainEqual(
      expect.objectContaining({ campo: 'navegador.versao' }),
    );
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop')).toMatchObject({
      status: 'not-comparable',
      motivos: ['environment-mismatch'],
    });
  });

  it('userAgent diferente, com as demais versões iguais, torna o par não comparável', () => {
    // Mesmo Chromium e plataforma, mas identificação de navegador distinta: não é o mesmo ambiente.
    const atual = lerRun(corrigidoB);
    atual.environment.userAgent = 'Mozilla/5.0 (outro agente de teste) HeadlessChrome/159.0.8154.6';
    expect(atual.environment.browser.version).toBe(lerRun(defeitoA).environment.browser.version);
    const c = semResolvido(atual);
    expect(c.ambiente.comparavel).toBe(false);
    expect(c.ambiente.diferencas).toEqual([
      expect.objectContaining({ campo: 'navegador.userAgent' }),
    ]);
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop')).toMatchObject({
      status: 'not-comparable',
      motivos: ['environment-mismatch'],
    });
  });

  it('prontidão não pronta no lado atual não confirma ausência', () => {
    const atual = ajustarCarregamento(lerRun(corrigidoB), (l) => {
      if (l.readiness) l.readiness.status = 'not-ready';
    });
    const c = semResolvido(atual);
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop').motivos).toContain(
      'readiness-not-ready',
    );
  });

  it('unidade parcial com falha na base não vira transição: lacuna unit-partial', () => {
    // Falha parcial (ex.: resultado truncado) continua visível, mas não confirma nada.
    const parcial = lerRun(defeitoC);
    const resultado = parcial.results.find(
      (r) => r.unitId === 'content-page-language::p1::loaded::desktop',
    );
    if (!resultado || resultado.kind !== 'assertion') throw new Error('unidade ausente');
    resultado.completeness = 'partial';
    const c = comparar(recalcular(parcial), lerRun(corrigidoE));
    const i = item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop');
    expect(i.status).toBe('not-verified');
    expect(i.motivos).toContain('unit-partial');
    expect(i.baseRef?.occurrenceIds).toEqual(['content-page-language::p1::loaded::desktop#1']);
    // Só o viewport parcial deixa de confirmar; o mobile, completo, continua resolvendo.
    expect(c.itens.filter((x) => x.status === 'resolved').map((x) => x.viewportId)).toEqual([
      'mobile',
    ]);
    expect(c.resumo.transicoesConfirmadas).toBe(1);
  });

  it('identidade ambígua (mesma URL solicitada em duas páginas) não é comparável', () => {
    const atual = duplicarPagina(lerRun(corrigidoB), 'p1', 'p9');
    const c = semResolvido(atual);
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop').motivos).toEqual([
      'identity-ambiguous',
    ]);
  });
});

describe('destino final: ausente ou fora da origem auditada não sustenta transição', () => {
  const VP = 'desktop';
  const DE_OUTRA_ORIGEM = 'http://outra-origem.invalid/idioma/sem-lang.html';

  /** Altera só o destino final do carregamento desktop da página sem lang. */
  const comDestino = (run: AuditRun, destino: string | null): AuditRun =>
    ajustarCarregamento(
      run,
      (l) => {
        l.finalUrl = destino;
      },
      VP,
    );

  /**
   * Nenhuma transição no viewport alterado; o item fica não verificado ou não comparável (destinos
   * que divergem são incompatibilidade), sempre com o motivo do destino.
   */
  const naoConfirma = (c: Comparacao, motivo: string) => {
    expect(c.itens.some((i) => i.status === 'resolved' && i.viewportId === VP)).toBe(false);
    const i = item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, VP);
    expect(['not-verified', 'not-comparable']).toContain(i.status);
    expect(i.motivos).toContain(motivo);
  };

  it('controle: com destino na mesma origem a correção continua resolvendo', () => {
    const c = comparar(lerRun(defeitoA), lerRun(corrigidoB));
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, VP).status).toBe('resolved');
  });

  it('atual sem destino final (null) não confirma ausência', () => {
    const c = comparar(lerRun(defeitoA), comDestino(lerRun(corrigidoB), null));
    naoConfirma(c, 'destination-missing');
  });

  it('atual com destino final em outra origem não confirma ausência', () => {
    const c = comparar(lerRun(defeitoA), comDestino(lerRun(corrigidoB), DE_OUTRA_ORIGEM));
    naoConfirma(c, 'destination-outside-origin');
  });

  it('base sem destino final não sustenta a transição de correção', () => {
    const c = comparar(comDestino(lerRun(defeitoA), null), lerRun(corrigidoB));
    naoConfirma(c, 'destination-missing');
  });

  it('base com destino final em outra origem não sustenta a transição de correção', () => {
    const c = comparar(comDestino(lerRun(defeitoA), DE_OUTRA_ORIGEM), lerRun(corrigidoB));
    naoConfirma(c, 'destination-outside-origin');
  });
});

describe('contrapartes que não podem virar transição', () => {
  it('regra sem método documental (axe/elemento) nunca resolve nem persiste por seletor', () => {
    const c = comparar(lerRun(defeitoA), lerRun(corrigidoB));
    expect(
      c.itens.filter((i) => i.checkId === 'content-image-alternative').map((i) => i.status),
    ).not.toContain('resolved');
  });

  it('causa diferente entre dois documentos com falha não é persistente', () => {
    const base = lerRun(defeitoC);
    const atual = lerRun(defeitoD);
    const r = atual.results.find((x) => x.unitId === 'content-page-language::p3::loaded::desktop');
    if (!r || r.kind !== 'assertion') throw new Error('unidade ausente');
    for (const o of r.occurrences) o.cause = 'lang-unregistered-region';
    const c = comparar(base, recalcular(atual));
    const i = item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop');
    expect(i.status).toBe('not-comparable');
    expect(i.motivos).toEqual(['cause-mismatch']);
  });

  it('item vindo de regra informativa nunca entra na comparação', () => {
    const base = lerRun(defeitoA);
    const c = comparar(base, lerRun(corrigidoB));
    const nomes = new Set(base.checks.filter((x) => x.kind === 'informational').map((x) => x.id));
    expect(c.itens.every((i) => !nomes.has(i.checkId))).toBe(true);
  });
});

describe('saída determinística e com bytes estáveis', () => {
  it('a serialização é idêntica em execuções repetidas', () => {
    const { base, atual } = par(defeitoA, corrigidoB);
    const a = serializarPar(base, atual);
    const b = serializarPar(base, atual);
    expect(a).toBe(b);
  });

  it('o resultado não depende de data, rede ou runId externo: só das entradas', () => {
    const { base, atual } = par(defeitoA, corrigidoB);
    const c = comparar(base, atual);
    expect(c.execucoes.base.createdAt).toBe(base.createdAt);
    expect(c.execucoes.atual.createdAt).toBe(atual.createdAt);
    const serial = JSON.stringify(c);
    expect(serial).not.toMatch(/"geradoEm"|"now"/);
  });

  it('o JSON gerado é o texto completo do comparison.json (com quebra final)', () => {
    const { base, atual } = par(defeitoA, corrigidoB);
    const texto = serializarPar(base, atual);
    expect(texto.endsWith('}\n')).toBe(true);
    expect(JSON.parse(texto)).toMatchObject({ schemaVersion: '1.1.0', policyVersion: '1.5.0' });
  });
});

// Garante que a leitura dos fixtures versionados não depende de caminho local.
describe('fixtures versionados', () => {
  it('todos os pares de referência existem e são JSON', () => {
    for (const nome of Object.values(EXECUCOES)) {
      expect(() => JSON.parse(lerTexto(nome))).not.toThrow();
    }
  });
});

describe('motivos sem caso real: cobertura sintética de cada ramo de decisão', () => {
  const IMAGEM = 'content-image-alternative';
  const UNIDADE_IDIOMA_DESKTOP = 'content-page-language::p1::loaded::desktop';

  it('regra retirada da atual: falha da base vira não comparável, com motivo', () => {
    const atual = removerRegra(lerRun(defeitoD), IMAGEM);
    const c = comparar(lerRun(defeitoC), atual);
    const i = item(c, IMAGEM, '/m1/imagens-sem-alt.html', 'desktop');
    expect(i).toMatchObject({ status: 'not-comparable', motivos: ['rule-missing-in-current'] });
  });

  it('regra nova na atual: falha só na atual vira não comparável, com motivo', () => {
    const base = removerRegra(lerRun(defeitoC), IMAGEM);
    const c = comparar(base, lerRun(defeitoD));
    const i = item(c, IMAGEM, '/m1/imagens-sem-alt.html', 'desktop');
    expect(i).toMatchObject({ status: 'not-comparable', motivos: ['rule-missing-in-base'] });
  });

  it('unidade planejada só na base (fora do plano atual): não verificada, com motivo', () => {
    const atual = lerRun(defeitoC);
    atual.executionPlan.units = atual.executionPlan.units.filter(
      (u) => u.unitId !== UNIDADE_IDIOMA_DESKTOP,
    );
    atual.results = atual.results.filter((r) => r.unitId !== UNIDADE_IDIOMA_DESKTOP);
    const c = comparar(lerRun(defeitoA), recalcular(atual));
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop')).toMatchObject({
      status: 'not-verified',
      motivos: ['unit-not-planned'],
      atualRef: null,
    });
  });

  it('regra que não se aplica numa execução e falha na outra: não comparável por aplicabilidade', () => {
    const atual = lerRun(defeitoD);
    const r = atual.results.find((x) => x.unitId === `${IMAGEM}::p1::loaded::desktop`);
    if (!r || r.kind !== 'assertion') throw new Error('unidade ausente');
    r.status = 'not-applicable';
    r.occurrences = [];
    const c = comparar(lerRun(defeitoC), recalcular(atual));
    expect(item(c, IMAGEM, '/m1/imagens-sem-alt.html', 'desktop')).toMatchObject({
      status: 'not-comparable',
      motivos: ['applicability-mismatch'],
    });
  });

  it('resultado não verificado com verificação parcial: não verificado, com os dois motivos', () => {
    const atual = lerRun(defeitoD);
    const r = atual.results.find((x) => x.unitId === 'content-page-language::p3::loaded::desktop');
    if (!r || r.kind !== 'assertion') throw new Error('unidade ausente');
    r.status = 'not-verified';
    r.completeness = 'partial';
    r.occurrences = [];
    const c = comparar(lerRun(defeitoC), recalcular(atual));
    const i = item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop');
    expect(i.status).toBe('not-verified');
    expect(i.motivos).toEqual(expect.arrayContaining(['unit-partial', 'result-not-verified']));
  });

  it('carregamento ausente para o viewport da unidade: não verificado, page-load-missing', () => {
    const atual = lerRun(defeitoD);
    const pagina = paginaPorCaminho(atual, PAGINA_SEM_LANG);
    pagina.loads = pagina.loads.filter((l) => l.viewportId !== 'desktop');
    const c = comparar(lerRun(defeitoC), recalcular(atual));
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop').motivos).toContain(
      'page-load-missing',
    );
  });

  it('carregamento ignorado pela execução: não verificado, page-load-skipped', () => {
    const atual = ajustarCarregamento(
      lerRun(defeitoD),
      (l) => {
        l.status = 'skipped';
        l.error = 'ignorado pelo teste';
        l.readiness = null;
      },
      'desktop',
    );
    const c = comparar(lerRun(defeitoC), atual);
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop')).toMatchObject({
      status: 'not-verified',
    });
    expect(item(c, REGRA_IDIOMA, PAGINA_SEM_LANG, 'desktop').motivos).toContain(
      'page-load-skipped',
    );
  });
});
