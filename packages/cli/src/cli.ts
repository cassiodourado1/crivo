import { spawn } from 'node:child_process';
import type { Stats } from 'node:fs';
import { lstat, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { comparar, ErroEntradaComparacao, lerArquivo } from './comparar.js';
import { productionChecks } from '@validador/checks';
import { createEducacaoChecks, PACKS } from '@validador/packs';
import {
  avaliarIntegridade,
  BrowserStartupFailureError,
  BrowserUnavailableError,
  ErroOrcamentoComparacao,
  MAX_DISCOVERED_PAGES,
  mensagemNaoAuditada,
  ROTULO_RESULTADO_PAGINA,
  ROTULO_SITUACAO_EXECUCAO,
  ROTULO_SITUACAO_PAGINA,
  migrateFindings010To020,
  migrateFindingsLegacy,
  parseFindingsJson,
  SCHEMA_VERSION,
  SCHEMA_VERSION_V020,
  SCHEMA_VERSION_V030,
  runAudit,
  serializeAuditRun,
  TargetValidationError,
  criarPastaDeSaida,
  writeAuditOutput,
  type AuditOptions,
  type AuditRun,
  type CheckDefinition,
  type Integridade,
  type TimingEvent,
} from '@validador/core';
import { gravarTempos } from './tempos.js';
import {
  parseDesempenho,
  runDesempenho,
  writeDesempenho,
  type DesempenhoOptions,
  type DesempenhoRun,
} from '@validador/desempenho';
import {
  parseDiagnostico,
  runDiagnostico,
  writeDiagnostico,
  type DiagnosticoOptions,
  type DiagnosticoRun,
} from '@validador/diagnostico';

/** Códigos de saída da CLI. */
export const EXIT = { ok: 0, erro: 1, uso: 2 } as const;

/** Prazo padrão da auditoria, em minutos (o mesmo teto de 20 min do core). */
export const PRAZO_MINUTOS_PADRAO = 20;
/** Teto são para --prazo-minutos: acima disso é quase certamente erro de digitação. */
export const PRAZO_MINUTOS_MAXIMO = 240;

/** Viewports auditados por página (celular e desktop, como na ajuda). */
const VIEWPORTS_POR_PAGINA = 2;
/**
 * Folga mínima por página/viewport abaixo da qual o aviso prévio dispara. A cota local do
 * core é 75% da fatia justa do prazo por par página/viewport; com menos de 60 s de cota,
 * só carregar a página e aguardar a prontidão já pode consumir a maior parte dela (os
 * prazos de navegação e prontidão do core somam 40 s no pior caso admitido), então o
 * risco de resultado parcial é concreto. É um limiar de aviso, não uma estimativa de
 * duração: página rápida conclui com folga menor e página lenta pode estourar com folga maior.
 */
const COTA_MINIMA_SEM_AVISO_MS = 60_000;

/**
 * Aviso prévio honesto de parcial provável, ou null quando há folga. Não promete duração
 * nem estima tempo por página: só compara páginas estimadas × viewports com o prazo, pela
 * mesma cota (75% da fatia justa) que o core usa para repartir o orçamento.
 */
export function avisoPrazoProvavelParcial(
  paginasEstimadas: number,
  prazoMinutos: number,
): string | null {
  const pares = paginasEstimadas * VIEWPORTS_POR_PAGINA;
  const cotaMs = (0.75 * prazoMinutos * 60_000) / pares;
  if (cotaMs >= COTA_MINIMA_SEM_AVISO_MS) return null;
  const prazo =
    prazoMinutos >= 1
      ? `${prazoMinutos} minuto(s)`
      : `${Math.max(1, Math.round(prazoMinutos * 60))} segundo(s)`;
  return (
    `Aviso: ${paginasEstimadas} página(s) × ${VIEWPORTS_POR_PAGINA} viewports em um prazo de ` +
    `${prazo} deixam pouca folga por página/viewport; a auditoria pode ` +
    `terminar parcial, com verificações não verificadas (não é aprovação). Para reduzir o ` +
    `risco, aumente --prazo-minutos ou reduza --paginas.`
  );
}

export interface CliIo {
  out(line: string): void;
  err(line: string): void;
  /** Progresso durante a execução (opcional; o terminal real mostra, os testes não). */
  progress?(line: string): void;
}

/** Linhas de progresso com o tempo decorrido. */
function progresso(io: CliIo): (line: string) => void {
  const t0 = performance.now();
  return (line) => {
    const s = Math.round((performance.now() - t0) / 1000);
    io.progress?.(
      `[${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}] ${line}`,
    );
  };
}

export interface CliOverrides {
  /** Substitui opções do motor (usado em testes). */
  audit?: Partial<Pick<AuditOptions, 'checks' | 'limits' | 'launchBrowser' | 'startupTimeoutMs'>>;
  desempenho?: Partial<
    Pick<DesempenhoOptions, 'profiles' | 'fetch' | 'launchBrowser' | 'startupTimeoutMs'>
  >;
  diagnostico?: Partial<
    Pick<
      DiagnosticoOptions,
      'launchBrowser' | 'dns' | 'certificado' | 'coleta' | 'startupTimeoutMs'
    >
  >;
  env?: Readonly<Record<string, string | undefined>>;
  now?: () => Date;
  /** Gancho de teste: roda entre a conferência inicial da saída e a reserva, no reauditar. */
  antesReservarSaida?: () => Promise<void>;
}

const AJUDA = `Uso:
  validador auditar <url...> [--saida <pasta>] [--paginas <n>] [--prazo-minutos <n>] [--permitir-auto-post-pouso] [--pacote educacao [--inspecionar-pdf] [--instituicao-federal]]
  validador comparar --base <findings.json> --atual <findings.json> --saida <pasta>
  validador reauditar --base <findings.json> --url <url> --saida <pasta>
  validador migrar <findings-0.1.0.json|findings-0.2.0.json|findings-0.3.0.json> [--saida <arquivo>]
  validador desempenho <url...> [--saida <pasta>] [--execucoes <n>] [--pagespeed] [--findings <arquivo>]
  validador diagnostico <url...> [--saida <pasta>]

auditar
  Audita, em Chromium, nos viewports celular (390×844) e desktop (1366×768), e grava
  findings.json na pasta de saída. Todas as URLs precisam ter a mesma origem
  (apenas http/https). Reutilizar a pasta sobrescreve o findings.json existente.

  -o, --saida <pasta>   Pasta de saída (padrão: ./auditoria-<data-hora>)
  --medir-tempos        Grava tempos.json na pasta de saída: tempo total da auditoria e custo
                        medido por fase, página, viewport, estado e regra, com o resíduo sem
                        atribuição explícito. Opt-in: sem a opção, nada além do findings.json
                        é gravado. Não altera os resultados. Também vale no resultado parcial.
  -p, --paginas <n>     Total de páginas (1 a ${MAX_DISCOVERED_PAGES}). Com n > 1, informe uma única URL
                        inicial: a ferramenta seleciona a home e páginas de modelos distintos
                        pelo menu (nav/header) e pelo sitemap (robots.txt e /sitemap.xml),
                        só da mesma origem, sem login/cadastro/compra e respeitando robots.txt.
                        Padrão: 1 (audita exatamente as URLs informadas). Estado: loaded.
  --prazo-minutos <n>   Prazo total da auditoria, inteiro de 1 a 240 minutos (padrão: 20).
                        Vencido o prazo, nenhuma verificação nova começa e o restante consta
                        como não verificado (resultado parcial, nunca aprovação); uma
                        verificação já em andamento pode terminar logo depois do prazo.
                        Site grande ou lento: aumente o prazo ou reduza --paginas. A CLI
                        avisa antes de começar quando páginas × viewports deixam pouca
                        folga por página/viewport dentro do prazo.
  --permitir-auto-post-pouso
                        Autoriza, só nesta execução, o auto-post de pouso: se o site
                        redirecionar para outra porta do mesmo host e a página se postar
                        para criar sessão (ex.: IntraWeb), um único envio desse formulário
                        é aceito. Sem a opção, nenhum POST é enviado.
  --pacote educacao     Acrescenta o pacote educacional (PDFs, inscrição, vídeos, informação
                        de acessibilidade e tabelas; referências eMAG 3.1). Só páginas públicas.
  --inspecionar-pdf     (com o pacote) autoriza baixar em memória PDFs da mesma origem linkados
                        (até 10 PDFs únicos por execução, 10 MB cada); só sinais estruturais são gravados.
  --instituicao-federal (com o pacote) informa que a instituição é pública federal: inclui os
                        sinais do padrão federal do eMAG (barra e atalhos).

comparar
  Compara dois findings.json locais em ordem cronológica e grava comparison.json
  em uma pasta sem esse arquivo. Aceita os esquemas 0.4.0, 0.3.0, 0.2.0 e 0.1.0.
  Saída: 0 comparação válida, inclusive inconclusiva; 1 erro operacional; 2 erro de uso ou entrada.

reauditar
  Reaudita uma página da auditoria base e compara com ela, em um comando: audita a URL exata
  (celular e desktop, catálogo de produção) e grava, em <pasta>, findings.json, comparacao/
  comparison.json e relatorio-comparativo/index.html. A base é validada e a URL precisa constar
  nela antes de qualquer auditoria; se a validação falhar, nada é gravado. A base precisa estar
  no contrato atual (0.4.0); converta arquivos antigos com migrar. A base não é alterada.
  Se a reauditoria não concluir todas as verificações, o relatório é gerado e declara a
  parcialidade. A comparação confirma só os itens resolvidos que ela lista. Não é conformidade.

  --base <arquivo>      findings.json da auditoria anterior (obrigatório)
  --url <url>           URL exata, como consta na base (obrigatório; não é posicional)
  --saida <pasta>       Pasta da reauditoria (obrigatória). Não pode ser a pasta da base. Não pode
                        ter link simbólico nos caminhos gravados (findings.json, comparacao/,
                        relatorio-comparativo/, capturas/), nem comparacao/comparison.json existente,
                        nem relatorio-comparativo/ com conteúdo.

migrar
  Converte um findings.json dos contratos 0.1.0, 0.2.0 ou 0.3.0 para o atual (0.4.0) sem
  alterar o original. De 0.2.0/0.3.0, marca a prontidão de conteúdo como não avaliada
  (readiness = null) e calcula a análise derivada (problemas agregados).
  Grava o arquivo convertido e um relatório de migração. Se algum item não puder
  ser convertido com segurança, nada é convertido e o relatório explica o motivo.

  -o, --saida <arquivo> Arquivo convertido (padrão: <entrada>.v<versão atual>.json)

desempenho
  Módulo opcional, separado da acessibilidade (não altera findings.json, cobertura nem
  achados; Core Web Vitals não são requisitos WCAG). Mede em laboratório local LCP, CLS,
  FCP, TTFB e bytes transferidos, com mediana de n medições por perfil (celular limitado e
  desktop). Grava desempenho.json. No máximo 5 URLs da mesma origem.

  -o, --saida <pasta>     Pasta de saída (padrão: ./desempenho-<data-hora>)
  --execucoes <n>         Medições por perfil, de 1 a 5 (padrão: 3)
  --pagespeed             Autoriza enviar as URLs ao PageSpeed Insights (Google) para o
                          laboratório do Google e os dados de campo (CrUX). Sem chave;
                          a variável de ambiente PAGESPEED_API_KEY é opcional.
  --findings <arquivo>    findings.json da mesma origem, para observações de coocorrência
                          (mesmo elemento nas duas evidências; nunca causalidade presumida)

diagnostico
  Módulo opcional, separado da acessibilidade: segurança (cabeçalhos, https, certificado),
  e-mail (SPF, DMARC, MTA-STS), privacidade (cookies e rastreadores antes do consentimento),
  SEO técnico, tracking (GTM, GA4, pixels) e e-commerce (preço, botão, frete, Pix). Informe
  a home e, de preferência, uma página de produto (até 5 URLs da mesma origem). Critérios
  brasileiros só valem para sites brasileiros. Sem nota e sem horas. Grava diagnostico.json.

  -o, --saida <pasta>     Pasta de saída (padrão: ./diagnostico-<data-hora>)

  -h, --ajuda           Mostra esta ajuda

Esta é uma auditoria automatizada parcial. Ela não declara conformidade com a WCAG.`;

const defaultIo: CliIo = {
  out: (l) => console.log(l),
  err: (l) => console.error(l),
  progress: (l) => console.error(l),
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
function printSummary(run: AuditRun, file: string, integ: Integridade, io: CliIo): void {
  const a = run.summary.assertion;
  const c = run.coverage.conclusiveAutomatable;
  const cat = run.coverage.catalog;
  const h = run.coverage.humanReview;
  const bp = run.coverage.bestPractice;
  const inf = run.coverage.informational;
  // O cabeçalho diz o que de fato foi auditado: nunca "concluída" sem verificação concluída.
  if (integ.situacao === 'auditada') io.out(`Auditoria concluída: ${run.runId}`);
  else if (integ.situacao === 'parcial')
    io.out(
      `Auditoria parcial: ${run.runId} (${integ.verificacoesConcluidas} de ${integ.verificacoesPlanejadas} verificações concluídas; o restante não é aprovação)`,
    );
  else
    io.out(
      `Auditoria NÃO realizada: ${run.runId}. Nenhuma verificação foi concluída. Motivo: ${integ.motivo ?? 'motivo não registrado'}`,
    );
  io.out(`Arquivo: ${file}`);
  io.out(
    `Páginas: ${run.sampledPages.length} (${run.target.discovery.mode === 'discovered' ? 'descobertas' : 'informadas'}) · Viewports: ${run.executionPlan.viewports.length} · Estados: ${run.executionPlan.states.map((s) => s.stateId).join(', ')}`,
  );
  if (run.target.discovery.mode === 'discovered') {
    const d = run.target.discovery;
    io.out(
      `Descoberta: ${run.sampledPages.length} de ${d.requestedPages} página(s) pedidas, ${d.candidates} candidata(s), ${d.omitted.length + d.omittedTruncated} omitida(s) (motivos em target.discovery.omitted).`,
    );
  }
  for (const p of integ.paginas) {
    const sel = run.sampledPages.find((s) => s.pageId === p.pageId)?.selection ?? 'informada';
    const resultado = p.resultado ? ` — ${ROTULO_RESULTADO_PAGINA[p.resultado]}` : '';
    const motivo = p.motivo && p.situacao !== 'auditada' ? ` — ${p.motivo}` : '';
    io.out(
      `  ${p.pageId} [${sel}] ${p.requestedUrl}: ${ROTULO_SITUACAO_PAGINA[p.situacao]}${resultado}${motivo}`,
    );
  }
  io.out(`Situação da execução: ${ROTULO_SITUACAO_EXECUCAO[integ.situacao]}.`);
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

const fmt = (v: number | null | undefined, unit: string, digits = 0) =>
  v === null || v === undefined
    ? 'não medido'
    : `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: digits }).format(v)}${unit}`;

function printDesempenho(run: DesempenhoRun, file: string, io: CliIo): void {
  io.out(`Desempenho medido: ${run.runId}`);
  io.out(`Arquivo: ${file}`);
  io.out(
    `Medições por perfil: ${run.environment.runsPerViewport} (mediana; mínimo e máximo no arquivo)`,
  );
  for (const page of run.pages) {
    io.out(`${page.pageId} ${page.url}`);
    for (const vp of page.lab) {
      const s = vp.summary;
      io.out(
        s
          ? `  laboratório ${vp.viewportId}: LCP ${fmt(s.lcpMs?.median, ' ms')} · CLS ${fmt(s.cls.median, '', 3)} · FCP ${fmt(s.fcpMs?.median, ' ms')} · TTFB ${fmt(s.ttfbMs?.median, ' ms')} (${s.measuredRuns}/${vp.runs.length} medições)`
          : `  laboratório ${vp.viewportId}: não verificado (${vp.runs.map((r) => (r.status === 'not-verified' ? r.reason : '')).filter(Boolean)[0] ?? 'sem medição'})`,
      );
    }
    for (const psi of page.pagespeed) {
      io.out(
        psi.status === 'measured'
          ? `  PageSpeed ${psi.strategy}: LCP ${fmt(psi.lcpMs?.median, ' ms')} · CLS ${fmt(psi.cls?.median, '', 3)} · TBT ${fmt(psi.tbtMs?.median, ' ms')} (Lighthouse ${psi.lighthouseVersion}, ${psi.runs} medições)`
          : `  PageSpeed: ${psi.status === 'not-requested' ? 'não solicitado' : 'não verificado'} — ${psi.reason}`,
      );
    }
    const f = page.field;
    io.out(
      f.status === 'observed'
        ? `  Campo (CrUX, ${f.scope === 'url' ? 'esta URL' : 'origem inteira'}, p75): LCP ${fmt(f.metrics.lcp?.p75, ' ms')} · INP ${fmt(f.metrics.inp?.p75, ' ms')} · CLS ${fmt(f.metrics.cls?.p75, '', 2)}`
        : `  Campo (CrUX): ${f.status === 'not-requested' ? 'não solicitado' : 'não verificado'} — ${f.reason}`,
    );
  }
  if (run.observations.length) {
    io.out('Observações (coocorrência, não causa):');
    for (const o of run.observations) io.out(`  - ${o.text}`);
  }
  io.out(
    'Desempenho é um módulo separado: Core Web Vitals não são requisitos da WCAG e não alteram a avaliação de acessibilidade.',
  );
}

const STATUS_PT: Record<string, string> = {
  aprovado: 'aprovadas',
  reprovado: 'reprovadas',
  revisar: 'para revisar',
  observado: 'observações',
  'nao-aplicavel': 'não aplicáveis',
  'nao-verificado': 'não verificadas',
};

function printDiagnostico(run: DiagnosticoRun, file: string, io: CliIo): void {
  io.out(`Diagnóstico ampliado: ${run.runId}`);
  io.out(`Arquivo: ${file}`);
  io.out(
    `Contexto: ${run.contexto.pais === 'BR' ? `site brasileiro (${run.contexto.sinais.join(', ')})` : 'site sem sinais de ser brasileiro: critérios do mercado brasileiro não aplicados'}${run.contexto.plataforma ? ` · plataforma ${run.contexto.plataforma}` : ''}`,
  );
  for (const p of run.paginas)
    io.out(
      `  ${p.pageId} [${p.tipo}] ${p.url}${p.status === 'falhou' ? ` (falhou: ${p.motivo})` : ''}`,
    );
  const modulos = ['seguranca', 'email', 'privacidade', 'seo', 'tracking', 'ecommerce'] as const;
  const nomes = {
    seguranca: 'Segurança',
    email: 'E-mail',
    privacidade: 'Privacidade',
    seo: 'SEO técnico',
    tracking: 'Tracking',
    ecommerce: 'E-commerce',
  };
  for (const m of modulos) {
    const rs = run.resultados.filter((r) => r.modulo === m);
    const cont = Object.entries(
      rs.reduce<Record<string, number>>(
        (a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }),
        {},
      ),
    )
      .map(([k, n]) => `${n} ${STATUS_PT[k] ?? k}`)
      .join(', ');
    const imp = rs.filter(
      (r) => r.severidade === 'importante' && (r.status === 'reprovado' || r.status === 'revisar'),
    ).length;
    io.out(`${nomes[m]}: ${cont || 'sem resultados'}${imp ? ` · ${imp} importante(s)` : ''}`);
  }
  io.out(
    'Módulo separado da acessibilidade: sem nota e sem estimativa de horas. Itens jurídicos são indícios para conferir com o jurídico.',
  );
}

async function diagnostico(
  urls: string[],
  values: { saida?: string | undefined },
  io: CliIo,
  overrides: CliOverrides,
): Promise<number> {
  if (urls.length === 0) {
    io.err(
      'Erro: informe ao menos uma URL: a home e, se for loja, uma página de produto do mesmo site.',
    );
    return EXIT.uso;
  }
  const outputDir =
    values.saida ?? `diagnostico-${timestamp((overrides.now ?? (() => new Date()))())}`;
  try {
    const p = progresso(io);
    io.progress?.(
      `Diagnóstico ampliado de ${urls.length} página(s). Costuma levar de 1 a 3 minutos. Resultado em ${outputDir}/diagnostico.json`,
    );
    const run = await runDiagnostico({ urls, onProgresso: (m) => p(m), ...overrides.diagnostico });
    const file = await writeDiagnostico(parseDiagnostico(run), outputDir);
    printDiagnostico(run, file, io);
    return EXIT.ok;
  } catch (error) {
    if (error instanceof BrowserStartupFailureError) {
      io.err(`Erro: ${error.message}`);
      io.err(`Como resolver: ${error.diagnosis.sugestao}`);
      return EXIT.erro;
    }
    if (error instanceof TargetValidationError) {
      io.err('Erro: URLs recusadas.');
      for (const problem of error.problems) io.err(`- ${problem}`);
      return EXIT.uso;
    }
    io.err(`Erro inesperado: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.erro;
  }
}

async function desempenho(
  urls: string[],
  values: {
    saida?: string | undefined;
    execucoes?: string | undefined;
    pagespeed?: boolean | undefined;
    findings?: string | undefined;
  },
  io: CliIo,
  overrides: CliOverrides,
): Promise<number> {
  if (urls.length === 0) {
    io.err('Erro: informe ao menos uma URL. Ex.: validador desempenho https://exemplo.com.br/');
    return EXIT.uso;
  }
  let runs = 3;
  if (values.execucoes !== undefined) {
    runs = Number(values.execucoes);
    if (!/^\d+$/.test(values.execucoes) || runs < 1 || runs > 5) {
      io.err('Erro: --execucoes deve ser um inteiro entre 1 e 5.');
      return EXIT.uso;
    }
  }
  let findings: AuditRun | undefined;
  if (values.findings) {
    try {
      findings = parseFindingsJson(await readFile(resolve(values.findings), 'utf8'));
    } catch (error) {
      io.err(
        `Erro: --findings não é um findings.json válido (${error instanceof Error ? error.message.split('\n')[0] : String(error)}).`,
      );
      return EXIT.uso;
    }
  }
  const outputDir =
    values.saida ?? `desempenho-${timestamp((overrides.now ?? (() => new Date()))())}`;
  try {
    const run = await runDesempenho({
      urls,
      runs,
      pagespeed: values.pagespeed === true,
      pagespeedApiKey: (overrides.env ?? process.env).PAGESPEED_API_KEY,
      ...(findings ? { findings } : {}),
      ...overrides.desempenho,
    });
    const file = await writeDesempenho(parseDesempenho(run), outputDir);
    printDesempenho(run, file, io);
    return EXIT.ok;
  } catch (error) {
    if (error instanceof BrowserStartupFailureError) {
      io.err(`Erro: ${error.message}`);
      io.err(`Como resolver: ${error.diagnosis.sugestao}`);
      return EXIT.erro;
    }
    if (error instanceof TargetValidationError) {
      io.err('Erro: URLs recusadas.');
      for (const problem of error.problems) io.err(`- ${problem}`);
      return EXIT.uso;
    }
    io.err(`Erro inesperado: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.erro;
  }
}

const USO_REAUDITAR = 'Uso: validador reauditar --base <findings.json> --url <url> --saida <pasta>';

const existe = (caminho: string) =>
  stat(caminho).then(
    () => true,
    () => false,
  );

/** lstat sem seguir link simbólico. Só ENOENT é ausência; outros erros propagam. */
async function lstatOuNull(caminho: string): Promise<Stats | null> {
  try {
    return await lstat(caminho);
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw erro;
  }
}

/** Mesmo arquivo por caminho ou por inode (cobre link simbólico e link físico). */
async function mesmoArquivo(a: string, b: string): Promise<boolean> {
  if (resolve(a) === resolve(b)) return true;
  const [ia, ib] = await Promise.all([stat(a).catch(() => null), stat(b).catch(() => null)]);
  return ia !== null && ib !== null && ia.dev === ib.dev && ia.ino === ib.ino;
}

/** Sobe a partir de `origem` até achar apps/report/scripts/comparar.ts (src/ nos testes, dist/ no build). */
async function localizarGeradorComparacao(origem: string): Promise<string | null> {
  let dir = dirname(origem);
  for (;;) {
    const candidato = join(dir, 'apps', 'report', 'scripts', 'comparar.ts');
    if (await existe(candidato)) return candidato;
    const pai = dirname(dir);
    if (pai === dir) return null;
    dir = pai;
  }
}

/**
 * Roda o gerador do relatório como processo filho e repassa a saída capturada para io. Devolve o
 * código do filho; falha ao iniciar conta como erro (1).
 */
function executarGeradorRelatorio(gerador: string, args: string[], io: CliIo): Promise<number> {
  return new Promise((resolver) => {
    let out = '';
    let err = '';
    let resolvido = false;
    const concluir = (codigo: number) => {
      if (resolvido) return;
      resolvido = true;
      for (const linha of out.split('\n')) if (linha.trim()) io.out(linha);
      for (const linha of err.split('\n')) if (linha.trim()) io.err(linha);
      resolver(codigo);
    };
    const filho = spawn(process.execPath, [gerador, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    filho.stdout.setEncoding('utf8').on('data', (d: string) => (out += d));
    filho.stderr.setEncoding('utf8').on('data', (d: string) => (err += d));
    filho.on('error', (erro) => {
      err += `${erro.message}\n`;
      concluir(1);
    });
    filho.on('close', (codigo) => concluir(codigo ?? 1));
  });
}

/**
 * Confere, sem gravar nada, os caminhos de saída antes da auditoria. Usa lstat: a gravação seguiria
 * um link simbólico e alteraria o alvo, então qualquer artefato que seja link (ou que não seja do
 * tipo esperado) recusa. Sobrescrever findings.json regular continua permitido, como em auditar.
 * Devolve o motivo da recusa, ou null quando a saída pode ser usada.
 */
async function conferirSaidaReauditar(outDir: string, basePath: string): Promise<string | null> {
  const findings = join(outDir, 'findings.json');
  const comparacaoDir = join(outDir, 'comparacao');
  const comparacaoArquivo = join(comparacaoDir, 'comparison.json');
  const relatorioDir = join(outDir, 'relatorio-comparativo');
  const capturasDir = join(outDir, 'capturas');

  const saidaInfo = await lstatOuNull(outDir);
  if (saidaInfo && !saidaInfo.isDirectory()) {
    return `a pasta de saída ${outDir} não é uma pasta comum (é link simbólico ou arquivo).`;
  }
  if (await mesmoArquivo(basePath, findings)) {
    return `a pasta de saída contém a base (${basePath}); findings.json sobrescreveria a base. Escolha outra pasta com --saida.`;
  }
  const findingsInfo = await lstatOuNull(findings);
  if (findingsInfo && !findingsInfo.isFile()) {
    return `${findings} não é arquivo regular (é link simbólico ou outro tipo); findings.json sobrescreveria esse alvo.`;
  }
  const comparacaoInfo = await lstatOuNull(comparacaoDir);
  if (comparacaoInfo) {
    if (!comparacaoInfo.isDirectory()) {
      return `${comparacaoDir} não é uma pasta comum (é link simbólico ou arquivo).`;
    }
    if ((await lstatOuNull(comparacaoArquivo)) !== null) {
      return `${comparacaoArquivo} já existe; comparar não sobrescreve. Escolha outra pasta com --saida.`;
    }
  }
  const relatorioInfo = await lstatOuNull(relatorioDir);
  if (relatorioInfo) {
    if (!relatorioInfo.isDirectory()) {
      return `${relatorioDir} não é uma pasta comum (é link simbólico ou arquivo).`;
    }
    if ((await readdir(relatorioDir)).length > 0) {
      return `${relatorioDir} já existe e não está vazia; o gerador do relatório sobrescreveria seus artefatos. Escolha outra pasta com --saida.`;
    }
  }
  const capturasInfo = await lstatOuNull(capturasDir);
  if (capturasInfo) {
    if (!capturasInfo.isDirectory()) {
      return `${capturasDir} não é uma pasta comum (é link simbólico ou arquivo).`;
    }
    // A auditoria grava capturas com nomes derivados da unidade: qualquer entrada existente que não
    // seja arquivo regular, ou que seja a própria base, poderia ser sobrescrita.
    for (const nome of await readdir(capturasDir)) {
      const caminho = join(capturasDir, nome);
      const info = await lstat(caminho);
      if (!info.isFile()) {
        return `${caminho} não é arquivo regular (é link simbólico ou outro tipo); a auditoria o sobrescreveria.`;
      }
      if (await mesmoArquivo(basePath, caminho)) {
        return `${caminho} é a própria base; a auditoria o sobrescreveria.`;
      }
    }
  }
  return null;
}

/**
 * Reserva exclusiva da pasta de saída da reauditoria, criada antes de auditar e removida no fim.
 * Sem ela, duas reauditorias simultâneas na mesma pasta passam juntas pela conferência inicial,
 * auditam as duas e só colidem tarde, no comparar, podendo sobrescrever findings.json uma da outra.
 * Criação com 'wx' é atômica: quem perde recebe recusa de uso antes de auditar. Reserva esquecida
 * por processo morto bloqueia com mensagem explícita, nunca é removida em silêncio.
 */
async function reservarSaidaReauditar(outDir: string): Promise<string | null> {
  const reserva = join(outDir, '.reauditar-reserva');
  let adquirida = false;
  try {
    await criarPastaDeSaida(outDir);
    const handle = await open(reserva, 'wx');
    adquirida = true;
    try {
      await handle.writeFile(`${process.pid}\n`);
    } finally {
      await handle.close();
    }
    return null;
  } catch (erro) {
    if (adquirida) {
      await rm(reserva, { force: true }).catch(() => undefined);
    }
    if ((erro as NodeJS.ErrnoException).code === 'EEXIST') {
      return `a pasta de saída ${outDir} já está reservada por outra reauditoria em andamento. Aguarde ela terminar ou escolha outra pasta com --saida. Se nenhuma reauditoria estiver rodando, remova ${reserva} manualmente.`;
    }
    const motivo = erro instanceof Error ? erro.message : String(erro);
    return `não foi possível reservar a pasta de saída (${motivo}).`;
  }
}

/**
 * Reauditoria de uma página: valida a base e a URL antes de auditar; audita a URL exata; compara
 * com a base e gera o relatório. Falha antes da auditoria não grava nada. Execução parcial segue
 * para comparação e relatório, e o texto final declara a parcialidade.
 */
async function reauditar(
  rest: readonly string[],
  values: { base?: string | undefined; url?: string | undefined; saida?: string | undefined },
  io: CliIo,
  overrides: CliOverrides,
): Promise<number> {
  if (rest.length) {
    io.err('Erro: reauditar não aceita URL posicional; informe a URL com --url.');
    io.err(USO_REAUDITAR);
    return EXIT.uso;
  }
  const { base, url, saida } = values;
  if (!base || !url || !saida) {
    io.err(USO_REAUDITAR);
    return EXIT.uso;
  }

  const basePath = resolve(base);
  let texto: string;
  try {
    // Mesma leitura validada de comparar (arquivo regular, teto de bytes, UTF-8) e antes de qualquer
    // auditoria: base acima do teto não pode disparar auditoria e gravação antes de ser recusada.
    texto = await lerArquivo(basePath, 'base');
  } catch (erro) {
    if (erro instanceof ErroEntradaComparacao || erro instanceof ErroOrcamentoComparacao) {
      io.err(`Erro: ${erro.message} Nada foi auditado nem gravado.`);
      return EXIT.uso;
    }
    throw erro;
  }
  let baseRun: AuditRun;
  try {
    baseRun = parseFindingsJson(texto);
  } catch (error) {
    const motivo = error instanceof Error ? error.message.split('\n')[0] : String(error);
    io.err(
      `Erro: --base não é um findings.json válido no contrato atual (${motivo}). Converta arquivos antigos com validador migrar.`,
    );
    return EXIT.uso;
  }

  const urlsBase = baseRun.sampledPages.map((p) => p.requestedUrl);
  if (!urlsBase.includes(url)) {
    io.err(`Erro: a URL ${url} não está na auditoria base. Nada foi auditado nem gravado.`);
    io.err('URLs da auditoria base (use uma delas, exatamente como aparece):');
    for (const u of urlsBase) io.err(`- ${u}`);
    return EXIT.uso;
  }

  let recusa: string | null;
  try {
    recusa = await conferirSaidaReauditar(resolve(saida), basePath);
  } catch (erro) {
    const motivo = erro instanceof Error ? erro.message : String(erro);
    recusa = `não foi possível verificar a pasta de saída (${motivo}).`;
  }
  if (recusa !== null) {
    io.err(`Erro: ${recusa} Nada foi auditado nem gravado.`);
    return EXIT.uso;
  }
  const outDir = resolve(saida);
  await overrides.antesReservarSaida?.();
  const recusaReserva = await reservarSaidaReauditar(outDir);
  if (recusaReserva !== null) {
    io.err(`Erro: ${recusaReserva} Nada foi auditado nem gravado.`);
    return EXIT.uso;
  }
  try {
    // Revalida com a reserva adquirida: outra reauditoria pode ter concluído e liberado a
    // reserva entre a conferência inicial e esta aquisição, deixando comparison.json na pasta.
    let recusaRevalidacao: string | null;
    try {
      recusaRevalidacao = await conferirSaidaReauditar(outDir, basePath);
    } catch (erro) {
      const motivo = erro instanceof Error ? erro.message : String(erro);
      recusaRevalidacao = `não foi possível verificar a pasta de saída (${motivo}).`;
    }
    if (recusaRevalidacao !== null) {
      io.err(`Erro: ${recusaRevalidacao} Nada foi auditado nem gravado.`);
      return EXIT.uso;
    }
    return await reauditarReservado(basePath, url, outDir, io, overrides);
  } finally {
    await rm(join(outDir, '.reauditar-reserva'), { force: true }).catch(() => undefined);
  }
}

async function reauditarReservado(
  basePath: string,
  url: string,
  outDir: string,
  io: CliIo,
  overrides: CliOverrides,
): Promise<number> {
  const findingsAtual = join(outDir, 'findings.json');
  const comparacaoDir = join(outDir, 'comparacao');
  const comparacaoArquivo = join(comparacaoDir, 'comparison.json');
  const relatorioDir = join(outDir, 'relatorio-comparativo');

  const resultado: { situacao?: Integridade['situacao'] } = {};
  const codigoAuditoria = await executarAuditoria(
    [url],
    { pages: 1, checks: productionChecks, outputDir: outDir, medirTempos: false },
    io,
    overrides,
    resultado,
  );
  if (codigoAuditoria !== EXIT.ok) {
    io.err(
      'Reauditoria interrompida antes da comparação e do relatório: comparison.json não foi gravado.',
    );
    return codigoAuditoria;
  }

  const codigoComparacao = await comparar(
    { base: basePath, atual: findingsAtual, saida: comparacaoDir },
    io,
    EXIT,
  );
  if (codigoComparacao !== EXIT.ok) {
    io.err(
      `Reauditoria interrompida antes do relatório. findings.json preservado em ${findingsAtual}.`,
    );
    return codigoComparacao;
  }

  const gerador = await localizarGeradorComparacao(fileURLToPath(import.meta.url));
  if (!gerador) {
    io.err(
      `Erro: gerador do relatório comparativo (apps/report/scripts/comparar.ts) não encontrado a partir de ${fileURLToPath(import.meta.url)}. findings.json e comparison.json preservados em ${findingsAtual} e ${comparacaoArquivo}.`,
    );
    return EXIT.erro;
  }
  const codigoRelatorio = await executarGeradorRelatorio(
    gerador,
    [
      '--comparacao',
      comparacaoArquivo,
      '--base',
      basePath,
      '--atual',
      findingsAtual,
      '--saida',
      relatorioDir,
    ],
    io,
  );
  if (codigoRelatorio !== 0) {
    io.err(
      `Erro: não foi possível gerar o relatório comparativo (código ${codigoRelatorio}). findings.json e comparison.json preservados em ${findingsAtual} e ${comparacaoArquivo}.`,
    );
    return EXIT.erro;
  }

  io.out(`findings.json: ${findingsAtual}`);
  io.out(`comparison.json: ${comparacaoArquivo}`);
  io.out(`Relatório comparativo: ${join(relatorioDir, 'index.html')}`);
  if (resultado.situacao === 'parcial') {
    io.out(
      'Reauditoria parcial: a comparação confirma só os itens resolvidos que ela lista. As verificações não concluídas não são aprovação. Nada aqui declara conformidade com a WCAG.',
    );
  } else {
    io.out(
      'Reauditoria concluída nesta execução: a comparação confirma só os itens que ela lista. Nada aqui declara conformidade com a WCAG.',
    );
  }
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
        base: { type: 'string' },
        atual: { type: 'string' },
        url: { type: 'string' },
        paginas: { type: 'string', short: 'p' },
        'prazo-minutos': { type: 'string' },
        execucoes: { type: 'string' },
        pagespeed: { type: 'boolean' },
        findings: { type: 'string' },
        pacote: { type: 'string' },
        'inspecionar-pdf': { type: 'boolean' },
        'instituicao-federal': { type: 'boolean' },
        'medir-tempos': { type: 'boolean' },
        'permitir-auto-post-pouso': { type: 'boolean' },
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
  if (command === 'comparar') {
    const { base, atual, saida } = parsed.values;
    const permitidas = ['base', 'atual', 'saida'];
    if (
      !base ||
      !atual ||
      !saida ||
      rest.length ||
      Object.keys(parsed.values).some((k) => !permitidas.includes(k))
    ) {
      io.err(
        'Uso: validador comparar --base <findings.json> --atual <findings.json> --saida <pasta>',
      );
      return EXIT.uso;
    }
    return comparar({ base, atual, saida }, io, EXIT);
  }
  if (command === 'reauditar') {
    const permitidas = ['base', 'url', 'saida'];
    const indevidas = Object.keys(parsed.values).filter((k) => !permitidas.includes(k));
    if (indevidas.length) {
      io.err(
        `Erro: ${indevidas.map((k) => `--${k}`).join(', ')} não se aplica(m) ao comando reauditar.`,
      );
      return EXIT.uso;
    }
    return reauditar(rest, parsed.values, io, overrides);
  }
  if (parsed.values.url !== undefined) {
    io.err('Erro: --url só se aplica ao comando reauditar.');
    return EXIT.uso;
  }
  if (parsed.values.base !== undefined || parsed.values.atual !== undefined) {
    const mensagens: string[] = [];
    if (parsed.values.base !== undefined) {
      mensagens.push('--base só se aplica aos comandos comparar e reauditar');
    }
    if (parsed.values.atual !== undefined)
      mensagens.push('--atual só se aplica ao comando comparar');
    io.err(`Erro: ${mensagens.join('; ')}.`);
    return EXIT.uso;
  }
  if (command !== 'auditar' && parsed.values['medir-tempos'] !== undefined) {
    io.err('Erro: --medir-tempos só se aplica ao comando auditar.');
    return EXIT.uso;
  }
  if (command !== 'auditar' && parsed.values['prazo-minutos'] !== undefined) {
    io.err('Erro: --prazo-minutos só se aplica ao comando auditar.');
    return EXIT.uso;
  }
  if (command !== 'auditar' && parsed.values['permitir-auto-post-pouso'] !== undefined) {
    io.err('Erro: --permitir-auto-post-pouso só se aplica ao comando auditar.');
    return EXIT.uso;
  }
  if (command === 'migrar') {
    if (parsed.values.paginas !== undefined) {
      io.err('Erro: --paginas não se aplica ao comando migrar.');
      return EXIT.uso;
    }
    return migrate(rest, parsed.values.saida, io);
  }
  if (command === 'desempenho') {
    if (parsed.values.paginas !== undefined) {
      io.err('Erro: --paginas não se aplica ao comando desempenho.');
      return EXIT.uso;
    }
    return desempenho(rest, parsed.values, io, overrides);
  }
  if (command === 'diagnostico') {
    const extra = [
      'paginas',
      'execucoes',
      'pagespeed',
      'findings',
      'pacote',
      'inspecionar-pdf',
      'instituicao-federal',
    ].filter((k) => (parsed.values as Record<string, unknown>)[k] !== undefined);
    if (extra.length) {
      io.err(
        `Erro: ${extra.map((k) => `--${k}`).join(', ')} não se aplica(m) ao comando diagnostico.`,
      );
      return EXIT.uso;
    }
    return diagnostico(rest, parsed.values, io, overrides);
  }
  if (
    parsed.values.execucoes !== undefined ||
    parsed.values.pagespeed !== undefined ||
    parsed.values.findings !== undefined
  ) {
    io.err('Erro: --execucoes, --pagespeed e --findings só se aplicam ao comando desempenho.');
    return EXIT.uso;
  }
  if (command !== 'auditar') {
    io.err(
      `Erro: comando desconhecido "${command}". Comandos disponíveis: auditar, comparar, reauditar, migrar, desempenho, diagnostico.`,
    );
    return EXIT.uso;
  }
  const pacote = parsed.values.pacote;
  if (pacote !== undefined && !(PACKS as readonly string[]).includes(pacote)) {
    io.err(`Erro: pacote desconhecido "${pacote}". Pacotes disponíveis: ${PACKS.join(', ')}.`);
    return EXIT.uso;
  }
  if (
    pacote === undefined &&
    (parsed.values['inspecionar-pdf'] || parsed.values['instituicao-federal'])
  ) {
    io.err('Erro: --inspecionar-pdf e --instituicao-federal exigem --pacote educacao.');
    return EXIT.uso;
  }
  const extraChecks =
    pacote === 'educacao'
      ? createEducacaoChecks({
          inspecionarPdf: parsed.values['inspecionar-pdf'] === true,
          instituicaoFederal: parsed.values['instituicao-federal'] === true,
        })
      : [];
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

  let prazoMinutos: number | undefined;
  if (parsed.values['prazo-minutos'] !== undefined) {
    prazoMinutos = Number(parsed.values['prazo-minutos']);
    if (
      !/^\d+$/.test(parsed.values['prazo-minutos']) ||
      prazoMinutos < 1 ||
      prazoMinutos > PRAZO_MINUTOS_MAXIMO
    ) {
      io.err(`Erro: --prazo-minutos deve ser um inteiro entre 1 e ${PRAZO_MINUTOS_MAXIMO}.`);
      return EXIT.uso;
    }
  }

  const outputDir =
    parsed.values.saida ?? `auditoria-${timestamp((overrides.now ?? (() => new Date()))())}`;
  return executarAuditoria(
    rest,
    {
      pages,
      checks: [...productionChecks, ...extraChecks],
      outputDir,
      medirTempos: parsed.values['medir-tempos'] === true,
      prazoMinutos,
      permitirAutoPostPouso: parsed.values['permitir-auto-post-pouso'] === true,
    },
    io,
    overrides,
  );
}

/**
 * Núcleo compartilhado por auditar e reauditar: executa as URLs, grava findings.json (e tempos.json
 * com --medir-tempos), imprime o resumo e devolve o código de saída. `resultado.situacao` recebe a
 * situação de integridade quando a execução chega a ser avaliada (reauditar a usa para não
 * afirmar mais do que a comparação confirma). Nenhuma mensagem ou código de saída muda aqui.
 */
async function executarAuditoria(
  rest: readonly string[],
  opts: {
    pages: number;
    checks: readonly CheckDefinition[];
    outputDir: string;
    medirTempos: boolean;
    /** Prazo total informado na CLI (--prazo-minutos); ausente usa o padrão do core. */
    prazoMinutos?: number | undefined;
    /** Autorização explícita do auto-post de pouso (--permitir-auto-post-pouso). */
    permitirAutoPostPouso?: boolean | undefined;
  },
  io: CliIo,
  overrides: CliOverrides,
  resultado: { situacao?: Integridade['situacao'] } = {},
): Promise<number> {
  const { pages, checks, outputDir, medirTempos, prazoMinutos, permitirAutoPostPouso } = opts;
  // Medição opt-in (--medir-tempos): os eventos só são guardados quando a opção está ativa.
  const eventosTempo: TimingEvent[] = [];
  const registrar = (ev: TimingEvent) => {
    if (medirTempos) eventosTempo.push(ev);
  };
  // Intervalos com performance.now() (monotônico); Date só para nomes e datas gravadas.
  const inicioAuditoria = performance.now();
  const gravarSaida = async (run: AuditRun): Promise<string> => {
    const t0 = performance.now();
    const file = await writeAuditOutput(run, outputDir);
    registrar({ kind: 'output', label: 'gravação da saída', ms: performance.now() - t0 });
    return file;
  };
  // tempos.json é medição acessória: falha ao gravá-lo vira aviso e não muda o resultado da
  // auditoria (findings.json já gravado e código de saída preservados).
  const gravarMedicao = async (
    run: AuditRun,
    totalMs: number,
    arquivoSaida: string,
  ): Promise<string | null> => {
    try {
      return await gravarTempos(outputDir, run, eventosTempo, totalMs);
    } catch (error) {
      const motivo = error instanceof Error ? error.message : String(error);
      io.err(
        `Aviso: não foi possível gravar tempos.json (${motivo}). A auditoria não foi afetada: o resultado está em ${arquivoSaida}.`,
      );
      return null;
    }
  };
  try {
    const p = progresso(io);
    // Prazo efetivo: o da CLI, senão o limite injetado (testes), senão o padrão do core.
    const prazoEfetivoMinutos =
      prazoMinutos ??
      (overrides.audit?.limits?.runTimeoutMs !== undefined
        ? overrides.audit.limits.runTimeoutMs / 60_000
        : PRAZO_MINUTOS_PADRAO);
    io.progress?.(
      `Auditando ${rest.length === 1 ? rest[0] : `${rest.length} URLs`}${pages > 1 ? ` (descoberta de até ${pages} páginas)` : ''}. Pode levar de alguns minutos até ${Math.max(1, Math.round(prazoEfetivoMinutos))} em sites lentos; o progresso aparece abaixo. Resultado em ${outputDir}/findings.json`,
    );
    // Aviso antes de abrir o navegador: páginas estimadas são as pedidas na descoberta
    // ou as URLs informadas; a descoberta pode achar menos, nunca mais que o pedido.
    const aviso = avisoPrazoProvavelParcial(pages > 1 ? pages : rest.length, prazoEfetivoMinutos);
    if (aviso) io.err(aviso);
    let regras = 0;
    let ultimo = -Infinity;
    const onTiming = (ev: TimingEvent) => {
      registrar(ev);
      if (ev.kind === 'navigation')
        p(`carregando página (estado ${ev.label}) · ${regras} verificações concluídas`);
      if (ev.kind === 'check') {
        regras += 1;
        if (performance.now() - ultimo > 15_000) {
          ultimo = performance.now();
          p(`${regras} verificações concluídas (última: ${ev.label})`);
        }
      }
    };
    const { limits: limitsOverride, ...auditOverride } = overrides.audit ?? {};
    const run = await runAudit({
      urls: rest,
      checks,
      onTiming,
      pages,
      artifactsDir: outputDir,
      requireBrowser: true,
      allowLandingAutoPost: permitirAutoPostPouso === true,
      ...auditOverride,
      // --prazo-minutos manda no runTimeoutMs sem apagar os demais limites injetados.
      limits: {
        ...limitsOverride,
        ...(prazoMinutos !== undefined ? { runTimeoutMs: prazoMinutos * 60_000 } : {}),
      },
    });
    const file = await gravarSaida(run);
    if (medirTempos) {
      const arquivoTempos = await gravarMedicao(run, performance.now() - inicioAuditoria, file);
      if (arquivoTempos) io.out(`Tempos medidos gravados em ${arquivoTempos}`);
    }
    const integ = avaliarIntegridade(run);
    resultado.situacao = integ.situacao;
    printSummary(run, file, integ, io);
    if (integ.situacao === 'nao-auditada') {
      io.err(`Erro: ${mensagemNaoAuditada(integ)}. Nada aqui é aprovação; ver ${file}.`);
      return EXIT.erro;
    }
    return EXIT.ok;
  } catch (error) {
    if (error instanceof BrowserUnavailableError) {
      // Nenhuma unidade rodou: não há auditoria a comunicar. O resultado parcial fica gravado
      // com o motivo, para que a falha seja registrada, mas o código de saída é de erro.
      const file = await gravarSaida(error.run);
      if (medirTempos) {
        await gravarMedicao(error.run, performance.now() - inicioAuditoria, file);
      }
      io.err('Erro: o navegador não pôde ser iniciado, então nenhuma verificação foi executada.');
      io.err(`Motivo: ${error.diagnosis.motivo}`);
      io.err(`Como resolver: ${error.diagnosis.sugestao}`);
      io.err(
        `Resultado parcial gravado em ${file}: todas as unidades constam como não verificadas e o motivo está em limitations. Não é uma auditoria concluída.`,
      );
      return EXIT.erro;
    }
    if (error instanceof BrowserStartupFailureError) {
      io.err(`Erro: ${error.message}`);
      io.err(`Como resolver: ${error.diagnosis.sugestao}`);
      return EXIT.erro;
    }
    if (error instanceof TargetValidationError) {
      io.err('Erro: URLs recusadas.');
      for (const problem of error.problems) io.err(`- ${problem}`);
      return EXIT.uso;
    }
    io.err(`Erro inesperado: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.erro;
  }
}
