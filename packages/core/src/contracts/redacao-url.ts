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

// Espaços que o `\s` do JavaScript reconhece, mas o HTML não trata como
// separador: o branco ASCII do HTML é só espaço, tabulação, LF, FF e CR.
// Num valor de atributo sem aspas, qualquer outro espaço (NBSP U+00A0,
// U+202F, U+2003, U+3000, U+FEFF, tabulação vertical U+000B...) é
// caractere do valor, não delimitador: parar nele expõe o sufixo do
// segredo. A lista é explícita porque `\s` incluiria também os
// delimitadores ASCII, que encerram o valor sem aspas de verdade.
const ESPACOS_UNICODE =
  '\\u000b\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff';

const SENSITIVE_PARAM_RE = new RegExp(
  // Separador da query como aparece no HTML (`&amp;`) ou percent-encoded
  // (`%26`, `%3F`), e o `=` também pode vir percent-encoded (`%3D`). O valor
  // pode começar com apóstrofo/aspas (`token=''SEGREDO`) e atravessa
  // apóstrofo/aspas internos, inclusive repetidos
  // (`abc''segredo`), seguidos de mais valor: dentro de atributo com
  // aspas duplas, o apóstrofo faz parte do valor
  // (`href="/?token=abc'SEGREDO&lang=pt"`), e parar nele vazaria o sufixo.
  // Aspas seguidas de delimitador são o fechamento e ficam de fora: sem
  // valor depois das aspas iniciais não há casamento. Tabulação e quebra
  // de linha entre o `=` e as aspas/valor também não escondem: o navegador
  // remove tab/CR/LF da URL, então `token=<tab>SEGREDO=` e
  // `token=<newline>"abc>SEGREDO"` têm o segredo como valor do parâmetro,
  // Espaço logo depois do `=` também entra no casamento, mas só é valor
  // dentro de aspas ou em campo de URL inteira, onde faz parte da URL:
  // em texto livre e em atributo sem aspas ele encerra o valor e o
  // atributo/texto seguinte fica preservado pela guarda em
  // redigirParametrosSensiveis. Espaço unicode (NBSP U+00A0, U+202F,
  // U+2003...) logo depois do `=` também entra: ele é `\s` para a classe
  // do valor, mas não é separador de atributo nem de palavra, então sem
  // ele no casamento o parâmetro inteiro escapava e o segredo depois
  // dele saía exposto na URL avulsa/findings; diferente do espaço ASCII,
  // ele faz parte do valor em qualquer contexto e a guarda não o trata
  // como separador. Espaço unicode interno também é junção do valor,
  // como as aspas internas: sem ele na junção, o href sem aspas parava
  // nele (a extensão por contexto só cobre URL inteira e valor entre
  // aspas) e o sufixo do segredo saía exposto, mesmo com `lang` e
  // `title` depois. A junção só atravessa com valor depois dela: espaço
  // unicode antes de `&`/`#`, de branco ASCII ou do fechamento fica
  // preservado, e o atributo seguinte (`title="Ajuda"`, separado por
  // branco ASCII) não é consumido. E o valor
  // pode começar com `<`/`>`
  // (`href="/?token=>SEGREDO"`): dentro
  // de aspas isso é texto do valor e redigirParametrosSensiveis estende até
  // o fechamento; fora de aspas, `<`/`>` inicial é fronteira de tag/texto e
  // o casamento é preservado lá, sem redação.
  `([?&]|&amp;|%26|%3f)(${SENSITIVE_QUERY_PARAMS.map(encodedParamPattern).join('|')})(=|%3d)[ \\t\\r\\n\\f${ESPACOS_UNICODE}]*['"]*(?:[^&#\\s"'<>]+(?:['"${ESPACOS_UNICODE}]+[^&#\\s"'<>]+)*|[<>]+[^&#\\s"'<>]*)`,
  'gi',
);

/**
 * Credencial no userinfo só na autoridade da URL: logo após `esquema://`
 * ou em URL protocol-relative (`//host`) no início da URL, depois de
 * aspas, espaço, abertura ou atributo (`href=//host`), como ela aparece
 * em HTML e JSON. Um `//` dentro da query (`?next=//abc&token=...`) não
 * abre autoridade. O userinfo vai até o último `@` da autoridade e não
 * cruza `/`, `?` nem `#`, que a encerram. O delimitador do userinfo é o
 * branco ASCII do HTML, não o `\s` unicode: num href sem aspas, espaço
 * unicode dentro da senha é caractere do valor e parar nele expunha o
 * sufixo da credencial; espaço ASCII continua encerrando a URL como
 * escrita em texto livre.
 */
const SCHEME_USERINFO_RE =
  /(\b[a-z][a-z0-9+.-]*:\/\/)[^/ \t\r\n\f"'<>?#]+@(?=[^/ \t\r\n\f"'<>?#])/gi;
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
// confere, pelo parser de contexto de aspas, se o `>` usado como
// fronteira está dentro de um valor entre aspas: `<` dentro de aspas não
// abre tag (`<p title="a<b">(//usuario:senha@host/x)</p>` continua
// credencial exposta depois do fechamento) e `>` dentro de aspas não a
// fecha (`<a href="/?next=a<b>(//abc@def)">` continua query preservada);
// aspas já fechadas antes dele
// (`<div title="x>y">(//usuario:senha@host)</div>`) não escondem nada.
const PROTOCOL_RELATIVE_USERINFO_RE =
  /((?:(?:^|[\s"'>])(?:(?:href|src|action|formaction|poster|cite)\s*=\s*)?|(?:^|[\s"'<>])[[({<]|(?:^|[\s"':;])url\(|\]\())(\/\/)[^/ \t\r\n\f"'<>?#]+@(?=[^/ \t\r\n\f"'<>?#])/gim;

/**
 * Contexto de aspas de cada posição do texto: para quem está dentro de um
 * valor entre aspas, o índice das aspas de fechamento (ou o fim do texto,
 * se elas nunca fecham); fora, null. É um parser de verdade, não busca do
 * último `<`: `<` e `>` dentro de atributo com aspas são texto do valor
 * (`title="a<b"`, `href="/?next=a<b>(//abc@def)"`), e as aspas só abrem
 * valor de atributo depois de `=` dentro de uma tag (`<a href="...">`) ou
 * num fragmento de atributo fora de tag (`href='...'`). Aspas duplas em
 * texto corrido também delimitam valor (`"/conta?token=..."`); apóstrofo
 * em texto corrido não, para "don't" não abrir contexto nenhum.
 * Comentário HTML é pulado: tag dentro dele não abre atributo.
 */
function contextosDoTexto(text: string): { aspas: (number | null)[]; emTag: boolean[] } {
  const contextos: (number | null)[] = Array.from({ length: text.length }, () => null);
  // Posição dentro de uma tag, fora ou dentro de aspas de atributo: é o que
  // distingue atributo seguinte de valor depois de quebra de linha.
  const emTag: boolean[] = Array.from({ length: text.length }, () => false);
  let estado: 'texto' | 'tag' | 'aspas' | 'comentario' = 'texto';
  let retorno: 'texto' | 'tag' = 'texto';
  let aspas = '';
  let abertura = -1;
  const fecharAspas = (fim: number) => {
    for (let i = abertura + 1; i < fim; i += 1) contextos[i] = fim;
  };
  // Só branco ASCII do HTML separa o `=` das aspas que abrem o valor:
  // depois de espaço unicode as aspas são caractere do valor sem aspas
  // (`href=<U+202F>"..."`), não abertura de valor entre aspas.
  const anteriorNaoEspaco = (posicao: number): string => {
    for (let i = posicao - 1; i >= 0; i -= 1) {
      const c = text[i] as string;
      if (!/[ \t\r\n\f]/.test(c)) return c;
    }
    return '';
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i] as string;
    if (estado === 'tag' || (estado === 'aspas' && retorno === 'tag')) emTag[i] = true;
    if (estado === 'aspas') {
      if (c === aspas) {
        fecharAspas(i);
        estado = retorno;
      }
      continue;
    }
    if (estado === 'comentario') {
      if (text.startsWith('-->', i)) {
        estado = 'texto';
        i += 2;
      }
      continue;
    }
    if (estado === 'tag') {
      if (c === '>') estado = 'texto';
      else if ((c === '"' || c === "'") && anteriorNaoEspaco(i) === '=') {
        estado = 'aspas';
        retorno = 'tag';
        aspas = c;
        abertura = i;
      }
      continue;
    }
    if (text.startsWith('<!--', i)) {
      estado = 'comentario';
      i += 3;
    } else if (c === '<' && /[A-Za-z/!?]/.test(text[i + 1] ?? '')) {
      estado = 'tag';
    } else if (c === '"' || (c === "'" && anteriorNaoEspaco(i) === '=')) {
      estado = 'aspas';
      retorno = 'texto';
      aspas = c;
      abertura = i;
    }
  }
  if (estado === 'aspas') fecharAspas(text.length);
  return { aspas: contextos, emTag };
}

/** Como o texto passado a redactUrlSecrets deve ser lido. */
export interface RedactUrlSecretsOptions {
  /**
   * O texto inteiro é o valor de um campo de URL (requestedUrl, finalUrl,
   * requestedUrls dos findings): espaço interno é parte do valor do
   * parâmetro (o navegador o percent-encoda na URL), então
   * `?token=abc def&lang=pt` redige `abc def` inteiro e `?token= SEGREDO`
   * redige o SEGREDO, preservando só o parâmetro seguinte. Em texto livre
   * e em atributo sem aspas o espaço encerra o valor, e o atributo/texto
   * seguinte (`title="Ajuda"`) fica preservado. Sem a opção, uma string
   * que já é só uma URL é lida assim mesmo; `false` força a leitura de
   * texto livre, e `true` cobre campo de URL sem a forma detectável
   * (relativo sem barra inicial, por exemplo).
   */
  urlInteira?: boolean;
}

/**
 * A string inteira é uma URL avulsa (esquema://, protocol-relative, caminho
 * absoluto/relativo ou só a query), não texto livre com uma URL no meio:
 * nela, o espaço depois do valor não separa palavra seguinte nenhuma, é
 * parte do valor como dentro das aspas de um href.
 */
function ehUrlInteira(text: string): boolean {
  return /^\s*(?:[a-z][a-z0-9+.-]*:\/\/|\/\/|\/|\.\.?\/|\?)/i.test(text);
}

/**
 * Parâmetro sensível com o valor estendido pelo contexto de aspas: dentro
 * de atributo com aspas, `<` e `>` são texto do valor, então
 * `href="/?token=abc>SEGREDO"` redige o valor inteiro até as aspas de
 * fechamento (parando em `&` ou `#`, que separam o restante da query;
 * espaço dentro das aspas é texto do valor, não separador). Fora de
 * aspas, `>` fecha a tag e o que segue é conteúdo, não
 * sufixo do token (`href=/?token=abc>texto` preserva o texto).
 */
function redigirParametrosSensiveis(text: string, urlInteira: boolean): string {
  const { aspas: contextos, emTag } = contextosDoTexto(text);
  SENSITIVE_PARAM_RE.lastIndex = 0;
  let saida = '';
  let ultimo = 0;
  let casamento: RegExpExecArray | null;
  while ((casamento = SENSITIVE_PARAM_RE.exec(text)) !== null) {
    const inicio = casamento.index;
    let fim = inicio + casamento[0].length;
    // Em campo de URL inteira o limite é o fim da string, como o
    // fechamento das aspas num href: espaço, `<` e `>` internos são
    // texto do valor e a extensão abaixo atravessa todos até `&`/`#`.
    const limite = urlInteira ? text.length : (contextos[inicio] ?? contextos[fim - 1] ?? null);
    // Valor começando com `<`/`>` só é segredo dentro de aspas, antes do
    // fechamento: fora de aspas é fronteira de tag/texto
    // (`href=/?token=>texto` preserva o texto) e depois do fechamento é
    // conteúdo seguinte a um token vazio (`href="/?token=">texto` idem).
    const prefixo =
      (casamento[1] as string).length +
      (casamento[2] as string).length +
      (casamento[3] as string).length;
    const valor = casamento[0].slice(prefixo);
    // Branco (tabulação/quebra/espaço) logo depois do `=` fora de aspas
    // encerra o valor sem aspas: o que vem depois dele dentro da tag, ou
    // com forma de atributo num fragmento de atributo, é o atributo
    // seguinte, não o segredo, e fica preservado. A forma de atributo
    // sozinha não basta:
    // fora de HTML ela é o próprio valor do token, e URL avulsa
    // (`https://exemplo.test/?token=<quebra>SEGREDO=`) redige. Fragmento
    // de atributo é `nome=valor` colado no parâmetro, com fronteira antes
    // do nome (início ou espaço): `href=/?token=<quebra>title="Ajuda"`
    // preserva o title, mas `?next=href=/?token=` é texto da query, não
    // atributo. Espaço fora de aspas encerra o valor em texto livre e em
    // atributo sem aspas: diferente de tab/quebra, ele não é removido da
    // URL, então o texto seguinte não é sufixo do token. Em campo de URL
    // inteira ele é percent-encodado nela e o que segue continua sendo o
    // valor (`?token= SEGREDO` redige o SEGREDO inteiro). Dentro de aspas
    // tab/quebra/espaço são texto do valor e a redação continua; depois
    // deles, aspas abrem valor e também redigem.
    const separadorInicial = /^[ \t\r\n\f]+/.exec(valor);
    if (separadorInicial && !urlInteira && contextos[inicio] === null) {
      const fimDoSeparador = inicio + prefixo + separadorInicial[0].length;
      const depoisDoSeparador = text.slice(fimDoSeparador);
      const fragmentoDeAtributo = /(?:^|\s)[_A-Za-z][\w:-]*\s*=\s*[^ \t\r\n\f"'<>]*$/.test(
        text.slice(0, inicio),
      );
      const atributoSeguinte = new RegExp(`^[${ESPACOS_UNICODE}]*[_A-Za-z][\\w:-]*\\s*=`);
      if (
        /[ \f]/.test(separadorInicial[0]) ||
        emTag[inicio] ||
        (fragmentoDeAtributo && atributoSeguinte.test(depoisDoSeparador))
      ) {
        // Preserva só até o separador e retoma a busca no atributo seguinte:
        // um parâmetro sensível dentro do valor dele continua redigido.
        saida += text.slice(ultimo, fimDoSeparador);
        ultimo = fimDoSeparador;
        SENSITIVE_PARAM_RE.lastIndex = fimDoSeparador;
        continue;
      }
    }
    const menorMaior = valor.search(/[<>]/);
    if (menorMaior !== -1) {
      const posicao = inicio + prefixo + menorMaior;
      if (limite === null || posicao >= limite) {
        saida += text.slice(ultimo, fim);
        ultimo = fim;
        continue;
      }
    }
    if (limite !== null) {
      // Dentro das aspas, tab e quebra de linha são removidos da URL pelo
      // navegador e o espaço é percent-encodado nela: o sufixo depois de
      // qualquer branco continua sendo o valor, inclusive depois de `>`
      // (`href="/?token=abc def&lang=pt"` redige `abc def` inteiro e
      // preserva o `lang=pt`). A travessia só acontece se houver valor
      // depois do branco; antes de `&`, `#` ou do fechamento, o branco e
      // o restante da query ficam preservados.
      while (fim < limite) {
        const c = text[fim] as string;
        if (c === '&' || c === '#') break;
        if (urlInteira && (c === '"' || c === "'")) {
          // Sem aspas ao redor do campo, aspas seguidas de mais valor são
          // texto do valor (`token=abc"SEGREDO` redige tudo); aspas antes
          // do fim, de `&` ou de `#` são o delimitador que já cercava o
          // valor (`token=\ntitle="Ajuda"` mantém a aspa final) e ficam.
          let depoisDasAspas = fim + 1;
          while (depoisDasAspas < limite && /\s/.test(text[depoisDasAspas] as string)) {
            depoisDasAspas += 1;
          }
          if (
            depoisDasAspas >= limite ||
            text[depoisDasAspas] === '&' ||
            text[depoisDasAspas] === '#'
          ) {
            break;
          }
          fim += 1;
          continue;
        }
        if (/\s/.test(c)) {
          let proximo = fim;
          while (proximo < limite && /\s/.test(text[proximo] as string)) proximo += 1;
          if (proximo >= limite || text[proximo] === '&' || text[proximo] === '#') break;
          fim = proximo;
          continue;
        }
        fim += 1;
      }
    } else if (!emTag[inicio]) {
      // Fora de aspas e fora de tag, tab/quebra depois do valor também são
      // removidos da URL avulsa pelo navegador (`new URL` lê
      // `token=abc<quebra>SEGREDO=` como um valor só): o sufixo depois
      // deles continua sendo o valor e é redigido junto. Dentro da tag o
      // valor sem aspas já terminou no separador e o que segue é o
      // atributo seguinte (`href=/?token=abc<quebra>title="Ajuda"`
      // preserva o title); num fragmento de atributo, idem quando o
      // sufixo tem forma de atributo. A travessia só acontece se houver
      // valor depois do separador: antes de `&`, `#`, espaço ou
      // `<`/`>`, o separador e o restante ficam preservados.
      let fragmentoDeAtributo: boolean | null = null;
      const separadorRe = /[\t\r\n]+/y;
      const atributoRe = new RegExp(`[${ESPACOS_UNICODE}]*[_A-Za-z][\\w:-]*\\s*=`, 'y');
      const segmentoRe = new RegExp(
        `['"${ESPACOS_UNICODE}]*(?:[^&#\\s"'<>]+(?:['"${ESPACOS_UNICODE}]+[^&#\\s"'<>]+)*)`,
        'y',
      );
      while (fim < text.length) {
        separadorRe.lastIndex = fim;
        const separador = separadorRe.exec(text);
        if (!separador) break;
        const depois = fim + separador[0].length;
        fragmentoDeAtributo ??= /(?:^|\s)[_A-Za-z][\w:-]*\s*=\s*[^ \t\r\n\f"'<>]*$/.test(
          text.slice(0, inicio),
        );
        atributoRe.lastIndex = depois;
        if (fragmentoDeAtributo && atributoRe.test(text)) break;
        segmentoRe.lastIndex = depois;
        const segmento = segmentoRe.exec(text);
        if (!segmento) break;
        fim = depois + segmento[0].length;
      }
    }
    saida += `${text.slice(ultimo, inicio)}${casamento[1]}${casamento[2]}${casamento[3]}[redigido]`;
    ultimo = fim;
    if (fim > SENSITIVE_PARAM_RE.lastIndex) SENSITIVE_PARAM_RE.lastIndex = fim;
  }
  return saida + text.slice(ultimo);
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
export function redactUrlSecrets(text: string, options?: RedactUrlSecretsOptions): string {
  // Quem chama com .map(redactUrlSecrets) passaria o índice no lugar das
  // opções: só objeto conta, o resto cai na detecção de URL avulsa.
  const urlInteira =
    (typeof options === 'object' && options !== null ? options.urlInteira : undefined) ??
    ehUrlInteira(text);
  let semParametros = redigirParametrosSensiveis(text, urlInteira).replace(
    SCHEME_USERINFO_RE,
    '$1[redigido]@',
  );
  if (urlInteira) {
    // Em campo de URL inteira a autoridade é o trecho até o primeiro
    // `/`, `?` ou `#`, e espaço dentro dela também é parte da credencial
    // (`https://usuario:senha com espaco@host/`): o padrão geral para no
    // espaço e deixaria a senha exposta. Em texto livre o espaço encerra
    // a URL como escrita e nada muda.
    semParametros = semParametros.replace(
      /^(\s*(?:[a-z][a-z0-9+.-]*:)?\/\/)[^/?#]*@(?=[^/?# \t\r\n\f])/i,
      '$1[redigido]@',
    );
  }
  const { aspas: contextos } = contextosDoTexto(semParametros);
  return semParametros.replace(
    PROTOCOL_RELATIVE_USERINFO_RE,
    (casamento: string, prefixo: string, barras: string, deslocamento: number) => {
      const maior = prefixo.indexOf('>');
      if (maior !== -1 && contextos[deslocamento + maior] !== null) {
        return casamento;
      }
      return `${prefixo}${barras}[redigido]@`;
    },
  );
}
