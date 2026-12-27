// Redação de segredos em URL, compartilhada pela evidência (engine) e pela
// serialização do findings.json (contrato): uma só lista de parâmetros
// sensíveis, para os dois caminhos redigirem exatamente o mesmo.

/** Parâmetros de query que costumam carregar segredo (token, assinatura, chave). */
const SENSITIVE_QUERY_PARAMS = [
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'api_key',
  'api-key',
  'apikey',
  'password',
  'passwd',
  'secret',
  'client_secret',
  'auth',
  'authorization',
  'signature',
  'sig',
  'x-amz-signature',
  'x-goog-signature',
  'session_id',
  'session-id',
  'sessionid',
  'key',
];

/**
 * Nome de parâmetro como padrão que também casa a forma percent-encoded de
 * cada caractere (`%74oken`, `access%5Ftoken`): a evidência copia a URL como
 * ela aparece na página, e a codificação não pode esconder o parâmetro.
 * Letra codificada em caixa alta tem outro código (`%54` é "T", não "t"):
 * as duas formas entram, senão `?%54oken=` escaparia da redação.
 */
function encodedParamPattern(name: string): string {
  return [...name]
    .map((c) => {
      const literal = c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const variants = /[a-z]/.test(c) ? [c, c.toUpperCase()] : [c];
      const encoded = variants.map((v) => `%${v.charCodeAt(0).toString(16).padStart(2, '0')}`);
      return `(?:${[literal, ...encoded].join('|')})`;
    })
    .join('');
}

const SENSITIVE_PARAM_RE = new RegExp(
  // Separador da query como aparece no HTML (`&amp;`) ou percent-encoded
  // (`%26`, `%3F`), e o `=` também pode vir percent-encoded (`%3D`).
  `([?&]|&amp;|%26|%3f)(${SENSITIVE_QUERY_PARAMS.map(encodedParamPattern).join('|')})(=|%3d)[^&#\\s"'<>]+`,
  'gi',
);

/**
 * Redige segredos embutidos em URL em texto que sai da execução
 * (evidência e findings.json serializado): credencial no
 * userinfo (`https://usuario:senha@host`) e valor de parâmetro sensível na
 * query (`?token=[redigido]`, inclusive após `&amp;` e com o nome do
 * parâmetro percent-encoded). A evidência copia a tag da página para
 * findings e relatório, que podem ser compartilhados; o resto do texto fica
 * intacto.
 */
export function redactUrlSecrets(text: string): string {
  return text
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/|\/\/)[^/@\s"'<>]+@/gi, '$1[redigido]@')
    .replace(SENSITIVE_PARAM_RE, '$1$2$3[redigido]');
}
