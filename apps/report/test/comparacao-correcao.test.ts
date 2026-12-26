import { describe, expect, it } from 'vitest';
import {
  compararAuditorias,
  parseComparacao,
  type AuditRun,
  type Comparacao,
} from '@validador/core';
import {
  lerRun,
  lerTexto,
  recalcular,
  EXECUCOES,
} from '../../../packages/core/test/comparacao-helpers.ts';
import {
  ABERTURA_CORRECAO,
  itensParaCorrecao,
  montarBlocos,
  montarInstrucoes,
  ORIENTACAO_CORRECAO,
  renderizarSecaoCorrecao,
  validarSelecaoPar,
} from '../lib/comparacao/correcao.ts';
import { montarVisaoComparacao, type VisaoComparacao } from '../lib/comparacao/visao.ts';

function visaoDe(
  base: string,
  atual: string,
): { visao: VisaoComparacao; comparacao: Comparacao; runs: Record<'base' | 'atual', AuditRun> } {
  const resultado = compararAuditorias({ base: lerTexto(base), atual: lerTexto(atual) });
  if (!resultado.ok) throw new Error('par controlado recusado');
  const comparacao = parseComparacao(JSON.parse(JSON.stringify(resultado.comparacao)));
  const runs = { base: lerRun(base), atual: lerRun(atual) };
  return {
    visao: montarVisaoComparacao(comparacao, runs, resultado.identidades),
    comparacao,
    runs,
  };
}

const CD = () => visaoDe(EXECUCOES.defeitoC, EXECUCOES.defeitoD);
const AB = () => visaoDe(EXECUCOES.defeitoA, EXECUCOES.corrigidoB);

describe('correção com IA no comparativo: itens elegíveis', () => {
  it('C→D e A→B: persistentes e indeterminados com ocorrência confirmada são elegíveis', () => {
    expect(itensParaCorrecao(CD().visao).map((i) => i.status)).toEqual([
      'not-comparable',
      'not-comparable',
      'persistent',
      'persistent',
    ]);
    expect(itensParaCorrecao(AB().visao).map((i) => i.status)).toEqual([
      'not-comparable',
      'not-comparable',
    ]);
  });

  it('item resolvido não aparece nos blocos; indeterminado confirmado aparece', () => {
    const { visao } = AB();
    const blocos = montarBlocos(visao);
    expect(blocos.map((b) => b.status)).toEqual(['not-comparable', 'not-comparable']);
    expect(blocos.some((b) => b.status === 'resolved')).toBe(false);
  });
});

describe('correção com IA no comparativo: gate do par explícito', () => {
  it('sem escolha, o par é recusado (nada é pré-selecionado)', () => {
    const { visao } = CD();
    expect(validarSelecaoPar(visao, { anterior: null, posterior: null })).toMatch(/Escolha/);
    expect(
      validarSelecaoPar(visao, { anterior: visao.execucoes.base.runId, posterior: null }),
    ).toMatch(/Escolha/);
  });

  it('par trocado (posterior como referência) é recusado nos dois sentidos', () => {
    const { visao } = CD();
    const { base, atual } = {
      base: visao.execucoes.base.runId,
      atual: visao.execucoes.atual.runId,
    };
    expect(validarSelecaoPar(visao, { anterior: atual, posterior: base })).toMatch(/anterior/);
    expect(validarSelecaoPar(visao, { anterior: base, posterior: base })).toMatch(/posterior/);
  });

  it('par correto passa o gate', () => {
    const { visao } = CD();
    expect(
      validarSelecaoPar(visao, {
        anterior: visao.execucoes.base.runId,
        posterior: visao.execucoes.atual.runId,
      }),
    ).toBeNull();
  });

  it('sem item válido, as instruções não são montadas mesmo com o par correto', () => {
    const { visao } = CD();
    const selecao = {
      anterior: visao.execucoes.base.runId,
      posterior: visao.execucoes.atual.runId,
    };
    expect(montarInstrucoes(visao, selecao, [])).toEqual({
      ok: false,
      motivo: 'Selecione ao menos um item elegível para correção.',
    });
    expect(montarInstrucoes(visao, selecao, ['c-inexistente']).ok).toBe(false);
  });

  it('com o par e um item, as instruções contêm abertura, bloco e orientação, sem IDs internos', () => {
    const { visao } = CD();
    const selecao = {
      anterior: visao.execucoes.base.runId,
      posterior: visao.execucoes.atual.runId,
    };
    const r = montarInstrucoes(visao, selecao, ['c3']);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.texto.startsWith(ABERTURA_CORRECAO)).toBe(true);
    expect(r.texto).toContain(ORIENTACAO_CORRECAO);
    expect(r.texto).toContain(visao.execucoes.base.runId);
    expect(r.texto).toContain(visao.execucoes.atual.runId);
    expect(r.texto).toContain('Item c3');
    // Identificadores internos de unidade e ocorrência ficam fora do texto do agente.
    expect(r.texto).not.toContain('content-page-language::');
    expect(r.texto).not.toContain('occurrenceId');
    expect(r.itens).toEqual(['c3']);
  });
});

describe('correção com IA no comparativo: textos do site neutralizados', () => {
  it('crase e marcação de formatação do site não quebram o bloco nem entram crus', () => {
    const { visao } = CD();
    const item = visao.itens.find((i) => i.status === 'persistent');
    if (!item?.atual) throw new Error('fixture sem persistente');
    const ocorrencia = item.atual.ocorrencias[0];
    if (!ocorrencia) throw new Error('fixture sem ocorrência');
    ocorrencia.evidencia.trechoHtml = '``` injetado ‮ inversão';
    ocorrencia.mensagem = 'mensagem com ``` crase';

    const bloco = montarBlocos(visao).find((b) => b.itemId === item.id);
    if (!bloco) throw new Error('bloco ausente');
    // Só as cercas do próprio bloco: abertura e fechamento de ```json.
    expect(bloco.texto.match(/```/g)).toHaveLength(2);
    expect(bloco.texto).not.toContain('‮');
    expect(bloco.texto).toContain('\\u202e');
    expect(bloco.texto).toContain('\\u0060');
  });

  it('o bloco é JSON válido entre as cercas (dados do site não viram instrução solta)', () => {
    const { visao } = CD();
    const [primeiro] = montarBlocos(visao);
    if (!primeiro) throw new Error('sem blocos');
    const json = primeiro.texto.split('```json\n')[1]?.split('\n```')[0] ?? '';
    expect(() => JSON.parse(json)).not.toThrow();
    const dados = JSON.parse(json) as { regra: string; ocorrenciasNaPosterior: unknown[] };
    expect(dados.regra).toBe('content-image-alternative');
    expect(dados.ocorrenciasNaPosterior.length).toBeGreaterThan(0);
  });
});

describe('correção com IA no comparativo: seção HTML', () => {
  it('nasce sem par pré-selecionado e com o botão desabilitado', () => {
    const { visao } = CD();
    const html = renderizarSecaoCorrecao(visao);
    expect(html).not.toMatch(/<input type="radio"[^>]* checked/);
    expect(html).not.toMatch(/<input type="checkbox"[^>]* checked/);
    expect(html).toContain('<button type="button" id="correcao-copiar" disabled>');
    expect(html).toContain(`data-base-id="${visao.execucoes.base.runId}"`);
    expect(html).toContain(`data-atual-id="${visao.execucoes.atual.runId}"`);
  });

  it('sem itens elegíveis, explica que não há correção a pedir', () => {
    const { visao } = AB();
    const semElegiveis = { ...visao, itens: visao.itens.filter((i) => i.status === 'resolved') };
    const html = renderizarSecaoCorrecao(semElegiveis);
    expect(html).toContain('Não há correção a pedir neste comparativo.');
    expect(html).not.toContain('name="correcao-item"');
  });
});

describe('correção com IA no comparativo: evidência parcial confirmada', () => {
  it('item indeterminado com ocorrência confirmada na posterior é elegível, só com as confirmadas no bloco', () => {
    const mutar = (run: AuditRun): AuditRun => {
      const copia = structuredClone(run);
      for (const unidade of copia.results) {
        if (unidade.checkId !== 'content-image-alternative' || unidade.status !== 'failed') {
          continue;
        }
        unidade.completeness = 'partial';
        const primeira = unidade.occurrences[0];
        if (!primeira) throw new Error('fixture sem ocorrência de imagem');
        unidade.occurrences.push({
          ...structuredClone(primeira),
          occurrenceId: `${unidade.unitId}#2`,
          cause: 'image-name-review',
          message: 'Nome da imagem não concluído nesta execução.',
        });
      }
      return recalcular(copia);
    };
    let base = mutar(lerRun(EXECUCOES.defeitoC));
    for (const unidade of base.results) {
      for (const ocorrencia of unidade.occurrences) {
        if (ocorrencia.cause === 'image-name-review') {
          ocorrencia.message = 'Pendência só da anterior, fora do bloco.';
        }
      }
    }
    base = recalcular(base);
    const atual = mutar(lerRun(EXECUCOES.defeitoD));
    const resultado = compararAuditorias({
      base: JSON.stringify(base),
      atual: JSON.stringify(atual),
    });
    if (!resultado.ok) throw new Error('par parcial recusado');
    const comparacao = parseComparacao(JSON.parse(JSON.stringify(resultado.comparacao)));
    const visao = montarVisaoComparacao(comparacao, { base, atual }, resultado.identidades);

    const indeterminados = visao.itens.filter(
      (i) => i.checkId === 'content-image-alternative' && i.status === 'not-verified',
    );
    expect(indeterminados.length).toBeGreaterThan(0);
    for (const item of indeterminados) {
      expect(item.atual?.ocorrencias.map((o) => o.classificacao)).toEqual([
        'confirmada',
        'nao-confirmada',
      ]);
    }
    const elegiveis = itensParaCorrecao(visao).filter(
      (i) => i.checkId === 'content-image-alternative',
    );
    expect(elegiveis.map((i) => i.id)).toEqual(indeterminados.map((i) => i.id));

    const bloco = montarBlocos(visao).find((b) => b.itemId === indeterminados[0]?.id);
    if (!bloco) throw new Error('bloco do item indeterminado ausente');
    expect(bloco.texto).toContain('evolução deste item é indeterminada');
    const json = bloco.texto.split('```json\n')[1]?.split('\n```')[0] ?? '';
    const dados = JSON.parse(json) as {
      evolucaoIndeterminada: boolean;
      ocorrenciasNaPosterior: { causa: string; classificacao: string }[];
      pendenciasNaoConfirmadasNaPosterior: { causa: string }[];
    };
    expect(dados.evolucaoIndeterminada).toBe(true);
    expect(dados.ocorrenciasNaPosterior).toEqual([
      expect.objectContaining({ causa: 'image-missing-name', classificacao: 'confirmada' }),
    ]);
    expect(dados.pendenciasNaoConfirmadasNaPosterior).toEqual([
      expect.objectContaining({ causa: 'image-name-review' }),
    ]);
    expect(bloco.texto).not.toContain('Pendência só da anterior');
    const dadosComAnterior = dados as typeof dados & {
      ocorrenciasNaAnterior: { causa: string }[];
      pendenciasNaoConfirmadasNaAnterior: { causa: string }[];
    };
    expect(dadosComAnterior.ocorrenciasNaAnterior.map((o) => o.causa)).toEqual([
      'image-missing-name',
    ]);
    expect(dadosComAnterior.pendenciasNaoConfirmadasNaAnterior).toEqual([
      expect.objectContaining({ causa: 'image-name-review' }),
    ]);

    const secao = renderizarSecaoCorrecao(visao);
    expect(secao).not.toContain('Não há correção a pedir neste comparativo.');
    expect(secao).toContain('evolução indeterminada entram só pelas ocorrências confirmadas');

    // Só a anterior confirmada não torna o item elegível.
    const atualSemConfirmada = structuredClone(atual);
    for (const unidade of atualSemConfirmada.results) {
      for (const ocorrencia of unidade.occurrences) {
        if (ocorrencia.cause === 'image-missing-name') ocorrencia.cause = 'image-name-review';
      }
    }
    const resultado2 = compararAuditorias({
      base: JSON.stringify(base),
      atual: JSON.stringify(recalcular(atualSemConfirmada)),
    });
    if (!resultado2.ok) throw new Error('par sem confirmada recusado');
    const visao2 = montarVisaoComparacao(
      parseComparacao(JSON.parse(JSON.stringify(resultado2.comparacao))),
      { base, atual: atualSemConfirmada },
      resultado2.identidades,
    );
    expect(
      itensParaCorrecao(visao2).filter((i) => i.checkId === 'content-image-alternative'),
    ).toEqual([]);
  });
});
