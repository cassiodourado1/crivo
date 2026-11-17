import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { productionChecks } from '@validador/checks';
import {
  MAX_DISCOVERED_PAGES,
  migrateFindings010To020,
  migrateFindingsLegacy,
  SCHEMA_VERSION,
  SCHEMA_VERSION_V020,
  SCHEMA_VERSION_V030,
  runAudit,
  serializeAuditRun,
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
  validador auditar <url...> [--saida <pasta>] [--paginas <n>]
  validador migrar <findings-0.1.0.json|findings-0.2.0.json|findings-0.3.0.json> [--saida <arquivo>]

auditar
  Audita, em Chromium, nos viewports celular (390×844) e desktop (1366×768), e grava
  findings.json na pasta de saída. Todas as URLs precisam ter a mesma origem
  (apenas http/https). Reutilizar a pasta sobrescreve o findings.json existente.

  -o, --saida <pasta>   Pasta de saída (padrão: ./auditoria-<data-hora>)
  -p, --paginas <n>     Total de páginas (1 a ${MAX_DISCOVERED_PAGES}). Com n > 1, informe uma única URL
                        inicial: a ferramenta seleciona a home e páginas de modelos distintos
                        pelo menu (nav/header) e pelo sitemap (robots.txt e /sitemap.xml),
                        só da mesma origem, sem login/cadastro/compra e respeitando robots.txt.
                        Padrão: 1 (audita exatamente as URLs informadas). Estado: loaded.

migrar
  Converte um findings.json dos contratos 0.1.0, 0.2.0 ou 0.3.0 para o atual (0.4.0) sem
  alterar o original. De 0.2.0/0.3.0, marca a prontidão de conteúdo como não avaliada
  (readiness = null) e calcula a análise derivada (problemas agregados).
  Grava o arquivo convertido e um relatório de migração. Se algum item não puder
  ser convertido com segurança, nada é convertido e o relatório explica o motivo.

  -o, --saida <arquivo> Arquivo convertido (padrão: <entrada>.v<versão atual>.json)

  -h, --ajuda           Mostra esta ajuda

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

const pct = (ratio: number | null) => (ratio === null ? 'n/d' : `${(ratio * 100).toFixed(1)}%`);

/** Resumo com todos os indicadores exigidos ao publicar um percentual (catálogo M1 v3, 3.5). */
function printSummary(run: AuditRun, file: string, io: CliIo): void {
  const a = run.summary.assertion;
  const c = run.coverage.conclusiveAutomatable;
  const cat = run.coverage.catalog;
  const h = run.coverage.humanReview;
  const bp = run.coverage.bestPractice;
  const inf = run.coverage.informational;
  io.out(`Auditoria concluída: ${run.runId}`);
  io.out(`Arquivo: ${file}`);
  io.out(
    `Páginas: ${run.sampledPages.length} (${run.target.discovery.mode === 'discovered' ? 'descobertas' : 'informadas'}) · Viewports: ${run.executionPlan.viewports.length} · Estados: ${run.executionPlan.states.map((s) => s.stateId).join(', ')}`,
  );
  if (run.target.discovery.mode === 'discovered') {
    const d = run.target.discovery;
    io.out(
      `Descoberta: ${run.sampledPages.length} de ${d.requestedPages} página(s) pedidas, ${d.candidates} candidata(s), ${d.omitted.length + d.omittedTruncated} omitida(s) (motivos em target.discovery.omitted).`,
    );
    for (const p of run.sampledPages) io.out(`  ${p.pageId} [${p.selection}] ${p.requestedUrl}`);
  }
  io.out(
    `Unidades planejadas: ${run.summary.units.planned} (executadas: ${run.summary.units.executed}, não executadas: ${run.summary.units.notExecuted})`,
  );
  io.out(
    `Avaliativas — aprovadas: ${a.passed} · reprovadas: ${a.failed} · revisão: ${a['needs-review']} · não verificadas: ${a['not-verified']} · não aplicáveis: ${a['not-applicable']}`,
  );
  io.out(
    `Cobertura automatizável conclusiva: ${c.numerator}/${c.denominator} unidades (${pct(c.ratio)}) — catálogo: ${cat.totalChecks} regras (${cat.wcagConclusiveCapable} WCAG conclusivas, ${cat.wcagHumanReviewRequired} WCAG de revisão humana, ${cat.bestPractice} boa prática, ${cat.informational} informativa(s)).`,
  );
  io.out(
    `  Não verificadas: ${c.notVerifiedUnits} · parciais: ${c.partialUnits} · reprovações em unidades parciais: ${c.failedInPartialUnits} · revisão em regras conclusivas: ${c.needsReviewUnits}`,
  );
  io.out(
    `Pendências humanas (fora da cobertura): ${h.needsReviewUnits} unidade(s) em revisão de ${h.applicableUnits} aplicável(is).`,
  );
  io.out(
    `Boa prática (fora da cobertura WCAG): ${bp.failed} reprovada(s), ${bp['needs-review']} em revisão, ${bp.passed} aprovada(s).`,
  );
  io.out(
    `Informativas (não são aprovação nem violação): ${inf.observed} observada(s), ${inf['not-observed']} não observada(s), ${inf['not-verified']} não verificada(s).`,
  );
  io.out(`Achados agrupados (mesma causa e elemento): ${run.summary.groupedFindings}.`);
  const an = run.analysis;
  io.out(
    `Problemas agregados (mesma regra, causa e componente): ${an.issues.length} — prioridade alta ${an.byPriority.alta}, média ${an.byPriority.media}, baixa ${an.byPriority.baixa}; origem reprovada ${an.bySourceStatus.failed}, em revisão ${an.bySourceStatus['needs-review']}. Prioridade é heurística, não nota.`,
  );
  io.out(
    'A cobertura mede unidades de verificação concluídas: não é nota de acessibilidade, nem cobertura da WCAG, nem percentual de conformidade.',
  );
  io.out('Auditoria automatizada parcial: não declara conformidade com a WCAG.');
}

async function migrate(args: string[], saida: string | undefined, io: CliIo): Promise<number> {
  const [input] = args;
  if (!input || args.length > 1) {
    io.err('Erro: informe exatamente um arquivo. Ex.: validador migrar auditoria/findings.json');
    return EXIT.uso;
  }
  const source = resolve(input);
  let text: string;
  try {
    text = await readFile(source, 'utf8');
  } catch {
    io.err(`Erro: não foi possível ler ${source}.`);
    return EXIT.uso;
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    io.err('Erro: o arquivo não é JSON válido.');
    return EXIT.uso;
  }
  const stem = basename(source, extname(source));
  const target = resolve(saida ?? join(dirname(source), `${stem}.v${SCHEMA_VERSION}.json`));
  if (target === source) {
    io.err('Erro: a saída não pode sobrescrever o arquivo original.');
    return EXIT.uso;
  }
  const exists = await stat(target).then(
    () => true,
    () => false,
  );
  if (exists) {
    io.err(`Erro: ${target} já existe; escolha outra saída com --saida.`);
    return EXIT.uso;
  }
  const sourceVersion =
    typeof data === 'object' && data !== null && 'schemaVersion' in data
      ? (data as { schemaVersion: unknown }).schemaVersion
      : undefined;
  const { run, report } =
    sourceVersion === SCHEMA_VERSION_V020 || sourceVersion === SCHEMA_VERSION_V030
      ? migrateFindingsLegacy(data)
      : migrateFindings010To020(data);
  const reportFile = join(
    dirname(target),
    `${basename(target, extname(target))}.relatorio-migracao.json`,
  );
  await writeFile(reportFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  if (!run) {
    io.err(`Migração bloqueada: nada foi convertido. Relatório: ${reportFile}`);
    for (const line of [...report.divergences, ...report.notConverted]) io.err(`- ${line}`);
    return EXIT.erro;
  }
  await writeFile(target, serializeAuditRun(run), 'utf8');
  io.out(`Migrado para ${run.schemaVersion}: ${target}`);
  io.out(`Relatório de migração: ${reportFile}`);
  io.out(`O original não foi alterado: ${source}`);
  return EXIT.ok;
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
        paginas: { type: 'string', short: 'p' },
        ajuda: { type: 'boolean', short: 'h' },
      },
    });
  } catch (error) {
    io.err(`Erro: ${describeArgError(error)}`);
    io.err('Use "validador --ajuda" para ver as opções.');
    return EXIT.uso;
  }

  const [command, ...rest] = parsed.positionals;
  if (parsed.values.ajuda || command === undefined) {
    io.out(AJUDA);
    return command === undefined && !parsed.values.ajuda ? EXIT.uso : EXIT.ok;
  }
  if (command === 'migrar') {
    if (parsed.values.paginas !== undefined) {
      io.err('Erro: --paginas não se aplica ao comando migrar.');
      return EXIT.uso;
    }
    return migrate(rest, parsed.values.saida, io);
  }
  if (command !== 'auditar') {
    io.err(`Erro: comando desconhecido "${command}". Comandos disponíveis: auditar, migrar.`);
    return EXIT.uso;
  }
  if (rest.length === 0) {
    io.err('Erro: informe ao menos uma URL. Ex.: validador auditar https://exemplo.com.br/');
    return EXIT.uso;
  }
  let pages = 1;
  if (parsed.values.paginas !== undefined) {
    pages = Number(parsed.values.paginas);
    if (!/^\d+$/.test(parsed.values.paginas) || pages < 1 || pages > MAX_DISCOVERED_PAGES) {
      io.err(`Erro: --paginas deve ser um inteiro entre 1 e ${MAX_DISCOVERED_PAGES}.`);
      return EXIT.uso;
    }
  }

  const outputDir =
    parsed.values.saida ?? `auditoria-${timestamp((overrides.now ?? (() => new Date()))())}`;

  try {
    const run = await runAudit({
      urls: rest,
      checks: productionChecks,
      pages,
      artifactsDir: outputDir,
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
