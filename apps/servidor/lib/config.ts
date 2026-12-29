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
  /** Novas sessões anônimas com primeira análise admitida por hora (freio global). */
  limiteAnonimosHora: number;
  /**
   * Origem pública configurada (ex.: https://crivo.exemplo.com.br), para
   * validar o Origin dos POST atrás de proxy/túnel que reescreve o Host.
   * Null quando não configurada: vale a comparação com o Host.
   */
  origemPublica: string | null;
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
  /** Aviso de novo contato por e-mail; null quando não configurado. */
  emailNotificacao: {
    apiUrl: string;
    token: string;
    remetente: string;
    destino: string;
  } | null;
}

const int = (v: string | undefined, d: number, min: number, max: number) => {
  const n = v === undefined ? d : Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`Configuração inválida: ${v}`);
  return n;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function emailNotificacao(env: NodeJS.ProcessEnv): Config['emailNotificacao'] {
  const nomes = [
    'VALIDADOR_EMAIL_TOKEN',
    'VALIDADOR_EMAIL_REMETENTE',
    'VALIDADOR_EMAIL_DESTINO',
    'VALIDADOR_EMAIL_API_URL',
  ] as const;
  const presentes = nomes.filter((n) => env[n] !== undefined);
  if (presentes.length === 0) return null;
  const valor = (nome: (typeof nomes)[number]) => {
    const v = env[nome]?.trim();
    if (!v) throw new Error(`Configuração de e-mail incompleta: ${nome} ausente ou vazio.`);
    return v;
  };
  const token = valor('VALIDADOR_EMAIL_TOKEN');
  const remetente = valor('VALIDADOR_EMAIL_REMETENTE');
  const destino = valor('VALIDADOR_EMAIL_DESTINO');
  if (!EMAIL_RE.test(remetente) || !EMAIL_RE.test(destino))
    throw new Error('Configuração de e-mail inválida: remetente ou destino não é e-mail.');
  const apiUrl = env.VALIDADOR_EMAIL_API_URL?.trim() ?? 'https://api.resend.com/emails';
  let url: URL;
  try {
    url = new URL(apiUrl);
  } catch {
    throw new Error('Configuração de e-mail inválida: VALIDADOR_EMAIL_API_URL não é URL.');
  }
  if (url.protocol !== 'https:' || url.username || url.password)
    throw new Error(
      'Configuração de e-mail inválida: VALIDADOR_EMAIL_API_URL precisa ser HTTPS sem credenciais.',
    );
  return { apiUrl, token, remetente, destino };
}

function origemPublica(env: NodeJS.ProcessEnv): string | null {
  const valor = env.VALIDADOR_ORIGEM_PUBLICA?.trim();
  if (!valor) return null;
  let url: URL;
  try {
    url = new URL(valor);
  } catch {
    throw new Error('Configuração inválida: VALIDADOR_ORIGEM_PUBLICA não é URL.');
  }
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error(
      'Configuração inválida: VALIDADOR_ORIGEM_PUBLICA deve ser só a origem, ex.: https://crivo.exemplo.com.br.',
    );
  return url.origin;
}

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
    origemPublica: origemPublica(env),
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
    emailNotificacao: emailNotificacao(env),
  };
}
