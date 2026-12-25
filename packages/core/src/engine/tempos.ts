import type { TimingEvent } from './run-audit.js';

/** Rótulo do resíduo: custo do total de parede que nenhum evento não aninhado cobre. */
export const RESIDUO_ROTULO = 'não atribuído';

/** Arredonda para 0,001 ms (microssegundo). Só é aplicado na saída da agregação. */
const arred = (ms: number): number => Math.round(ms * 1000) / 1000;

export interface LinhaTempo {
  chave: string;
  /** Eventos somados nesta linha (0 na linha de resíduo). */
  n: number;
  somaMs: number;
  mediaMs: number | null;
  maxMs: number | null;
}

export interface LinhaTempoAninhado extends LinhaTempo {
  fase: TimingEvent['kind'];
  regra: string | null;
}

export interface TemposAgregados {
  totalParedeMs: number;
  /** Soma dos eventos não aninhados (cada custo contado uma vez). */
  somaNaoAninhadosMs: number;
  /**
   * Total de parede menos a soma. Negativo indica eventos sobrepostos (erro de medição).
   * Valores em ms com até 3 casas: cada linha é arredondada, então a soma de uma tabela pode
   * diferir do total em até 0,001 ms por linha.
   */
  residuoNaoAtribuidoMs: number;
  residuoPercentual: number;
  fases: LinhaTempo[];
  paginas: LinhaTempo[];
  viewports: LinhaTempo[];
  estados: LinhaTempo[];
  regras: LinhaTempo[];
  /** Captura e passos de regra: contidos nas verificações; informativos, fora da soma. */
  eventosAninhados: LinhaTempoAninhado[];
}

interface Acumulo {
  n: number;
  somaMs: number;
  maxMs: number;
}

function acumular(mapa: Map<string, Acumulo>, chave: string, ms: number): void {
  const a = mapa.get(chave) ?? { n: 0, somaMs: 0, maxMs: 0 };
  a.n += 1;
  a.somaMs += ms;
  a.maxMs = Math.max(a.maxMs, ms);
  mapa.set(chave, a);
}

function linhas(mapa: Map<string, Acumulo>): LinhaTempo[] {
  return [...mapa.entries()]
    .map(([chave, a]) => ({
      chave,
      n: a.n,
      somaMs: arred(a.somaMs),
      mediaMs: arred(a.somaMs / a.n),
      maxMs: arred(a.maxMs),
    }))
    .sort((x, y) => y.somaMs - x.somaMs || x.chave.localeCompare(y.chave));
}

/** Acrescenta a linha de resíduo, para que a dimensão feche com o total de parede. */
function comResiduo(tabela: LinhaTempo[], residuo: number): LinhaTempo[] {
  return [
    ...tabela,
    { chave: RESIDUO_ROTULO, n: 0, somaMs: arred(residuo), mediaMs: null, maxMs: null },
  ];
}

/**
 * Agrega os eventos de tempo de uma execução. Eventos aninhados (`nested`) não entram nas
 * tabelas de soma; ficam em `eventosAninhados`. Eventos sem página, viewport, estado ou regra
 * caem em um balde explícito ("sem …"). Em cada dimensão, a linha de resíduo faz a soma
 * fechar com o total de parede.
 */
export function agregarTempos(
  eventos: readonly TimingEvent[],
  totalParedeMs: number,
): TemposAgregados {
  const fases = new Map<string, Acumulo>();
  const paginas = new Map<string, Acumulo>();
  const viewports = new Map<string, Acumulo>();
  const estados = new Map<string, Acumulo>();
  const regras = new Map<string, Acumulo>();
  const aninhados = new Map<
    string,
    Acumulo & { fase: TimingEvent['kind']; regra: string | null }
  >();
  let somaNaoAninhados = 0;

  for (const ev of eventos) {
    if (ev.nested) {
      const regra = ev.checkId ?? null;
      const chave = `${ev.kind}|${regra ?? ''}`;
      const a = aninhados.get(chave) ?? { n: 0, somaMs: 0, maxMs: 0, fase: ev.kind, regra };
      a.n += 1;
      a.somaMs += ev.ms;
      a.maxMs = Math.max(a.maxMs, ev.ms);
      aninhados.set(chave, a);
      continue;
    }
    somaNaoAninhados += ev.ms;
    acumular(fases, ev.kind, ev.ms);
    acumular(paginas, ev.pageId ?? 'sem página', ev.ms);
    acumular(viewports, ev.viewportId ?? 'sem viewport', ev.ms);
    acumular(estados, ev.stateId ?? 'sem estado', ev.ms);
    acumular(regras, ev.checkId ?? 'sem regra', ev.ms);
  }

  const residuo = totalParedeMs - somaNaoAninhados;
  const tFases = comResiduo(linhas(fases), residuo);
  const tPaginas = comResiduo(linhas(paginas), residuo);
  const tViewports = comResiduo(linhas(viewports), residuo);
  const tEstados = comResiduo(linhas(estados), residuo);
  const tRegras = comResiduo(linhas(regras), residuo);

  const eventosAninhados: LinhaTempoAninhado[] = [...aninhados.values()]
    .map((a) => ({
      chave: a.regra ? `${a.fase} · ${a.regra}` : a.fase,
      fase: a.fase,
      regra: a.regra,
      n: a.n,
      somaMs: arred(a.somaMs),
      mediaMs: arred(a.somaMs / a.n),
      maxMs: arred(a.maxMs),
    }))
    .sort((x, y) => y.somaMs - x.somaMs || x.chave.localeCompare(y.chave));

  return {
    totalParedeMs: arred(totalParedeMs),
    somaNaoAninhadosMs: arred(somaNaoAninhados),
    residuoNaoAtribuidoMs: arred(residuo),
    residuoPercentual: totalParedeMs > 0 ? Math.round((residuo / totalParedeMs) * 1000) / 10 : 0,
    fases: tFases,
    paginas: tPaginas,
    viewports: tViewports,
    estados: tEstados,
    regras: tRegras,
    eventosAninhados,
  };
}
