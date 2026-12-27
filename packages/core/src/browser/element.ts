/**
 * Descrição de um elemento, calculada dentro da página. A função é serializada
 * e executada no navegador; tudo o que ela devolve é dado não confiável, usado
 * apenas como texto.
 */
export interface ElementInfo {
  /** Seletor CSS estável dentro da execução (id único ou caminho nth-of-type). */
  selector: string;
  tag: string;
  /** Tag de abertura com atributos (texto bruto; truncado depois). */
  startTag: string;
  /** Tem caixa de layout e não está com visibility hidden. */
  rendered: boolean;
  /** Ele ou um ancestral tem aria-hidden="true". */
  ariaHidden: boolean;
  /** Pode receber foco (tabindex >= 0 ou elemento focável nativo). */
  focusable: boolean;
  /** Está dentro de um link (a[href]). */
  insideLink: boolean;
  /** Texto do bloco ao redor (para contexto), bruto. */
  contextText: string;
  /** Atributos relevantes para as regras (texto bruto; null = ausente). */
  attrs: Record<
    | 'alt'
    | 'role'
    | 'aria-label'
    | 'aria-labelledby'
    | 'title'
    | 'src'
    | 'href'
    | 'target'
    | 'type',
    string | null
  >;
}

/**
 * Função autossuficiente (sem dependências externas) para `page.evaluate`,
 * `locator.evaluate` ou `Runtime.callFunctionOn`. Recebe o elemento como `this`
 * ou como primeiro argumento.
 */
export function describeElementInPage(this: Element | undefined, arg?: Element): ElementInfo {
  const el = (arg ?? this) as Element;
  const cssEscape = (v: string) =>
    typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(v) : v.replace(/[^a-zA-Z0-9_-]/g, '\\$&');
  const pathOf = (node: Element): string => {
    const parts: string[] = [];
    let cur: Element | null = node;
    while (cur && cur.nodeType === 1) {
      const tag = cur.localName;
      if (cur.id && document.querySelectorAll(`#${cssEscape(cur.id)}`).length === 1) {
        parts.unshift(`#${cssEscape(cur.id)}`);
        break;
      }
      if (tag === 'html') {
        parts.unshift('html');
        break;
      }
      const parent: Element | null = cur.parentElement;
      if (!parent) {
        parts.unshift(tag);
        break;
      }
      const same = Array.from(parent.children).filter((c) => c.localName === tag);
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(cur) + 1})` : tag);
      cur = parent;
    }
    return parts.join(' > ');
  };
  const attrs = Array.from(el.attributes, (a) => ` ${a.name}="${a.value}"`).join('');
  const style = getComputedStyle(el);
  const rendered = el.getClientRects().length > 0 && style.visibility !== 'hidden';
  const ariaHidden = el.closest('[aria-hidden="true" i]') !== null;
  const tabindex = el.getAttribute('tabindex');
  const nativeFocusable =
    el.matches(
      'a[href], button, input, select, textarea, summary, [contenteditable=""], [contenteditable="true" i], [contenteditable="plaintext-only" i]',
    ) && !(el as HTMLButtonElement).disabled;
  const focusable = tabindex !== null ? Number(tabindex) >= 0 : nativeFocusable;
    el.matches('a[href], button, input, select, textarea, summary, [contenteditable="true"]') &&
    !(el as HTMLButtonElement).disabled;
  // Inteiro HTML: espaços, sinal e dígitos; lixo depois dos dígitos é ignorado
  // pelo navegador ("1abc" vale 1) e valor sem dígito ("", "abc") é inválido,
  // valendo a focabilidade nativa. Number() errava os dois casos.
  const parsedTabindex = tabindex === null ? null : /^\s*([+-]?\d+)/.exec(tabindex);
  const focusable = parsedTabindex !== null ? Number(parsedTabindex[1]) >= 0 : nativeFocusable;
  const block = el.closest('p, li, td, th, dd, figcaption, h1, h2, h3, h4, h5, h6, div') ?? el;
  return {
    selector: pathOf(el),
    tag: el.localName,
    startTag: `<${el.localName}${attrs}>`,
    rendered,
    ariaHidden,
    focusable,
    insideLink: (el.parentElement?.closest('a[href]') ?? null) !== null,
    contextText: (block.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 400),
    attrs: {
      alt: el.getAttribute('alt'),
      role: el.getAttribute('role'),
      'aria-label': el.getAttribute('aria-label'),
      'aria-labelledby': el.getAttribute('aria-labelledby'),
      title: el.getAttribute('title'),
      src: el.getAttribute('src'),
      href: el.getAttribute('href'),
      target: el.getAttribute('target'),
      type: el.getAttribute('type'),
    },
  };
}
