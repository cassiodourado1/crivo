import { access, mkdir, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { serializeAuditRun, type AuditRun } from '../contracts/findings.js';

export const FINDINGS_FILE = 'findings.json';

/**
 * Cria a pasta de saída pedida pelo usuário sem pendurar o comando.
 *
 * O `mkdir` recursivo do Node não retorna em alguns sistemas de arquivos quando o
 * ancestral existente não é gravável (observado em /proc: nem erro, nem sucesso).
 * Conferir antes o ancestral existente transforma a trava em erro imediato e claro:
 * ele precisa ser uma pasta com permissão de escrita e travessia.
 */
export async function criarPastaDeSaida(outputDir: string): Promise<string> {
  const dir = resolve(outputDir);
  let ancestral = dir;
  for (;;) {
    const info = await stat(ancestral).catch(() => null);
    if (info) {
      if (!info.isDirectory()) {
        throw new Error(
          `pasta de saída inválida: ${ancestral} existe e não é uma pasta. Escolha outra pasta com --saida.`,
        );
      }
      try {
        await access(ancestral, constants.W_OK | constants.X_OK);
      } catch {
        throw new Error(
          `sem permissão de escrita em ${ancestral}, ancestral da pasta de saída ${dir}. Escolha outra pasta com --saida.`,
        );
      }
      break;
    }
    const pai = dirname(ancestral);
    if (pai === ancestral) break;
    ancestral = pai;
  }
  await mkdir(dir, { recursive: true });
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
