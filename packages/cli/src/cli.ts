import { parseArgs } from 'node:util';
import { productionChecks } from '@validador/checks';
import {
  runAudit,
  TargetValidationError,
  writeAuditOutput,
  type AuditOptions,
  type AuditRun,
} from '@validador/core';

/** Códigos de saída da CLI. */
export const EXIT = { ok: 0, erro: 1, uso: 2 } as const;

export interface CliIo {
  out(line: string): void;
  err(line: string): void;
}

export interface CliOverrides {
  /** Substitui opções do motor (usado em testes). */
  audit?: Partial<Pick<AuditOptions, 'checks' | 'limits' | 'launchBrowser'>>;
  now?: () => Date;
}

const AJUDA = `Uso:
  validador auditar <url...> [--saida <pasta>]

Audita as URLs informadas (uma ou mais, todas da mesma origem, apenas http/https)
em Chromium, nos viewports celular (390×844) e desktop (1366×768), e grava
findings.json na pasta de saída.

Opções:
  -o, --saida <pasta>  Pasta de saída (padrão: ./auditoria-<data-hora>)
  -h, --ajuda          Mostra esta ajuda

Esta é uma auditoria automatizada parcial. Ela não declara conformidade com a WCAG.`;

const defaultIo: CliIo = {
  out: (l) => console.log(l),
  err: (l) => console.error(l),
};

function describeArgError(error: unknown): string {
  const code = (error as { code?: unknown }).code;
  const message = error instanceof Error ? error.message : String(error);
  const option = /'(-{1,2}[^'\s,]+)/.exec(message)?.[1] ?? '';
  if (code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') return `opção não reconhecida: ${option}.`;
  if (code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE') {
    return `valor ausente ou inválido para a opção ${option}.`;
  }
  return message;
}

function timestamp(date: Date): string {
  return date
    .toISOString()
    .replace(/\.\d+Z$/, '')
    .replace(/[-:]/g, '')
    .replace('T', '-');
}

function printSummary(run: AuditRun, file: string, io: CliIo): void {
  const a = run.summary.assertion;
  const cov = run.coverage.conclusiveAutomatable;
  const ratio = cov.ratio === null ? 'n/d' : `${(cov.ratio * 100).toFixed(1)}%`;
  io.out(`Auditoria concluída: ${run.runId}`);
  io.out(`Arquivo: ${file}`);
  io.out(
    `Páginas: ${run.sampledPages.length} · Viewports: ${run.executionPlan.viewports.length} · Unidades planejadas: ${run.summary.units.planned} (executadas: ${run.summary.units.executed})`,
  );
  io.out(
    `Avaliativas — aprovadas: ${a.passed} · reprovadas: ${a.failed} · revisão manual: ${a['needs-review']} · não verificadas: ${a['not-verified']} · não aplicáveis: ${a['not-applicable']}`,
  );
  io.out(
    `Cobertura automatizável conclusiva: ${cov.numerator}/${cov.denominator} unidades planejadas concluídas (${ratio}), com ${run.coverage.catalog.totalChecks} ${run.coverage.catalog.totalChecks === 1 ? 'regra' : 'regras'} no catálogo desta execução.`,
  );
  io.out(
    'Essa cobertura mede a execução das unidades planejadas: não é nota de acessibilidade, nem cobertura da WCAG, nem percentual de conformidade.',
  );
  io.out('Auditoria automatizada parcial: não declara conformidade com a WCAG.');
}

export async function runCli(
  argv: readonly string[],
  io: CliIo = defaultIo,
  overrides: CliOverrides = {},
): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        saida: { type: 'string', short: 'o' },
        ajuda: { type: 'boolean', short: 'h' },
      },
    });
  } catch (error) {
    io.err(`Erro: ${describeArgError(error)}`);
    io.err('Use "validador --ajuda" para ver as opções.');
    return EXIT.uso;
  }

  const [command, ...urls] = parsed.positionals;
  if (parsed.values.ajuda || command === undefined) {
    io.out(AJUDA);
    return command === undefined && !parsed.values.ajuda ? EXIT.uso : EXIT.ok;
  }
  if (command !== 'auditar') {
    io.err(`Erro: comando desconhecido "${command}". Comando disponível: auditar.`);
    return EXIT.uso;
  }
  if (urls.length === 0) {
    io.err('Erro: informe ao menos uma URL. Ex.: validador auditar https://exemplo.com.br/');
    return EXIT.uso;
  }

  const outputDir =
    parsed.values.saida ?? `auditoria-${timestamp((overrides.now ?? (() => new Date()))())}`;

  try {
    const run = await runAudit({
      urls,
      checks: productionChecks,
      ...overrides.audit,
    });
    const file = await writeAuditOutput(run, outputDir);
    printSummary(run, file, io);
    return EXIT.ok;
  } catch (error) {
    if (error instanceof TargetValidationError) {
      io.err('Erro: URLs recusadas.');
      for (const problem of error.problems) io.err(`- ${problem}`);
      return EXIT.uso;
    }
    io.err(`Erro inesperado: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.erro;
  }
}
