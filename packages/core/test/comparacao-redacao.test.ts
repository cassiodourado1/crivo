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
import { duplicarPagina, EXECUCOES, lerRun, lerTexto, recalcular } from './comparacao-helpers.js';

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
  ])('dado sensível no caminho sai: %s', (entrada, esperada) => {
    expect(redigirUrlCompartilhavel(entrada)).toBe(esperada);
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

describe('colisão de identidade após a redação é recusada, nunca resumida', () => {
  it('duas páginas que só diferem na query não podem gerar um artefato compartilhável', () => {
    const base = recalcular(duplicarPagina(lerRun(EXECUCOES.defeitoA), 'p1', 'p9'));
    const copia = base.sampledPages.find((p) => p.pageId === 'p9');
    if (!copia) throw new Error('fixture sem a cópia');
    copia.requestedUrl = `${copia.requestedUrl}?pagina=2`;
    const resultado = compararAuditorias({
      base: JSON.stringify(base),
      atual: lerTexto(EXECUCOES.corrigidoB),
    });
    if (!resultado.ok) throw new Error('fixture inválida para o teste');
    expect(() => redigirComparacao(resultado.comparacao)).toThrow(ErroRedacaoComparacao);
    expect(() => serializarComparacao(resultado.comparacao)).toThrow(ErroRedacaoComparacao);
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
    expect(() => parseComparacao({ ...legado, policyVersion: '1.1.0' })).toThrow();
  });
});
