import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compararAuditorias, serializarComparacao } from '@validador/core';
import {
  lerRun,
  lerTexto,
  EXECUCOES,
  DADOS,
  recalcular,
} from '../../../packages/core/test/comparacao-helpers.ts';
import { gerarRelatorioComparacao } from '../lib/comparacao/gerar.ts';
import { ErroEntradaRelatorioComparacao } from '../lib/comparacao/gerar.ts';
import { serveDirectory } from '../lib/static-server.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'crivo-comparativo-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Escreve comparison.json de um par controlado e devolve os caminhos das três entradas. */
async function entradas(
  baseNome: string,
  atualNome: string,
  pasta: string,
): Promise<{ comparacao: string; base: string; atual: string; texto: string }> {
  const resultado = compararAuditorias({ base: lerTexto(baseNome), atual: lerTexto(atualNome) });
  if (!resultado.ok) throw new Error('par controlado recusado');
  await mkdir(pasta, { recursive: true });
  // Mesma serialização da CLI: o artefato copiável já sai redigido.
  const texto = serializarComparacao(resultado.comparacao, resultado.identidades);
  const comparacao = join(pasta, 'comparison.json');
  await writeFile(comparacao, texto, 'utf8');
  return {
    comparacao,
    base: join(DADOS, baseNome),
    atual: join(DADOS, atualNome),
    texto,
  };
}

describe('relatório do comparativo: gravação', () => {
  it('grava index, CSS, script e cópia exata do artefato validado', async () => {
    const e = await entradas(EXECUCOES.defeitoA, EXECUCOES.corrigidoB, join(dir, 'entrada'));
    const saida = join(dir, 'saida');

    const r = await gerarRelatorioComparacao({
      comparacao: e.comparacao,
      base: e.base,
      atual: e.atual,
      saida,
    });

    expect(r.itens).toBe(4);
    const html = await readFile(join(saida, 'index.html'), 'utf8');
    expect(html).toContain('<html lang="pt-BR">');
    expect(await stat(join(saida, 'comparacao.css'))).toBeTruthy();
    expect(await stat(join(saida, 'comparacao.js'))).toBeTruthy();
    expect(await readFile(join(saida, 'comparison.json'), 'utf8')).toBe(e.texto);
  });

  it('recusa execuções trocadas sem gravar o relatório', async () => {
    const e = await entradas(EXECUCOES.defeitoA, EXECUCOES.corrigidoB, join(dir, 'entrada'));
    const saida = join(dir, 'saida');

    await expect(
      gerarRelatorioComparacao({ comparacao: e.comparacao, base: e.atual, atual: e.base, saida }),
    ).rejects.toBeInstanceOf(ErroEntradaRelatorioComparacao);
    await expect(stat(join(saida, 'index.html'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('recusa comparison.json adulterado (contagem que não confere)', async () => {
    const e = await entradas(EXECUCOES.defeitoA, EXECUCOES.corrigidoB, join(dir, 'entrada'));
    const adulterado = JSON.parse(e.texto) as { resumo: { resolvidos: number } };
    adulterado.resumo.resolvidos = 7;
    await writeFile(e.comparacao, JSON.stringify(adulterado), 'utf8');

    await expect(
      gerarRelatorioComparacao({
        comparacao: e.comparacao,
        base: e.base,
        atual: e.atual,
        saida: join(dir, 'saida'),
      }),
    ).rejects.toThrow(/resumo/);
  });
});

describe('relatório do comparativo: capturas', () => {
  const PNG = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cfc0f01f0005000201a5d5b9e90000000049454e44ae426082',
    'hex',
  );

  /** Base C com o mesmo caminho de captura em todas as ocorrências (sem alterar o restante). */
  async function baseComCaptura(caminho: string): Promise<string> {
    const run = lerRun(EXECUCOES.defeitoC) as unknown as {
      results: { occurrences: { evidence: { screenshot?: unknown } }[] }[];
    };
    for (const r of run.results) {
      for (const o of r.occurrences) o.evidence.screenshot = { path: caminho, highlight: null };
    }
    const pasta = join(dir, 'base');
    await mkdir(join(pasta, 'capturas'), { recursive: true });
    await writeFile(join(pasta, 'capturas', 'ok.png'), PNG);
    const arquivo = join(pasta, 'findings.json');
    await writeFile(arquivo, JSON.stringify(run), 'utf8');
    return arquivo;
  }

  it('copia captura segura e existente para a saída e a referencia no HTML', async () => {
    const e = await entradas(EXECUCOES.defeitoC, EXECUCOES.defeitoD, join(dir, 'entrada'));
    const saida = join(dir, 'saida');

    const r = await gerarRelatorioComparacao({
      comparacao: e.comparacao,
      base: await baseComCaptura('capturas/ok.png'),
      atual: e.atual,
      saida,
    });

    expect(r.capturasCopiadas).toBeGreaterThan(0);
    expect(await stat(join(saida, 'evidencias', 'base', 'capturas', 'ok.png'))).toBeTruthy();
    const html = await readFile(join(saida, 'index.html'), 'utf8');
    expect(html).toContain('src="evidencias/base/capturas/ok.png"');
  });

  it('caminho fora de capturas/ não é copiado nem referenciado', async () => {
    const e = await entradas(EXECUCOES.defeitoC, EXECUCOES.defeitoD, join(dir, 'entrada'));
    const saida = join(dir, 'saida');

    const r = await gerarRelatorioComparacao({
      comparacao: e.comparacao,
      base: await baseComCaptura('../ok.png'),
      atual: e.atual,
      saida,
    });

    expect(r.capturasCopiadas).toBe(0);
    const html = await readFile(join(saida, 'index.html'), 'utf8');
    expect(html).not.toContain('../ok.png');
    expect(html).not.toContain('<img ');
  });

  it('duas capturas gerais no mesmo lado: cópias, nomes distintos e cada link abre o próprio arquivo', async () => {
    const e = await entradas(EXECUCOES.defeitoA, EXECUCOES.corrigidoB, join(dir, 'entrada'));
    // Posterior de c1 (aprovado, sem ocorrência): duas evidências gerais com captura sintética.
    const pasta = join(dir, 'atual-sintetica');
    await mkdir(join(pasta, 'capturas'), { recursive: true });
    await writeFile(join(pasta, 'capturas', 'geral-1.png'), PNG);
    await writeFile(join(pasta, 'capturas', 'geral-2.png'), PNG);
    const run = lerRun(EXECUCOES.corrigidoB) as unknown as {
      results: { unitId: string; evidence: Record<string, unknown>[] }[];
    };
    const unidade = run.results.find(
      (r) => r.unitId === 'content-page-language::p1::loaded::mobile',
    );
    const modelo = unidade?.evidence[0];
    if (!unidade || !modelo) throw new Error('fixture sem evidência geral na unidade');
    const marcador = 'MARCADOR-SENSIVEL-ENTRADA';
    unidade.evidence = ['geral-1.png', 'geral-2.png'].map((nome) => ({
      ...structuredClone(modelo),
      reproduction: `${String(modelo.reproduction)} ${marcador}`,
      screenshot: { path: `capturas/${nome}`, highlight: null },
    }));
    const atual = join(pasta, 'findings.json');
    await writeFile(atual, JSON.stringify(run), 'utf8');
    const saida = join(dir, 'saida-geral');

    const r = await gerarRelatorioComparacao({
      comparacao: e.comparacao,
      base: e.base,
      atual,
      saida,
    });

    expect(r.capturasCopiadas).toBe(2);
    expect(r.capturasIndisponiveis).toBe(0);
    const html = await readFile(join(saida, 'index.html'), 'utf8');
    const ligacoes = [
      ...html.matchAll(
        /<img src="evidencias\/atual\/capturas\/(geral-\d\.png)" alt="([^"]+)"[^>]*>.*?<a href="(evidencias\/atual\/capturas\/geral-\d\.png)" aria-label="([^"]+)">Abrir captura em tamanho original<\/a>/g,
      ),
    ];
    expect(ligacoes).toHaveLength(2);
    const alts = ligacoes.map((m) => m[2] ?? '');
    const nomes = ligacoes.map((m) => m[4] ?? '');
    expect(new Set(alts).size).toBe(2);
    expect(new Set(nomes).size).toBe(2);
    for (const m of ligacoes) {
      expect(m[3]).toBe(`evidencias/atual/capturas/${m[1]}`);
    }
    for (const nome of [...alts, ...nomes]) {
      expect(nome).not.toContain(marcador);
      expect(nome).not.toContain('capturas/');
    }

    // Abrir: o link leva ao arquivo copiado e o servidor entrega a mesma imagem.
    const servidor = await serveDirectory(saida);
    try {
      for (const m of ligacoes) {
        const resposta = await fetch(`${servidor.url}${m[3]}`);
        expect(resposta.status).toBe(200);
        expect(resposta.headers.get('content-type')).toContain('image/png');
        expect(Buffer.from(await resposta.arrayBuffer()).equals(PNG)).toBe(true);
      }
    } finally {
      await servidor.close();
    }
  });
});

describe('relatório do comparativo: capturas com link simbólico', () => {
  const PNG = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cfc0f01f0005000201a5d5b9e90000000049454e44ae426082',
    'hex',
  );

  /** Base C com o caminho de captura informado, gravada numa pasta própria da execução. */
  async function baseEm(pasta: string, caminho: string): Promise<string> {
    const run = lerRun(EXECUCOES.defeitoC) as unknown as {
      results: { occurrences: { evidence: { screenshot?: unknown } }[] }[];
    };
    for (const r of run.results) {
      for (const o of r.occurrences) o.evidence.screenshot = { path: caminho, highlight: null };
    }
    await mkdir(pasta, { recursive: true });
    const arquivo = join(pasta, 'findings.json');
    await writeFile(arquivo, JSON.stringify(run), 'utf8');
    return arquivo;
  }

  it('recusa diretório capturas/ vinculado para fora da pasta da execução', async () => {
    const e = await entradas(EXECUCOES.defeitoC, EXECUCOES.defeitoD, join(dir, 'entrada'));
    // Segredo fora da execução: o PNG existe e é arquivo regular, mas não pertence à pasta.
    await mkdir(join(dir, 'externo'), { recursive: true });
    await writeFile(join(dir, 'externo', 'segredo.png'), PNG);
    const pasta = join(dir, 'base');
    await mkdir(pasta, { recursive: true });
    await symlink(join(dir, 'externo'), join(pasta, 'capturas'), 'dir');
    const base = await baseEm(pasta, 'capturas/segredo.png');
    const saida = join(dir, 'saida');

    const r = await gerarRelatorioComparacao({
      comparacao: e.comparacao,
      base,
      atual: e.atual,
      saida,
    });

    expect(r.capturasCopiadas).toBe(0);
    await expect(
      stat(join(saida, 'evidencias', 'base', 'capturas', 'segredo.png')),
    ).rejects.toMatchObject({
      code: 'ENOENT',
    });
    const html = await readFile(join(saida, 'index.html'), 'utf8');
    expect(html).not.toContain('evidencias/base/capturas/segredo.png');
  });

  it('recusa arquivo final que é link simbólico, mesmo com capturas/ real', async () => {
    const e = await entradas(EXECUCOES.defeitoC, EXECUCOES.defeitoD, join(dir, 'entrada'));
    await mkdir(join(dir, 'externo'), { recursive: true });
    await writeFile(join(dir, 'externo', 'segredo.png'), PNG);
    const pasta = join(dir, 'base');
    await mkdir(join(pasta, 'capturas'), { recursive: true });
    await symlink(join(dir, 'externo', 'segredo.png'), join(pasta, 'capturas', 'link.png'), 'file');
    const base = await baseEm(pasta, 'capturas/link.png');
    const saida = join(dir, 'saida');

    const r = await gerarRelatorioComparacao({
      comparacao: e.comparacao,
      base,
      atual: e.atual,
      saida,
    });

    expect(r.capturasCopiadas).toBe(0);
    await expect(
      stat(join(saida, 'evidencias', 'base', 'capturas', 'link.png')),
    ).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });
});

describe('relatório do comparativo: conclusões ligadas aos insumos', () => {
  it('recusa findings posterior com conteúdo trocado e IDs, referências e resumo preservados', async () => {
    const e = await entradas(EXECUCOES.defeitoA, EXECUCOES.corrigidoB, join(dir, 'entrada'));
    // Mesmo runId, unidades, ocorrências e contagens; só a página deixa de ser HTML. Pela regra
    // do núcleo, a unidade aprovada deixa de provar ausência e o item A→B não seria "resolvido".
    const trocado = lerRun(EXECUCOES.corrigidoB);
    for (const pagina of trocado.sampledPages) {
      for (const carregamento of pagina.loads) carregamento.contentType = 'application/pdf';
    }
    const atual = join(dir, 'atual-trocado.json');
    await writeFile(atual, JSON.stringify(trocado), 'utf8');
    const saida = join(dir, 'saida');

    const erro = await gerarRelatorioComparacao({
      comparacao: e.comparacao,
      base: e.base,
      atual,
      saida,
    }).catch((err: unknown) => err);

    expect(erro).toBeInstanceOf(ErroEntradaRelatorioComparacao);
    expect((erro as Error).message).toMatch(/não corresponde às execuções: diverge em .*itens/);
    await expect(stat(join(saida, 'index.html'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('aceita o par original com o mesmo conteúdo reescrito em outra formatação', async () => {
    const e = await entradas(EXECUCOES.defeitoA, EXECUCOES.corrigidoB, join(dir, 'entrada'));
    const reescrito = join(dir, 'atual-reescrito.json');
    await writeFile(reescrito, JSON.stringify(lerRun(EXECUCOES.corrigidoB), null, 4), 'utf8');

    const r = await gerarRelatorioComparacao({
      comparacao: e.comparacao,
      base: e.base,
      atual: reescrito,
      saida: join(dir, 'saida'),
    });

    expect(r.itens).toBe(4);
  });
});

describe('relatório do comparativo: URLs com query no comparison.json copiável', () => {
  const TOKEN = 'SEGREDO-relatorio-9f8e7d6c5b4a3928';

  /** Mesmo par controlado, com token na query das URLs solicitadas e finais (dado sintético). */
  async function paresComToken(pasta: string) {
    const comTokenNaQuery = (nome: string) => {
      const run = lerRun(nome);
      for (const pagina of run.sampledPages) {
        pagina.requestedUrl = `${pagina.requestedUrl}?token=${TOKEN}#sessao`;
        for (const carregamento of pagina.loads) {
          if (carregamento.finalUrl !== null)
            carregamento.finalUrl = `${carregamento.finalUrl}?token=${TOKEN}`;
        }
      }
      return JSON.stringify(recalcular(run));
    };
    const base = comTokenNaQuery(EXECUCOES.defeitoA);
    const atual = comTokenNaQuery(EXECUCOES.corrigidoB);
    const resultado = compararAuditorias({ base, atual });
    if (!resultado.ok) throw new Error('par com token recusado');
    await mkdir(pasta, { recursive: true });
    const comparacao = join(pasta, 'comparison.json');
    await writeFile(
      comparacao,
      serializarComparacao(resultado.comparacao, resultado.identidades),
      'utf8',
    );
    const baseArq = join(pasta, 'base.json');
    const atualArq = join(pasta, 'atual.json');
    await writeFile(baseArq, base, 'utf8');
    await writeFile(atualArq, atual, 'utf8');
    return { comparacao, base: baseArq, atual: atualArq, resultado: resultado.comparacao };
  }

  it('gera o relatório, reconcilia o artefato redigido e não grava o token em nenhum arquivo', async () => {
    const e = await paresComToken(join(dir, 'entrada'));
    const saida = join(dir, 'saida');
    const r = await gerarRelatorioComparacao({
      comparacao: e.comparacao,
      base: e.base,
      atual: e.atual,
      saida,
    });
    expect(r.itens).toBe(4);
    for (const nome of ['index.html', 'comparison.json']) {
      expect(await readFile(join(saida, nome), 'utf8')).not.toContain(TOKEN);
    }
  });

  it.each(['1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.4.0'])(
    'recusa comparison.json de política %s com mensagem para gerar de novo',
    async (politica) => {
      const e = await paresComToken(join(dir, `legado-${politica}`));
      const legado = { ...e.resultado, policyVersion: politica };
      await writeFile(e.comparacao, JSON.stringify(legado), 'utf8');
      await expect(
        gerarRelatorioComparacao({
          comparacao: e.comparacao,
          base: e.base,
          atual: e.atual,
          saida: join(dir, `saida-legado-${politica}`),
        }),
      ).rejects.toThrow(/é anterior à política 1\.5\.0 \(.+\)\. Gere-o de novo com a CLI\./);
    },
  );
});

describe('relatório do comparativo: valores livres do ambiente', () => {
  const MARCADOR = 'MARCADOR-SINTETICO-relatorio-ambiente-3e7a';

  it('a cópia do comparison.json e o index.html não gravam valores livres do ambiente', async () => {
    const base = lerRun(EXECUCOES.defeitoA);
    base.environment.userAgent = `Mozilla/5.0 ${MARCADOR}`;
    const atual = lerRun(EXECUCOES.corrigidoB);
    atual.environment.userAgent = `Mozilla/5.0 outro ${MARCADOR}`;
    atual.environment.autoplayPolicy = `texto livre ${MARCADOR}`;
    const baseTexto = JSON.stringify(recalcular(base));
    const atualTexto = JSON.stringify(recalcular(atual));
    const resultado = compararAuditorias({ base: baseTexto, atual: atualTexto });
    if (!resultado.ok) throw new Error('par com marcador recusado');
    const entrada = join(dir, 'entrada');
    await mkdir(entrada, { recursive: true });
    const comparacao = join(entrada, 'comparison.json');
    await writeFile(
      comparacao,
      serializarComparacao(resultado.comparacao, resultado.identidades),
      'utf8',
    );
    const baseArq = join(entrada, 'base.json');
    const atualArq = join(entrada, 'atual.json');
    await writeFile(baseArq, baseTexto, 'utf8');
    await writeFile(atualArq, atualTexto, 'utf8');
    const saida = join(dir, 'saida');
    await gerarRelatorioComparacao({ comparacao, base: baseArq, atual: atualArq, saida });
    for (const nome of ['index.html', 'comparison.json']) {
      expect(await readFile(join(saida, nome), 'utf8')).not.toContain(MARCADOR);
    }
    const html = await readFile(join(saida, 'index.html'), 'utf8');
    expect(html).toContain('navegador.userAgent');
    expect(html).toContain('[omitido]');
  });
});
