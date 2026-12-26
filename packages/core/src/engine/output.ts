import { access, mkdir, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { serializeAuditRun, type AuditRun } from '../contracts/findings.js';

export const FINDINGS_FILE = 'findings.json';

/**
 * Cria a pasta de saída pedida pelo usuário sem pendurar o comando.
 *
 * O `mkdir` recursivo do Node não retorna em alguns sistemas de arquivos quando o
 * ancestral existente não aceita a criação (observado em /proc: nem erro, nem
 * sucesso). Por isso os componentes ausentes são criados um a um, sem `recursive`,
 * depois de conferir que o ancestral existente é uma pasta com travessia e escrita.
 * Falha vira erro imediato e claro, indicando escolher outra pasta.
 */
export async function criarPastaDeSaida(outputDir: string): Promise<string> {
  const dir = resolve(outputDir);
  const ausentes: string[] = [];
  let ancestral = dir;
  for (;;) {
    let info;
    try {
      info = await stat(ancestral);
    } catch (erro) {
      const codigo = (erro as NodeJS.ErrnoException).code;
      if (codigo !== 'ENOENT' && codigo !== 'ENOTDIR') {
        throw new Error(
          `não foi possível conferir a pasta de saída em ${ancestral}: ${erro instanceof Error ? erro.message : String(erro)}`,
          { cause: erro },
        );
      }
      const pai = dirname(ancestral);
      if (pai === ancestral) {
        throw new Error(`pasta de saída inválida: ${dir}. Escolha outra pasta com --saida.`, {
          cause: erro,
        });
      }
      ausentes.push(ancestral);
      ancestral = pai;
      continue;
    }
    if (!info.isDirectory()) {
      throw new Error(
        `pasta de saída inválida: ${ancestral} existe e não é uma pasta. Escolha outra pasta com --saida.`,
      );
    }
    break;
  }
  try {
    await access(ancestral, constants.X_OK);
  } catch (erro) {
    throw new Error(
      `sem permissão de travessia em ${ancestral}, ancestral da pasta de saída ${dir}. Escolha outra pasta com --saida.`,
      { cause: erro },
    );
  }
  try {
    await access(ancestral, constants.W_OK);
  } catch (erro) {
    throw new Error(
      `sem permissão de escrita em ${ancestral}, ancestral da pasta de saída ${dir}. Escolha outra pasta com --saida.`,
      { cause: erro },
    );
  }
  for (const componente of ausentes.reverse()) {
    try {
      await mkdir(componente);
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code !== 'EEXIST') throw erro;
      let info;
      try {
        info = await stat(componente);
      } catch (erroStat) {
        throw new Error(
          `não foi possível conferir a pasta de saída em ${componente}: ${erroStat instanceof Error ? erroStat.message : String(erroStat)}`,
          { cause: erroStat },
        );
      }
      if (!info.isDirectory()) {
        throw new Error(
          `pasta de saída inválida: ${componente} existe e não é uma pasta. Escolha outra pasta com --saida.`,
          { cause: erro },
        );
      }
    }
  }
  return dir;
}

/**
 * Grava findings.json na pasta de saída (criada se necessário), após validar o
 * objeto contra o contrato. Devolve o caminho absoluto do arquivo.
 */
export async function writeAuditOutput(run: AuditRun, outputDir: string): Promise<string> {
  const dir = await criarPastaDeSaida(outputDir);
  const file = join(dir, FINDINGS_FILE);
  await writeFile(file, serializeAuditRun(run), 'utf8');
  return file;
}
