import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compararAuditorias, serializarComparacao, type AuditRun } from '@validador/core';
import { duplicarPagina, recalcular } from '../../../packages/core/test/comparacao-helpers.ts';

export const ORIGEM = 'http://127.0.0.1:4187';

/**
 * Define a URL solicitada de cada página (pageId → URL) sobre um run. Páginas ausentes em `urls`
 * ficam como estão. Cada página nova é cópia de p1 (mesmas unidades, mesmos resultados).
 */
export function comPaginas(run: AuditRun, urls: Record<string, string>): AuditRun {
  let c = run;
  for (const id of Object.keys(urls)) {
    if (id !== 'p1' && !c.sampledPages.some((p) => p.pageId === id)) {
      c = duplicarPagina(c, 'p1', id);
    }
  }
  for (const [id, url] of Object.entries(urls)) {
    const pagina = c.sampledPages.find((p) => p.pageId === id);
    if (!pagina) throw new Error(`página ${id} ausente`);
    pagina.requestedUrl = url;
  }
  return recalcular(c);
}

/** Grava base, atual e o comparison.json da CLI (mesma serialização) em `dir`. */
export async function gravarPar(
  dir: string,
  base: AuditRun,
  atual: AuditRun,
): Promise<{ comparacao: string; base: string; atual: string; texto: string }> {
  const r = compararAuditorias({ base: JSON.stringify(base), atual: JSON.stringify(atual) });
  if (!r.ok)
    throw new Error(`par sintético recusado: ${r.diagnosticos.map((d) => d.mensagem).join(' ')}`);
  const texto = serializarComparacao(r.comparacao, r.identidades);
  const arquivos = {
    base: join(dir, 'base.json'),
    atual: join(dir, 'atual.json'),
    comparacao: join(dir, 'comparison.json'),
  };
  await writeFile(arquivos.base, JSON.stringify(base), 'utf8');
  await writeFile(arquivos.atual, JSON.stringify(atual), 'utf8');
  await writeFile(arquivos.comparacao, texto, 'utf8');
  return { comparacao: arquivos.comparacao, base: arquivos.base, atual: arquivos.atual, texto };
}

/**
 * Linhas da tabela principal do index.html: cada item começa em `<tr id="cN" …>` e vai até a
 * próxima linha de item (a linha de detalhes fica no mesmo trecho).
 */
export function linhasDaTabela(
  html: string,
): { id: string; pagina: string; regra: string; status: string; texto: string }[] {
  const partes = html.split('<tr id="').slice(1);
  return partes.map((parte) => {
    const cabeca = parte.slice(0, parte.indexOf('>'));
    const id = cabeca.slice(0, cabeca.indexOf('"'));
    const pagina = /data-pagina="([^"]*)"/.exec(cabeca)?.[1] ?? '';
    const regra = /data-regra="([^"]*)"/.exec(cabeca)?.[1] ?? '';
    const status = /data-status="([^"]*)"/.exec(cabeca)?.[1] ?? '';
    return { id, pagina, regra, status, texto: parte };
  });
}

/** Valores de um <select> do filtro, pelo id. */
export function opcoesDoFiltro(html: string, id: string): string[] {
  const bloco = new RegExp(`<select id="filtro-${id}"[\\s\\S]*?</select>`).exec(html)?.[0] ?? '';
  return [...bloco.matchAll(/<option value="([^"]*)"/g)]
    .map((m) => m[1] ?? '')
    .filter((v) => v !== '');
}
