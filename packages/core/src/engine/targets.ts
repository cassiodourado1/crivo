/** Erro de validação das URLs informadas, com mensagens em português. */
export class TargetValidationError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`URLs inválidas para auditoria:\n- ${problems.join('\n- ')}`);
    this.name = 'TargetValidationError';
    this.problems = problems;
  }
}

export interface ResolvedTargets {
  origin: string;
  pages: { pageId: string; url: string }[];
}

/**
 * Valida as URLs informadas pelo usuário:
 * - somente http e https;
 * - sem credenciais embutidas (usuário/senha);
 * - todas da mesma origem (esquema + host + porta);
 * - dentro do limite de páginas.
 * O fragmento (#...) é descartado e URLs repetidas são unificadas, para que a
 * mesma página não gere unidades duplicadas.
 */
export function resolveTargets(rawUrls: readonly string[], maxPages: number): ResolvedTargets {
  const problems: string[] = [];
  if (rawUrls.length === 0) problems.push('Informe ao menos uma URL.');

  const parsed: URL[] = [];
  for (const raw of rawUrls) {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      problems.push(`"${raw}" não é uma URL válida.`);
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      problems.push(
        `"${raw}" usa o esquema "${url.protocol.replace(/:$/, '')}"; apenas http e https são aceitos.`,
      );
      continue;
    }
    if (url.username || url.password) {
      problems.push(`"${raw}" contém credenciais; URLs com usuário ou senha não são aceitas.`);
      continue;
    }
    url.hash = '';
    parsed.push(url);
  }

  const origins = [...new Set(parsed.map((u) => u.origin))];
  if (origins.length > 1) {
    problems.push(
      `Todas as URLs devem ter a mesma origem (esquema, domínio e porta). Origens recebidas: ${origins.join(', ')}.`,
    );
  }

  const unique = [...new Set(parsed.map((u) => u.href))];
  if (unique.length > maxPages) {
    problems.push(`No máximo ${maxPages} URLs por execução; recebidas ${unique.length}.`);
  }

  if (problems.length > 0) throw new TargetValidationError(problems);

  return {
    origin: origins[0] as string,
    pages: unique.map((url, i) => ({ pageId: `p${i + 1}`, url })),
  };
}
