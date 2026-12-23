import type { AuditRun, SampledPage } from './findings.js';
import type { UnitResult } from './result.js';

type PageLoad = SampledPage['loads'][number];

/**
 * Integridade do resultado (M9.1). Derivada, sem campo novo no findings.json: a mesma função
 * roda na CLI, no worker do servidor, no relatório e em quem lê o JSON depois, e dá o mesmo
 * veredito para a mesma execução.
 *
 * Regra central: sucesso exige verificações avaliativas concluídas. Uma página que não foi
 * auditada (inacessível, falha técnica, sem conteúdo auditável, não pronta, sem verificações)
 * não contribui para resultado positivo, e uma execução sem nenhuma verificação concluída não
 * é "auditada".
 */

export const SITUACAO_EXECUCAO = ['auditada', 'parcial', 'nao-auditada'] as const;
export type SituacaoExecucao = (typeof SITUACAO_EXECUCAO)[number];

export const SITUACAO_PAGINA = [
  'auditada',
  'parcial',
  'nao-auditada',
  'inacessivel',
  'falha-tecnica',
] as const;
export type SituacaoPagina = (typeof SITUACAO_PAGINA)[number];

/** Resultado só existe para página auditada: indica o pior achado nas verificações executadas. */
export type ResultadoPagina =
  'com-reprovacoes' | 'revisao-humana' | 'sem-problemas-nas-verificacoes';

/** Rótulos em português, usados pela CLI, pelo relatório e pelo servidor. */
export const ROTULO_SITUACAO_EXECUCAO: Record<SituacaoExecucao, string> = {
  auditada: 'auditada',
  parcial: 'parcial',
  'nao-auditada': 'não auditada',
};

export const ROTULO_SITUACAO_PAGINA: Record<SituacaoPagina, string> = {
  auditada: 'auditada',
  parcial: 'parcial',
  'nao-auditada': 'não auditada',
  inacessivel: 'inacessível',
  'falha-tecnica': 'falha técnica',
};

export const ROTULO_RESULTADO_PAGINA: Record<ResultadoPagina, string> = {
  'com-reprovacoes': 'com reprovações nas verificações executadas',
  'revisao-humana': 'com pontos para revisão humana',
  'sem-problemas-nas-verificacoes': 'sem problemas nas verificações executadas',
};

export interface PaginaIntegridade {
  pageId: string;
  requestedUrl: string;
  situacao: SituacaoPagina;
  /** Só para página auditada; null nas demais (não há resultado positivo sem auditoria). */
  resultado: ResultadoPagina | null;
  motivo: string | null;
  verificacoesPlanejadas: number;
  verificacoesConcluidas: number;
}

export interface Integridade {
  situacao: SituacaoExecucao;
  motivo: string | null;
  verificacoesPlanejadas: number;
  /** Unidades com resultado (status diferente de not-verified). */
  verificacoesConcluidas: number;
  /** Concluídas, avaliativas e aplicáveis: passed, failed ou needs-review. */
  avaliativasConcluidas: number;
  paginas: PaginaIntegridade[];
}

type RunLike = Pick<AuditRun, 'sampledPages' | 'executionPlan' | 'results'>;

/** O motor deu um veredito à unidade (não ficou not-verified). */
function concluida(r: UnitResult | undefined): boolean {
  return r !== undefined && r.status !== 'not-verified';
}

/** Verificação avaliativa de fato: aprovou, reprovou ou pediu revisão (não aplicável não conta). */
function avaliativa(r: UnitResult | undefined): boolean {
  return (
    r !== undefined &&
    r.kind === 'assertion' &&
    (r.status === 'passed' || r.status === 'failed' || r.status === 'needs-review')
  );
}

const ACESSO =
  /erro de navegação|respondeu com HTTP [45]\d\d|redirecionada para outra origem|não é HTML/;
const TECNICA = /navegador indisponível|não pôde ser iniciado|Falha no contexto do navegador/i;

function causaDaPagina(
  loads: readonly PageLoad[],
  motivos: readonly string[],
): { situacao: SituacaoPagina; motivo: string | null } {
  const textos = [...loads.map((l) => l.error ?? ''), ...motivos];
  const tecnica = textos.find((t) => TECNICA.test(t));
  if (tecnica) return { situacao: 'falha-tecnica', motivo: tecnica };
  const acesso = textos.find((t) => ACESSO.test(t));
  if (acesso) return { situacao: 'inacessivel', motivo: acesso };
  return { situacao: 'nao-auditada', motivo: motivos[0] ?? null };
}

function avaliarPagina(
  page: SampledPage,
  unitsDaPagina: readonly { unitId: string; notExecutedReason?: string | undefined }[],
  resultPorUnidade: ReadonlyMap<string, UnitResult>,
): PaginaIntegridade {
  const planejadas = unitsDaPagina.length;
  const concluidas = unitsDaPagina.filter((u) => concluida(resultPorUnidade.get(u.unitId))).length;
  const avaliativas = unitsDaPagina
    .map((u) => resultPorUnidade.get(u.unitId))
    .filter((r): r is UnitResult => avaliativa(r));
  const base = {
    pageId: page.pageId,
    requestedUrl: page.requestedUrl,
    verificacoesPlanejadas: planejadas,
    verificacoesConcluidas: concluidas,
  };

  if (planejadas === 0) {
    return {
      ...base,
      situacao: 'nao-auditada',
      resultado: null,
      motivo: 'nenhuma verificação foi planejada para esta página',
    };
  }
  if (avaliativas.length === 0) {
    // Sem nenhuma verificação avaliativa: a causa vem do carregamento ou das unidades.
    const motivos = unitsDaPagina
      .filter((u) => !concluida(resultPorUnidade.get(u.unitId)))
      .map((u) => resultPorUnidade.get(u.unitId)?.reason ?? u.notExecutedReason ?? '')
      .filter((m) => m.length > 0);
    const causa = causaDaPagina(page.loads, motivos);
    const motivo =
      causa.situacao === 'nao-auditada' && concluidas > 0
        ? 'nenhum conteúdo aplicável às verificações desta página'
        : causa.motivo;
    return { ...base, situacao: causa.situacao, resultado: null, motivo };
  }
  if (concluidas < planejadas) {
    const pendente = unitsDaPagina.find((u) => !concluida(resultPorUnidade.get(u.unitId)));
    const motivo =
      resultPorUnidade.get(pendente?.unitId ?? '')?.reason ?? pendente?.notExecutedReason ?? null;
    return {
      ...base,
      situacao: 'parcial',
      resultado: null,
      motivo: `${planejadas - concluidas} de ${planejadas} verificações não foram concluídas${motivo ? `: ${motivo}` : ''}`,
    };
  }
  const resultado: ResultadoPagina = avaliativas.some((r) => r.status === 'failed')
    ? 'com-reprovacoes'
    : avaliativas.some((r) => r.status === 'needs-review')
      ? 'revisao-humana'
      : 'sem-problemas-nas-verificacoes';
  return { ...base, situacao: 'auditada', resultado, motivo: null };
}

/** Classifica a execução e cada página a partir do que foi de fato verificado. */
export function avaliarIntegridade(run: RunLike): Integridade {
  const resultPorUnidade = new Map(run.results.map((r) => [r.unitId, r]));
  const paginas = run.sampledPages.map((page) =>
    avaliarPagina(
      page,
      run.executionPlan.units.filter((u) => u.pageId === page.pageId),
      resultPorUnidade,
    ),
  );
  const planejadas = run.executionPlan.units.length;
  const concluidas = run.executionPlan.units.filter((u) =>
    concluida(resultPorUnidade.get(u.unitId)),
  ).length;
  const avaliativasConcluidas = run.executionPlan.units.filter((u) =>
    avaliativa(resultPorUnidade.get(u.unitId)),
  ).length;

  if (planejadas === 0 || avaliativasConcluidas === 0) {
    const primeira = paginas.find((p) => p.situacao !== 'auditada');
    return {
      situacao: 'nao-auditada',
      motivo:
        planejadas === 0
          ? 'nenhuma verificação foi planejada (nenhuma regra aplicável à execução)'
          : (primeira?.motivo ?? 'nenhuma verificação avaliativa foi concluída'),
      verificacoesPlanejadas: planejadas,
      verificacoesConcluidas: concluidas,
      avaliativasConcluidas,
      paginas,
    };
  }
  if (concluidas < planejadas) {
    return {
      situacao: 'parcial',
      motivo: `${planejadas - concluidas} de ${planejadas} verificações não foram concluídas`,
      verificacoesPlanejadas: planejadas,
      verificacoesConcluidas: concluidas,
      avaliativasConcluidas,
      paginas,
    };
  }
  // Todas as unidades têm veredito, mas uma página pode não ter nenhuma avaliação (só não
  // aplicáveis, ou sem conteúdo auditável): a execução não é "auditada" nesse caso.
  const naoAuditadas = paginas.filter((p) => p.situacao !== 'auditada');
  if (naoAuditadas.length > 0) {
    const primeira = naoAuditadas[0];
    return {
      situacao: 'parcial',
      motivo: `${naoAuditadas.length === 1 ? `1 página da amostra de ${paginas.length} não foi auditada` : `${naoAuditadas.length} de ${paginas.length} páginas da amostra não foram auditadas`}${primeira?.motivo ? `: ${primeira.motivo}` : ''}`,
      verificacoesPlanejadas: planejadas,
      verificacoesConcluidas: concluidas,
      avaliativasConcluidas,
      paginas,
    };
  }
  return {
    situacao: 'auditada',
    motivo: null,
    verificacoesPlanejadas: planejadas,
    verificacoesConcluidas: concluidas,
    avaliativasConcluidas,
    paginas,
  };
}

/**
 * Frase de falha para quem precisa tratar a execução como não realizada (worker, CLI). Uma
 * linha, sem dados do site além do motivo técnico já registrado.
 */
export function mensagemNaoAuditada(integridade: Integridade): string {
  return `Nenhuma verificação foi concluída: ${integridade.motivo ?? 'motivo não registrado'}`;
}
