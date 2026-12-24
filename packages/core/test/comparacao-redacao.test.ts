import { describe, expect, it } from 'vitest';
import {
  compararAuditorias,
  ComparacaoSchema,
  ErroRedacaoComparacao,
  parseComparacao,
  redigirComparacao,
  redigirUrlCompartilhavel,
  serializarComparacao,
  type AuditRun,
  type Comparacao,
} from '@validador/core';
import {
  duplicarPagina,
  EXECUCOES,
  lerRun,
  lerTexto,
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

  it('a comparação interna ainda usa a URL completa (o pareamento não muda)', () => {
    expect(completa.itens.some((i) => i.pageUrl.includes(TOKEN))).toBe(true);
  });

  it('o artefato serializado não contém query, fragmento nem o token', () => {
    const texto = serializarComparacao(completa);
    expect(texto).not.toContain(TOKEN);
    expect(texto).not.toContain('?token');
    expect(texto).not.toContain('#secao');
    expect(texto).not.toContain('ordem=1');
  });

  it('o artefato redigido passa pelo contrato compartilhável e reserializa igual', () => {
    const texto = serializarComparacao(completa);
    const dados = JSON.parse(texto) as unknown;
    expect(() => parseComparacao(dados)).not.toThrow();
    expect(serializarComparacao(parseComparacao(dados))).toBe(texto);
  });

  it('só as URLs mudam: status, motivos, referências, escopo e resumo são os mesmos', () => {
    const redigido = redigirComparacao(completa);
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
    expect(ComparacaoSchema.safeParse(redigirComparacao(completa)).success).toBe(true);
    for (const item of redigirComparacao(completa).itens) {
      expect(item.pageUrl).toBe(redigirUrlCompartilhavel(item.pageUrl));
    }
  });
});

/* Regressão do PR #62 (head c8cfa1c): o comparison.json serializado deixava telefone%2D1191234%2D5678
 * intacto. O teste checa os bytes gravados, não só a função de redação. */
describe('comparison.json serializado não contém telefone ou segredo com hífen codificado', () => {
  const comCaminho = (caminho: string) => {
    const r = compararAuditorias({
      base: lerTexto(EXECUCOES.defeitoA),
      atual: lerTexto(EXECUCOES.corrigidoB),
    });
    if (!r.ok) throw new Error('fixture inválida');
    const c = structuredClone(r.comparacao);
    const item = c.itens[0];
    if (!item) throw new Error('fixture vazia');
    item.pageUrl = `${item.pageUrl.replace(/\/$/, '')}${caminho}`;
    return c;
  };

  it.each([
    ['/contato/telefone%2D1191234%2D5678', '1191234', 'telefone%2Dredigido-telefone'],
    ['/contato/telefone%2d1191234%2d5678', '1191234', 'telefone%2dredigido-telefone'],
    ['/contato/telefone-1191234%2D5678', '1191234', 'telefone-redigido-telefone'],
    ['/reset/secret%2D1234567890%2Dabcd', '1234567890', 'redigido-segredo'],
  ])('%s sai do JSON gravado', (caminho, digitos, esperado) => {
    const texto = serializarComparacao(comCaminho(caminho));
    expect(texto).not.toContain(digitos);
    expect(texto).toContain(esperado);
    expect(() => parseComparacao(JSON.parse(texto) as unknown)).not.toThrow();
  });
});

describe('colisão de identidade após a redação é recusada, nunca resumida', () => {
  it('duas páginas que só diferem na query não podem gerar um artefato compartilhável', () => {
    const base = recalcular(duplicarPagina(lerRun(EXECUCOES.defeitoA), 'p1', 'p9'));
    const copia = base.sampledPages.find((p) => p.pageId === 'p9');
    if (!copia) throw new Error('fixture sem a cópia');
    copia.requestedUrl = `${copia.requestedUrl}?pagina=2`;
    const entrada = { base: JSON.stringify(base), atual: lerTexto(EXECUCOES.corrigidoB) };
    expect(() => compararAuditorias(entrada)).toThrow(ErroRedacaoComparacao);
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

  it('comum sem itens colide com página exclusiva da atual: recusada, sem resumo', () => {
    const origem = lerRun(EXECUCOES.defeitoA);
    const url = urlPrimeira(origem);
    const entrada = {
      base: JSON.stringify(semItens(origem, 'p1')),
      atual: JSON.stringify(
        comExclusiva(semItens(lerRun(EXECUCOES.corrigidoB), 'p1'), `${url}?x=1`),
      ),
    };
    expect(() => compararAuditorias(entrada)).toThrow(ErroRedacaoComparacao);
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

describe('contrato rejeita comparison.json copiável que ainda tenha URL sensível', () => {
  const real = () => {
    const r = compararAuditorias({
      base: lerTexto(EXECUCOES.defeitoA),
      atual: lerTexto(EXECUCOES.corrigidoB),
    });
    if (!r.ok) throw new Error('fixture inválida');
    return structuredClone(redigirComparacao(r.comparacao));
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
    expect(() => parseComparacao({ ...legado, policyVersion: '1.3.0' })).toThrow();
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
    expect(() => parseComparacao({ ...legado, policyVersion: '1.3.0' })).toThrow();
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
  return resultado.comparacao;
}

describe('ambiente publica só o campo divergente e valor de formato estrito', () => {
  it('userAgent com marcador: o campo aparece, os valores são omitidos e o marcador não sai', () => {
    const c = ambienteAlterado((env) => {
      env.userAgent = `Mozilla/5.0 (X11) ${MARCADOR_AMBIENTE}`;
    });
    expect(c.ambiente.comparavel).toBe(false);
    expect(c.ambiente.diferencas).toEqual([
      { campo: 'navegador.userAgent', base: '[omitido]', atual: '[omitido]' },
    ]);
    const texto = serializarComparacao(c);
    expect(texto).not.toContain(MARCADOR_AMBIENTE);
    expect(textosDe(JSON.parse(texto))).not.toContainEqual(
      expect.stringContaining(MARCADOR_AMBIENTE),
    );
  });

  it('texto livre de política de autoplay nunca é publicado, mesmo sem marcador', () => {
    const c = ambienteAlterado((env) => {
      env.autoplayPolicy = 'Política livre do insumo, sem marcador';
    });
    expect(c.ambiente.diferencas).toEqual([
      expect.objectContaining({ campo: 'politicaAutoplay', base: '[omitido]', atual: '[omitido]' }),
    ]);
    expect(serializarComparacao(c)).not.toContain('Política livre');
  });

  it('valor fora do formato do campo é omitido; o mesmo campo com formato válido é publicado', () => {
    const invalido = ambienteAlterado((env) => {
      env.platform = `linux-x64 ${MARCADOR_AMBIENTE}`;
    });
    expect(invalido.ambiente.diferencas).toEqual([
      { campo: 'plataforma', base: 'linux-x64', atual: '[omitido]' },
    ]);
    const valido = ambienteAlterado((env) => {
      env.browser.version = '999.0.0.0';
    });
    expect(valido.ambiente.diferencas).toEqual([
      { campo: 'navegador.versao', base: '159.0.8154.6', atual: '999.0.0.0' },
    ]);
  });

  it('dois valores completos distintos que viram [omitido] continuam tornando o par não comparável', () => {
    const c = ambienteAlterado((env) => {
      env.userAgent = `Mozilla/5.0 agente-a ${MARCADOR_AMBIENTE}`;
    });
    expect(c.ambiente.comparavel).toBe(false);
    expect(c.ambiente.diferencas).toHaveLength(1);
  });

  it('o contrato compartilhável rejeita valor livre publicado no lugar da omissão', () => {
    const c = ambienteAlterado((env) => {
      env.browser.version = '999.0.0.0';
    });
    const dados = JSON.parse(serializarComparacao(c)) as Record<string, unknown>;
    const ambiente = dados.ambiente as { diferencas: { campo: string; atual: string }[] };
    const diferenca = ambiente.diferencas.find((d) => d.campo === 'navegador.versao');
    if (!diferenca) throw new Error('fixture sem a diferença');
    diferenca.atual = `999.0.0.0 ${MARCADOR_AMBIENTE}`;
    expect(() => parseComparacao(dados)).toThrow();
  });

  it('o artefato serializado não contém nenhum marcador de valor livre em nenhuma string', () => {
    const c = ambienteAlterado((env) => {
      env.userAgent = `Mozilla/5.0 ${MARCADOR_AMBIENTE}`;
      env.autoplayPolicy = `texto ${MARCADOR_AMBIENTE}`;
      env.platform = `plataforma ${MARCADOR_AMBIENTE}`;
    });
    const texto = serializarComparacao(c);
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
    const texto = serializarComparacao(r.comparacao);
    expect(texto).not.toContain(proibido);
    expect(texto).toContain(marca);
    expect(JSON.parse(texto).policyVersion).toBe('1.3.0');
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
    const texto = serializarComparacao(resultado.comparacao);
    expect(texto).toMatch(/redigido-(telefone|cpf)/);
    for (const valor of textosDe(JSON.parse(texto))) {
      expect(valor.replace(/\D/g, '')).not.toContain(NUMERO.slice(2));
      expect(valor).not.toContain(NUMERO);
    }
    expect(texto).not.toContain(forma);
  });
});
