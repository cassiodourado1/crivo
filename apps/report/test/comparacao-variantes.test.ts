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
  EXECUCOES,
  lerRun,
  recalcular,
} from '../../../packages/core/test/comparacao-helpers.ts';
import {
  ErroEntradaRelatorioComparacao,
  gerarRelatorioComparacao,
} from '../lib/comparacao/gerar.ts';
import { conferirComparacaoContraInsumos, montarVisaoComparacao } from '../lib/comparacao/visao.ts';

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
  it('gera o relatório com aliases distintos, rótulo textual e sem link para o alias', async () => {
    const e = await par();
    const saida = join(dir, 'saida');
    await gerar(e, saida);
    const html = await readFile(join(saida, 'index.html'), 'utf8');
    expect(html).toContain('variante 1');
    expect(html).toContain('variante 2');
    expect(html).toMatch(/~variante-1/);
    expect(html).toMatch(/~variante-2/);
    expect(html).not.toContain('pagina=2');
    expect(html).not.toMatch(/href="[^"]*~variante/);
    // O mesmo identificador vale para o filtro (data-pagina) depois do segundo sanitizador.
    expect(html).toMatch(/data-pagina="[^"]*~variante-2"/);
    // O alias é texto de identificação: nenhum destino de navegação aponta para ele.
    expect(html).not.toMatch(/<a [^>]*href="https?:\/\/[^"]*~variante/);
  });

  it('o filtro de página separa as duas variantes', async () => {
    const e = await par();
    const conferida = conferirComparacaoContraInsumos(
      parseComparacao(JSON.parse(e.texto) as unknown),
      { base: await readFile(e.base, 'utf8'), atual: await readFile(e.atual, 'utf8') },
    );
    const visao = montarVisaoComparacao(
      conferida.comparacao,
      {
        base: JSON.parse(await readFile(e.base, 'utf8')) as AuditRun,
        atual: JSON.parse(await readFile(e.atual, 'utf8')) as AuditRun,
      },
      conferida.identidades,
    );
    const variantes = visao.opcoes.paginas.filter((u) => u.includes('~variante-'));
    expect(variantes).toHaveLength(2);
    expect(new Set(variantes).size).toBe(2);
    expect(
      [...new Set(visao.itens.map((i) => i.variante))].filter((v) => v !== null).sort(),
    ).toEqual([1, 2]);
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
