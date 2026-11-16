import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { serializeAuditRun, type AuditRun } from '../contracts/findings.js';

export const FINDINGS_FILE = 'findings.json';

/**
 * Grava findings.json na pasta de saída (criada se necessário), após validar o
 * objeto contra o contrato. Devolve o caminho absoluto do arquivo.
 */
export async function writeAuditOutput(run: AuditRun, outputDir: string): Promise<string> {
  const dir = resolve(outputDir);
  await mkdir(dir, { recursive: true });
  const file = join(dir, FINDINGS_FILE);
  await writeFile(file, serializeAuditRun(run), 'utf8');
  return file;
}
