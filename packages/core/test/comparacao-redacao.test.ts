import { describe, expect, it } from 'vitest';
import {
  compararAuditorias,
  ComparacaoSchema,
  construirIdentidades,
  ErroRedacaoComparacao,
  parseComparacao,
  redigirComparacao,
  redigirUrlCompartilhavel,
  serializarComparacao,
  type AuditRun,
  type Comparacao,
  type MapaIdentidades,
} from '@validador/core';
import {
  duplicarPagina,
  EXECUCOES,
  lerRun,
  lerTexto,
  parOpostoPorQuery,
  recalcular,
  textosDe,
} from './comparacao-helpers.js';

/* Vetores de redação de URL no comparison.json copiável (query, fragmento, credenciais e
 * dados sensíveis no caminho, com a mesma família de padrões do HTML). */
describe('redação de URL do comparison.json compartilhável', () => {
  it.each([
    ['https://exemplo.test/a?token=abc123', 'https://exemplo.test/a'],
    ['https://exemplo.test/a?b=2&a=1&a=0', 'https://exemplo.test/a'],
    ['https://exemplo.test/rota#/secao', 'https://exemplo.test/rota'],
    ['https://exemplo.test/a?x=1#y', 'https://exemplo.test/a'],
    ['https://exemplo.test/', 'https://exemplo.test/'],
    ['https://exemplo.test/produtos/camiseta', 'https://exemplo.test/produtos/camiseta'],
    ['https://exemplo.test:8443/a/b', 'https://exemplo.test:8443/a/b'],
  ])('%s → %s', (entrada, esperada) => {
    expect(redigirUrlCompartilhavel(entrada)).toBe(esperada);
  });

  it.each([
    [
      'https://exemplo.test/contato/ana@exemplo.test',
      'https://exemplo.test/contato/redigido-email',
    ],
    ['https://exemplo.test/cpf/123.456.789-09', 'https://exemplo.test/cpf/redigido-cpf'],
    [
      'https://exemplo.test/reset/9f8e7d6c5b4a39281706f5e4',
      'https://exemplo.test/reset/redigido-segredo',
    ],
    [
      'https://exemplo.test/confirma/eyJhbGciOi.abcdefgh.ijklmnop',
      'https://exemplo.test/confirma/redigido-segredo',
    ],
    ['https://exemplo.test/%40ana@exemplo.test', 'https://exemplo.test/redigido-email'],
    // Política 1.3.0 (regressão do PR #62): segredo com hífen e telefone formatado com prefixo.
    [
      'https://exemplo.test/reset/secret-1234567890-abcd',
      'https://exemplo.test/reset/redigido-segredo',
    ],
    [
      'https://exemplo.test/contato/telefone-1191234-5678',
      'https://exemplo.test/contato/telefone-redigido-telefone',
    ],
    [
      'https://exemplo.test/contato/telefone-1191234-5678/ana@exemplo.test',
      'https://exemplo.test/contato/telefone-redigido-telefone/redigido-email',
    ],
    // Hífen codificado (%2D, em qualquer caixa) é o mesmo separador: não pode esconder o dado.
    [
      'https://exemplo.test/contato/telefone%2D1191234%2D5678',
      'https://exemplo.test/contato/telefone%2Dredigido-telefone',
    ],
    [
      'https://exemplo.test/contato/telefone%2d1191234%2d5678',
      'https://exemplo.test/contato/telefone%2dredigido-telefone',
    ],
    [
      'https://exemplo.test/contato/telefone-1191234%2D5678',
      'https://exemplo.test/contato/telefone-redigido-telefone',
    ],
    [
      'https://exemplo.test/contato/telefone%2D%2B55%2D11%2D91234%2D5678',
      'https://exemplo.test/contato/telefone%2Dredigido-telefone',
    ],
    [
      'https://exemplo.test/contato/%2B55%2D11%2D91234%2D5678',
      'https://exemplo.test/contato/redigido-telefone',
    ],
    [
      'https://exemplo.test/reset/secret%2D1234567890%2Dabcd',
      'https://exemplo.test/reset/redigido-segredo',
    ],
    [
      'https://exemplo.test/reset/secret%2d1234567890-abcd',
      'https://exemplo.test/reset/redigido-segredo',
    ],
  ])('dado sensível no caminho sai: %s', (entrada, esperada) => {
    expect(redigirUrlCompartilhavel(entrada)).toBe(esperada);
  });

  it.each([
    // Nacional: corrido, com separadores e com percent-encoding de espaço e parênteses. Onze dígitos
    // corridos têm a forma de CPF, que é checado antes (como na família do HTML): saem como CPF.
    ['/contato/11912345678', 'redigido-cpf'],
    ['/contato/1191234567', 'redigido-telefone'],
    ['/contato/(11)91234-5678', 'redigido-telefone'],
    ['/contato/11%2091234-5678', 'redigido-telefone'],
    ['/contato/%2811%29%2091234-5678', 'redigido-telefone'],
    ['/contato/11.91234.5678', 'redigido-telefone'],
    ['/contato/11-91234-5678', 'redigido-telefone'],
    // Internacional: com +, com 00 de discagem, percent-encoded e codificado duas vezes.
    ['/contato/+5511912345678', 'redigido-telefone'],
    ['/contato/%2B5511912345678', 'redigido-telefone'],
    ['/contato/%2B55%2011%2091234-5678', 'redigido-telefone'],
    ['/contato/0055%2011%2091234-5678', 'redigido-telefone'],
    ['/contato/%252B5511912345678', 'redigido-telefone'],
    ['/contato/5511912345678', 'redigido-telefone'],
    // Dígitos de largura total, codificados: a normalização NFKC os torna ASCII.
    [`/contato/${encodeURIComponent('１１９１２３４５６７８')}`, 'redigido-cpf'],
  ])('telefone no caminho sai: %s → %s', (caminho, marca) => {
    expect(redigirUrlCompartilhavel(`https://exemplo.test${caminho}`)).toBe(
      `https://exemplo.test/contato/${marca}`,
    );
  });

  it.each([
    '/contato/fale-conosco',
    '/pedido/2026-12-23',
    '/produto/12345',
    '/produto/camiseta-azul-42',
    '/contato/fale%2Dconosco',
    '/produto/camiseta%2Dazul%2D42%2Dalgodao%2Dpremium%2D2026',
  ])('texto que não é telefone permanece: %s', (caminho) => {
    const url = `https://exemplo.test${caminho}`;
    expect(redigirUrlCompartilhavel(url)).toBe(url);
  });

  it('número de 10 ou 11 dígitos sozinho no segmento sai como telefone (falso positivo conhecido)', () => {
    // Um código numérico de 10 dígitos é indistinguível de um telefone nacional sem contexto.
    expect(redigirUrlCompartilhavel('https://exemplo.test/pedido/1234567890')).toBe(
      'https://exemplo.test/pedido/redigido-telefone',
    );
  });

  it('slug legível com hífens e número curto não é tratado como segredo', () => {
    const slug = 'https://exemplo.test/produto/camiseta-azul-42-algodao-premium-2026';
    expect(redigirUrlCompartilhavel(slug)).toBe(slug);
  });

  it('redigir de novo não altera o resultado (idempotente)', () => {
    for (const entrada of [
      'https://exemplo.test/a?token=abc#x',
      'https://exemplo.test/reset/9f8e7d6c5b4a39281706f5e4',
    ]) {
      const uma = redigirUrlCompartilhavel(entrada);
      expect(redigirUrlCompartilhavel(uma)).toBe(uma);
    }
  });

  it('recusa esquema que não é HTTP(S)', () => {
    expect(() => redigirUrlCompartilhavel('ftp://exemplo.test/a')).toThrow();
  });
});

/* Pares reais com URL solicitada alterada: o token chega a todas as seções que mostram URL. */
function comTokenNaQuery(run: AuditRun, token: string): AuditRun {
  const c = structuredClone(run);
  for (const pagina of c.sampledPages) {
    pagina.requestedUrl = `${pagina.requestedUrl}?token=${token}&ordem=1#secao-${token}`;
    for (const carregamento of pagina.loads) {
      if (carregamento.finalUrl !== null) {
        carregamento.finalUrl = `${carregamento.finalUrl}?token=${token}#secao-${token}`;
      }
    }
  }
  return c;
}

const TOKEN = 'SEGREDO-sintetico-9f8e7d6c5b4a3928';

describe('comparison.json redigido preserva a comparação e a forma do contrato', () => {
  const base = comTokenNaQuery(lerRun(EXECUCOES.defeitoA), TOKEN);
  const atual = comTokenNaQuery(lerRun(EXECUCOES.corrigidoB), TOKEN);
  const entrada = {
    base: JSON.stringify(recalcular(base)),
    atual: JSON.stringify(recalcular(atual)),
  };
  const resultado = compararAuditorias(entrada);
  if (!resultado.ok) throw new Error(JSON.stringify(resultado.diagnosticos));
  const completa: Comparacao = resultado.comparacao;
  const { identidades } = resultado;

  it('a comparação interna ainda usa a URL completa (o pareamento não muda)', () => {
    expect(completa.itens.some((i) => i.pageUrl.includes(TOKEN))).toBe(true);
  });

  it('o artefato serializado não contém query, fragmento nem o token', () => {
    const texto = serializarComparacao(completa, identidades);
    expect(texto).not.toContain(TOKEN);
    expect(texto).not.toContain('?token');
    expect(texto).not.toContain('#secao');
    expect(texto).not.toContain('ordem=1');
  });

  it('o artefato redigido passa pelo contrato compartilhável e reserializa igual', () => {
    const texto = serializarComparacao(completa, identidades);
    const dados = JSON.parse(texto) as unknown;
    expect(() => parseComparacao(dados)).not.toThrow();
    expect(serializarComparacao(parseComparacao(dados), mapaPublico(parseComparacao(dados)))).toBe(
      texto,
    );
  });

  it('só as URLs mudam: status, motivos, referências, escopo e resumo são os mesmos', () => {
    const redigido = redigirComparacao(completa, identidades);
    // Sem as URLs de página, o restante do artefato é idêntico ao da comparação interna.
    const semUrl = (c: Comparacao) => ({
      ...c,
      itens: c.itens.map(({ pageUrl: _p, ...resto }) => resto),
      escopo: { ...c.escopo, paginas: { comuns: c.escopo.paginas.comuns } },
    });
    expect(semUrl(redigido)).toEqual(semUrl(completa));
    expect(redigido.itens.map((i) => i.status)).toEqual(completa.itens.map((i) => i.status));
    expect(redigido.itens.map((i) => i.motivos)).toEqual(completa.itens.map((i) => i.motivos));
    expect(redigido.resumo).toEqual(completa.resumo);
  });

  it('o artefato redigido é um contrato válido mesmo quando o token estava só na query', () => {
    expect(ComparacaoSchema.safeParse(redigirComparacao(completa, identidades)).success).toBe(true);
    for (const item of redigirComparacao(completa, identidades).itens) {
      expect(item.pageUrl).toBe(redigirUrlCompartilhavel(item.pageUrl));
    }
  });
});

/* Regressão do PR #62 (head c8cfa1c): o comparison.json serializado deixava telefone%2D1191234%2D5678
 * intacto. O teste checa os bytes gravados, não só a função de redação. */
describe('comparison.json serializado não contém telefone ou segredo com hífen codificado', () => {
  const comCaminho = (caminho: string): string => {
    const sufixar = (run: AuditRun): AuditRun => {
      const c = structuredClone(run);
      for (const pagina of c.sampledPages) pagina.requestedUrl = `${pagina.requestedUrl}${caminho}`;
      return recalcular(c);
    };
    const r = compararAuditorias({
      base: JSON.stringify(sufixar(lerRun(EXECUCOES.defeitoA))),
      atual: JSON.stringify(sufixar(lerRun(EXECUCOES.corrigidoB))),
    });
    if (!r.ok) throw new Error('fixture inválida');
    return serializarComparacao(r.comparacao, r.identidades);
  };

  it.each([
    ['/contato/telefone%2D1191234%2D5678', '1191234', 'telefone%2Dredigido-telefone'],
    ['/contato/telefone%2d1191234%2d5678', '1191234', 'telefone%2dredigido-telefone'],
    ['/contato/telefone-1191234%2D5678', '1191234', 'telefone-redigido-telefone'],
    ['/reset/secret%2D1234567890%2Dabcd', '1234567890', 'redigido-segredo'],
  ])('%s sai do JSON gravado', (caminho, digitos, esperado) => {
    const texto = comCaminho(caminho);
    expect(texto).not.toContain(digitos);
    expect(texto).toContain(esperado);
    expect(() => parseComparacao(JSON.parse(texto) as unknown)).not.toThrow();
  });
});

describe('colisão de identidade após a redação é recusada, nunca resumida', () => {
  /* Política 1.4.0: páginas que só diferem na query deixam de ser recusadas e recebem alias público
   * (/~variante-N). A recusa continua valendo para colisões que não são só de query (ver abaixo). */
  it('duas páginas que só diferem na query ganham aliases distintos (política 1.4.0)', () => {
    const base = recalcular(duplicarPagina(lerRun(EXECUCOES.defeitoA), 'p1', 'p9'));
    const copia = base.sampledPages.find((p) => p.pageId === 'p9');
    if (!copia) throw new Error('fixture sem a cópia');
    copia.requestedUrl = `${copia.requestedUrl}?pagina=2`;
    const entrada = { base: JSON.stringify(base), atual: lerTexto(EXECUCOES.corrigidoB) };
    const r = compararAuditorias(entrada);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const url = urlDaPagina(lerRun(EXECUCOES.defeitoA), 'p1');
    expect(r.identidades.get(url)?.variante).toBe(1);
    expect(r.identidades.get(`${url}?pagina=2`)?.variante).toBe(2);
  });

  /* Página comum às duas execuções sem nenhum item: o artefato guarda só a contagem, então a colisão
   * com uma página exclusiva precisa ser verificada sobre a união de todas as páginas amostradas. */
  const urlPrimeira = (run: AuditRun) => {
    const p = run.sampledPages.find((x) => x.pageId === 'p1');
    if (!p) throw new Error('fixture sem p1');
    return p.requestedUrl;
  };
  const semItens = (run: AuditRun, pageId: string): AuditRun => {
    const c = structuredClone(run);
    const removidas = new Set(
      c.executionPlan.units.filter((u) => u.pageId === pageId).map((u) => u.unitId),
    );
    c.executionPlan.units = c.executionPlan.units.filter((u) => !removidas.has(u.unitId));
    c.results = c.results.filter((r) => !removidas.has(r.unitId));
    c.groupedFindings = [];
    return recalcular(c);
  };
  const comExclusiva = (run: AuditRun, url: string): AuditRun => {
    const c = structuredClone(run);
    const base = c.sampledPages.find((p) => p.pageId === 'p1');
    if (!base) throw new Error('fixture sem p1');
    c.sampledPages.push({ ...structuredClone(base), pageId: 'p9', requestedUrl: url });
    return recalcular(c);
  };

  it('comum sem itens e exclusiva da atual só com outra query: aceitas, com alias (política 1.4.0)', () => {
    const origem = lerRun(EXECUCOES.defeitoA);
    const url = urlPrimeira(origem);
    const entrada = {
      base: JSON.stringify(semItens(origem, 'p1')),
      atual: JSON.stringify(
        comExclusiva(semItens(lerRun(EXECUCOES.corrigidoB), 'p1'), `${url}?x=1`),
      ),
    };
    const r = compararAuditorias(entrada);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const publica = redigirComparacao(r.comparacao, r.identidades);
    expect(publica.escopo.paginas.comuns).toBe(r.comparacao.escopo.paginas.comuns);
    expect(publica.escopo.paginas.somenteAtual).toEqual([r.identidades.get(`${url}?x=1`)?.url]);
    expect(publica.escopo.paginas.somenteBase).toEqual([]);
  });

  it('comum sem itens e exclusiva da base só com outra query: aceitas, com alias (política 1.4.0)', () => {
    const origem = lerRun(EXECUCOES.defeitoA);
    const url = urlPrimeira(origem);
    const entrada = {
      base: JSON.stringify(comExclusiva(semItens(origem, 'p1'), `${url}?x=1`)),
      atual: JSON.stringify(semItens(lerRun(EXECUCOES.corrigidoB), 'p1')),
    };
    const r = compararAuditorias(entrada);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const publica = redigirComparacao(r.comparacao, r.identidades);
    expect(publica.escopo.paginas.somenteBase).toEqual([r.identidades.get(`${url}?x=1`)?.url]);
    expect(publica.escopo.paginas.somenteAtual).toEqual([]);
  });

  it('controle: a mesma página exclusiva sem colisão é aceita', () => {
    const origem = lerRun(EXECUCOES.defeitoA);
    const url = urlPrimeira(origem);
    const entrada = {
      base: JSON.stringify(semItens(origem, 'p1')),
      atual: JSON.stringify(
        comExclusiva(semItens(lerRun(EXECUCOES.corrigidoB), 'p1'), `${url}/outra`),
      ),
    };
    expect(compararAuditorias(entrada).ok).toBe(true);
  });
});

/** Mapa de um comparison.json já público: cada URL vale para si mesma (reserializar não altera nada). */
const mapaPublico = (c: Comparacao): MapaIdentidades => {
  const urls = [
    ...c.itens.map((i) => i.pageUrl),
    ...c.escopo.paginas.somenteBase,
    ...c.escopo.paginas.somenteAtual,
  ];
  return new Map(urls.map((url) => [url, { url, variante: null }]));
};

const urlDaPagina = (run: AuditRun, pageId: string): string => {
  const p = run.sampledPages.find((x) => x.pageId === pageId);
  if (!p) throw new Error(`fixture sem ${pageId}`);
  return p.requestedUrl;
};

/** Páginas que só diferem na query, com a mesma URL base e o mesmo plano de unidades. */
const comQueryNaCopia = (run: AuditRun, query: string): AuditRun => {
  const c = duplicarPagina(run, 'p1', 'p9');
  const copia = c.sampledPages.find((p) => p.pageId === 'p9');
  if (!copia) throw new Error('fixture sem a cópia');
  copia.requestedUrl = `${copia.requestedUrl}${query}`;
  return recalcular(c);
};

describe('páginas que diferem só pela query: alias público (política 1.4.0)', () => {
  const B = 'https://exemplo.test/loja';

  it('estados opostos por URL completa: a página sem query é resolvida e a com query tem item novo', () => {
    const { base, atual } = parOpostoPorQuery('?pagina=2');
    const r = compararAuditorias({ base: JSON.stringify(base), atual: JSON.stringify(atual) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const url = urlDaPagina(lerRun(EXECUCOES.defeitoA), 'p1');
    const aliasSem = r.identidades.get(url)?.url;
    const aliasCom = r.identidades.get(`${url}?pagina=2`)?.url;
    expect(aliasSem).toBeDefined();
    expect(aliasCom).toBeDefined();
    expect(aliasSem).not.toBe(aliasCom);
    const pub = redigirComparacao(r.comparacao, r.identidades);
    const deAlias = (alias: string | undefined) => pub.itens.filter((i) => i.pageUrl === alias);
    const resumoDe = (itens: Comparacao['itens']) =>
      itens.map((i) => ({
        checkId: i.checkId,
        stateId: i.stateId,
        viewportId: i.viewportId,
        status: i.status,
        motivos: i.motivos,
        baseRef: i.baseRef ?? null,
        atualRef: i.atualRef ?? null,
      }));

    // Sem query: a mesma página, nos mesmos estados, que a comparação A→B sem a cópia.
    const referencia = compararAuditorias({
      base: lerTexto(EXECUCOES.defeitoA),
      atual: lerTexto(EXECUCOES.corrigidoB),
    });
    if (!referencia.ok) throw new Error('referência recusada');
    const daReferencia = redigirComparacao(referencia.comparacao, referencia.identidades).itens;
    expect(resumoDe(deAlias(aliasSem))).toEqual(
      resumoDe(daReferencia.filter((i) => i.pageUrl === redigirUrlCompartilhavel(url))),
    );
    const semQuery = deAlias(aliasSem).filter((i) => i.checkId === 'content-page-language');
    expect(semQuery.map((i) => [i.stateId, i.viewportId, i.status])).toEqual([
      ['loaded', 'desktop', 'resolved'],
      ['loaded', 'mobile', 'resolved'],
    ]);
    for (const i of semQuery) {
      expect(i.baseRef?.unitId).toBe(`content-page-language::p1::${i.stateId}::${i.viewportId}`);
      expect(i.baseRef?.occurrenceIds.length).toBe(1);
      expect(i.atualRef?.occurrenceIds).toEqual([]);
    }

    // Com query: o mesmo caminho, com resultados opostos. Item novo, referenciado só pela posterior.
    const comQuery = deAlias(aliasCom).filter((i) => i.checkId === 'content-page-language');
    expect(comQuery.map((i) => [i.stateId, i.viewportId, i.status])).toEqual([
      ['loaded', 'desktop', 'new'],
      ['loaded', 'mobile', 'new'],
    ]);
    for (const i of comQuery) {
      expect(i.atualRef?.unitId).toBe(`content-page-language::p9::${i.stateId}::${i.viewportId}`);
      expect(i.atualRef?.occurrenceIds.length).toBe(1);
      expect(i.baseRef?.occurrenceIds).toEqual([]);
    }
    // Os dois aliases não compartilham nenhuma referência de unidade.
    const unidades = (itens: Comparacao['itens']) =>
      itens.flatMap((i) => [i.baseRef?.unitId, i.atualRef?.unitId]).filter(Boolean);
    expect(unidades(deAlias(aliasSem)).some((u) => unidades(deAlias(aliasCom)).includes(u))).toBe(
      false,
    );
  });

  it('o artefato publica só aliases: sem query, sem o token e reserializa igual', () => {
    const r = compararAuditorias({
      base: JSON.stringify(comQueryNaCopia(lerRun(EXECUCOES.defeitoA), '?token=abc123')),
      atual: JSON.stringify(comQueryNaCopia(lerRun(EXECUCOES.corrigidoB), '?token=abc123')),
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const texto = serializarComparacao(r.comparacao, r.identidades);
    expect(texto).not.toContain('token');
    expect(texto).not.toContain('abc123');
    expect(texto).toContain('~variante-2');
    expect(serializarComparacao(r.comparacao, r.identidades)).toBe(texto);
    expect(() => parseComparacao(JSON.parse(texto) as unknown)).not.toThrow();
  });

  it('identidade de entrada: query vazia, ausente, repetida, em outra ordem ou caixa são URLs distintas', () => {
    const urls = [B, `${B}?`, `${B}?a=1&a=2`, `${B}?a=2&a=1`, `${B}?A=1&a=2`, `${B}?a=1&a=1`];
    const mapa = construirIdentidades(urls);
    const publicas = urls.map((u) => mapa.get(u)?.url);
    expect(new Set(publicas).size).toBe(urls.length);
    for (const [i, publica] of publicas.entries()) {
      expect(publica).toBeDefined();
      expect(publica).not.toContain('?');
      expect(publica).not.toMatch(/a=1|A=1|a=2/);
      expect(mapa.get(urls[i] ?? '')?.variante).toBe(i + 1);
    }
  });

  it('alias reservado: caminho legítimo igual ao primeiro sufixo não é reutilizado', () => {
    const real = `${B}/~variante-1`;
    const mapa = construirIdentidades([B, `${B}?x=1`, real]);
    expect(mapa.get(real)).toEqual({ url: real, variante: null });
    expect(mapa.get(B)?.url).toBe(`${B}/~variante-2`);
    expect(mapa.get(`${B}?x=1`)?.url).toBe(`${B}/~variante-3`);
  });

  it('alias de raiz não duplica a barra e a numeração depende só da ordem de primeira aparição', () => {
    const mapa = construirIdentidades([`${B}/`, `${B}/?x=1`]);
    expect(mapa.get(`${B}/`)?.url).toBe(`${B}/~variante-1`);
    expect(mapa.get(`${B}/?x=1`)?.url).toBe(`${B}/~variante-2`);
    const raiz = construirIdentidades(['https://exemplo.test/', 'https://exemplo.test/?q=1']);
    expect(raiz.get('https://exemplo.test/')?.url).toBe('https://exemplo.test/~variante-1');
  });

  it('permutação dos arrays de páginas com os mesmos IDs produz os mesmos aliases e bytes', () => {
    const embaralhar = (run: AuditRun): AuditRun => {
      const c = structuredClone(run);
      c.sampledPages.reverse();
      c.executionPlan.units.reverse();
      c.results.reverse();
      return c;
    };
    const base = comQueryNaCopia(lerRun(EXECUCOES.defeitoA), '?pagina=2');
    const atual = comQueryNaCopia(lerRun(EXECUCOES.corrigidoB), '?pagina=2');
    const original = compararAuditorias({
      base: JSON.stringify(base),
      atual: JSON.stringify(atual),
    });
    const permutada = compararAuditorias({
      base: JSON.stringify(embaralhar(base)),
      atual: JSON.stringify(embaralhar(atual)),
    });
    if (!original.ok || !permutada.ok) throw new Error('par recusado');
    expect(serializarComparacao(permutada.comparacao, permutada.identidades)).toBe(
      serializarComparacao(original.comparacao, original.identidades),
    );
  });

  it('alias ou página de outra forma não entram como entrada original na redação', () => {
    const r = compararAuditorias({
      base: JSON.stringify(comQueryNaCopia(lerRun(EXECUCOES.defeitoA), '?pagina=2')),
      atual: lerTexto(EXECUCOES.corrigidoB),
    });
    if (!r.ok) throw new Error('par recusado');
    const url = urlDaPagina(lerRun(EXECUCOES.defeitoA), 'p1');
    const alias = r.identidades.get(url)?.url ?? '';
    const forjada = structuredClone(r.comparacao);
    forjada.itens[0]!.pageUrl = alias;
    expect(() => redigirComparacao(forjada, new Map())).toThrow();
    expect(redigirUrlCompartilhavel(alias)).toBe(alias);
  });

  it('colisão por fragmento não é alias: recusada com ErroRedacaoComparacao', () => {
    expect(() => construirIdentidades([B, `${B}#secao`])).toThrow(ErroRedacaoComparacao);
    expect(() => construirIdentidades([`${B}?x=1`, `${B}?x=2#f`])).toThrow(ErroRedacaoComparacao);
    expect(() => construirIdentidades([`${B}#a`, `${B}#b`])).toThrow(ErroRedacaoComparacao);
  });

  it('colisão por caminho com redação de dado sensível não é alias: recusada', () => {
    const caminho = (n: string) => `https://exemplo.test/telefone-1191234-567${n}`;
    expect(() => construirIdentidades([caminho('8'), caminho('9')])).toThrow(ErroRedacaoComparacao);
    expect(() => construirIdentidades([caminho('8'), `${caminho('9')}?x=1`])).toThrow(
      ErroRedacaoComparacao,
    );
  });

  it('colisão mista (query e fragmento) é recusada e a mensagem usa só a URL redigida', () => {
    try {
      construirIdentidades([`${B}?x=1`, `${B}?x=2`, `${B}#f`]);
      throw new Error('deveria recusar');
    } catch (erro) {
      expect(erro).toBeInstanceOf(ErroRedacaoComparacao);
      expect((erro as Error).message).toContain(B);
      expect((erro as Error).message).not.toContain('?');
      expect((erro as Error).message).not.toContain('#');
    }
  });
});

describe('contrato rejeita comparison.json copiável que ainda tenha URL sensível', () => {
  const real = () => {
    const r = compararAuditorias({
      base: lerTexto(EXECUCOES.defeitoA),
      atual: lerTexto(EXECUCOES.corrigidoB),
    });
    if (!r.ok) throw new Error('fixture inválida');
    return structuredClone(redigirComparacao(r.comparacao, r.identidades));
  };

  it('token em query de página (política 1.1.0) é rejeitado', () => {
    const c = real();
    const item = c.itens[0];
    if (!item) throw new Error('fixture vazia');
    item.pageUrl = `${item.pageUrl}?token=${TOKEN}`;
    expect(() => parseComparacao(c as unknown)).toThrow();
  });

  it('fragmento em página e em páginas somente da base (política 1.1.0) são rejeitados', () => {
    const c = real();
    const item = c.itens[0];
    if (!item) throw new Error('fixture vazia');
    item.pageUrl = `${item.pageUrl}#${TOKEN}`;
    expect(() => parseComparacao(c as unknown)).toThrow();
  });

  it('página somente da base com credencial na URL é rejeitada', () => {
    const c = real();
    c.escopo.paginas.somenteBase = ['https://usuario:senha@exemplo.test/a'];
    expect(() => parseComparacao(c as unknown)).toThrow();
  });

  it('artefato de política 1.0.0 (anterior à redação) ainda é lido, sem a garantia de redação', () => {
    // Forma antiga: URLs completas com query, como a CLI gravava antes da redação.
    const r = compararAuditorias({
      base: JSON.stringify(recalcular(comTokenNaQuery(lerRun(EXECUCOES.defeitoA), TOKEN))),
      atual: JSON.stringify(recalcular(comTokenNaQuery(lerRun(EXECUCOES.corrigidoB), TOKEN))),
    });
    if (!r.ok) throw new Error('fixture inválida');
    const legado = { ...r.comparacao, policyVersion: '1.0.0' as const };
    expect(() => parseComparacao(legado as unknown)).not.toThrow();
    expect(() => parseComparacao({ ...legado, policyVersion: '1.4.0' })).toThrow();
  });

  it('artefato de política 1.1.0 (redação de URLs, sem formato de ambiente) também é lido pelo contrato', () => {
    // A recusa da política anterior fica para o relatório, que indica gerar de novo pela CLI.
    const r = compararAuditorias({
      base: JSON.stringify(recalcular(comTokenNaQuery(lerRun(EXECUCOES.defeitoA), TOKEN))),
      atual: JSON.stringify(recalcular(comTokenNaQuery(lerRun(EXECUCOES.corrigidoB), TOKEN))),
    });
    if (!r.ok) throw new Error('fixture inválida');
    const legado = { ...r.comparacao, policyVersion: '1.1.0' as const };
    expect(() => parseComparacao(legado as unknown)).not.toThrow();
    expect(() => parseComparacao({ ...legado, policyVersion: '1.4.0' })).toThrow();
  });
});

/* Valores livres do ambiente vêm do insumo (não confiável). Só o campo divergente e valores de
 * formato estrito saem; a comparabilidade continua decidida pelos valores completos. */
const MARCADOR_AMBIENTE = 'MARCADOR-SINTETICO-ambiente-4b2e';

function ambienteAlterado(alterar: (env: AuditRun['environment']) => void) {
  const atual = lerRun(EXECUCOES.corrigidoB);
  alterar(atual.environment);
  const resultado = compararAuditorias({
    base: lerTexto(EXECUCOES.defeitoA),
    atual: JSON.stringify(atual),
  });
  if (!resultado.ok) throw new Error(JSON.stringify(resultado.diagnosticos));
  return { comparacao: resultado.comparacao, identidades: resultado.identidades };
}

describe('ambiente publica só o campo divergente e valor de formato estrito', () => {
  it('userAgent com marcador: o campo aparece, os valores são omitidos e o marcador não sai', () => {
    const { comparacao: c, identidades } = ambienteAlterado((env) => {
      env.userAgent = `Mozilla/5.0 (X11) ${MARCADOR_AMBIENTE}`;
    });
    expect(c.ambiente.comparavel).toBe(false);
    expect(c.ambiente.diferencas).toEqual([
      { campo: 'navegador.userAgent', base: '[omitido]', atual: '[omitido]' },
    ]);
    const texto = serializarComparacao(c, identidades);
    expect(texto).not.toContain(MARCADOR_AMBIENTE);
    expect(textosDe(JSON.parse(texto))).not.toContainEqual(
      expect.stringContaining(MARCADOR_AMBIENTE),
    );
  });

  it('texto livre de política de autoplay nunca é publicado, mesmo sem marcador', () => {
    const { comparacao: c, identidades } = ambienteAlterado((env) => {
      env.autoplayPolicy = 'Política livre do insumo, sem marcador';
    });
    expect(c.ambiente.diferencas).toEqual([
      expect.objectContaining({ campo: 'politicaAutoplay', base: '[omitido]', atual: '[omitido]' }),
    ]);
    expect(serializarComparacao(c, identidades)).not.toContain('Política livre');
  });

  it('valor fora do formato do campo é omitido; o mesmo campo com formato válido é publicado', () => {
    const { comparacao: invalido } = ambienteAlterado((env) => {
      env.platform = `linux-x64 ${MARCADOR_AMBIENTE}`;
    });
    expect(invalido.ambiente.diferencas).toEqual([
      { campo: 'plataforma', base: 'linux-x64', atual: '[omitido]' },
    ]);
    const { comparacao: valido } = ambienteAlterado((env) => {
      env.browser.version = '999.0.0.0';
    });
    expect(valido.ambiente.diferencas).toEqual([
      { campo: 'navegador.versao', base: '159.0.8154.6', atual: '999.0.0.0' },
    ]);
  });

  it('dois valores completos distintos que viram [omitido] continuam tornando o par não comparável', () => {
    const { comparacao: c } = ambienteAlterado((env) => {
      env.userAgent = `Mozilla/5.0 agente-a ${MARCADOR_AMBIENTE}`;
    });
    expect(c.ambiente.comparavel).toBe(false);
    expect(c.ambiente.diferencas).toHaveLength(1);
  });

  it('o contrato compartilhável rejeita valor livre publicado no lugar da omissão', () => {
    const { comparacao: c, identidades } = ambienteAlterado((env) => {
      env.browser.version = '999.0.0.0';
    });
    const dados = JSON.parse(serializarComparacao(c, identidades)) as Record<string, unknown>;
    const ambiente = dados.ambiente as { diferencas: { campo: string; atual: string }[] };
    const diferenca = ambiente.diferencas.find((d) => d.campo === 'navegador.versao');
    if (!diferenca) throw new Error('fixture sem a diferença');
    diferenca.atual = `999.0.0.0 ${MARCADOR_AMBIENTE}`;
    expect(() => parseComparacao(dados)).toThrow();
  });

  it('o artefato serializado não contém nenhum marcador de valor livre em nenhuma string', () => {
    const { comparacao: c, identidades } = ambienteAlterado((env) => {
      env.userAgent = `Mozilla/5.0 ${MARCADOR_AMBIENTE}`;
      env.autoplayPolicy = `texto ${MARCADOR_AMBIENTE}`;
      env.platform = `plataforma ${MARCADOR_AMBIENTE}`;
    });
    const texto = serializarComparacao(c, identidades);
    for (const valor of textosDe(JSON.parse(texto))) {
      expect(valor).not.toContain(MARCADOR_AMBIENTE);
    }
    expect(texto).not.toContain(MARCADOR_AMBIENTE);
  });
});

/* Regressão do PR #62 (política 1.2.0): segredo com hífen e telefone com prefixo no caminho saíam
 * intactos no comparison.json. Os vetores falham na política anterior e passam na 1.3.0. */
describe('segredo e telefone com hífen no caminho não saem no comparison.json (política 1.3.0)', () => {
  const VETORES: readonly { caminho: string; proibido: string; marca: string }[] = [
    {
      caminho: '/reset/secret-1234567890-abcd',
      proibido: '1234567890-abcd',
      marca: 'redigido-segredo',
    },
    {
      caminho: '/contato/telefone-1191234-5678',
      proibido: '1191234-5678',
      marca: 'telefone-redigido-telefone',
    },
  ];

  const comCaminho = (run: AuditRun, caminho: string): AuditRun => {
    const c = structuredClone(run);
    for (const pagina of c.sampledPages) {
      pagina.requestedUrl = `${pagina.requestedUrl}${caminho}`;
      for (const carregamento of pagina.loads) {
        if (carregamento.finalUrl !== null)
          carregamento.finalUrl = `${carregamento.finalUrl}${caminho}`;
      }
    }
    return recalcular(c);
  };

  it.each(VETORES)('$caminho sai do artefato e a marca aparece', ({ caminho, proibido, marca }) => {
    const r = compararAuditorias({
      base: JSON.stringify(comCaminho(lerRun(EXECUCOES.defeitoA), caminho)),
      atual: JSON.stringify(comCaminho(lerRun(EXECUCOES.corrigidoB), caminho)),
    });
    if (!r.ok) throw new Error(JSON.stringify(r.diagnosticos));
    const texto = serializarComparacao(r.comparacao, r.identidades);
    expect(texto).not.toContain(proibido);
    expect(texto).toContain(marca);
    expect(JSON.parse(texto).policyVersion).toBe('1.5.0');
    expect(() => parseComparacao(JSON.parse(texto))).not.toThrow();
  });
});

/* O JSON inteiro, não só as URLs conhecidas: nenhum texto do artefato pode trazer o número, em
 * nenhuma forma de escrita. Vale para a forma bruta e para a forma decodificada das strings. */
describe('telefone em qualquer forma não sai no comparison.json inteiro', () => {
  const NUMERO = '11987650432';
  const FORMAS = [
    NUMERO,
    `+55${NUMERO}`,
    '+55%2011%2098765-0432',
    '%2811%29%2098765-0432',
    '11%2098765-0432',
    '0055%2011%2098765-0432',
    encodeURIComponent('１１９８７６５０４３２'),
  ];

  it.each(FORMAS)('forma %s não aparece em nenhuma string do JSON', (forma) => {
    const comTelefone = (run: AuditRun) => {
      const c = structuredClone(run);
      const pagina = c.sampledPages.find((p) => p.pageId === 'p1');
      if (!pagina) throw new Error('fixture sem p1');
      const url = new URL(pagina.requestedUrl);
      url.pathname = `/contato/${forma}`;
      pagina.requestedUrl = url.href;
      return JSON.stringify(recalcular(c));
    };
    const resultado = compararAuditorias({
      base: comTelefone(lerRun(EXECUCOES.defeitoA)),
      atual: comTelefone(lerRun(EXECUCOES.corrigidoB)),
    });
    if (!resultado.ok) throw new Error(JSON.stringify(resultado.diagnosticos));
    const texto = serializarComparacao(resultado.comparacao, resultado.identidades);
    expect(texto).toMatch(/redigido-(telefone|cpf)/);
    for (const valor of textosDe(JSON.parse(texto))) {
      expect(valor.replace(/\D/g, '')).not.toContain(NUMERO.slice(2));
      expect(valor).not.toContain(NUMERO);
    }
    expect(texto).not.toContain(forma);
  });
});
