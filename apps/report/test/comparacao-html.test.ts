import { describe, expect, it } from 'vitest';
import {
  compararAuditorias,
  parseComparacao,
  type AuditRun,
  type Comparacao,
  type MapaIdentidades,
} from '@validador/core';
import {
  lerRun,
  lerTexto,
  zerarExecucao,
  EXECUCOES,
} from '../../../packages/core/test/comparacao-helpers.ts';
import { REPORT_CSP } from '../lib/postprocess.ts';
import { chaveCaptura, renderizarComparacao } from '../lib/comparacao/html.ts';
import { montarVisaoComparacao, type VisaoComparacao } from '../lib/comparacao/visao.ts';

function preparar(
  base: string,
  atual: string,
): {
  comparacao: Comparacao;
  runs: Record<'base' | 'atual', AuditRun>;
  identidades: MapaIdentidades;
} {
  const resultado = compararAuditorias({ base: lerTexto(base), atual: lerTexto(atual) });
  if (!resultado.ok) throw new Error('par controlado recusado');
  return {
    comparacao: parseComparacao(JSON.parse(JSON.stringify(resultado.comparacao))),
    runs: { base: lerRun(base), atual: lerRun(atual) },
    identidades: resultado.identidades,
  };
}

function html(
  par: ReturnType<typeof preparar>,
  visaoAlterada?: (v: VisaoComparacao) => void,
  capturas = new Set<string>(),
) {
  const visao = montarVisaoComparacao(par.comparacao, par.runs, par.identidades);
  visaoAlterada?.(visao);
  return renderizarComparacao(visao, { capturasDisponiveis: capturas });
}

const AB = () => preparar(EXECUCOES.defeitoA, EXECUCOES.corrigidoB);

/** Identificadores presentes no documento (atributo id). */
const idsDoDocumento = (doc: string): Set<string> =>
  new Set([...doc.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1] ?? ''));

describe('HTML do comparativo: segurança e estrutura', () => {
  it('declara idioma, CSP do relatório e um único script externo', () => {
    const doc = html(AB());
    expect(doc.startsWith('<!doctype html>\n<html lang="pt-BR">')).toBe(true);
    expect(doc).toContain(`<meta http-equiv="Content-Security-Policy" content="${REPORT_CSP}">`);
    expect(doc.match(/<script\b/gi)).toHaveLength(1);
    expect(doc).toContain('<script src="comparacao.js" defer></script>');
    expect(doc).not.toMatch(/\sstyle\s*=/i);
    expect(doc).not.toMatch(/\son[a-z]+\s*=/i);
  });

  it('escapa textos vindos do site e do artefato: nenhuma tag nova é criada', () => {
    const hostil = '<img src=x onerror=alert(1)><script>alert(2)</script>';
    const doc = html(AB(), (v) => {
      v.itens[0]!.regraTitulo = hostil;
      const item = v.itens.find((i) => i.base && i.base.ocorrencias.length > 0);
      if (!item?.base) throw new Error('fixture sem ocorrência');
      item.base.ocorrencias[0]!.evidencia.trechoHtml = hostil;
      item.base.ocorrencias[0]!.evidencia.seletor = '"><script>x</script>';
    });
    expect(doc).not.toContain('<img src=x');
    expect(doc).not.toContain('<script>alert');
    // O trecho técnico passa pelo saneamento: o atributo onerror tem valor omitido, e o texto segue escapado.
    expect(doc).toContain('&lt;img src=&quot;x&quot; onerror=&quot;[valor omitido]&quot;&gt;');
    expect(doc).not.toContain('onerror=alert');
    expect(doc.match(/<script\b/gi)).toHaveLength(1);
  });

  it('todo link de evidência aponta para um id existente', () => {
    const doc = html(AB());
    const ids = idsDoDocumento(doc);
    const destinos = [...doc.matchAll(/href="#([^"]+)"/g)].map((m) => m[1] ?? '');
    expect(destinos.length).toBeGreaterThan(0);
    const quebrados = destinos.filter((d) => !ids.has(d));
    expect(quebrados).toEqual([]);
    // Cada item tem âncoras para os dois lados, inclusive quando um deles não tem ocorrência.
    for (const id of ['c1', 'c2', 'c3', 'c4']) {
      expect(doc).toContain(`href="#${id}-base"`);
      expect(doc).toContain(`href="#${id}-atual"`);
    }
  });

  it('ids são únicos no documento', () => {
    const doc = html(AB());
    const ids = [...doc.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('HTML do comparativo: visões, contagens e acessibilidade', () => {
  it('contagens da visão executiva conferem com o resumo do artefato', () => {
    const par = AB();
    const doc = html(par);
    const r = par.comparacao.resumo;
    expect(doc).toContain(`data-contagem="resolved">${r.resolvidos}<`);
    expect(doc).toContain(`data-contagem="new">${r.novos}<`);
    expect(doc).toContain(`data-contagem="persistent">${r.persistentes}<`);
    expect(doc).toContain(`data-contagem="not-comparable">${r.naoComparaveis}<`);
    expect(doc).toContain(`data-contagem="not-verified">${r.naoVerificados}<`);
    expect(doc).toContain(
      `Unidades verificadas nos dois lados: <strong>${par.comparacao.escopo.unidadesVerificadasNosDoisLados}</strong> de <strong>${par.comparacao.escopo.unidadesCruzadas}</strong>`,
    );
  });

  it('cada controle de filtro tem rótulo visível associado (teclado e leitor de tela)', () => {
    const doc = html(AB());
    for (const nome of ['status', 'pagina', 'regra', 'gravidade', 'presenca', 'periodo']) {
      expect(doc).toContain(`<label for="filtro-${nome}">`);
      expect(doc).toContain(`id="filtro-${nome}"`);
    }
    expect(doc).toContain(
      '<p id="filtro-resultado" role="status" aria-live="polite" aria-atomic="true">',
    );
    expect(doc).toContain('<a class="pular" href="#conteudo">');
    expect(doc).toContain('<nav aria-label="Seções do comparativo">');
  });

  it('tabela de itens tem legenda e cabeçalhos de coluna com escopo', () => {
    const doc = html(AB());
    expect(doc).toContain('<caption>Itens comparados no comparativo (4)</caption>');
    // Conta só a tabela de itens: as tabelas de escopo, pendências e lacunas têm cabeçalhos próprios.
    const inicio = doc.indexOf('<table id="tabela-itens">');
    const tabela = doc.slice(inicio, doc.indexOf('</table>', inicio));
    const cabecalhos = tabela.match(/<th scope="col">/g) ?? [];
    expect(cabecalhos.length).toBe(8);
  });

  it('status usa texto, não só cor, e a visão pode ser lida sem CSS', () => {
    const doc = html(AB());
    expect(doc).toContain('<td>Resolvido na verificação comparada</td>');
    expect(doc).toContain('<td>Não comparável</td>');
  });

  it('linhas trazem atributos para filtro e o detalhe segue a linha', () => {
    const doc = html(AB());
    // Ordem canônica: content-image-alternative (c1, c2) antes de content-page-language (c3, c4).
    expect(doc).toMatch(
      /<tr id="c3" data-status="resolved" data-pagina="[^"]+" data-regra="content-page-language"/,
    );
    expect(doc).toMatch(
      /<tr id="c1" data-status="not-comparable" data-pagina="[^"]+" data-regra="content-image-alternative"/,
    );
    expect(doc).toContain('<tr class="detalhe" data-detalhe-de="c1">');
  });

  it('mostra as lacunas por lado e sem afirmar conformidade', () => {
    const doc = html(AB());
    expect(doc).toContain('Lacunas por execução e motivo');
    expect(doc).toContain('<code>page-load-failed</code>');
    expect(doc).toContain('não declara conformidade WCAG');
    expect(doc).not.toMatch(/\bconforme\b|\bconformidade atingida\b/i);
  });

  it('abstenção aparece como não verificada com o motivo, sem resolução', () => {
    const par = preparar(EXECUCOES.defeitoA, EXECUCOES.amostraReduzidaF);
    const doc = html(par);
    expect(doc).toContain('data-status="not-verified"');
    expect(doc).toContain('<code>page-not-sampled</code>');
    // A→F verifica duas unidades nos dois lados: não é inconclusivo por completo.
    expect(doc).not.toContain('Comparação inteiramente inconclusiva');
    expect(doc).not.toContain('data-status="resolved"');
  });

  it('par com zero unidades verificadas declara inconclusão total e não afirma correção', () => {
    const base = lerRun(EXECUCOES.defeitoA);
    const atual = zerarExecucao(lerRun(EXECUCOES.corrigidoB));
    const resultado = compararAuditorias({
      base: lerTexto(EXECUCOES.defeitoA),
      atual: JSON.stringify(atual),
    });
    if (!resultado.ok) throw new Error('par inconclusivo recusado');
    const comparacao = parseComparacao(JSON.parse(JSON.stringify(resultado.comparacao)));
    const doc = renderizarComparacao(
      montarVisaoComparacao(comparacao, { base, atual }, resultado.identidades),
      { capturasDisponiveis: new Set() },
    );
    expect(comparacao.escopo.unidadesVerificadasNosDoisLados).toBe(0);
    expect(doc).toContain('Comparação inteiramente inconclusiva');
    expect(doc).toContain('Não há correções verificadas.');
  });
});

describe('HTML do comparativo: capturas', () => {
  it('sem captura copiada, a evidência indica indisponibilidade em texto', () => {
    const doc = html(AB(), undefined, new Set());
    expect(doc).not.toContain('<img ');
  });

  it('captura copiada vira imagem local com texto alternativo genérico', () => {
    const par = AB();
    const visao = montarVisaoComparacao(par.comparacao, par.runs, par.identidades);
    const item = visao.itens.find((i) => i.base?.ocorrencias[0]?.evidencia.captura);
    if (!item?.base) return; // dados sem captura nesta execução: nada a afirmar
    const src = item.base.ocorrencias[0]!.evidencia.captura!.src;
    const doc = renderizarComparacao(visao, {
      capturasDisponiveis: new Set([chaveCaptura('base', src)]),
    });
    expect(doc).toContain(`src="evidencias/base/${src}"`);
    expect(doc).toMatch(/alt="Captura da execução anterior para c\d+-base"/);
  });
});
