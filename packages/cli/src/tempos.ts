import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { agregarTempos, type AuditRun, type TimingEvent } from '@validador/core';

/** Arquivo gravado por `validador auditar --medir-tempos`, na pasta de saída. */
export const TEMPOS_ARQUIVO = 'tempos.json';
/** Versão deste formato de medição (independente do contrato do findings.json). */
export const TEMPOS_SCHEMA_VERSION = '0.2.0';

/** Monta o conteúdo de tempos.json a partir dos eventos de uma execução. Função pura. */
export function montarTempos(
  run: AuditRun,
  eventos: readonly TimingEvent[],
  totalParedeMs: number,
  geradoEm: Date,
) {
  const agregado = agregarTempos(eventos, totalParedeMs);
  return {
    schemaVersion: TEMPOS_SCHEMA_VERSION,
    geradoEm: geradoEm.toISOString(),
    runId: run.runId,
    ferramenta: run.environment.tool,
    navegador: run.environment.browser,
    execucao: {
      paginas: run.sampledPages.map((p) => ({ pageId: p.pageId, url: p.requestedUrl })),
      viewports: run.executionPlan.viewports.map((v) => v.viewportId),
      unidades: run.results.length,
      regras: run.checks.length,
    },
    totalParedeMs: agregado.totalParedeMs,
    somaNaoAninhadosMs: agregado.somaNaoAninhadosMs,
    residuoNaoAtribuidoMs: agregado.residuoNaoAtribuidoMs,
    residuoPercentual: agregado.residuoPercentual,
    consistente: agregado.residuoNaoAtribuidoMs >= 0,
    fases: agregado.fases,
    paginas: agregado.paginas,
    viewports: agregado.viewports,
    estados: agregado.estados,
    regras: agregado.regras,
    eventosAninhados: agregado.eventosAninhados,
    metodo: [
      'totalParedeMs: da CLI, do início da auditoria até o fim da gravação de findings.json, medido com performance.now() (relógio monotônico). Não inclui a gravação deste arquivo nem o início do processo Node.',
      'Durações em ms com fração de até 0,001 (arredondadas só na saída). Cada linha é arredondada, então a soma de uma tabela pode diferir do total em até 0,001 ms por linha.',
      'As tabelas fases, paginas, viewports, estados e regras repartem os mesmos eventos não aninhados; cada uma termina com a linha "não atribuído", e a soma de cada tabela é totalParedeMs.',
      'Fases (0.2.0): "navigation" é a abertura da página até o DOMContentLoaded; "load" é só a espera adicional pelo evento load, medida à parte e ausente quando a regra dispensa essa espera (loadWait). Na 0.1.0, "navigation" incluía essa espera: comparar fases entre versões exige somar navigation + load.',
      'Eventos aninhados (captura e passos dentro de uma verificação) já estão contidos no evento "check" da regra; ficam em eventosAninhados e não entram na soma.',
      'residuoNaoAtribuidoMs = totalParedeMs − somaNaoAninhadosMs: custo sem evento próprio (ex.: fechamento de páginas em caminhos de erro, trabalho da CLI depois da gravação). Se for negativo, há eventos sobrepostos e consistente é false.',
    ],
  };
}

/** Grava tempos.json na pasta de saída e devolve o caminho do arquivo. */
export async function gravarTempos(
  dir: string,
  run: AuditRun,
  eventos: readonly TimingEvent[],
  totalParedeMs: number,
): Promise<string> {
  const file = join(dir, TEMPOS_ARQUIVO);
  const doc = montarTempos(run, eventos, totalParedeMs, new Date());
  await writeFile(file, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  return file;
}
