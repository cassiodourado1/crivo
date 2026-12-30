import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Progresso observável da análise, gravado pelo worker em progresso.json.
 *
 * Contagens reais de eventos do core (carregamentos e verificações concluídos)
 * e a fase atual do trabalho. Não há estimativa de término; isso não vira
 * promessa de prazo. Grava de forma atômica (arquivo temporário e rename), no
 * máximo uma vez por segundo nos eventos.
 *
 * Heartbeat (caso 03): a cada intervalo, regrava `atualizado` sem avançar
 * contador nenhum. Assim a tela distingue "trabalho longo em andamento"
 * (finalização, módulo opcional, operação demorada) de "sem atividade
 * registrada", em vez de congelar na última verificação concluída.
 */
export type FaseProgresso =
  'acessibilidade' | 'finalizacao' | 'desempenho' | 'diagnostico' | 'relatorio';

export interface RegistradorProgresso {
  evento(ev: { kind: string; label: string }): void;
  /** Publica a fase atual (ex.: finalização) e grava já, sem mexer nos contadores. */
  fase(fase: FaseProgresso, estado: string): Promise<void>;
  final(): Promise<void>;
  /** Para o heartbeat (fim do worker). */
  parar(): void;
}

export function criarRegistradorProgresso(
  dir: string,
  opcoes: { heartbeatMs?: number } = {},
): RegistradorProgresso {
  const dados = {
    navegacoes: 0,
    verificacoes: 0,
    estado: 'iniciando',
    fase: 'acessibilidade' as FaseProgresso,
  };
  let ultimo = 0;
  let filaGravacao: Promise<void> = Promise.resolve();
  const gravar = (forcar: boolean): Promise<void> => {
    const agora = Date.now();
    if (!forcar && agora - ultimo < 1000) return filaGravacao;
    ultimo = agora;
    const conteudo = JSON.stringify({ ...dados, atualizado: new Date().toISOString() });
    // Gravações serializadas: heartbeat e evento nunca disputam o mesmo tmp.
    filaGravacao = filaGravacao
      .then(async () => {
        const tmp = join(dir, 'progresso.json.tmp');
        await writeFile(tmp, conteudo);
        await rename(tmp, join(dir, 'progresso.json'));
      })
      .catch(() => undefined);
    return filaGravacao;
  };
  const heartbeat = setInterval(() => void gravar(true), opcoes.heartbeatMs ?? 5_000);
  heartbeat.unref?.();
  return {
    evento(ev) {
      if (ev.kind === 'navigation') {
        dados.navegacoes += 1;
        dados.estado = ev.label;
      } else if (ev.kind === 'check') {
        dados.verificacoes += 1;
      } else {
        return;
      }
      void gravar(false);
    },
    fase(fase, estado) {
      dados.fase = fase;
      dados.estado = estado;
      return gravar(true);
    },
    final: () => gravar(true),
    parar: () => clearInterval(heartbeat),
  };
}
