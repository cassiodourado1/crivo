import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Session } from '../lib/auth.ts';
import type { Config } from '../lib/config.ts';
import type { AuditRow, ShareRow } from '../lib/db.ts';
import { DetalhePagina } from '../lib/ui/paginas/detalhe.ts';
import { lerResumo, type ResumoResultado } from '../lib/servico.ts';

const ID = '11111111-2222-4333-8444-555555555555';
let dados: string;
let cfg: Config;

beforeEach(async () => {
  dados = await mkdtemp(join(tmpdir(), 'resumo-'));
  cfg = { dataDir: dados } as Config;
});
afterEach(async () => {
  await rm(dados, { recursive: true, force: true });
});

async function escreverResumo(conteudo: string) {
  await mkdir(join(dados, 'auditorias', ID, 'relatorio'), { recursive: true });
  await writeFile(join(dados, 'auditorias', ID, 'relatorio', 'resumo.json'), conteudo);
}

const validoBase = {
  versao: 1,
  barreirasConfirmadas: 6,
  pontosRevisao: 23,
  principais: ['Foco do teclado invisível', 'Links sem nome', 'Imagens sem alternativa'],
};

describe('resumo do resultado (Lote 2): leitura validada', () => {
  it('lê o resumo gravado pelo gerador', async () => {
    await escreverResumo(JSON.stringify(validoBase));
    const { versao: _versao, ...esperado } = validoBase;
    expect(await lerResumo(cfg, ID)).toEqual(esperado);
  });

  it('arquivo ausente (relatório antigo) ou malformado vira null, sem número inventado', async () => {
    expect(await lerResumo(cfg, ID)).toBeNull();
    await escreverResumo('{não é json');
    expect(await lerResumo(cfg, ID)).toBeNull();
    await escreverResumo(JSON.stringify({ ...validoBase, versao: 2 }));
    expect(await lerResumo(cfg, ID)).toBeNull();
    await escreverResumo(JSON.stringify({ ...validoBase, barreirasConfirmadas: -1 }));
    expect(await lerResumo(cfg, ID)).toBeNull();
    await escreverResumo(JSON.stringify({ ...validoBase, principais: ['a', 'b', 'c', 'd'] }));
    expect(await lerResumo(cfg, ID)).toBeNull();
    await escreverResumo(JSON.stringify({ ...validoBase, principais: [42] }));
    expect(await lerResumo(cfg, ID)).toBeNull();
  });
});

async function renderDetalhe(resumo: ResumoResultado | null): Promise<string> {
  const audit = {
    id: ID,
    user_id: 1,
    url: 'https://exemplo.test/',
    origem: 'painel',
    paginas: 3,
    status: 'concluida',
    versao: 1,
    criada: '2026-12-08T10:00:00Z',
    iniciada: null,
    concluida_em: null,
    erro: null,
    opcoes: '{}',
  } as AuditRow;
  const session = { userId: 1, email: 'x@x.test', csrf: 'c', anonimo: false } as Session;
  const shares: ShareRow[] = [];
  return renderToString(
    h(
      'main',
      null,
      DetalhePagina({
        session,
        audit,
        shares,
        cfg,
        now: '2026-12-08T11:00:00Z',
        progresso: null,
        parcialDisponivel: false,
        resumo,
      }),
    ),
  );
}

describe('resumo do resultado (Lote 2): página de detalhe', () => {
  it('mostra o resumo antes dos formatos de download e antes do contato comercial', async () => {
    const html = await renderDetalhe({
      barreirasConfirmadas: 6,
      pontosRevisao: 23,
      principais: ['Foco do teclado invisível'],
    });
    const resumo = html.indexOf('Resumo do resultado');
    const formato = html.indexOf('Baixar PDF executivo');
    const comercial = html.indexOf('Quer ir além deste resultado gratuito?');
    expect(resumo).toBeGreaterThan(-1);
    expect(resumo).toBeLessThan(formato);
    expect(comercial).toBeGreaterThan(formato);
    expect(html).toContain('6 barreiras confirmadas');
    expect(html).toContain('23 pontos de revisão humana');
    expect(html).toContain('Foco do teclado invisível');
  });

  it('sem resumo (relatório antigo), a página mostra só os formatos', async () => {
    const html = await renderDetalhe(null);
    expect(html).not.toContain('Resumo do resultado');
    expect(html).toContain('Baixar PDF executivo');
  });

  it('sem barreira confirmada, diz isso sem prometer aprovação', async () => {
    const html = await renderDetalhe({ barreirasConfirmadas: 0, pontosRevisao: 2, principais: [] });
    expect(html).toContain('Nenhuma barreira confirmada pelo teste automatizado.');
    expect(html).not.toMatch(/aprovad|conforme/i);
  });
});
