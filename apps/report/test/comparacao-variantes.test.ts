import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  compararAuditorias,
  parseComparacao,
  serializarComparacao,
  type AuditRun,
} from '@validador/core';
import {
  duplicarPagina,
  estadosOpostos,
  EXECUCOES,
  lerRun,
  parOpostoPorQuery,
  recalcular,
} from '../../../packages/core/test/comparacao-helpers.ts';
import {
  ErroEntradaRelatorioComparacao,
  gerarRelatorioComparacao,
} from '../lib/comparacao/gerar.ts';
import { conferirComparacaoContraInsumos, montarVisaoComparacao } from '../lib/comparacao/visao.ts';
import { montarBlocos } from '../lib/comparacao/correcao.ts';
import { gravarPar, linhasDaTabela, ORIGEM } from './comparacao-par.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'crivo-variantes-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Base com uma cópia de p1 que só difere pela query (mesmas unidades, mesma página base). */
function comCopiaComQuery(run: AuditRun, query: string): AuditRun {
  const c = duplicarPagina(run, 'p1', 'p9');
  const copia = c.sampledPages.find((p) => p.pageId === 'p9');
  if (!copia) throw new Error('fixture sem a cópia');
  copia.requestedUrl = `${copia.requestedUrl}${query}`;
  return recalcular(c);
}

/** Grava um par de findings sintéticos e o comparison.json da CLI (mesma serialização). */
async function par(): Promise<{
  comparacao: string;
  texto: string;
  base: string;
  atual: string;
}> {
  const baseRun = comCopiaComQuery(lerRun(EXECUCOES.defeitoA), '?pagina=2');
  const atualRun = comCopiaComQuery(lerRun(EXECUCOES.corrigidoB), '?pagina=2');
  const base = join(dir, 'base.json');
  const atual = join(dir, 'atual.json');
  await writeFile(base, JSON.stringify(baseRun), 'utf8');
  await writeFile(atual, JSON.stringify(atualRun), 'utf8');
  const r = compararAuditorias({
    base: JSON.stringify(baseRun),
    atual: JSON.stringify(atualRun),
  });
  if (!r.ok) throw new Error('par sintético recusado');
  const texto = serializarComparacao(r.comparacao, r.identidades);
  const comparacao = join(dir, 'comparison.json');
  await writeFile(comparacao, texto, 'utf8');
  return { comparacao, texto, base, atual };
}

const gerar = (e: { comparacao: string; base: string; atual: string }, saida: string) =>
  gerarRelatorioComparacao({ comparacao: e.comparacao, base: e.base, atual: e.atual, saida });

describe('relatório: páginas que diferem só pela query aparecem como variantes', () => {
  const SEM = `${ORIGEM}/idioma/sem-lang.html/~variante-1`;
  const COM = `${ORIGEM}/idioma/sem-lang.html/~variante-2`;

  it('estados opostos por URL: cada alias mostra o seu status, a sua referência e a sua evidência', async () => {
    const { base, atual } = parOpostoPorQuery('?pagina=2');
    const e = await gravarPar(dir, base, atual);
    await gerar(e, join(dir, 'saida'));
    const html = await readFile(join(dir, 'saida', 'index.html'), 'utf8');
    const linhas = linhasDaTabela(html).filter((l) => l.regra === 'content-page-language');
    const sem = linhas.filter((l) => l.pagina === SEM);
    const com = linhas.filter((l) => l.pagina === COM);
    expect(sem.map((l) => l.status)).toEqual(['resolved', 'resolved']);
    expect(com.map((l) => l.status)).toEqual(['new', 'new']);
    for (const l of sem) {
      expect(l.texto).toContain('unidade content-page-language::p1::loaded::');
      expect(l.texto).toContain('MARCA-BASE-SEM-QUERY');
      expect(l.texto).not.toContain('MARCA-ATUAL-SEM-QUERY');
      expect(l.texto).not.toContain('MARCA-ATUAL-COM-QUERY');
    }
    for (const l of com) {
      expect(l.texto).toContain('unidade content-page-language::p9::loaded::');
      expect(l.texto).toContain('MARCA-ATUAL-COM-QUERY');
      expect(l.texto).not.toContain('MARCA-BASE-SEM-QUERY');
      expect(l.texto).not.toContain('MARCA-ATUAL-SEM-QUERY');
    }
  });

  it('o prompt de cada alias traz o próprio marcador: o resolvido fica fora e o novo entra só com o seu', async () => {
    const { base, atual } = parOpostoPorQuery('?pagina=2');
    const conferida = conferirComparacaoContraInsumos(
      parseComparacao(JSON.parse((await gravarPar(dir, base, atual)).texto) as unknown),
      { base: JSON.stringify(base), atual: JSON.stringify(atual) },
    );
    const visao = montarVisaoComparacao(
      conferida.comparacao,
      { base, atual },
      conferida.identidades,
    );
    const blocos = montarBlocos(visao).map((b) => b.texto);
    const doAlias = (alias: string) => blocos.filter((t) => t.includes(`"pagina": "${alias}"`));
    expect(doAlias(SEM).filter((t) => t.includes('"regra": "content-page-language"'))).toEqual([]);
    const novos = doAlias(COM).filter((t) => t.includes('"regra": "content-page-language"'));
    expect(novos).toHaveLength(2);
    for (const t of novos) {
      expect(t).toContain('MARCA-ATUAL-COM-QUERY');
      expect(t).not.toContain('MARCA-BASE-SEM-QUERY');
      expect(t).not.toContain('MARCA-ATUAL-SEM-QUERY');
    }
  });

  it('matriz de query: vazia, ausente, repetição, ordem e caixa geram identificadores distintos sem vazar marcador', async () => {
    const queries = [
      '',
      '?',
      '?token=MARCA-SEG&senha=<b>MARCA-SEG</b>',
      '?senha=<b>MARCA-SEG</b>&token=MARCA-SEG',
      '?TOKEN=MARCA-SEG&senha=<b>MARCA-SEG</b>',
      '?token=MARCA-SEG&token=MARCA-SEG',
    ];
    const ids = ['p1', 'p9', 'p10', 'p11', 'p12', 'p13'];
    const urls = Object.fromEntries(
      ids.map((id, k) => [id, `${ORIGEM}/idioma/sem-lang.html${queries[k] ?? ''}`]),
    );
    const { base, atual } = estadosOpostos(urls);
    const e = await gravarPar(dir, base, atual);
    await gerar(e, join(dir, 'saida'));
    const saida = join(dir, 'saida');
    const html = await readFile(join(saida, 'index.html'), 'utf8');
    const publicado = await readFile(join(saida, 'comparison.json'), 'utf8');

    const aliases = new Set(
      linhasDaTabela(html)
        .map((l) => l.pagina)
        .filter((p) => p.startsWith(`${ORIGEM}/idioma/sem-lang.html/`)),
    );
    expect(aliases.size).toBe(6);
    for (const alias of aliases) expect(alias).toMatch(/\/~variante-\d+$/);

    // Marcador bruto e escapado (percent, HTML e JSON) não aparece em nenhum artefato.
    for (const texto of [html, publicado]) {
      expect(texto).not.toContain('MARCA-SEG');
      expect(texto).not.toContain('senha');
      expect(texto).not.toMatch(/%3c/i);
      expect(texto).not.toContain('&lt;b');
      expect(texto).not.toMatch(/\\u003c/i);
      expect(texto).not.toMatch(/\?token|\?TOKEN|token=/);
    }
    // O prompt está no próprio index.html (blocos ocultos) e vale a mesma regra.
    expect(html).toContain('correcao-bloco');
  });

  it('artefato com alias forjado é recusado pelo recálculo', async () => {
    const e = await par();
    await writeFile(e.comparacao, e.texto.replace('~variante-2', '~variante-9'), 'utf8');
    await expectRecusa(e, 'alias forjado');
  });

  it('artefato com aliases trocados entre as páginas é recusado', async () => {
    const e = await par();
    const trocado = e.texto
      .replaceAll('~variante-1', '~TMP')
      .replaceAll('~variante-2', '~variante-1')
      .replaceAll('~TMP', '~variante-2');
    await writeFile(e.comparacao, trocado, 'utf8');
    await expectRecusa(e, 'alias trocado');
  });

  it('artefato sem alias (URL redigida no lugar do alias) é recusado', async () => {
    const e = await par();
    const semAlias = e.texto.replaceAll(/\/~variante-\d+/g, '');
    await writeFile(e.comparacao, semAlias, 'utf8');
    await expectRecusa(e, 'alias ausente');
  });

  it('artefato de política 1.3.0 é recusado com a mensagem de geração nova', async () => {
    const e = await par();
    const antigo = JSON.parse(e.texto) as Record<string, unknown>;
    antigo.policyVersion = '1.3.0';
    await writeFile(e.comparacao, JSON.stringify(antigo), 'utf8');
    await expectRecusa(e, 'política 1.3.0', /política 1\.3\.0/);
  });
});

async function expectRecusa(
  e: { comparacao: string; base: string; atual: string },
  motivo: string,
  mensagem?: RegExp,
): Promise<void> {
  const erro = await gerar(e, join(dir, `saida-${motivo.replace(/\W+/g, '-')}`)).catch(
    (x: unknown) => x,
  );
  expect(erro).toBeInstanceOf(ErroEntradaRelatorioComparacao);
  if (mensagem) expect((erro as Error).message).toMatch(mensagem);
}

describe('variantes: nomes acessíveis e contexto (M11.3)', () => {
  it('cada link de evidência nomeia a própria variante; a linha sem alias não cita variante', async () => {
    const { base, atual } = parOpostoPorQuery('?pagina=2');
    const e = await gravarPar(dir, base, atual);
    await gerar(e, join(dir, 'saida'));
    const html = await readFile(join(dir, 'saida', 'index.html'), 'utf8');
    const linhas = linhasDaTabela(html);
    const comVariante = linhas.filter((l) => /variante \d+: mesma página/.test(l.texto));
    const semVariante = linhas.filter((l) => !/variante \d+: mesma página/.test(l.texto));
    // Duas páginas com a mesma base: a sem query e a variante. Cada uma tem dois itens (anterior e posterior).
    expect(comVariante.length).toBeGreaterThan(0);
    expect(semVariante.length).toBeGreaterThan(0);
    for (const l of comVariante) {
      const numero = /variante (\d+): mesma página/.exec(l.texto)?.[1] ?? '';
      const nomes = [...l.texto.matchAll(/data-evidencia aria-label="([^"]+)"/g)].map(
        (m) => m[1] ?? '',
      );
      expect(nomes.length).toBe(2);
      for (const nome of nomes) expect(nome).toContain(`variante ${numero}`);
    }
    for (const l of semVariante) {
      for (const m of l.texto.matchAll(/data-evidencia aria-label="([^"]+)"/g)) {
        expect(m[1] ?? '').not.toContain('variante');
      }
    }
    // Os dois alias têm o mesmo tipo de contexto, mas nomes distintos (sem colisão entre variantes).
    const todos = [...html.matchAll(/data-evidencia aria-label="([^"]+)"/g)].map((m) => m[1] ?? '');
    expect(new Set(todos).size).toBe(todos.length);
  });
});
