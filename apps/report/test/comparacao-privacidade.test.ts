import { describe, expect, it } from 'vitest';
import {
  compararAuditorias,
  ComparacaoSchema,
  computeAnalysis,
  parseFindingsJson,
  redigirUrlCompartilhavel,
  type AuditRun,
} from '@validador/core';
import { lerRun, EXECUCOES } from '../../../packages/core/test/comparacao-helpers.ts';
import { montarVisaoComparacao, type VisaoComparacao } from '../lib/comparacao/visao.ts';
import { montarInstrucoes, renderizarSecaoCorrecao } from '../lib/comparacao/correcao.ts';
import { ORIGEM } from './comparacao-par.ts';
import { urlApresentada } from '../lib/comparacao/apresentacao.ts';
import {
  caminhoApresentado,
  renderizarComparacao,
  textoApresentado,
  trechoApresentado,
} from '../lib/comparacao/html.ts';

/**
 * Dados sintéticos de regressão: nenhum valor real. Cada página recebe uma query com token e CPF
 * (a identidade da página continua a mesma, pelo caminho). Ocorrências recebem e-mail na mensagem,
 * valor digitado e CPF num trecho HTML com bloco oculto, seletor com CPF e URL final com parâmetro.
 * Os dois lados recebem o mesmo tratamento, para que o par continue comparável.
 */
const QUERY_SENSIVEL = '?token=SEGREDO-ABC123XYZ789&cpf=12345678909#sessao=ana';
const PARAMETRO_FINAL = '&etapa=2';
const SELETOR_EXTRA = ' /* cpf=12345678909 */';
const TRECHO_SENSIVEL =
  '<form><input type="text" name="email" value="ana@exemplo.test"><div hidden><span>Chave sk_live_ABCDEFGHIJKLMNOP123456, CPF 123.456.789-09</span></div></form>';
const MENSAGEM_EXTRA = ' Contato ana@exemplo.test. Use `alt` no lugar do texto.';

interface Mutavel {
  sampledPages: { requestedUrl: string }[];
  results: {
    occurrences: {
      message: string;
      evidence: {
        requestedUrl: string;
        finalUrl: string;
        selector?: string;
        htmlSnippet?: string;
      };
    }[];
  }[];
}

/** Injeta os dados sintéticos numa execução e recalcula a análise, que depende deles. */
function comDadosSinteticos(nome: string): string {
  const run: AuditRun = lerRun(nome);
  const m = run as unknown as Mutavel;
  for (const pagina of m.sampledPages) pagina.requestedUrl += QUERY_SENSIVEL;
  for (const resultado of m.results) {
    for (const o of resultado.occurrences) {
      o.message += MENSAGEM_EXTRA;
      o.evidence.requestedUrl += QUERY_SENSIVEL;
      o.evidence.finalUrl = `${o.evidence.requestedUrl}${PARAMETRO_FINAL}`;
      if (o.evidence.selector !== undefined) o.evidence.selector += SELETOR_EXTRA;
      o.evidence.htmlSnippet = TRECHO_SENSIVEL;
    }
  }
  run.analysis = computeAnalysis(run.results, run.checks);
  return JSON.stringify(run);
}

/**
 * `trocarCaminho` recebe o caminho da página persistente e devolve outro. A troca entra nas execuções
 * de origem, antes da comparação: a redação acontece no pipeline (núcleo e mapa de identificadores),
 * e a visão montada não é alterada à mão.
 */
function montarCenario(trocarCaminho?: (caminhoAtual: string) => string): {
  visao: VisaoComparacao;
  base: string;
  atual: string;
} {
  let base = comDadosSinteticos(EXECUCOES.defeitoC);
  let atual = comDadosSinteticos(EXECUCOES.defeitoD);
  if (trocarCaminho !== undefined) {
    const alvo = new URL(caminhoPersistente(montarCenario().visao));
    const novo = `${alvo.origin}${trocarCaminho(alvo.pathname)}`;
    base = base.split(`${alvo.href}?`).join(`${novo}?`);
    atual = atual.split(`${alvo.href}?`).join(`${novo}?`);
  }
  const resultado = compararAuditorias({ base, atual });
  if (!resultado.ok) {
    throw new Error(`par sintético recusado: ${JSON.stringify(resultado.diagnosticos)}`);
  }
  // Forma interna (URLs completas, com a query sintética): a visão precisa dela para casar as páginas.
  const comparacao = ComparacaoSchema.parse(JSON.parse(JSON.stringify(resultado.comparacao)));
  const visao = montarVisaoComparacao(
    comparacao,
    {
      base: parseFindingsJson(base),
      atual: parseFindingsJson(atual),
    },
    resultado.identidades,
  );
  return { visao, base: visao.execucoes.base.runId, atual: visao.execucoes.atual.runId };
}

/** Caminho da página do primeiro item persistente, sem a query sintética. */
function caminhoPersistente(visao: VisaoComparacao): string {
  const item = visao.itens.find((i) => i.status === 'persistent');
  if (!item) throw new Error('cenário sem item persistente');
  return item.pageUrl.split('?')[0] ?? '';
}

/** Valores que não podem sair do site para o texto copiável. */
const PROIBIDOS_NO_TEXTO = [
  'SEGREDO-ABC123XYZ789',
  'token=',
  'cpf=12345678909',
  '12345678909',
  '123.456.789-09',
  'ana@exemplo.test',
  'sk_live_ABCDEFGHIJKLMNOP123456',
  'etapa=2',
  'sessao=',
  '#sessao',
];

/** Valores que não podem aparecer em nenhum ponto do index.html, inclusive na seção técnica. */
const PROIBIDOS_NO_HTML = [...PROIBIDOS_NO_TEXTO, 'sk_live', '123.456.789-09', 'ana@exemplo.test'];

describe('dados sensíveis no texto copiável (correção com IA)', () => {
  it('a prévia não carrega URL com query, seletor, trecho, valor digitado nem e-mail', () => {
    const { visao, base, atual } = montarCenario();
    const persistentes = visao.itens.filter((i) => i.status === 'persistent').map((i) => i.id);
    const r = montarInstrucoes(visao, { anterior: base, posterior: atual }, persistentes);

    if (!r.ok) throw new Error(r.motivo);
    for (const valor of PROIBIDOS_NO_TEXTO) expect(r.texto).not.toContain(valor);
    expect(r.texto).toContain(`"pagina": "${caminhoPersistente(visao)}"`);
    expect(r.texto).toContain('"urlFinal": "');
    expect(r.texto).toContain('[e-mail omitido]');
    expect(r.texto).toContain('[CPF omitido]');
  });

  it('os blocos ocultos do index.html usam o mesmo texto saneado', () => {
    const { visao } = montarCenario();
    const secao = renderizarSecaoCorrecao(visao);
    const blocos = [...secao.matchAll(/<pre class="correcao-bloco"[^>]*>([\s\S]*?)<\/pre>/g)].map(
      (m) => m[1] ?? '',
    );

    expect(blocos.length).toBeGreaterThan(0);
    expect(blocos.some((bloco) => bloco.includes(caminhoPersistente(visao)))).toBe(true);
    for (const bloco of blocos) {
      expect(bloco).not.toContain('sk_live');
      expect(bloco).not.toContain('ana@exemplo.test');
      expect(bloco).not.toContain('SEGREDO-ABC123XYZ789');
      expect(bloco).not.toContain('123.456.789-09');
    }
    // A lista de itens também mostra a página sem query.
    expect(secao).not.toContain('SEGREDO-ABC123XYZ789');
    expect(secao).toContain(caminhoPersistente(visao));
  });

  it('a neutralização de crases continua preservando o texto', () => {
    const { visao, base, atual } = montarCenario();
    const persistentes = visao.itens.filter((i) => i.status === 'persistent').map((i) => i.id);
    const r = montarInstrucoes(visao, { anterior: base, posterior: atual }, persistentes);

    if (!r.ok) throw new Error(r.motivo);
    expect(r.texto).toContain('\\u0060alt\\u0060');
    expect(r.texto).not.toContain('`alt`');
  });
});

describe('dados sensíveis na apresentação (HTML gerado)', () => {
  it('URLs solicitadas e finais aparecem sem query; o valor original não aparece', () => {
    const { visao } = montarCenario();
    const caminho = caminhoPersistente(visao);
    const html = renderizarComparacao(visao, {
      capturasDisponiveis: new Set(),
      correcao: renderizarSecaoCorrecao(visao),
    });

    expect(html).toContain(`URL solicitada</dt><dd>${caminho}</dd>`);
    expect(html).toContain(`URL final</dt><dd>${caminho}</dd>`);
    expect(html).toContain(`data-pagina="${caminho}"`);
    expect(html).not.toContain('SEGREDO-ABC123XYZ789');
    expect(html).not.toContain('etapa=2');
    expect(html).not.toContain('token=');
  });

  it('o index.html inteiro, seção técnica inclusa, não contém nenhum valor sensível', () => {
    const { visao } = montarCenario();
    const html = renderizarComparacao(visao, {
      capturasDisponiveis: new Set(),
      correcao: renderizarSecaoCorrecao(visao),
    });

    for (const valor of PROIBIDOS_NO_HTML) expect(html).not.toContain(valor);
    // A seção técnica existe e mostra as evidências, saneadas.
    const tecnica = html.slice(html.indexOf('<section id="tecnica"'));
    expect(tecnica).toContain('[e-mail omitido]');
    expect(tecnica).toContain('[CPF omitido]');
    expect(tecnica).toContain('[segredo omitido]');
    expect(tecnica).toContain('<pre class="trecho">');
    expect(tecnica).toContain('value=&quot;[valor omitido]&quot;');
  });

  it('seletor com CPF e e-mail da mensagem não aparecem nas evidências técnicas', () => {
    const { visao } = montarCenario();
    const html = renderizarComparacao(visao, { capturasDisponiveis: new Set() });
    const evidencias = [...html.matchAll(/<dl class="evidencia">([\s\S]*?)<\/dl>/g)].map(
      (m) => m[1] ?? '',
    );

    expect(evidencias.length).toBeGreaterThan(0);
    for (const dl of evidencias) {
      expect(dl).not.toContain('12345678909');
      expect(dl).not.toContain('ana@exemplo.test');
    }
  });

  it('telefone corrido no caminho não aparece na tabela, no filtro, nos detalhes nem em data-pagina', () => {
    // Número de 10 dígitos corridos no segmento: a redação do núcleo o troca por marcador.
    const caminho = caminhoPersistente(montarCenario().visao);
    const { visao } = montarCenario((c) => `${c}/1134567890`);
    const html = renderizarComparacao(visao, {
      capturasDisponiveis: new Set(),
      correcao: renderizarSecaoCorrecao(visao),
    });

    expect(html).not.toContain('1134567890');
    expect(html).toContain(`${caminho}/redigido-telefone`);
    expect(html).toContain(`data-pagina="${caminho}/redigido-telefone"`);
  });

  it('telefone corrido em URL, texto e trecho HTML recebe a mesma redação', () => {
    const url = 'https://exemplo.test/contato/1134567890?origem=site#topo';
    expect(urlApresentada(url)).toBe('https://exemplo.test/contato/redigido-telefone');
    expect(urlApresentada('javascript:alert(1)')).toBe('[URL omitida]');
    expect(urlApresentada('não é url')).toBe('[URL omitida]');

    const texto = textoApresentado(`Abrir ${url}, depois confira.`);
    expect(texto).toContain('https://exemplo.test/contato/redigido-telefone, depois confira.');
    expect(texto).not.toContain('1134567890');

    const trecho = trechoApresentado('<a href="https://exemplo.test/contato/1134567890">ligue</a>');
    expect(trecho).not.toContain('1134567890');
    expect(trecho).toContain('redigido-telefone');
  });

  it('o filtro de página tem uma opção por página', () => {
    const { visao } = montarCenario();
    const caminho = caminhoPersistente(visao);
    const html = renderizarComparacao(visao, { capturasDisponiveis: new Set() });
    const opcoes = html.split(`<option value="${caminho}">`).length - 1;

    expect(opcoes).toBe(1);
  });
});

/**
 * Regressão (PR #62, cabeça 8e2c60a): a redação do núcleo não pegava segredo com hífen nem telefone
 * corrido com prefixo, e o sanitizador anterior não pegava telefone corrido. Cada vetor abaixo tem os
 * trechos que não podem sair e a marca que deve aparecer. Os fragmentos são específicos (não é só um
 * número solto), para não casar com IDs de execução.
 */
const VETORES_DE_CAMINHO: readonly {
  caminho: string;
  proibidos: readonly string[];
  esperado: string;
}[] = [
  {
    caminho: '/reset/secret-1234567890-abcd',
    proibidos: ['secret-1234567890', '1234567890-abcd'],
    esperado: 'redigido-segredo',
  },
  {
    caminho: '/contato/telefone-1191234-5678',
    proibidos: ['telefone-1191234', '1191234-5678'],
    esperado: 'telefone-redigido-telefone',
  },
  {
    caminho: '/contato/telefone-11912345678',
    proibidos: ['telefone-11912345678'],
    esperado: 'telefone-redigido-cpf',
  },
  { caminho: '/contato/11912345678', proibidos: ['11912345678'], esperado: 'redigido-cpf' },
  { caminho: '/contato/1134567890', proibidos: ['1134567890'], esperado: 'redigido-telefone' },
  {
    caminho: '/contato/telefone-1134567890',
    proibidos: ['telefone-1134567890'],
    esperado: 'telefone-redigido-telefone',
  },
  {
    caminho: '/contato/11%2091234-5678',
    proibidos: ['91234-5678', '%2091234'],
    esperado: 'redigido-telefone',
  },
  {
    caminho: '/contato/%2B55%2011%2091234-5678',
    proibidos: ['91234-5678', '%2B55'],
    esperado: 'redigido-telefone',
  },
  // Hífen codificado (%2D) no lugar do hífen: mesma redação, sem vazar os dígitos.
  {
    caminho: '/contato/telefone%2D1191234%2D5678',
    proibidos: ['1191234', '5678', 'telefone%2D1191234'],
    esperado: 'telefone%2Dredigido-telefone',
  },
  {
    caminho: '/contato/telefone%2d1134567890',
    proibidos: ['1134567890'],
    esperado: 'telefone%2dredigido-telefone',
  },
  {
    caminho: '/reset/secret%2D1234567890%2Dabcd',
    proibidos: ['secret', '1234567890', 'abcd'],
    esperado: 'redigido-segredo',
  },
  { caminho: '/u/ana@exemplo.test', proibidos: ['ana@exemplo.test'], esperado: 'redigido-email' },
];

describe('caminhos com segredo ou telefone: tabela, texto, href, data-pagina e JSON', () => {
  it('URL apresentada não contém os números e usa a marca do núcleo; é idempotente', () => {
    for (const v of VETORES_DE_CAMINHO) {
      const url = urlApresentada(`https://exemplo.test${v.caminho}?token=SEGREDO#topo`);
      for (const p of v.proibidos) expect(url, v.caminho).not.toContain(p);
      expect(url, v.caminho).toContain(v.esperado);
      expect(url, v.caminho).not.toContain('token=');
      expect(urlApresentada(url), v.caminho).toBe(url);
    }
  });

  it('texto: URL absoluta e caminho raiz no meio da frase saem', () => {
    for (const v of VETORES_DE_CAMINHO) {
      const texto = textoApresentado(
        `Abrir https://exemplo.test${v.caminho}, depois ver ${v.caminho}.`,
      );
      for (const p of v.proibidos) expect(texto, v.caminho).not.toContain(p);
      expect(texto, v.caminho).toContain(v.esperado);
    }
  });

  it('href e src: absoluto, relativo com aspas duplas, simples e sem aspas', () => {
    for (const v of VETORES_DE_CAMINHO) {
      const trecho = trechoApresentado(
        `<a href="https://exemplo.test${v.caminho}">x</a><a href="${v.caminho}">y</a>` +
          `<a href='${v.caminho}'>z</a><img src=${v.caminho} alt="">`,
      );
      for (const p of v.proibidos) expect(trecho, v.caminho).not.toContain(p);
      expect(trecho, v.caminho).toContain(v.esperado);
    }
  });

  it('caminho relativo continua relativo, sem origem; slug legível passa intacto', () => {
    expect(caminhoApresentado('/contato/11912345678')).toBe('/contato/redigido-cpf');
    expect(caminhoApresentado('/produto/camiseta-azul-algodao')).toBe(
      '/produto/camiseta-azul-algodao',
    );
    expect(textoApresentado('Ver /produto/camiseta-azul-algodao.')).toContain(
      '/produto/camiseta-azul-algodao.',
    );
  });

  it('tela e comparison.json redigem o mesmo caminho em todos os vetores (política 1.3.0)', () => {
    for (const v of VETORES_DE_CAMINHO) {
      const url = `https://exemplo.test${v.caminho}?token=SEGREDO#topo`;
      expect(urlApresentada(url), v.caminho).toBe(
        redigirUrlCompartilhavel(url.split('?')[0] ?? url),
      );
    }
  });

  it('HTML gerado (tabela, filtro, data-pagina, evidências) e bloco de correção não contêm os números', () => {
    for (const v of VETORES_DE_CAMINHO) {
      const { visao, base, atual } = montarCenario(() => v.caminho);
      const html = renderizarComparacao(visao, {
        capturasDisponiveis: new Set(),
        correcao: renderizarSecaoCorrecao(visao),
      });

      for (const p of v.proibidos) expect(html, v.caminho).not.toContain(p);
      expect(html, v.caminho).toContain(`data-pagina="${urlApresentada(`${ORIGEM}${v.caminho}`)}"`);
      expect(html, v.caminho).toContain(v.esperado);

      const persistentes = visao.itens.filter((i) => i.status === 'persistent').map((i) => i.id);
      const r = montarInstrucoes(visao, { anterior: base, posterior: atual }, persistentes);
      if (!r.ok) throw new Error(r.motivo);
      for (const p of v.proibidos) expect(r.texto, v.caminho).not.toContain(p);
      expect(r.texto, v.caminho).toContain(v.esperado);
    }
  });
});

/**
 * Correção M11.1 (parecer Codex, PR #65): o texto apresentado pelo comparativo usa o mesmo
 * sanitizador do prompt. Slugs com número longo ficam intactos; telefones redigidos em prosa.
 */
describe('texto apresentado no comparativo: slugs e telefones (M11.1)', () => {
  it.each([
    'Código abc-12-34567890.',
    'Código 12-34567890-beta.',
    'Rota pedido-1134567890 falhou.',
  ])('slug preservado no texto apresentado: %s', (original) => {
    expect(textoApresentado(original)).toBe(original);
  });

  it('telefone em prosa é redigido e controles de 22 e 24 dígitos permanecem', () => {
    expect(textoApresentado('Contato: 12-34567890.')).toBe('Contato: [telefone omitido].');
    expect(textoApresentado('Código 1234567890123456789012 aqui.')).toBe(
      'Código 1234567890123456789012 aqui.',
    );
    expect(textoApresentado('Código 123456789012345678901234 aqui.')).toBe(
      'Código 123456789012345678901234 aqui.',
    );
  });

  it('dois telefones codificados e telefone parentetizado saem com contagem exata', () => {
    const saida = textoApresentado(
      'Contatos %2B55%20%2811%29%2098765%2D0432 %2B55%20%2811%29%2098765%2D0433 e (%2B55%20%2811%29%2098765%2D0434).',
    );
    expect(saida).toBe('Contatos [telefone omitido] [telefone omitido] e ([telefone omitido]).');
  });
});

/** Correção M11.1 (parecer Codex, revisão 3): limite por candidato e hífen-letra no comparativo. */
describe('texto apresentado no comparativo: candidatos e sufixos (M11.1)', () => {
  it('três telefones codificados contíguos saem com contagem exata e separadores preservados', () => {
    expect(
      textoApresentado(
        'Contatos %2B55%20%2811%29%2098765%2D0432%20%2B55%20%2811%29%2098765%2D0433%20%2B55%20%2811%29%2098765%2D0434 fim.',
      ),
    ).toBe('Contatos [telefone omitido]%20[telefone omitido]%20[telefone omitido] fim.');
  });

  it('quatro telefones com espaço literal saem com contagem exata', () => {
    expect(
      textoApresentado(
        'Lista %2B55%20%2811%29%2098765%2D0432 %2B55%20%2811%29%2098765%2D0433 11 98765-0434 %2B55%20%2811%29%2098765%2D0435.',
      ),
    ).toBe('Lista [telefone omitido] [telefone omitido] [telefone omitido] [telefone omitido].');
  });

  it('telefone codificado seguido de %20ok perde só o telefone', () => {
    expect(textoApresentado('Contato %2B55%20%2811%29%2098765%2D0432%20ok.')).toBe(
      'Contato [telefone omitido]%20ok.',
    );
  });

  it('telefone com DDD parentetizado e sufixo hífen-letra é redigido; slug continua intacto', () => {
    expect(textoApresentado('Contato: (11) 98765-0432-beta.')).toBe(
      'Contato: [telefone omitido]-beta.',
    );
    expect(textoApresentado('Código abc-12-34567890.')).toBe('Código abc-12-34567890.');
  });
});

/**
 * Correção M11.1 (parecer Codex, revisão 4): o texto apresentado tem o mesmo comportamento do
 * prompt para separador %20 e telefones contíguos com DDD no segundo.
 */
describe('texto apresentado no comparativo: separador %20 e fronteira contígua (M11.1, revisão 4)', () => {
  it('%20 entre telefone codificado e corpo literal é preservado', () => {
    expect(textoApresentado('Contato: %2B55%20%2811%29%2098765%2D0432%2011 98765-0433.')).toBe(
      'Contato: [telefone omitido]%20[telefone omitido].',
    );
  });

  it('telefones contíguos em que o segundo começa pelo DDD viram dois marcadores sem fragmentos', () => {
    const saida = textoApresentado('Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433.');
    expect(saida).toBe('Contato: [telefone omitido][telefone omitido].');
    expect(saida).not.toMatch(/0432|0433|98765|%2B55/);
  });

  it('cadeia iniciada por letra codificada não autoriza o telefone seguinte colado', () => {
    const original = 'Contato: %41%2B55%20%2811%29%2098765%2D0432%2B55%20%2811%29%2098765%2D0433.';
    expect(textoApresentado(original)).toBe(original);
  });
});

/**
 * Correção M11.1 (parecer Codex, revisão 5): cadeia de N telefones contíguos no texto apresentado.
 */
describe('texto apresentado: cadeia de telefones contíguos de tamanho N (M11.1, revisão 5)', () => {
  it('três telefones contíguos com DDD no segundo e no terceiro saem como três marcadores', () => {
    const saida = textoApresentado(
      'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D04331198765%2D0434.',
    );
    expect(saida).toBe('Contato: [telefone omitido][telefone omitido][telefone omitido].');
    expect(saida).not.toMatch(/0432|0433|0434|98765|%2B55/);
  });

  it('variante com último corpo literal corrido sai como três marcadores sem fragmentos', () => {
    const saida = textoApresentado(
      'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D043311987650434.',
    );
    expect(saida).toBe('Contato: [telefone omitido][telefone omitido][telefone omitido].');
    expect(saida).not.toMatch(/0432|0433|0434|98765|%2B55/);
  });

  it('cadeia de três iniciada por letra codificada permanece inteira', () => {
    const original = 'Contato: %41%2B55%20%2811%29%2098765%2D04321198765%2D04331198765%2D0434.';
    expect(textoApresentado(original)).toBe(original);
  });

  it('DDD seguido de prefixo internacional e letra colada permanece inteiro', () => {
    const original =
      'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433%2B55%20%2811%29%2098765%2D0434a.';
    expect(textoApresentado(original)).toBe(original);
  });

  it('DDD seguido de prefixo internacional sem letra sai como três marcadores', () => {
    const saida = textoApresentado(
      'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433%2B55%20%2811%29%2098765%2D0434.',
    );
    expect(saida).toBe('Contato: [telefone omitido][telefone omitido][telefone omitido].');
    expect(saida).not.toMatch(/0432|0433|0434|98765|%2B55/);
  });
});
