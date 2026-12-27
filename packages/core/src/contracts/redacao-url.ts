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
  // (`%26`, `%3F`), e o `=` também pode vir percent-encoded (`%3D`). O valor
  // pode começar com apóstrofo/aspas (`token=''SEGREDO`) e atravessa
  // apóstrofo/aspas internos, inclusive repetidos
  // (`abc''segredo`), seguidos de mais valor: dentro de atributo com
  // aspas duplas, o apóstrofo faz parte do valor
  // (`href="/?token=abc'SEGREDO&lang=pt"`), e parar nele vazaria o sufixo.
  // Aspas seguidas de delimitador são o fechamento e ficam de fora: sem
  // valor depois das aspas iniciais não há casamento.
  `([?&]|&amp;|%26|%3f)(${SENSITIVE_QUERY_PARAMS.map(encodedParamPattern).join('|')})(=|%3d)['"]*[^&#\\s"'<>]+(?:['"]+[^&#\\s"'<>]+)*`,
  'gi',
);

/**
 * Credencial no userinfo só na autoridade da URL: logo após `esquema://`
 * ou em URL protocol-relative (`//host`) no início da URL, depois de
 * aspas, espaço, abertura ou atributo (`href=//host`), como ela aparece
 * em HTML e JSON. Um `//` dentro da query (`?next=//abc&token=...`) não
 * abre autoridade. O userinfo vai até o último `@` da autoridade e não
 * cruza `/`, `?` nem `#`, que a encerram.
 */
const SCHEME_USERINFO_RE = /(\b[a-z][a-z0-9+.-]*:\/\/)[^/\s"'<>?#]+@(?=[^/\s"'<>?#])/gi;
// O atributo só conta como abertura de autoridade com fronteira antes do
// nome (início, espaço, aspas): `href=` dentro do valor de um parâmetro
// (`?next=href=//abc@def`) é texto da query, não atributo, e a query fica
// preservada. Atributo de verdade (`<a href=//usuario:senha@host>`) tem
// espaço antes do nome e continua redigido. Abertura (`(`, `[`, `{`, `<`)
// também só abre autoridade com fronteira antes dela, ou em `url(//host)`
// e `](//host)`: o `(` dentro do valor da query
// (`https://exemplo.test/?next=(//abc@def)`) não abre autoridade e o
// userinfo fora dela fica preservado. Já o `>` que fecha uma tag é
// fronteira: em texto HTML (`<p>(//usuario:senha@host/x)</p>`) o que
// segue é conteúdo da página, não valor de query, e o userinfo é
// credencial exposta. Mas `>` dentro de atributo com aspas não fecha tag
// nenhuma: em `<a href="/?next=>(//abc@def)">` ele é texto do valor da
// query, não fronteira, e o `abc` fica preservado. A guarda abaixo
// confere, para o `>` usado como fronteira, se ele está dentro de aspas
// abertas depois do `<` da tag; aspas já fechadas antes dele
// (`<div title="x>y">(//usuario:senha@host)</div>`) não escondem nada.
const PROTOCOL_RELATIVE_USERINFO_RE =
  /((?:(?:^|[\s"'>])(?:(?:href|src|action|formaction|poster|cite)\s*=\s*)?|(?:^|[\s"'<>])[[({<]|(?:^|[\s"':;])url\(|\]\())(\/\/)[^/\s"'<>?#]+@(?=[^/\s"'<>?#])/gim;

/**
 * O `>` na posição dada está dentro de atributo com aspas da tag aberta
 * antes dele? Percorre da abertura da tag até o `>` acompanhando aspas
 * simples/duplas: se alguma continua aberta, o `>` é texto do valor do
 * atributo, não o fechamento da tag. Sem `<` antes, não há tag nem
 * atributo, e o `>` continua fronteira.
 */
function maiorDentroDeAtributoComAspas(text: string, posicao: number): boolean {
  const abertura = text.lastIndexOf('<', posicao);
  if (abertura === -1) return false;
  let aspas: string | null = null;
  for (let i = abertura + 1; i < posicao; i += 1) {
    const c = text[i];
    if (aspas !== null) {
      if (c === aspas) aspas = null;
    } else if (c === '"' || c === "'") {
      aspas = c;
    }
  }
  return aspas !== null;
}

/**
 * Redige segredos embutidos em URL em texto que sai da execução
 * (evidência e findings.json serializado): credencial no
 * userinfo (`https://usuario:senha@host`) e valor de parâmetro sensível na
 * query, inclusive após `&amp;` e com o nome do parâmetro
 * percent-encoded. A evidência copia a tag da página para findings e
 * relatório, que podem ser compartilhados; o resto do texto fica intacto.
 *
 * O parâmetro sensível é redigido primeiro: se o userinfo viesse antes,
 * um `//` na query seguido de parâmetro sensível com `@` no valor
 * (`?next=//abc&token=valor@segredo`) era lido como autoridade, o
 * separador `&token=` era consumido e o trecho do segredo depois do `@`
 * sobrava exposto.
 */
export function redactUrlSecrets(text: string): string {
  return text
    .replace(SENSITIVE_PARAM_RE, '$1$2$3[redigido]')
    .replace(SCHEME_USERINFO_RE, '$1[redigido]@')
    .replace(
      PROTOCOL_RELATIVE_USERINFO_RE,
      (
        casamento: string,
        prefixo: string,
        barras: string,
        deslocamento: number,
        inteiro: string,
      ) => {
        const maior = prefixo.indexOf('>');
        if (maior !== -1 && maiorDentroDeAtributoComAspas(inteiro, deslocamento + maior)) {
          return casamento;
        }
        return `${prefixo}${barras}[redigido]@`;
      },
    );
}
