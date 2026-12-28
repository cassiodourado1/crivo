/** Configuração do servidor (variáveis de ambiente com padrões seguros). */
export interface Config {
  dataDir: string;
  host: string;
  port: number;
  /** Cookies com Secure (desligar só em desenvolvimento local sem HTTPS). */
  cookieSecure: boolean;
  retencaoDias: number;
  limiteUsuarioDia: number;
  limiteDominioDia: number;
  /** Sessões anônimas criadas por hora (limite global de abuso). */
  limiteAnonimosHora: number;
  /** Sessões temporárias de contato criadas por hora, separadas da cota de análise. */
  limiteSessoesContatoHora: number;
  /** Mensagens de contato por sessão a cada hora. */
  limiteContatoSessaoHora: number;
  /** Mensagens de contato no total a cada hora. */
  limiteContatoGlobalHora: number;
  /** Intervalo mínimo entre mensagens de contato da mesma sessão, em segundos. */
  intervaloContatoSegundos: number;
  maxPaginas: number;
  filaMax: number;
  concorrencia: number;
  timeoutAuditoriaMs: number;
  memoriaWorkerMb: number;
  compartilhamentoDiasPadrao: number;
  compartilhamentoDiasMax: number;
  /** Só para testes locais: aceita endereços não públicos. Nunca em produção. */
  permitirRedePrivada: boolean;
  /** Permite worker como root (desaconselhado; o padrão recusa). */
  permitirRoot: boolean;
}

const int = (v: string | undefined, d: number, min: number, max: number) => {
  const n = v === undefined ? d : Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`Configuração inválida: ${v}`);
  return n;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    dataDir: env.VALIDADOR_DADOS ?? './dados-servidor',
    host: env.VALIDADOR_HOST ?? '127.0.0.1',
    port: int(env.VALIDADOR_PORTA, 8080, 0, 65535),
    cookieSecure: env.VALIDADOR_COOKIE_INSEGURO !== '1',
    retencaoDias: int(env.VALIDADOR_RETENCAO_DIAS, 90, 1, 3650),
    limiteUsuarioDia: int(env.VALIDADOR_LIMITE_USUARIO_DIA, 10, 1, 1000),
    limiteDominioDia: int(env.VALIDADOR_LIMITE_DOMINIO_DIA, 3, 1, 1000),
    limiteAnonimosHora: int(env.VALIDADOR_LIMITE_ANONIMOS_HORA, 30, 1, 100_000),
    limiteSessoesContatoHora: int(env.VALIDADOR_LIMITE_SESSOES_CONTATO_HORA, 300, 1, 100_000),
    limiteContatoSessaoHora: int(env.VALIDADOR_LIMITE_CONTATO_SESSAO_HORA, 3, 1, 1000),
    limiteContatoGlobalHora: int(env.VALIDADOR_LIMITE_CONTATO_GLOBAL_HORA, 30, 1, 100_000),
    intervaloContatoSegundos: int(env.VALIDADOR_INTERVALO_CONTATO_SEGUNDOS, 30, 0, 3600),
    maxPaginas: int(env.VALIDADOR_MAX_PAGINAS, 3, 1, 8),
    filaMax: int(env.VALIDADOR_FILA_MAX, 50, 1, 10_000),
    concorrencia: 1,
    timeoutAuditoriaMs: int(env.VALIDADOR_TIMEOUT_MIN, 25, 1, 120) * 60_000,
    memoriaWorkerMb: int(env.VALIDADOR_MEMORIA_MB, 1536, 256, 16_384),
    compartilhamentoDiasPadrao: int(env.VALIDADOR_COMPARTILHAMENTO_DIAS, 30, 1, 365),
    compartilhamentoDiasMax: 365,
    permitirRedePrivada: env.VALIDADOR_PERMITIR_REDE_PRIVADA === '1',
    permitirRoot: env.VALIDADOR_PERMITIR_ROOT === '1',
  };
}
