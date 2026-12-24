import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EXECUCOES, lerRun } from '../../../packages/core/test/comparacao-helpers.ts';
import { gerarRelatorioComparacao } from '../lib/comparacao/gerar.ts';
import { comPaginas, gravarPar, ORIGEM } from './comparacao-par.ts';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'crivo-publicacao-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const MARCA = 'MARCA-SINTETICA';

describe('comparison.json publicado não repete texto descartado pelo parser (parecer item 2)', () => {
  // Campo repetido antes do legítimo: JSON.parse fica com o último valor, mas o texto tem o primeiro.
  const repeticoes: [string, (texto: string, legitima: string) => string][] = [
    [
      'origem repetida com credencial, query e fragmento antes do membro legítimo',
      (texto, legitima) =>
        texto.replace(
          '{',
          `{\n  "origem": ${JSON.stringify(`http://usuario:${MARCA}-cred@127.0.0.1:4187/?token=${MARCA}-query#${MARCA}-frag`)},`,
        ),
    ],
    [
      'pageUrl repetida com query sintética antes do membro legítimo',
      (texto) =>
        texto.replace(
          '"pageUrl": "',
          `"pageUrl": "${ORIGEM}/idioma/sem-lang.html?token=${MARCA}-item", "pageUrl": "`,
        ),
    ],
  ];

  it.each(repeticoes)(
    '%s: o arquivo publicado não contém os marcadores e é a forma canônica',
    async (_, injetar) => {
      const base = comPaginas(lerRun(EXECUCOES.defeitoA), {});
      const atual = comPaginas(lerRun(EXECUCOES.corrigidoB), {});
      const par = await gravarPar(dir, base, atual);
      await writeFile(par.comparacao, injetar(par.texto, ''), 'utf8');
      const saida = join(dir, 'saida');
      await gerarRelatorioComparacao({
        comparacao: par.comparacao,
        base: par.base,
        atual: par.atual,
        saida,
      });
      const publicado = await readFile(join(saida, 'comparison.json'), 'utf8');
      expect(publicado).not.toContain(MARCA);
      expect(publicado).not.toContain('usuario');
      expect(publicado).not.toContain('token=');
      // Mesma serialização que a CLI grava para o mesmo comparativo válido.
      expect(publicado).toBe(par.texto);
    },
  );
});
