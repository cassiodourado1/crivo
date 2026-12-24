import { z } from 'zod';
import type { AssertionCheckMeta } from '../contracts/check-meta.js';
import {
  AuditRunSchema,
  SCHEMA_VERSION_V020,
  SCHEMA_VERSION_V030,
  type AuditRun,
  type PlanUnit,
  type SampledPage,
  type StateSpec,
  type ViewportSpec,
} from '../contracts/findings.js';
import { SCHEMA_VERSION_V010 } from '../contracts/legacy/v0_1_0/index.js';
import {
  migrateFindings010To020,
  migrateFindingsLegacy,
  VERSAO_MIGRACAO_FINDINGS,
} from '../contracts/migrate.js';
import type { AssertionResult } from '../contracts/result.js';
import {
  compararChaveItem,
  ComparacaoSchema,
  resumirItens,
  type Comparacao,
  type ItemComparacao,
  type Motivo,
  type MigracaoComparacao,
  type Referencia,
  type StatusItem,
} from './contrato.js';
import {
  ESQUEMA_FINDINGS_ACEITO,
  LIMITES_COMPARACAO_PADRAO,
  LimitesComparacaoSchema,
  MAPA_COMPATIBILIDADE_PADRAO,
  MapaCompatibilidadeSchema,
  provaAusencia,
  regraDocumental,
  temEquivalencia,
  VALOR_AMBIENTE_OMITIDO,
  valorAmbientePublicavel,
  VERSAO_ESQUEMA_COMPARACAO,
  VERSAO_POLITICA_COMPARACAO,
  type LimitesComparacao,
  type MapaCompatibilidade,
} from './politica.js';
import { construirIdentidades, type MapaIdentidades } from './redacao.js';
import { normalizarUrlHttp, origemHttp } from './url.js';

export interface EntradaComparacao {
  /** Conteúdo textual do findings.json anterior (referência). */
  readonly base: string;
  /** Conteúdo textual do findings.json posterior (atual). */
  readonly atual: string;
}

export interface OpcoesComparacao {
  readonly limites?: Partial<LimitesComparacao>;
  /** Equivalências de versão de regra. Padrão: mapa vazio. */
  readonly mapa?: MapaCompatibilidade;
}

export type CodigoDiagnostico =
  | 'json-invalido'
  | 'esquema-fora-do-recorte'
  | 'arquivo-invalido'
  | 'origem-diferente'
  | 'run-id-repetido'
  | 'data-empatada'
  | 'ordem-invertida';

export interface Diagnostico {
  readonly codigo: CodigoDiagnostico;
  readonly lado: 'base' | 'atual' | 'par';
  readonly mensagem: string;
}

export type ResultadoComparacao =
  | {
      readonly ok: true;
      /** Comparação interna, com URLs de página completas (o pareamento usa essas URLs). */
      readonly comparacao: Comparacao;
      /** Identidades públicas das páginas: a serialização e o relatório consomem o mesmo mapa. */
      readonly identidades: MapaIdentidades;
    }
  | { readonly ok: false; readonly diagnosticos: readonly Diagnostico[] };

/** Orçamento excedido: a comparação não é publicada parcialmente. */
export class ErroOrcamentoComparacao extends Error {
  readonly limite: string;
  readonly valor: number;
  readonly teto: number;
  readonly lado: 'base' | 'atual' | undefined;

  constructor(limite: string, valor: number, teto: number, lado?: 'base' | 'atual') {
    super(
      `Orçamento de ${limite} excedido${lado ? ` no arquivo ${lado}` : ''}: ${valor} > ${teto}. A comparação foi interrompida; nenhum resultado parcial foi publicado.`,
    );
    this.name = 'ErroOrcamentoComparacao';
    this.limite = limite;
    this.valor = valor;
    this.teto = teto;
    this.lado = lado;
  }
}

type Lado = 'base' | 'atual';
type Estado = 'falha' | 'ausencia' | 'sem-prova' | 'indeterminado' | 'nao-aplicavel';

interface Avaliacao {
  readonly estado: Estado;
  readonly bloqueios: readonly Motivo[];
  readonly causas: readonly string[];
}

/** Unidade de regra avaliativa de um lado, com o contexto necessário à decisão. */
interface Entrada {
  readonly lado: Lado;
  readonly runId: string;
  readonly checkId: string;
  readonly pageUrl: string;
  readonly stateId: string;
  readonly viewportId: string;
  readonly unitId: string;
  readonly meta: AssertionCheckMeta;
  readonly plano: PlanUnit;
  readonly resultado: AssertionResult | undefined;
  readonly carregamento: SampledPage['loads'][number] | undefined;
  readonly viewport: ViewportSpec | undefined;
  readonly estadoSpec: StateSpec | undefined;
  readonly falhaBruta: boolean;
  readonly avaliacao: Avaliacao;
}

interface Indice {
  readonly lado: Lado;
  readonly run: AuditRun;
  readonly entradas: readonly Entrada[];
  readonly porChave: ReadonlyMap<string, Entrada[]>;
  /** URLs solicitadas normalizadas das páginas amostradas. */
  readonly urls: ReadonlySet<string>;
  /** Regras avaliativas do catálogo desta execução. */
  readonly regras: ReadonlyMap<string, AssertionCheckMeta>;
}

interface Execucao {
  readonly run: AuditRun;
  readonly migracao?: MigracaoComparacao;
  /** pageId → URL solicitada normalizada, validada na leitura. */
  readonly urlPagina: ReadonlyMap<string, string>;
}

interface Decisao {
  readonly item: ItemComparacao | undefined;
  /** Unidade verificada nos dois lados (falha ou ausência conclusivas) e sem incompatibilidade. */
  readonly verificada: boolean;
}

const SEM_DECISAO: Decisao = { item: undefined, verificada: false };

const unico = <T>(valores: readonly T[]): T[] => [...new Set(valores)];

const chaveDe = (checkId: string, pageUrl: string, stateId: string, viewportId: string): string =>
  JSON.stringify([checkId, pageUrl, stateId, viewportId]);

const comparaTexto = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function resolverLimites(parcial: Partial<LimitesComparacao> | undefined): LimitesComparacao {
  return LimitesComparacaoSchema.parse({ ...LIMITES_COMPARACAO_PADRAO, ...parcial });
}

function ehConteudoHtml(tipo: string | null): boolean {
  return tipo !== null && /^(text\/html|application\/xhtml\+xml)(\s*;|$)/i.test(tipo.trim());
}

/**
 * Avalia uma unidade de um lado. Estados conclusivos (`falha`, `ausencia`) exigem carregamento
 * HTTP 2xx de HTML, prontidão `ready`, estado pretendido atingido e unidade completa. Qualquer
 * bloqueio torna o lado `indeterminado`, com os motivos.
 */
function avaliarUnidade(
  plano: PlanUnit,
  resultado: AssertionResult | undefined,
  pagina: SampledPage,
  meta: AssertionCheckMeta,
  origem: string | null,
): Avaliacao {
  const indeterminado = (bloqueios: readonly Motivo[]): Avaliacao => ({
    estado: 'indeterminado',
    bloqueios,
    causas: [],
  });
  if (plano.executed && resultado?.status === 'not-applicable') {
    return { estado: 'nao-aplicavel', bloqueios: [], causas: [] };
  }

  const bloqueios: Motivo[] = [];
  const carregamento = pagina.loads.find((l) => l.viewportId === plano.viewportId);
  if (carregamento === undefined) {
    bloqueios.push('page-load-missing');
  } else if (carregamento.status === 'failed') {
    bloqueios.push('page-load-failed');
  } else if (carregamento.status === 'skipped') {
    bloqueios.push('page-load-skipped');
  } else {
    const http = carregamento.httpStatus;
    if (http === null || http < 200 || http > 299) bloqueios.push('http-status-unsuccessful');
    if (!ehConteudoHtml(carregamento.contentType)) bloqueios.push('content-type-not-html');
    // Destino final obrigatório e na origem auditada: sem ele não há prova de que o conteúdo é do alvo.
    if (carregamento.finalUrl === null) bloqueios.push('destination-missing');
    else if (origemHttp(carregamento.finalUrl) !== origem) {
      bloqueios.push('destination-outside-origin');
    }
    const prontidao = carregamento.readiness;
    if (prontidao === null) bloqueios.push('readiness-missing');
    else if (prontidao.status === 'not-ready') bloqueios.push('readiness-not-ready');
    else if (prontidao.status === 'continuous-updates')
      bloqueios.push('readiness-continuous-updates');
  }
  if (plano.stateId !== 'loaded') {
    const estado = pagina.states.find(
      (s) => s.viewportId === plano.viewportId && s.stateId === plano.stateId,
    );
    if (estado?.status !== 'reached') bloqueios.push('state-not-reached');
  }

  if (!plano.executed || resultado === undefined) {
    return indeterminado(['unit-not-executed', ...bloqueios]);
  }
  if (resultado.completeness !== 'complete') bloqueios.push('unit-partial');
  if (resultado.status === 'not-verified') bloqueios.push('result-not-verified');
  if (resultado.status === 'needs-review') bloqueios.push('review-pending');
  if (bloqueios.length > 0) return indeterminado(bloqueios);

  if (resultado.status === 'failed') {
    return {
      estado: 'falha',
      bloqueios: [],
      causas: unico(resultado.occurrences.map((o) => o.cause)).sort(comparaTexto),
    };
  }
  if (resultado.status === 'passed') {
    // Aprovação sem método revisado não prova ausência: não se confirma correção por ela.
    return provaAusencia(meta.id, meta.version)
      ? { estado: 'ausencia', bloqueios: [], causas: [] }
      : { estado: 'sem-prova', bloqueios: ['method-without-absence-proof'], causas: [] };
  }
  return indeterminado(['result-not-verified']);
}

function lerExecucao(
  lado: Lado,
  texto: string,
  limites: LimitesComparacao,
  diagnosticos: Diagnostico[],
): Execucao | undefined {
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    diagnosticos.push({ codigo: 'json-invalido', lado, mensagem: 'O arquivo não é JSON válido.' });
    return undefined;
  }
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) {
    diagnosticos.push({
      codigo: 'arquivo-invalido',
      lado,
      mensagem: 'O conteúdo não é um objeto findings.json.',
    });
    return undefined;
  }
  const registro = bruto as Record<string, unknown>;
  const versao = registro.schemaVersion;
  const legado =
    versao === SCHEMA_VERSION_V010 ||
    versao === SCHEMA_VERSION_V020 ||
    versao === SCHEMA_VERSION_V030;
  if (!legado && versao !== ESQUEMA_FINDINGS_ACEITO) {
    // Só valores textuais são exibidos: String() pode lançar com objetos vindos do arquivo.
    const descricao =
      versao === undefined || versao === null
        ? 'ausente'
        : typeof versao === 'string'
          ? versao.slice(0, 40)
          : `não textual (${Array.isArray(versao) ? 'lista' : typeof versao})`;
    diagnosticos.push({
      codigo: 'esquema-fora-do-recorte',
      lado,
      mensagem: `Esquema ${descricao} fora do recorte desta comparação (aceitos: 0.1.0, 0.2.0, 0.3.0 e ${ESQUEMA_FINDINGS_ACEITO}).`,
    });
    return undefined;
  }
  // Orçamento de quantidade antes da validação completa, que é a parte mais custosa.
  const paginas = registro.sampledPages;
  if (Array.isArray(paginas) && paginas.length > limites.maxPaginasPorArquivo) {
    throw new ErroOrcamentoComparacao(
      'páginas por arquivo',
      paginas.length,
      limites.maxPaginasPorArquivo,
      lado,
    );
  }
  const plano = registro.executionPlan;
  const unidades =
    typeof plano === 'object' && plano !== null ? (plano as { units?: unknown }).units : undefined;
  if (Array.isArray(unidades) && unidades.length > limites.maxUnidadesPorArquivo) {
    throw new ErroOrcamentoComparacao(
      'unidades por arquivo',
      unidades.length,
      limites.maxUnidadesPorArquivo,
      lado,
    );
  }

  let run: AuditRun;
  let migracao: MigracaoComparacao | undefined;
  if (legado) {
    const resultado =
      versao === SCHEMA_VERSION_V010
        ? migrateFindings010To020(bruto)
        : migrateFindingsLegacy(bruto);
    if (resultado.run === null) {
      diagnosticos.push({
        codigo: 'arquivo-invalido',
        lado,
        mensagem: `Migração do esquema ${versao} recusada: ${[
          ...resultado.report.divergences,
          ...resultado.report.notConverted,
        ]
          .slice(0, 3)
          .join(' · ')}`,
      });
      return undefined;
    }
    run = resultado.run;
    migracao = {
      esquemaOrigem: versao,
      versao: VERSAO_MIGRACAO_FINDINGS,
      limitacoes: run.limitations.slice(
        Array.isArray(registro.limitations) ? registro.limitations.length : 0,
      ),
    };
  } else {
    const validado = AuditRunSchema.safeParse(bruto, { error: z.locales.pt().localeError });
    if (!validado.success) {
      const amostra = validado.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`)
        .join(' · ');
      diagnosticos.push({
        codigo: 'arquivo-invalido',
        lado,
        mensagem: `Contrato 0.4.0 violado: ${amostra}`,
      });
      return undefined;
    }
    run = validado.data;
  }
  const origemAlvo = origemHttp(run.target.origin);
  const erros: string[] = [];
  if (origemAlvo === null) erros.push('origem do alvo fora de HTTP(S)');
  const urlPagina = new Map<string, string>();
  for (const pagina of run.sampledPages) {
    const url = normalizarUrlHttp(pagina.requestedUrl);
    if (url === null) {
      erros.push(`${pagina.pageId}: URL solicitada fora de HTTP(S) ou com credenciais`);
      continue;
    }
    if (origemHttp(url) !== origemAlvo)
      erros.push(`${pagina.pageId}: página fora da origem do alvo`);
    urlPagina.set(pagina.pageId, url);
    for (const carregamento of pagina.loads) {
      if (carregamento.finalUrl !== null && normalizarUrlHttp(carregamento.finalUrl) === null) {
        erros.push(`${pagina.pageId}: URL final fora de HTTP(S) ou com credenciais`);
      }
    }
  }
  if (erros.length > 0) {
    diagnosticos.push({
      codigo: 'arquivo-invalido',
      lado,
      mensagem: erros.slice(0, 3).join('; '),
    });
    return undefined;
  }
  return { run, urlPagina, ...(migracao && { migracao }) };
}

function validarPar(base: AuditRun, atual: AuditRun): Diagnostico[] {
  const diagnosticos: Diagnostico[] = [];
  if (origemHttp(base.target.origin) !== origemHttp(atual.target.origin)) {
    diagnosticos.push({
      codigo: 'origem-diferente',
      lado: 'par',
      mensagem: 'As execuções têm origens diferentes; não há base comparável.',
    });
  }
  if (base.runId === atual.runId) {
    diagnosticos.push({
      codigo: 'run-id-repetido',
      lado: 'par',
      mensagem: 'As duas entradas têm o mesmo runId: é o mesmo arquivo ou execução duplicada.',
    });
  }
  const tBase = Date.parse(base.createdAt);
  const tAtual = Date.parse(atual.createdAt);
  if (tBase === tAtual) {
    diagnosticos.push({
      codigo: 'data-empatada',
      lado: 'par',
      mensagem: 'As execuções têm o mesmo instante de criação; a ordem não pode ser declarada.',
    });
  } else if (tBase > tAtual) {
    diagnosticos.push({
      codigo: 'ordem-invertida',
      lado: 'par',
      mensagem: 'A execução declarada como atual é anterior à base. Troque a ordem de entrada.',
    });
  }
  return diagnosticos;
}

/** URLs normalizadas das páginas amostradas de uma execução, na ordem lexical de pageId. */
function ordenadasPorPagina(exec: Execucao): string[] {
  return [...exec.urlPagina.entries()].sort(([a], [b]) => comparaTexto(a, b)).map(([, url]) => url);
}

function indexar(lado: Lado, exec: Execucao): Indice {
  const { run } = exec;
  const regras = new Map<string, AssertionCheckMeta>();
  for (const check of run.checks) if (check.kind === 'assertion') regras.set(check.id, check);
  const paginas = new Map(run.sampledPages.map((p) => [p.pageId, p] as const));
  const viewports = new Map(run.executionPlan.viewports.map((v) => [v.viewportId, v] as const));
  const estados = new Map(run.executionPlan.states.map((s) => [s.stateId, s] as const));
  const resultados = new Map(run.results.map((r) => [r.unitId, r] as const));
  const urls = new Set(exec.urlPagina.values());
  const origem = origemHttp(run.target.origin);

  const entradas: Entrada[] = [];
  const porChave = new Map<string, Entrada[]>();
  for (const plano of run.executionPlan.units) {
    const meta = regras.get(plano.checkId);
    // Regras informativas e unidades fora do catálogo avaliativo ficam fora da comparação.
    if (meta === undefined) continue;
    const pagina = paginas.get(plano.pageId);
    const pageUrl = exec.urlPagina.get(plano.pageId);
    if (pagina === undefined || pageUrl === undefined) continue;
    const resultadoBruto = resultados.get(plano.unitId);
    const resultado = resultadoBruto?.kind === 'assertion' ? resultadoBruto : undefined;
    const entrada: Entrada = {
      lado,
      runId: run.runId,
      checkId: plano.checkId,
      pageUrl,
      stateId: plano.stateId,
      viewportId: plano.viewportId,
      unitId: plano.unitId,
      meta,
      plano,
      resultado,
      carregamento: pagina.loads.find((l) => l.viewportId === plano.viewportId),
      viewport: viewports.get(plano.viewportId),
      estadoSpec: estados.get(plano.stateId),
      falhaBruta: resultado?.status === 'failed',
      avaliacao: avaliarUnidade(plano, resultado, pagina, meta, origem),
    };
    entradas.push(entrada);
    const chave = chaveDe(plano.checkId, pageUrl, plano.stateId, plano.viewportId);
    const lista = porChave.get(chave);
    if (lista) lista.push(entrada);
    else porChave.set(chave, [entrada]);
  }
  return { lado, run, entradas, porChave, urls, regras };
}

const CAMPOS_AMBIENTE: readonly (readonly [string, (a: AuditRun['environment']) => unknown])[] = [
  ['ferramenta.nome', (a) => a.tool.name],
  ['ferramenta.versao', (a) => a.tool.version],
  ['node', (a) => a.node],
  ['icu', (a) => a.nodeIntl.icu],
  ['cldr', (a) => a.nodeIntl.cldr],
  ['plataforma', (a) => a.platform],
  ['navegador.versao', (a) => a.browser.version],
  ['navegador.userAgent', (a) => a.userAgent],
  ['axe.usado', (a) => a.axeCore.used],
  ['axe.versao', (a) => a.axeCore.version],
  ['tabelaWcag.recomendacao', (a) => a.wcagTable.recommendation],
  ['tabelaWcag.sha256', (a) => a.wcagTable.sha256],
  ['politicaAutoplay', (a) => a.autoplayPolicy],
];

/*
 * A comparação decide com os valores completos. O que vai ao artefato é só o campo divergente e,
 * para cada lado, o valor quando ele tem o formato estrito do campo; senão, a marca de omissão.
 */
function diferencasAmbiente(a: AuditRun['environment'], b: AuditRun['environment']) {
  const publicado = (campo: string, valor: string) =>
    valorAmbientePublicavel(campo, valor) ? valor : VALOR_AMBIENTE_OMITIDO;
  return CAMPOS_AMBIENTE.flatMap(([campo, valor]) => {
    const vb = String(valor(a));
    const va = String(valor(b));
    if (vb === va) return [];
    return [{ campo, base: publicado(campo, vb), atual: publicado(campo, va) }];
  });
}

function mesmoViewport(a: ViewportSpec | undefined, b: ViewportSpec | undefined): boolean {
  if (!a || !b) return false;
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.isMobile === b.isMobile &&
    a.hasTouch === b.hasTouch &&
    a.deviceScaleFactor === b.deviceScaleFactor
  );
}

function mesmoEstado(a: StateSpec | undefined, b: StateSpec | undefined): boolean {
  return !!a && !!b && a.description === b.description && a.safety === b.safety;
}

function referenciaDe(e: Entrada): Referencia {
  return {
    runId: e.runId,
    unitId: e.unitId,
    occurrenceIds: e.resultado?.occurrences.map((o) => o.occurrenceId) ?? [],
  };
}

function montarItem(
  status: StatusItem,
  motivos: readonly Motivo[],
  base: Entrada | undefined,
  atual: Entrada | undefined,
  ref: Entrada,
): ItemComparacao {
  // A validação do contrato (ComparacaoSchema) confere a forma exata de cada status.
  return {
    status,
    checkId: ref.checkId,
    pageUrl: ref.pageUrl,
    stateId: ref.stateId,
    viewportId: ref.viewportId,
    motivos: unico(motivos),
    baseRef: base ? referenciaDe(base) : null,
    atualRef: atual ? referenciaDe(atual) : null,
  } as ItemComparacao;
}

interface Contexto {
  readonly mapa: MapaCompatibilidade;
  readonly ambienteDiferente: boolean;
  readonly iBase: Indice;
  readonly iAtual: Indice;
}

/** Chave presente em um só lado: a unidade do outro lado não existe no plano comparável. */
function decidirUmLado(entrada: Entrada, lado: Lado, ctx: Contexto): Decisao {
  if (!entrada.falhaBruta) return SEM_DECISAO;
  const outro = lado === 'base' ? ctx.iAtual : ctx.iBase;
  let motivo: Motivo;
  let status: StatusItem;
  if (!outro.urls.has(entrada.pageUrl)) {
    motivo = lado === 'base' ? 'page-not-sampled' : 'page-additional-in-sample';
    status = lado === 'base' ? 'not-verified' : 'not-comparable';
  } else if (!outro.regras.has(entrada.checkId)) {
    motivo = lado === 'base' ? 'rule-missing-in-current' : 'rule-missing-in-base';
    status = 'not-comparable';
  } else {
    motivo = 'unit-not-planned';
    status = 'not-verified';
  }
  const base = lado === 'base' ? entrada : undefined;
  const atual = lado === 'atual' ? entrada : undefined;
  return { item: montarItem(status, [motivo], base, atual, entrada), verificada: false };
}

function decidirPar(b: Entrada, a: Entrada, ctx: Contexto): Decisao {
  const incompativeis: Motivo[] = [];
  if (ctx.ambienteDiferente) incompativeis.push('environment-mismatch');
  if (
    b.meta.version !== a.meta.version &&
    !temEquivalencia(ctx.mapa, b.checkId, b.meta.version, a.meta.version)
  ) {
    incompativeis.push('rule-version-mismatch');
  }
  if (!mesmoViewport(b.viewport, a.viewport)) incompativeis.push('viewport-config-mismatch');
  if (!mesmoEstado(b.estadoSpec, a.estadoSpec)) incompativeis.push('state-definition-mismatch');
  const prontB = b.carregamento?.readiness;
  const prontA = a.carregamento?.readiness;
  if (prontB && prontA && prontB.policy !== prontA.policy) {
    incompativeis.push('readiness-policy-mismatch');
  }
  const finalB = b.carregamento?.finalUrl;
  const finalA = a.carregamento?.finalUrl;
  if (finalB && finalA && normalizarUrlHttp(finalB) !== normalizarUrlHttp(finalA)) {
    incompativeis.push('destination-mismatch');
  }
  if (b.avaliacao.estado === 'nao-aplicavel' || a.avaliacao.estado === 'nao-aplicavel') {
    incompativeis.push('applicability-mismatch');
  }
  if (
    (b.avaliacao.estado === 'sem-prova' && a.falhaBruta) ||
    (a.avaliacao.estado === 'sem-prova' && b.falhaBruta)
  ) {
    incompativeis.push('method-without-absence-proof');
  }

  const conclusivo = (e: Entrada) =>
    e.avaliacao.estado === 'falha' || e.avaliacao.estado === 'ausencia';
  const verificada = incompativeis.length === 0 && conclusivo(b) && conclusivo(a);
  if (!b.falhaBruta && !a.falhaBruta) return { item: undefined, verificada };

  if (incompativeis.length > 0) {
    return {
      item: montarItem(
        'not-comparable',
        [...incompativeis, ...b.avaliacao.bloqueios, ...a.avaliacao.bloqueios],
        b,
        a,
        b,
      ),
      verificada: false,
    };
  }
  if (b.avaliacao.estado === 'indeterminado' || a.avaliacao.estado === 'indeterminado') {
    const motivos = [
      ...(b.avaliacao.estado === 'indeterminado' ? b.avaliacao.bloqueios : []),
      ...(a.avaliacao.estado === 'indeterminado' ? a.avaliacao.bloqueios : []),
    ];
    return { item: montarItem('not-verified', motivos, b, a, b), verificada: false };
  }

  const eb = b.avaliacao.estado;
  const ea = a.avaliacao.estado;
  if (eb === 'falha' && ea === 'ausencia') {
    return {
      item: montarItem('resolved', ['documentary-absence-proved'], b, a, b),
      verificada,
    };
  }
  if (eb === 'ausencia' && ea === 'falha') {
    return {
      item: montarItem('new', ['documentary-absence-in-base'], b, a, b),
      verificada,
    };
  }
  if (eb === 'falha' && ea === 'falha') {
    // Sem regra documental, não há como parear ocorrências com segurança: seletor e posição não bastam.
    if (regraDocumental(b.checkId) === undefined) {
      return {
        item: montarItem('not-comparable', ['element-identity-unproven'], b, a, b),
        verificada,
      };
    }
    const mesmas =
      b.avaliacao.causas.length === a.avaliacao.causas.length &&
      b.avaliacao.causas.every((c, i) => c === a.avaliacao.causas[i]);
    return mesmas
      ? { item: montarItem('persistent', ['documentary-failure-paired'], b, a, b), verificada }
      : {
          item: montarItem('not-comparable', ['cause-mismatch'], b, a, b),
          verificada,
        };
  }
  return { item: undefined, verificada };
}

function decidirChave(eb: readonly Entrada[], ea: readonly Entrada[], ctx: Contexto): Decisao {
  const ref = eb[0] ?? ea[0];
  if (ref === undefined) return SEM_DECISAO;
  if (eb.length > 1 || ea.length > 1) {
    const algumaFalha = [...eb, ...ea].some((e) => e.falhaBruta);
    // Referências apontam a primeira unidade de cada lado: o item precisa de ao menos uma.
    return {
      item: algumaFalha
        ? montarItem('not-comparable', ['identity-ambiguous'], eb[0], ea[0], ref)
        : undefined,
      verificada: false,
    };
  }
  const b = eb[0];
  const a = ea[0];
  if (b && a) return decidirPar(b, a, ctx);
  if (b) return decidirUmLado(b, 'base', ctx);
  if (a) return decidirUmLado(a, 'atual', ctx);
  return SEM_DECISAO;
}

function lacunas(iBase: Indice, iAtual: Indice): Comparacao['lacunas'] {
  const contagem = new Map<string, { lado: Lado; motivo: Motivo; unidades: number }>();
  const soma = (lado: Lado, motivo: Motivo, unidades: number) => {
    const chave = `${lado}|${motivo}`;
    const atual = contagem.get(chave);
    if (atual) atual.unidades += unidades;
    else contagem.set(chave, { lado, motivo, unidades });
  };
  for (const [idx, outro] of [
    [iBase, iAtual],
    [iAtual, iBase],
  ] as const) {
    for (const e of idx.entradas) for (const m of e.avaliacao.bloqueios) soma(idx.lado, m, 1);
    if (!idx.entradas.some((e) => e.plano.executed)) soma(idx.lado, 'zero-executed-units', 0);
    // Conta unidades ausentes no outro lado mesmo quando não há falha para gerar um item.
    for (const e of idx.entradas) {
      if (!outro.urls.has(e.pageUrl)) soma(outro.lado, 'page-not-sampled', 1);
      else if (!outro.regras.has(e.checkId)) {
        soma(
          outro.lado,
          outro.lado === 'base' ? 'rule-missing-in-base' : 'rule-missing-in-current',
          1,
        );
      } else if (!outro.porChave.has(chaveDe(e.checkId, e.pageUrl, e.stateId, e.viewportId))) {
        soma(outro.lado, 'unit-not-planned', 1);
      }
    }
  }
  return [...contagem.values()].sort(
    (a, b) => comparaTexto(a.lado, b.lado) || comparaTexto(a.motivo, b.motivo),
  );
}

function resumoExecucao(exec: Execucao, idx: Indice) {
  const { run } = exec;
  return {
    runId: run.runId,
    schemaVersion: run.schemaVersion,
    ...(exec.migracao && { migracao: exec.migracao }),
    createdAt: run.createdAt,
    paginasAmostradas: run.sampledPages.length,
    unidadesPlanejadas: idx.entradas.length,
    unidadesExecutadas: idx.entradas.filter((e) => e.plano.executed).length,
    unidadesConclusivas: idx.entradas.filter(
      (e) => e.avaliacao.estado === 'falha' || e.avaliacao.estado === 'ausencia',
    ).length,
  };
}

const ordenados = <T extends string>(valores: Iterable<T>): T[] => [...valores].sort(comparaTexto);

/**
 * Compara duas auditorias da mesma origem, migrando os esquemas históricos aceitos.
 * A função é pura e produz a mesma saída para as mesmas entradas. Entradas inválidas devolvem diagnósticos
 * e nenhuma comparação; orçamentos excedidos lançam ErroOrcamentoComparacao. Páginas distintas que
 * ficariam com a mesma URL redigida (considerando todas as páginas amostradas) recebem alias por query
 * quando são elegíveis; colisões não elegíveis lançam ErroRedacaoComparacao.
 */
export function compararAuditorias(
  entrada: EntradaComparacao,
  opcoes: OpcoesComparacao = {},
): ResultadoComparacao {
  const limites = resolverLimites(opcoes.limites);
  const mapa = MapaCompatibilidadeSchema.parse(opcoes.mapa ?? MAPA_COMPATIBILIDADE_PADRAO);
  for (const lado of ['base', 'atual'] as const) {
    const bytes = Buffer.byteLength(entrada[lado], 'utf8');
    if (bytes > limites.maxBytesPorArquivo) {
      throw new ErroOrcamentoComparacao(
        'bytes por arquivo',
        bytes,
        limites.maxBytesPorArquivo,
        lado,
      );
    }
  }

  const diagnosticos: Diagnostico[] = [];
  const base = lerExecucao('base', entrada.base, limites, diagnosticos);
  const atual = lerExecucao('atual', entrada.atual, limites, diagnosticos);
  if (base && atual) diagnosticos.push(...validarPar(base.run, atual.run));
  if (!base || !atual || diagnosticos.length > 0) return { ok: false, diagnosticos };

  const iBase = indexar('base', base);
  const iAtual = indexar('atual', atual);
  // Antes de qualquer resumo de escopo: páginas comuns sem itens também entram na identidade pública.
  // A ordem de primeira aparição é do par: base por pageId, depois a atual por pageId.
  const identidades = construirIdentidades([
    ...ordenadasPorPagina(base),
    ...ordenadasPorPagina(atual),
  ]);
  const diferencas = diferencasAmbiente(base.run.environment, atual.run.environment);
  const chaves = new Set([...iBase.porChave.keys(), ...iAtual.porChave.keys()]);
  if (chaves.size > limites.maxChavesComparadas) {
    throw new ErroOrcamentoComparacao(
      'unidades comparadas',
      chaves.size,
      limites.maxChavesComparadas,
    );
  }

  const ctx: Contexto = { mapa, ambienteDiferente: diferencas.length > 0, iBase, iAtual };
  const itens: ItemComparacao[] = [];
  let cruzadas = 0;
  let verificadas = 0;
  for (const chave of ordenados(chaves)) {
    const eb = iBase.porChave.get(chave) ?? [];
    const ea = iAtual.porChave.get(chave) ?? [];
    if (eb.length > 0 && ea.length > 0) cruzadas += 1;
    const decisao = decidirChave(eb, ea, ctx);
    if (decisao.verificada) verificadas += 1;
    if (decisao.item) itens.push(decisao.item);
  }
  itens.sort(compararChaveItem);

  const paginasBase = ordenados(iBase.urls);
  const paginasAtual = ordenados(iAtual.urls);
  const regrasBase = ordenados(iBase.regras.keys());
  const regrasAtual = ordenados(iAtual.regras.keys());
  const viewportsBase = ordenados(base.run.executionPlan.viewports.map((v) => v.viewportId));
  const viewportsAtual = ordenados(atual.run.executionPlan.viewports.map((v) => v.viewportId));
  const estadosBase = ordenados(base.run.executionPlan.states.map((s) => s.stateId));
  const estadosAtual = ordenados(atual.run.executionPlan.states.map((s) => s.stateId));
  const emAmbos = <T extends string>(x: readonly T[], y: readonly T[]): T[] => {
    const alvo = new Set(y);
    return x.filter((v) => alvo.has(v));
  };
  const soDe = <T extends string>(x: readonly T[], y: readonly T[]): T[] => {
    const alvo = new Set(y);
    return x.filter((v) => !alvo.has(v));
  };

  const comparacao: Comparacao = {
    schemaVersion: VERSAO_ESQUEMA_COMPARACAO,
    policyVersion: VERSAO_POLITICA_COMPARACAO,
    compatibilityMapVersion: mapa.versao,
    origem: base.run.target.origin,
    execucoes: {
      base: resumoExecucao(base, iBase),
      atual: resumoExecucao(atual, iAtual),
    },
    ambiente: { comparavel: diferencas.length === 0, diferencas },
    escopo: {
      paginas: {
        comuns: emAmbos(paginasBase, paginasAtual).length,
        somenteBase: soDe(paginasBase, paginasAtual),
        somenteAtual: soDe(paginasAtual, paginasBase),
      },
      regras: {
        comuns: emAmbos(regrasBase, regrasAtual),
        somenteBase: soDe(regrasBase, regrasAtual),
        somenteAtual: soDe(regrasAtual, regrasBase),
      },
      viewports: {
        comuns: emAmbos(viewportsBase, viewportsAtual),
        somenteBase: soDe(viewportsBase, viewportsAtual),
        somenteAtual: soDe(viewportsAtual, viewportsBase),
      },
      estados: {
        comuns: emAmbos(estadosBase, estadosAtual),
        somenteBase: soDe(estadosBase, estadosAtual),
        somenteAtual: soDe(estadosAtual, estadosBase),
      },
      unidadesCruzadas: cruzadas,
      unidadesVerificadasNosDoisLados: verificadas,
    },
    lacunas: lacunas(iBase, iAtual),
    itens,
    // Derivado exclusivamente dos itens; o contrato confere a mesma derivação.
    resumo: resumirItens(itens),
  };
  return { ok: true, comparacao: ComparacaoSchema.parse(comparacao), identidades };
}
