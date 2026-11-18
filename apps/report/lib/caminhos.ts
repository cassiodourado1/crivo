import { isAbsolute, resolve } from 'node:path';

/**
 * Caminho informado na linha de comando, resolvido a partir do diretório em que o usuário
 * chamou o comando. Com `pnpm --filter @validador/report gerar`, o processo roda em apps/report,
 * e o pnpm guarda o diretório original em INIT_CWD; sem ele, vale o diretório atual.
 */
export function caminhoDoUsuario(p: string, env: NodeJS.ProcessEnv = process.env): string {
  return isAbsolute(p) ? p : resolve(env.INIT_CWD ?? process.cwd(), p);
}
