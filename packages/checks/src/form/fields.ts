import { AccessibilitySnapshot, type CheckContext } from '@validador/core';

export const FIELD_ROLES = [
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'checkbox',
  'radio',
  'spinbutton',
  'slider',
  'switch',
] as const;

export interface FieldInfo {
  selector: string;
  startTag: string;
  role: string;
  name: string;
  /** Origem do nome, determinada no DOM: rótulo, aria-label, aria-labelledby, placeholder, title ou nenhuma. */
  nameSource: 'label' | 'aria-label' | 'aria-labelledby' | 'placeholder' | 'title' | 'none';
  type: string | null;
  autocomplete: string | null;
  required: boolean;
  /** Texto visível do rótulo associado (inclui conteúdo de ::before/::after do rótulo). */
  labelText: string;
  pseudoMarker: string;
  hints: string;
}

/** Origem do nome e dados do campo, lidos dentro da página (somente leitura). */
function fieldDetailsInPage(node: Element) {
  const el = node as HTMLInputElement;
  const text = (n: Element | null) => (n?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const labels = Array.from((el as HTMLInputElement).labels ?? []);
  const labelledby = (el.getAttribute('aria-labelledby') ?? '')
    .split(/\s+/)
    .map((id) => (id ? document.getElementById(id) : null))
    .filter((x): x is HTMLElement => x !== null);
  let source = 'none';
  if (labelledby.some((l) => text(l))) source = 'aria-labelledby';
  else if ((el.getAttribute('aria-label') ?? '').trim()) source = 'aria-label';
  else if (labels.some((l) => text(l))) source = 'label';
  else if ((el.getAttribute('placeholder') ?? '').trim()) source = 'placeholder';
  else if ((el.getAttribute('title') ?? '').trim()) source = 'title';
  const pseudo = labels
    .flatMap((l) => ['::before', '::after'].map((p) => getComputedStyle(l, p).content))
    .filter((c) => c && c !== 'none' && c !== 'normal')
    .join(' ');
  return {
    nameSource: source,
    type: el.getAttribute('type'),
    autocomplete: el.getAttribute('autocomplete'),
    required:
      el.hasAttribute('required') ||
      (el.getAttribute('aria-required') ?? '').trim().toLowerCase() === 'true',
    labelText: labels.map(text).join(' ').slice(0, 200),
    pseudoMarker: pseudo.slice(0, 40),
    hints: [
      el.getAttribute('name'),
      el.id,
      el.getAttribute('aria-label'),
      el.getAttribute('placeholder'),
      labels.map(text).join(' '),
    ]
      .filter(Boolean)
      .join(' ')
      // Pistas compostas (nome_completo, nomeCompleto) viram palavras
      // separadas para as regex de finalidade com fronteira de palavra casarem.
      .replace(/([a-zà-ÿ0-9])([A-ZÀ-Þ])/g, '$1 $2')
      .replace(/_+/g, ' ')
      .toLowerCase()
      // eMail/e_mail viraram "e mail" na separação acima; rejunta para a
      // regex de e-mail (e-?mail como palavra) continuar casando.
      .replace(/\be mail\b/g, 'email')
      .slice(0, 300),
  };
}

/** Campos expostos na árvore de acessibilidade, com origem do nome e atributos. */
export async function exposedFields(ctx: CheckContext): Promise<FieldInfo[]> {
  const ax = await AccessibilitySnapshot.capture(ctx.page);
  try {
    const nodes = ax.exposed(...FIELD_ROLES).filter((n) => n.backendId !== null);
    const described = await ax.describe(nodes.map((n) => n.backendId as number));
    const out: FieldInfo[] = [];
    for (const n of nodes) {
      const info = described.get(n.backendId as number);
      if (!info || !info.rendered) continue;
      const details = await ctx.page
        .locator(info.selector)
        .first()
        .evaluate(fieldDetailsInPage)
        .catch(() => null);
      if (!details) continue;
      out.push({
        selector: info.selector,
        startTag: info.startTag,
        role: n.role,
        name: n.name,
        ...(details as Omit<FieldInfo, 'selector' | 'startTag' | 'role' | 'name'>),
      });
      if (out.length >= 100) break;
    }
    return out;
  } finally {
    await ax.dispose();
  }
}

export const FORM_BASE = {
  kind: 'assertion' as const,
  family: 'form' as const,
  normative: 'wcag' as const,
  nbr: [],
  aggregator: false,
  version: '1.0.0',
};

export const UNDERSTANDING = (slug: string, title: string) => ({
  title: `WCAG 2.2 — Compreendendo o critério ${title}`,
  url: `https://www.w3.org/WAI/WCAG22/Understanding/${slug}.html`,
});
