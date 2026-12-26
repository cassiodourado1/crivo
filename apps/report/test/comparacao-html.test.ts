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
import {
  chaveCaptura,
  renderizarComparacao,
  textoResumoComparacao,
} from '../lib/comparacao/html.ts';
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

describe('HTML do comparativo: navegação, tabela, evidências e filtros (M11.3)', () => {
  /** Trecho da tabela de itens (a tabela de escopo, pendências e lacunas fica de fora). */
  const tabelaDeItens = (doc: string) => {
    const inicio = doc.indexOf('<table id="tabela-itens">');
    return doc.slice(inicio, doc.indexOf('</table>', inicio));
  };

  it('a navegação segue a ordem das seções no documento', () => {
    const doc = html(AB());
    const nav = doc.slice(doc.indexOf('<nav '), doc.indexOf('</nav>'));
    const links = [...nav.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    const secoes = [
      ...doc.slice(doc.indexOf('<main'), doc.indexOf('</main>')).matchAll(/<section id="([^"]+)"/g),
    ]
      .map((m) => m[1])
      .filter((id) => links.includes(id ?? ''));
    expect(links).toEqual(secoes);
  });

  it('o main recebe foco pelo link de salto e não entra na ordem de Tab', () => {
    const doc = html(AB());
    expect(doc).toContain('<main id="conteudo" tabindex="-1">');
    expect(doc).not.toMatch(/<a [^>]*tabindex="(?!-1)/);
  });

  it('aviso de comparação inconclusiva é texto estático, sem região viva', () => {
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
    expect(doc).toContain('<p class="aviso">Comparação inteiramente inconclusiva');
    expect(doc).not.toMatch(/class="aviso"[^>]*role=/);
  });

  it('cada célula de detalhes referencia o cabeçalho de linha do próprio item', () => {
    const doc = html(AB());
    for (const id of ['c1', 'c2', 'c3', 'c4']) {
      expect(doc).toContain(`<th id="cab-${id}" scope="row">${id}</th>`);
      expect(doc).toContain(`<td colspan="8" headers="cab-${id}"><details id="det-${id}">`);
    }
  });

  it('gravidade explicita os lados em texto, sem seta nem travessão, e não infere um lado do outro', () => {
    const tabela = tabelaDeItens(html(AB()));
    expect(tabela).not.toContain('→');
    expect(tabela).not.toContain('—');
    expect(tabela).toMatch(/<td>Anterior: [^<]+\. Posterior: [^<]+\.<\/td>/);
    // Ausência de um lado aparece como ausência, sem copiar o valor do outro lado.
    const doc = html(AB(), (v) => {
      const item = v.itens.find((i) => i.id === 'c1');
      if (item) item.gravidade = { base: 'alta', atual: null };
    });
    expect(tabelaDeItens(doc)).toContain(
      '<td>Anterior: alta. Posterior: sem gravidade registrada.</td>',
    );
  });

  it('links de evidência têm nome calculado com o texto visível, o item e a regra', () => {
    const doc = html(AB());
    const links = [
      ...doc.matchAll(/<a href="#([^"]+)" data-evidencia aria-label="([^"]+)">([^<]+)<\/a>/g),
    ];
    expect(links.length).toBe(8);
    const nomes = links.map((m) => m[2] ?? '');
    expect(new Set(nomes).size).toBe(nomes.length);
    for (const m of links) {
      expect(m[2]?.startsWith(m[3] ?? '\u0000')).toBe(true);
    }
    expect(nomes).toContain('Ver evidência da anterior: item c1, regra content-image-alternative');
  });

  it('título de cada lado é focalizável e diz o lado e o item', () => {
    const doc = html(AB());
    expect(doc).toContain('<h4 id="c1-base-titulo" tabindex="-1">Execução anterior · item c1</h4>');
    expect(doc).toContain(
      '<h4 id="c3-atual-titulo" tabindex="-1">Execução posterior · item c3</h4>',
    );
  });

  it('lado sem referência mostra o motivo e tem título focalizável, sem evidência', () => {
    const doc = html(preparar(EXECUCOES.defeitoA, EXECUCOES.amostraReduzidaF));
    expect(doc).toContain(
      '<h4 id="c1-atual-titulo" tabindex="-1">Execução posterior · item c1</h4>',
    );
    expect(doc).toContain('Sem referência nesta execução:');
  });

  it('captura copiada: alt e link de original distinguem lado, item e ocorrência', () => {
    const par = AB();
    const visao = montarVisaoComparacao(par.comparacao, par.runs, par.identidades);
    const ocorrencia = visao.itens.find((i) => i.id === 'c1')?.base?.ocorrencias[0];
    if (!ocorrencia) throw new Error('fixture sem ocorrência em c1 (base)');
    ocorrencia.evidencia.captura = { src: 'capturas/ok.png', destaque: null };
    const doc = renderizarComparacao(visao, {
      capturasDisponiveis: new Set([chaveCaptura('base', 'capturas/ok.png')]),
    });
    const alt = `Captura da execução anterior, item c1, ocorrência ${ocorrencia.occurrenceId}`;
    expect(doc).toContain(`alt="${alt}"`);
    expect(doc).toContain(
      `aria-label="Abrir captura em tamanho original: ${alt.slice('Captura da '.length)}"`,
    );
  });

  it('duas capturas gerais no mesmo lado: alt e links distintos, texto visível no início e sem marcador sensível', () => {
    const par = AB();
    const visao = montarVisaoComparacao(par.comparacao, par.runs, par.identidades);
    // Item com lado posterior sem ocorrência e com evidência geral (o caso que repetia o nome).
    const item = visao.itens.find((i) => i.atual?.ocorrencias.length === 0);
    if (!item?.atual) throw new Error('fixture sem lado posterior sem ocorrência');
    // Lado sem ocorrências: duas evidências gerais com captura, a mesma base e um marcador sensível
    // no texto da reprodução (entrada, não nome).
    const base = item.atual.evidencias[0];
    if (!base) throw new Error('fixture sem evidência geral no lado posterior');
    const marcador = 'MARCADOR-SENSIVEL-ENTRADA';
    item.atual.ocorrencias = [];
    item.atual.evidencias = ['geral-a.png', 'geral-b.png'].map((src) => ({
      ...base,
      reproducao: `${base.reproducao} ${marcador}`,
      captura: { src: `capturas/${src}`, destaque: null },
    }));
    const doc = renderizarComparacao(visao, {
      capturasDisponiveis: new Set([
        chaveCaptura('atual', 'capturas/geral-a.png'),
        chaveCaptura('atual', 'capturas/geral-b.png'),
      ]),
    });
    const secao =
      new RegExp(`<section id="${item.id}-atual"[\\s\\S]*?</section>`).exec(doc)?.[0] ?? '';
    expect(secao).not.toBe('');
    const imagens = [...secao.matchAll(/<img src="([^"]+)" alt="([^"]+)"/g)];
    const links = [
      ...secao.matchAll(
        /<a href="([^"]+)" aria-label="([^"]+)">Abrir captura em tamanho original<\/a>/g,
      ),
    ];
    expect(imagens).toHaveLength(2);
    expect(links).toHaveLength(2);
    const alts = imagens.map((m) => m[2] ?? '');
    const nomes = links.map((m) => m[2] ?? '');
    expect(new Set(alts).size).toBe(2);
    expect(new Set(nomes).size).toBe(2);
    expect(new Set(imagens.map((m) => m[1])).size).toBe(2);
    expect(alts[0]).toContain('evidência geral 1 da unidade');
    expect(alts[1]).toContain('evidência geral 2 da unidade');
    for (const m of links) {
      expect(m[2]?.startsWith('Abrir captura em tamanho original')).toBe(true);
    }
    // Nomes calculados: nenhum traz o marcador, a URL ou o caminho da captura.
    for (const nome of [...alts, ...nomes]) {
      expect(nome).not.toContain(marcador);
      expect(nome).not.toContain('capturas/');
      expect(nome).not.toContain('http');
    }
    expect(secao).toContain(marcador);
  });

  it('filtros explicam o escopo, a presença por execução e que os totais são globais', () => {
    const doc = html(AB());
    expect(doc).toContain('id="ajuda-filtros"');
    expect(doc).toContain('não mudam com os filtros');
    expect(doc).toContain('aria-describedby="ajuda-presenca"');
    expect(doc).toContain('Não é a quantidade de ocorrências.');
    expect(doc).toContain('Itens no comparativo: 4.');
  });

  it('a visão técnica não usa seta nem travessão para gravidade; o rótulo de variante explica a query', () => {
    const doc = html(AB());
    expect(doc).not.toContain('Gravidade anterior → posterior');
    expect(doc).toContain('Detalhes e evidências do item c1');
  });
});

describe('HTML do comparativo: resumo para copiar', () => {
  const visaoDe = (par: ReturnType<typeof preparar>) =>
    montarVisaoComparacao(par.comparacao, par.runs, par.identidades);

  it('defeitoA para corrigidoB: números, denominador e contagem por item, sem virar duas correções', () => {
    const visao = visaoDe(AB());
    const resumo = textoResumoComparacao(visao);
    // Resolvidos 2 são a mesma regra na mesma página, desktop e mobile: a contagem é por item.
    expect(resumo).toContain('Transições confirmadas: 2. Itens comparados: 4.');
    expect(resumo).toContain(
      'Resolvidos na verificação comparada: 2. Novos: 0. Persistentes: 0. Não comparáveis: 2. Não verificados: 0.',
    );
    expect(resumo).toContain(
      'A contagem é por item comparado (regra, página, estado e viewport), não por correção independente.',
    );
    expect(resumo).toContain('Unidades verificadas nos dois lados: 8 de 20 unidades cruzadas.');
    expect(resumo).toContain(
      'Páginas comuns às duas amostras: 5. Só na anterior: 0. Só na posterior: 0.',
    );
    expect(resumo).toContain('não há percentual de melhora');
    expect(resumo).toContain('não declara conformidade WCAG');
    expect(resumo).not.toContain('%');
    // O campo selecionável traz exatamente esse texto, com rótulo, botão e região de status.
    const doc = renderizarComparacao(visao, { capturasDisponiveis: new Set() });
    expect(doc).toContain('<label for="resumo-texto">Resumo da comparação</label>');
    expect(doc).toContain(
      '<textarea id="resumo-texto" readonly rows="10" spellcheck="false" aria-describedby="resumo-estado">',
    );
    expect(doc).toContain('<button type="button" id="resumo-copiar" hidden>Copiar resumo</button>');
    expect(doc).toContain(
      '<p id="resumo-estado" role="status" aria-live="polite" aria-atomic="true"></p>',
    );
    const campo = /<textarea id="resumo-texto"[^>]*>([\s\S]*?)<\/textarea>/.exec(doc)?.[1] ?? '';
    expect(campo).toBe(resumo);
  });

  it('defeitoD para amostraReduzidaF: zero transições e página ausente não viram aprovação', () => {
    const visao = visaoDe(preparar(EXECUCOES.defeitoD, EXECUCOES.amostraReduzidaF));
    const resumo = textoResumoComparacao(visao);
    expect(resumo).toContain('Transições confirmadas: 0. Itens comparados: 4.');
    expect(resumo).toContain(
      'Resolvidos na verificação comparada: 0. Novos: 0. Persistentes: 0. Não comparáveis: 0. Não verificados: 4.',
    );
    expect(resumo).toContain('Unidades verificadas nos dois lados: 2 de 8 unidades cruzadas.');
    expect(resumo).toContain(
      'Páginas comuns às duas amostras: 2. Só na anterior: 3. Só na posterior: 0.',
    );
    expect(resumo).toContain('não são aprovações');
    expect(resumo).not.toMatch(/aprovad|corrigid/i);
  });

  it('nenhum texto vindo do site entra no resumo, nem com a visão alterada', () => {
    for (const par of [AB(), preparar(EXECUCOES.defeitoD, EXECUCOES.amostraReduzidaF)]) {
      const visao = visaoDe(par);
      const antes = textoResumoComparacao(visao);
      const marcador = 'MARCADOR-DO-SITE-RESUMO';
      visao.origem = `https://exemplo.invalid/${marcador}`;
      for (const item of visao.itens) {
        item.pageUrl = `https://exemplo.invalid/${marcador}`;
        item.regraTitulo = marcador;
      }
      const resumo = textoResumoComparacao(visao);
      expect(resumo).toBe(antes);
      for (const proibido of [
        marcador,
        'exemplo.invalid',
        '127.0.0.1',
        'sem-lang',
        'imagens-sem-alt',
        'content-page-language',
        'content-image-alternative',
        visao.execucoes.base.runId,
        visao.execucoes.atual.runId,
      ]) {
        expect(resumo).not.toContain(proibido);
      }
    }
  });

  it('zero unidades verificadas: o resumo declara inconclusão total', () => {
    const base = lerRun(EXECUCOES.defeitoA);
    const atual = zerarExecucao(lerRun(EXECUCOES.corrigidoB));
    const resultado = compararAuditorias({
      base: lerTexto(EXECUCOES.defeitoA),
      atual: JSON.stringify(atual),
    });
    if (!resultado.ok) throw new Error('par inconclusivo recusado');
    const visao = montarVisaoComparacao(
      parseComparacao(JSON.parse(JSON.stringify(resultado.comparacao))),
      { base, atual },
      resultado.identidades,
    );
    const resumo = textoResumoComparacao(visao);
    expect(resumo).toContain(
      'Comparação inteiramente inconclusiva: nenhuma unidade foi verificada nos dois lados. Não há correções verificadas.',
    );
    expect(resumo).toContain('Transições confirmadas: 0.');
  });
});
