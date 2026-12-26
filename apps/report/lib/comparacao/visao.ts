/**
 * Visão do relatório comparativo (M10.3). Função pura: recebe o comparison.json já validado pelo
 * core e as duas execuções (findings.json validados), confere que o artefato descreve exatamente
 * essas execuções e devolve um modelo pronto para as visões executiva e técnica.
 *
 * Nada aqui conclui sobre o site: a decisão de cada item vem do comparison.json. A visão só
 * projeta, recalcula as contagens a partir dos itens e recusa referências que não existem nas
 * execuções. Textos vindos do site (URL, HTML, seletor, medidas, instruções) ficam como texto.
 */
import { isDeepStrictEqual } from 'node:util';
import {
  categoriaDoMotivo,
  compararAuditorias,
  ErroRedacaoComparacao,
  MOTIVOS,
  normalizarUrlHttp,
  redigirComparacao,
  resumirItens,
  VERSAO_POLITICA_COMPARACAO,
  type AuditRun,
  type Coverage,
  type Comparacao,
  type ItemComparacao,
  type MapaIdentidades,
  type Motivo,
  type Occurrence,
  type ResumoComparacao,
  type StatusItem,
} from '@validador/core';
import { classificarOcorrencia, type Classificacao } from '../prompt-correcao.ts';
import { safeCapturePath } from '../safe.ts';
import { identificadoresDeApresentacao, urlApresentada } from './apresentacao.ts';

export class ErroVisaoComparacao extends Error {}

export type Lado = 'base' | 'atual';

export const ROTULO_STATUS: Record<StatusItem, string> = {
  resolved: 'Resolvido na verificação comparada',
  new: 'Novo',
  persistent: 'Persistente',
  'not-comparable': 'Não comparável',
  'not-verified': 'Não verificado',
};

/** Presença de ocorrências do item nos dois lados. Filtro "ocorrência" da visão técnica. */
export type PresencaOcorrencia = 'ambos' | 'so-base' | 'so-atual' | 'nenhuma';

export const ROTULO_PRESENCA: Record<PresencaOcorrencia, string> = {
  ambos: 'Nas duas execuções',
  'so-base': 'Só na execução anterior',
  'so-atual': 'Só na execução posterior',
  nenhuma: 'Sem ocorrência',
};

export interface CapturaVisao {
  /** Caminho relativo à pasta de captura do findings.json de origem (validado). */
  src: string;
  destaque: { x: number; y: number; width: number; height: number } | null;
}

export interface EvidenciaVisao {
  requestedUrl: string;
  /** Página como aparece na tela: o identificador exibido da página do item, ou a redação da URL. */
  paginaSolicitada: string;
  finalUrl: string;
  viewportId: string;
  stateId: string;
  seletor: string | null;
  trechoHtml: string | null;
  trechoTruncado: boolean;
  medida: string | null;
  limiar: string | null;
  reproducao: string;
  sugestao: string | null;
  captura: CapturaVisao | null;
}

export interface OcorrenciaVisao {
  occurrenceId: string;
  causa: string;
  mensagem: string;
  /**
   * Mesma classificação do relatório individual: ocorrência de unidade parcial pode estar
   * confirmada mesmo quando a evolução do item é indeterminada. Null fora de falha/indício.
   */
  classificacao: Classificacao | null;
  evidencia: EvidenciaVisao;
}

export interface LadoVisao {
  runId: string;
  unitId: string;
  /** Status da unidade na execução de origem (passed, failed, not-verified…). */
  statusUnidade: string;
  motivoUnidade: string;
  /** Ocorrências referenciadas pelo item. */
  ocorrencias: OcorrenciaVisao[];
  /** Evidências gerais da unidade (inclusive quando aprovada, sem ocorrências). */
  evidencias: EvidenciaVisao[];
}

export interface MotivoVisao {
  codigo: Motivo;
  categoria: string;
  mensagem: string;
}

export interface ItemVisao {
  /** Identificador estável dentro do artefato (ordem canônica do comparison.json). */
  id: string;
  status: StatusItem;
  rotuloStatus: string;
  checkId: string;
  regraTitulo: string | null;
  /**
   * Identificador exibido da página (texto, sem link): o identificador do mapa do núcleo, URL redigida
   * ou alias `/~variante-N`, igual ao do comparison.json. Distinto entre as páginas da apresentação.
   */
  pageUrl: string;
  /** Ordinal da variante quando a página só difere de outra pela query; null nos demais casos. */
  variante: number | null;
  stateId: string;
  viewportId: string;
  gravidade: { base: string | null; atual: string | null };
  presenca: PresencaOcorrencia;
  motivos: MotivoVisao[];
  base: LadoVisao | null;
  atual: LadoVisao | null;
}

export interface LacunaVisao {
  lado: Lado;
  motivo: Motivo;
  mensagem: string;
  unidades: number;
}

export interface ExecucaoVisao {
  lado: Lado;
  runId: string;
  createdAt: string;
  paginasAmostradas: number;
  unidadesPlanejadas: number;
  unidadesExecutadas: number;
  unidadesConclusivas: number;
  /** Proveniência de migração; null para execuções nativas 0.4.0. */
  migracao: { esquemaOrigem: string; versao: string; limitacoes: string[] } | null;
}

/** Pendência de revisão humana de uma regra (painel próprio, fora da cobertura e das transições). */
export interface PendenciaHumanaVisao {
  checkId: string;
  titulo: string | null;
  revisoes: number;
  naoVerificadas: number;
}

/**
 * Escopo declarado por execução, lido do próprio findings.json. Cada execução tem o seu
 * denominador: nada é somado entre execuções nem substitui as unidades cruzadas da comparação.
 */
export interface EscopoExecucaoVisao {
  lado: Lado;
  catalogo: {
    verificacoes: number;
    wcagAutomatizaveis: number;
    wcagRevisaoHumana: number;
    boasPraticas: number;
    informativas: number;
  };
  cobertura: {
    numerador: number;
    denominador: number;
    /** null quando não há unidade elegível. */
    razao: number | null;
    revisaoPendente: number;
    naoVerificadas: number;
  };
  /** Unidades conclusivas não verificadas, agrupadas pelo motivo registrado na execução. */
  naoVerificadasPorMotivo: { motivo: string; unidades: number }[];
  pendenciasHumanas: {
    aplicaveis: number;
    revisoes: number;
    naoVerificadas: number;
    porRegra: PendenciaHumanaVisao[];
  };
}

export interface VisaoComparacao {
  origem: string;
  versoes: { esquema: string; politica: string; mapaCompatibilidade: string };
  execucoes: Record<Lado, ExecucaoVisao>;
  /** Escopo e cobertura declarados por cada execução (fora das transições). */
  escopoExecucoes: Record<Lado, EscopoExecucaoVisao>;
  resumo: ResumoComparacao;
  escopo: Comparacao['escopo'];
  ambiente: { comparavel: boolean; diferencas: { campo: string; base: string; atual: string }[] };
  lacunas: LacunaVisao[];
  itens: ItemVisao[];
  /** Opções de filtro, sempre a partir dos itens (ordem determinística). */
  opcoes: {
    paginas: string[];
    regras: { checkId: string; titulo: string | null }[];
    gravidades: string[];
    status: StatusItem[];
  };
  /**
   * Período: o artefato tem dois instantes (uma execução por lado). Não há intervalo a filtrar
   * nem série; o filtro fica indisponível até existir série longitudinal.
   */
  periodo: { base: string; atual: string; filtroDisponivel: false; motivo: string };
}

export interface FiltroComparacao {
  status?: StatusItem;
  pagina?: string;
  regra?: string;
  gravidade?: string;
  presenca?: PresencaOcorrencia;
}

const SEVERIDADE_DO_CHECK = (run: AuditRun, checkId: string): string | null => {
  const meta = run.checks.find((c) => c.id === checkId);
  return meta && 'severity' in meta ? meta.severity : null;
};

/**
 * Escopo de uma execução: catálogo e cobertura vêm do coverage já validado pelo contrato (que o
 * recalcula dos resultados). Não conclui nada: só organiza os números e as pendências.
 */
function escopoDaExecucao(lado: Lado, run: AuditRun): EscopoExecucaoVisao {
  const cov: Coverage = run.coverage;
  const metas = new Map(run.checks.map((c) => [c.id, c]));
  const motivos = new Map<string, number>();
  const humanas = new Map<string, PendenciaHumanaVisao>();
  for (const r of run.results) {
    if (r.kind !== 'assertion') continue;
    const meta = metas.get(r.checkId);
    if (meta?.kind !== 'assertion') continue;
    if (meta.automationLevel === 'human-review-required') {
      if (r.status !== 'needs-review' && r.status !== 'not-verified') continue;
      const atual = humanas.get(r.checkId) ?? {
        checkId: r.checkId,
        titulo: meta.title,
        revisoes: 0,
        naoVerificadas: 0,
      };
      if (r.status === 'needs-review') atual.revisoes += 1;
      else atual.naoVerificadas += 1;
      humanas.set(r.checkId, atual);
      continue;
    }
    // Mesmo critério de cobertura: conclusiva e não best-practice; not-applicable fica de fora.
    if (meta.normative === 'best-practice' || r.status !== 'not-verified') continue;
    const motivo = r.reason.trim() === '' ? 'Motivo não registrado' : r.reason;
    motivos.set(motivo, (motivos.get(motivo) ?? 0) + 1);
  }
  const porRegra = [...humanas.values()].sort((a, b) =>
    a.checkId < b.checkId ? -1 : a.checkId > b.checkId ? 1 : 0,
  );
  return {
    lado,
    catalogo: {
      verificacoes: cov.catalog.totalChecks,
      wcagAutomatizaveis: cov.catalog.wcagConclusiveCapable,
      wcagRevisaoHumana: cov.catalog.wcagHumanReviewRequired,
      boasPraticas: cov.catalog.bestPractice,
      informativas: cov.catalog.informational,
    },
    cobertura: {
      numerador: cov.conclusiveAutomatable.numerator,
      denominador: cov.conclusiveAutomatable.denominator,
      razao: cov.conclusiveAutomatable.ratio,
      revisaoPendente: cov.conclusiveAutomatable.needsReviewUnits,
      naoVerificadas: cov.conclusiveAutomatable.notVerifiedUnits,
    },
    naoVerificadasPorMotivo: [...motivos.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([motivo, unidades]) => ({ motivo, unidades })),
    pendenciasHumanas: {
      aplicaveis: cov.humanReview.applicableUnits,
      revisoes: cov.humanReview.needsReviewUnits,
      naoVerificadas: cov.humanReview.notVerifiedUnits,
      porRegra,
    },
  };
}

const TITULO_DO_CHECK = (run: AuditRun, checkId: string): string | null =>
  run.checks.find((c) => c.id === checkId)?.title ?? null;

function medidaTexto(m: { name: string; value: unknown; unit?: string | undefined }): string {
  const valor = m.value === null ? 'ausente' : String(m.value);
  return `${m.name}: ${valor}${m.unit ? ` ${m.unit}` : ''}`;
}

function evidenciaVisao(
  ev: {
    requestedUrl: string;
    finalUrl: string;
    viewportId: string;
    stateId: string;
    selector?: string | undefined;
    htmlSnippet?: string | undefined;
    htmlTruncated?: boolean | undefined;
    measurement?: { name: string; value: unknown; unit?: string | undefined } | undefined;
    threshold?: string | undefined;
    reproduction: string;
    suggestion?: string | undefined;
    screenshot?: { path: string; highlight: CapturaVisao['destaque'] } | undefined;
  },
  solicitada: string,
): EvidenciaVisao {
  const src = ev.screenshot ? safeCapturePath(ev.screenshot.path) : null;
  return {
    requestedUrl: ev.requestedUrl,
    paginaSolicitada: solicitada,
    finalUrl: ev.finalUrl,
    viewportId: ev.viewportId,
    stateId: ev.stateId,
    seletor: ev.selector ?? null,
    trechoHtml: ev.htmlSnippet ?? null,
    trechoTruncado: ev.htmlTruncated === true,
    medida: ev.measurement ? medidaTexto(ev.measurement) : null,
    limiar: ev.threshold ?? null,
    reproducao: ev.reproduction,
    sugestao: ev.suggestion ?? null,
    captura:
      ev.screenshot && src
        ? { src, destaque: ev.screenshot.highlight ? { ...ev.screenshot.highlight } : null }
        : null,
  };
}

function ocorrenciaVisao(
  o: Occurrence,
  solicitada: string,
  unidade: AuditRun['results'][number],
): OcorrenciaVisao {
  return {
    occurrenceId: o.occurrenceId,
    causa: o.cause,
    mensagem: o.message,
    classificacao: classificarOcorrencia(unidade, o),
    evidencia: evidenciaVisao(o.evidence, solicitada),
  };
}

/** Localiza a referência na execução de origem e confere que ela descreve o mesmo item. */
function ladoVisao(
  lado: Lado,
  run: AuditRun,
  item: ItemComparacao,
  referencia: { runId: string; unitId: string; occurrenceIds: string[] },
  exibirSolicitada: (url: string) => string,
): LadoVisao {
  const unidade = run.results.find((r) => r.unitId === referencia.unitId);
  if (!unidade) {
    throw new ErroVisaoComparacao(`${lado}: unidade ${referencia.unitId} ausente da execução`);
  }
  const pagina = run.sampledPages.find((p) => p.pageId === unidade.pageId);
  if (
    unidade.checkId !== item.checkId ||
    unidade.stateId !== item.stateId ||
    unidade.viewportId !== item.viewportId ||
    // A URL solicitada é comparada pela mesma normalização do núcleo (esquema e host em minúsculas,
    // query e fragmento preservados). Comparar a grafia crua recusava referência correta.
    pagina === undefined ||
    normalizarUrlHttp(pagina.requestedUrl) !== item.pageUrl
  ) {
    throw new ErroVisaoComparacao(
      `${lado}: a unidade ${referencia.unitId} não corresponde ao item (regra, página, estado ou viewport)`,
    );
  }
  const ocorrencias = referencia.occurrenceIds.map((id) => {
    const achada = unidade.occurrences.find((o) => o.occurrenceId === id);
    if (!achada) {
      throw new ErroVisaoComparacao(`${lado}: ocorrência ${id} ausente da unidade`);
    }
    return ocorrenciaVisao(achada, exibirSolicitada(achada.evidence.requestedUrl), unidade);
  });
  return {
    runId: referencia.runId,
    unitId: unidade.unitId,
    statusUnidade: unidade.status,
    motivoUnidade: unidade.reason,
    ocorrencias,
    evidencias: unidade.evidence.map((ev) => evidenciaVisao(ev, exibirSolicitada(ev.requestedUrl))),
  };
}

function presencaDo(item: ItemComparacao): PresencaOcorrencia {
  const b = (item.baseRef?.occurrenceIds.length ?? 0) > 0;
  const a = (item.atualRef?.occurrenceIds.length ?? 0) > 0;
  if (b && a) return 'ambos';
  if (b) return 'so-base';
  if (a) return 'so-atual';
  return 'nenhuma';
}

/** Forma comparável: JSON puro, sem diferença entre chaves ausentes e indefinidas. */
const normalizado = (valor: unknown): Record<string, unknown> =>
  JSON.parse(JSON.stringify(valor)) as Record<string, unknown>;

/** Recálculo conferido: comparação interna (URLs completas) e o mapa de identidades públicas. */
export interface ComparacaoConferida {
  readonly comparacao: Comparacao;
  readonly identidades: MapaIdentidades;
}

/**
 * Vincula as conclusões do comparison.json aos insumos: recalcula a comparação pelo núcleo a
 * partir dos dois findings.json (textos originais) e exige que o artefato seja exatamente a forma
 * pública desse recálculo, em todas as seções (itens, resumo, escopo, lacunas, ambiente e
 * versões). Os aliases de variante entram nessa comparação: alias forjado, trocado ou ausente diverge
 * e é recusado. Sem isso, um findings.json trocado que preserva runId, referências e contagens poderia
 * sustentar um status que os resultados recebidos não sustentam.
 *
 * Devolve o recálculo com as URLs completas e o mapa de identidades. A visão precisa delas para casar
 * cada item com a página de origem e para exibir o identificador público. Lança ErroVisaoComparacao
 * com as seções divergentes.
 */
export function conferirComparacaoContraInsumos(
  comparacao: Comparacao,
  textos: { base: string; atual: string },
): ComparacaoConferida {
  if (comparacao.policyVersion !== VERSAO_POLITICA_COMPARACAO) {
    throw new ErroVisaoComparacao(
      `comparison.json de política ${comparacao.policyVersion} é anterior à política ${VERSAO_POLITICA_COMPARACAO} (redação de URLs, formato de ambiente e segredo ou telefone com hífen no caminho). Gere-o de novo com a CLI.`,
    );
  }
  let resultado: ReturnType<typeof compararAuditorias>;
  try {
    resultado = compararAuditorias({ base: textos.base, atual: textos.atual });
  } catch (erro) {
    throw new ErroVisaoComparacao(
      `recálculo pelo núcleo recusado: ${erro instanceof Error ? erro.message.slice(0, 300) : 'erro desconhecido'}`,
    );
  }
  if (!resultado.ok) {
    const motivos = resultado.diagnosticos
      .slice(0, 3)
      .map((d) => d.mensagem)
      .join(' ');
    throw new ErroVisaoComparacao(`recálculo pelo núcleo recusado: ${motivos}`);
  }
  let esperado: ReturnType<typeof normalizado>;
  try {
    esperado = normalizado(redigirComparacao(resultado.comparacao, resultado.identidades));
  } catch (erro) {
    if (erro instanceof ErroRedacaoComparacao) {
      throw new ErroVisaoComparacao(`recálculo não pode ser redigido: ${erro.message}`);
    }
    throw erro;
  }
  const recebido = normalizado(comparacao);
  if (isDeepStrictEqual(esperado, recebido)) {
    return { comparacao: resultado.comparacao, identidades: resultado.identidades };
  }
  const secoes = Object.keys(esperado).filter(
    (chave) => !isDeepStrictEqual(esperado[chave], recebido[chave]),
  );
  throw new ErroVisaoComparacao(
    `comparison.json não corresponde às execuções: diverge em ${secoes.join(', ') || 'versões'}. As conclusões não são sustentadas pelos findings.json recebidos.`,
  );
}

/**
 * Monta a visão. Lança ErroVisaoComparacao quando o artefato não descreve as execuções
 * entregues (runId, origem, instante, referências ou contagens divergentes).
 */
export function montarVisaoComparacao(
  comparacao: Comparacao,
  execucoes: Record<Lado, AuditRun>,
  identidades: MapaIdentidades,
): VisaoComparacao {
  // Identificadores exibidos sobre o conjunto inteiro de páginas amostradas. São exatamente os do mapa
  // do núcleo (os mesmos do comparison.json): sem nova redação, porque o sanitizador de urlApresentada
  // trocaria `catalogo-2026-redigido-cpf.foo` por `redigido-segredo.foo` e colidiria as duas páginas.
  const exibidas = identificadoresDeApresentacao([...identidades.values()].map((i) => i.url));
  const publica = (url: string): string => {
    const identidade = identidades.get(url);
    const exibida = identidade === undefined ? undefined : exibidas.get(identidade.url);
    if (exibida === undefined) {
      throw new ErroVisaoComparacao(
        'página do comparison.json sem identidade pública correspondente.',
      );
    }
    return exibida;
  };
  for (const lado of ['base', 'atual'] as const) {
    const run = execucoes[lado];
    const esperada = comparacao.execucoes[lado];
    if (run.runId !== esperada.runId) {
      throw new ErroVisaoComparacao(`${lado}: runId ${run.runId} diverge do comparison.json`);
    }
    if (Date.parse(run.createdAt) !== Date.parse(esperada.createdAt)) {
      throw new ErroVisaoComparacao(`${lado}: createdAt diverge do comparison.json`);
    }
    if (run.target.origin !== comparacao.origem) {
      throw new ErroVisaoComparacao(`${lado}: origem diverge do comparison.json`);
    }
  }

  // Contagens recalculadas a partir dos itens: precisam coincidir com o resumo do artefato.
  const recalculado = resumirItens(comparacao.itens);
  for (const campo of Object.keys(recalculado) as (keyof ResumoComparacao)[]) {
    if (recalculado[campo] !== comparacao.resumo[campo]) {
      throw new ErroVisaoComparacao(`resumo.${campo} diverge dos itens`);
    }
  }

  // URL solicitada de uma evidência: o identificador do mapa quando a URL é de uma página amostrada
  // (a mesma forma da tabela e do filtro); senão, só a redação de urlApresentada. Calculado só depois
  // da conferência do item, para preservar a ordem de erros.
  const exibirSolicitada = (url: string): string => {
    const normal = normalizarUrlHttp(url);
    return normal !== null && identidades.has(normal) ? publica(normal) : urlApresentada(url);
  };
  const itens: ItemVisao[] = comparacao.itens.map((item, indice) => {
    const base = item.baseRef
      ? ladoVisao('base', execucoes.base, item, item.baseRef, exibirSolicitada)
      : null;
    const atual = item.atualRef
      ? ladoVisao('atual', execucoes.atual, item, item.atualRef, exibirSolicitada)
      : null;
    return {
      id: `c${indice + 1}`,
      status: item.status,
      rotuloStatus: ROTULO_STATUS[item.status],
      checkId: item.checkId,
      regraTitulo:
        TITULO_DO_CHECK(execucoes.atual, item.checkId) ??
        TITULO_DO_CHECK(execucoes.base, item.checkId),
      pageUrl: publica(item.pageUrl),
      variante: identidades.get(item.pageUrl)?.variante ?? null,
      stateId: item.stateId,
      viewportId: item.viewportId,
      gravidade: {
        base: SEVERIDADE_DO_CHECK(execucoes.base, item.checkId),
        atual: SEVERIDADE_DO_CHECK(execucoes.atual, item.checkId),
      },
      presenca: presencaDo(item),
      motivos: item.motivos.map((codigo) => ({
        codigo,
        categoria: categoriaDoMotivo(codigo),
        mensagem: MOTIVOS[codigo].mensagem,
      })),
      base,
      atual,
    };
  });

  const ordenar = <T extends string>(valores: Iterable<T>): T[] => [...new Set(valores)].sort();

  const execucaoVisao = (lado: Lado): ExecucaoVisao => {
    const e = comparacao.execucoes[lado];
    return {
      lado,
      runId: e.runId,
      createdAt: e.createdAt,
      paginasAmostradas: e.paginasAmostradas,
      unidadesPlanejadas: e.unidadesPlanejadas,
      unidadesExecutadas: e.unidadesExecutadas,
      unidadesConclusivas: e.unidadesConclusivas,
      migracao: e.migracao
        ? {
            esquemaOrigem: e.migracao.esquemaOrigem,
            versao: e.migracao.versao,
            limitacoes: [...e.migracao.limitacoes],
          }
        : null,
    };
  };

  return {
    origem: comparacao.origem,
    versoes: {
      esquema: comparacao.schemaVersion,
      politica: comparacao.policyVersion,
      mapaCompatibilidade: comparacao.compatibilityMapVersion,
    },
    execucoes: { base: execucaoVisao('base'), atual: execucaoVisao('atual') },
    escopoExecucoes: {
      base: escopoDaExecucao('base', execucoes.base),
      atual: escopoDaExecucao('atual', execucoes.atual),
    },
    resumo: { ...comparacao.resumo },
    escopo: {
      ...comparacao.escopo,
      paginas: {
        ...comparacao.escopo.paginas,
        somenteBase: comparacao.escopo.paginas.somenteBase.map(publica),
        somenteAtual: comparacao.escopo.paginas.somenteAtual.map(publica),
      },
    },
    ambiente: {
      comparavel: comparacao.ambiente.comparavel,
      diferencas: comparacao.ambiente.diferencas.map((d) => ({ ...d })),
    },
    lacunas: comparacao.lacunas.map((l) => ({
      lado: l.lado,
      motivo: l.motivo,
      mensagem: MOTIVOS[l.motivo].mensagem,
      unidades: l.unidades,
    })),
    itens,
    opcoes: {
      paginas: ordenar(itens.map((i) => i.pageUrl)),
      regras: [...new Map(itens.map((i) => [i.checkId, i.regraTitulo])).entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([checkId, titulo]) => ({ checkId, titulo })),
      gravidades: ordenar(
        itens
          .flatMap((i) => [i.gravidade.base, i.gravidade.atual])
          .filter((g): g is string => g !== null),
      ),
      status: ordenar(itens.map((i) => i.status)) as StatusItem[],
    },
    periodo: {
      base: comparacao.execucoes.base.createdAt,
      atual: comparacao.execucoes.atual.createdAt,
      filtroDisponivel: false,
      motivo:
        'O comparativo tem um instante por execução. Um filtro de intervalo depende de série longitudinal, ainda não implementada.',
    },
  };
}

/** Filtra itens por status, página, regra, gravidade e presença de ocorrência (combinados). */
export function filtrarItens(itens: readonly ItemVisao[], filtro: FiltroComparacao): ItemVisao[] {
  return itens.filter(
    (i) =>
      (filtro.status === undefined || i.status === filtro.status) &&
      (filtro.pagina === undefined || i.pageUrl === filtro.pagina) &&
      (filtro.regra === undefined || i.checkId === filtro.regra) &&
      (filtro.gravidade === undefined ||
        i.gravidade.base === filtro.gravidade ||
        i.gravidade.atual === filtro.gravidade) &&
      (filtro.presenca === undefined || i.presenca === filtro.presenca),
  );
}

/** Contagem por status dos itens filtrados (a mesma regra da visão executiva). */
export function contarPorStatus(itens: readonly ItemVisao[]): Record<StatusItem, number> {
  const contagem: Record<StatusItem, number> = {
    resolved: 0,
    new: 0,
    persistent: 0,
    'not-comparable': 0,
    'not-verified': 0,
  };
  for (const i of itens) contagem[i.status] += 1;
  return contagem;
}
