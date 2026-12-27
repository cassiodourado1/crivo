import type {
  AssertionCheck,
  AssertionOutcome,
  EvidenceInput,
  OccurrenceInput,
} from '@validador/core';
import { describeElementInPage } from '@validador/core';
import { DYNAMIC_NOTE, dynamicMeta, understanding } from './shared.js';

export const TYPED_TEXT = 'a';
export const MAX_FIELDS = 3;
const SETTLE_MS = 1_000;

// Valores de role são tokens ARIA sem distinção de caixa (role="SEARCHBOX" é
// searchbox na árvore de acessibilidade); sem o modificador `i`, campo de busca
// ou combobox em caixa alta escapa e a regra conclui que não há campo observável.
export const SEARCH_FIELDS =
  'input[type="search"], input[role="searchbox" i], input[role="combobox" i], textarea[role="searchbox" i], textarea[role="combobox" i], input:not([type])[role="combobox" i]';

// Valores de role e aria-live são tokens ARIA sem distinção de caixa (role="ALERT"
// é alert na árvore de acessibilidade); o seletor precisa do modificador `i`, senão
// região viva em caixa alta escapa e aria-live="OFF" conta como viva.
const LIVE =
  '[role="status" i], [role="alert" i], [role="log" i], [role="progressbar" i], [role="marquee" i], [role="timer" i], output, [aria-live]:not([aria-live="off" i])';

interface Change {
  selector: string;
  startTag: string;
  text: string;
  live: string | null;
}

/** Instala um MutationObserver (contexto descartável) que registra textos alterados. */
function installObserver(liveSelector: string): void {
  const w = window as unknown as { __vaChanges?: Element[]; __vaSubmits?: number };
  w.__vaChanges = [];
  w.__vaSubmits = 0;
  document.addEventListener(
    'submit',
    (e) => {
      w.__vaSubmits = (w.__vaSubmits ?? 0) + 1;
      e.preventDefault();
    },
    true,
  );
  const obs = new MutationObserver((records) => {
    for (const r of records) {
      const el = r.target.nodeType === 1 ? (r.target as Element) : r.target.parentElement;
      if (!el || ['script', 'style', 'noscript'].includes(el.localName)) continue;
      if (r.type === 'attributes' && !el.matches(liveSelector)) continue;
      (w.__vaChanges ??= []).push(el);
    }
  });
  obs.observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['hidden', 'aria-hidden'],
  });
}

/** Coleta as mudanças registradas (fora do campo digitado) e zera a lista. */
function collectChanges(args: { field: string; live: string }): {
  changes: Change[];
  submits: number;
  focusMoved: boolean;
} {
  const w = window as unknown as { __vaChanges?: Element[]; __vaSubmits?: number };
  const field = document.querySelector(args.field);
  const esc = (v: string) => CSS.escape(v);
  const pathOf = (node: Element): string => {
    const parts: string[] = [];
    let cur: Element | null = node;
    while (cur && cur.nodeType === 1) {
      if (cur.id && document.querySelectorAll(`#${esc(cur.id)}`).length === 1) {
        parts.unshift(`#${esc(cur.id)}`);
        break;
      }
      const parent: Element | null = cur.parentElement;
      if (!parent) {
        parts.unshift(cur.localName);
        break;
      }
      const tag = cur.localName;
      const same = Array.from(parent.children).filter((c) => c.localName === tag);
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(cur) + 1})` : tag);
      cur = parent;
    }
    return parts.join(' > ');
  };
  const seen = new Set<Element>();
  const changes: Change[] = [];
  for (const raw of w.__vaChanges ?? []) {
    if (!raw.isConnected || (field && (raw === field || field.contains(raw)))) continue;
    const live = raw.closest(args.live);
    // Agrupa pela região viva ou pelo elemento alterado.
    const el = live ?? raw;
    if (seen.has(el) || changes.length >= 20) continue;
    seen.add(el);
    changes.push({
      selector: pathOf(el),
      startTag: `<${el.localName}${Array.from(el.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`,
      text: ((el as HTMLElement).innerText ?? el.textContent ?? '').trim().slice(0, 200),
      live: live
        ? (live.getAttribute('role') ?? `aria-live=${live.getAttribute('aria-live') ?? ''}`)
        : null,
    });
  }
  const submits = w.__vaSubmits ?? 0;
  w.__vaChanges = [];
  w.__vaSubmits = 0;
  return {
    changes,
    submits,
    focusMoved: field !== null && document.activeElement !== field,
  };
}

export const statusMessagesCheck: AssertionCheck = {
  interaction: true,
  isolation: 'context',
  meta: dynamicMeta({
    id: 'dynamic-status-messages',
    title: 'Mensagens de status após digitação (revisão)',
    description:
      'Inventaria regiões vivas e, em contexto descartável, digita um caractere em até três campos de busca, sem Enter nem envio, registrando mudanças de texto dentro e fora de regiões vivas para revisão humana.',
    method: [
      `No estado loaded, em contexto descartável com a trava de navegação armada (navegações e janelas novas abortadas; requisições diferentes de GET/HEAD bloqueadas; eventos submit cancelados):`,
      '',
      `- Inventaria regiões vivas: ${LIVE}.`,
      `- Até ${MAX_FIELDS} campos visíveis e editáveis (${SEARCH_FIELDS}): foca, digita "${TYPED_TEXT}" (sem Enter, sem envio), espera ${SETTLE_MS / 1000} s e registra elementos cujo texto ou visibilidade mudou, fora do próprio campo, indicando se estão dentro de região viva.`,
      '- **needs-review:** alguma mudança observada, dentro ou fora de região viva (a mudança pode ser o próprio resultado, que não é mensagem de status). **not-verified:** nenhum campo candidato; a digitação tentou enviar formulário, navegar ou fazer requisição bloqueada (efeito impedido pelas proteções); ou nenhuma mudança observada.',
      DYNAMIC_NOTE,
    ].join('\n'),
    wcag: [{ criterion: '4.1.3', level: 'AA' }],
    severity: 'serious',
    references: [
      understanding('status-messages', '4.1.3 Mensagens de status'),
      {
        title: 'Técnica ARIA22: usar role=status para mensagens de status (W3C)',
        url: 'https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA22',
      },
    ],
    applicability:
      'Páginas com campos de busca ou filtro que atualizam conteúdo sem mudar o contexto, no estado loaded.',
    exceptions: [
      'Mudança que move o foco ou abre novo contexto não é mensagem de status.',
      'O conteúdo principal atualizado (ex.: a lista de resultados) não é, em si, mensagem de status; a contagem ou o aviso de resultados é.',
    ],
    manualReview: [
      'Se alguma mudança é mensagem de status (resultado, progresso, erro, sucesso) e se é anunciada por tecnologia assistiva sem receber foco.',
      'Atualizações que dependem de requisições POST, de Enter ou de envio não são observadas: as proteções as bloqueiam e o resultado fica not-verified.',
      'Somente busca/filtro por digitação; mensagens após outras ações (adicionar ao carrinho, salvar) não são exercitadas.',
    ],
  }),

  async run(ctx): Promise<AssertionOutcome> {
    const page = ctx.page;
    const liveRegions = await page.evaluate((sel) => document.querySelectorAll(sel).length, LIVE);
    const inventory: EvidenceInput = {
      measurement: { name: 'regiões vivas no carregamento', value: liveRegions },
      reproductionStep: `Contar elementos que casam com: ${LIVE}.`,
    };
    const all = page.locator(SEARCH_FIELDS);
    const total = await all.count();
    const fields: string[] = [];
    for (let i = 0; i < total && fields.length < MAX_FIELDS; i += 1) {
      const f = all.nth(i);
      const ok = await f
        .evaluate((e) => {
          const el = e as HTMLInputElement;
          return (
            el.getClientRects().length > 0 &&
            getComputedStyle(el).visibility !== 'hidden' &&
            !el.disabled &&
            !el.readOnly
          );
        })
        .catch(() => false);
      if (ok) fields.push((await f.evaluate(describeElementInPage)).selector);
    }
    if (fields.length === 0) {
      return {
        status: 'not-verified',
        reason: `Nenhum campo de busca visível e editável (${SEARCH_FIELDS}). ${liveRegions} região(ões) viva(s) inventariada(s); sem ação, mensagens de status não são observáveis.`,
        evidence: [inventory],
      };
    }

    let blockedRequests = 0;
    const onRequest = (req: { method(): string; isNavigationRequest(): boolean }) => {
      if (req.method() !== 'GET' && req.method() !== 'HEAD') blockedRequests += 1;
      else if (req.isNavigationRequest()) blockedRequests += 1;
    };
    page.on('request', onRequest);
    const occurrences: OccurrenceInput[] = [];
    const evidence: EvidenceInput[] = [inventory];
    const blocked: string[] = [];
    const startUrl = page.url();
    await page.evaluate(installObserver, LIVE);
    try {
      for (const [i, selector] of fields.entries()) {
        const n = i + 1;
        const field = page.locator(selector).first();
        const before = await ctx.capture({ name: `antes-${n}` });
        blockedRequests = 0;
        await field.focus({ timeout: 2000 });
        await page.evaluate(collectChanges, { field: selector, live: LIVE }); // descarta o foco
        await page.keyboard.type(TYPED_TEXT);
        await page.waitForTimeout(SETTLE_MS);
        const got = await page.evaluate(collectChanges, { field: selector, live: LIVE });
        const after = await ctx.capture({ name: `depois-${n}` });
        const conditions = `campo ${selector}, texto digitado "${TYPED_TEXT}", sem Enter, espera de ${SETTLE_MS / 1000} s`;
        for (const [label, s] of [
          ['antes', before],
          ['depois', after],
        ] as const) {
          evidence.push({
            selector,
            measurement: { name: `captura ${label} (campo ${n})`, value: conditions },
            reproductionStep: `Captura "${label}" da digitação: ${conditions}.`,
            ...(s ? { screenshot: s } : {}),
          });
        }
        if (got.submits > 0 || blockedRequests > 0 || page.url() !== startUrl) {
          blocked.push(
            `${selector} (${got.submits} envio(s) cancelado(s), ${blockedRequests} navegação(ões)/requisição(ões) bloqueada(s))`,
          );
          continue;
        }
        for (const c of got.changes) {
          occurrences.push({
            cause: c.live ? 'status-change-in-live-region' : 'status-change-outside-live-region',
            message: c.live
              ? `Após digitar "${TYPED_TEXT}" em ${selector}, o texto mudou dentro de região viva (${c.live}): "${c.text.slice(0, 80)}".`
              : `Após digitar "${TYPED_TEXT}" em ${selector}, o texto mudou fora de região viva: "${c.text.slice(0, 80)}". Se for mensagem de status, pode não ser anunciada.`,
            evidence: {
              selector: c.selector,
              html: c.startTag,
              measurement: {
                name: 'texto após a digitação',
                value: c.text.slice(0, 200) || '(vazio)',
              },
              reproductionStep: `Focar ${selector}, digitar "${TYPED_TEXT}" sem Enter e esperar ${SETTLE_MS / 1000} s.`,
            },
          });
        }
        if (got.focusMoved) {
          evidence.push({
            selector,
            measurement: { name: 'foco após digitação', value: 'saiu do campo' },
            reproductionStep:
              'Conferir document.activeElement após a digitação: mudança que move o foco não é mensagem de status.',
          });
        }
      }
    } finally {
      page.off('request', onRequest);
    }
    const blockedNote =
      blocked.length > 0
        ? ` A digitação tentou enviar ou navegar em ${blocked.join('; ')}; o efeito foi bloqueado pelas proteções e não é observável.`
        : '';
    if (occurrences.length > 0) {
      return {
        status: 'needs-review',
        reason: `${occurrences.length} mudança(s) de texto após digitar em ${fields.length} campo(s); ${liveRegions} região(ões) viva(s) no carregamento.${blockedNote} Conferir se são mensagens de status anunciadas.`,
        occurrences,
        evidence,
      };
    }
    return {
      status: 'not-verified',
      reason:
        blocked.length > 0
          ? `Não verificado.${blockedNote}`
          : `Nenhuma mudança de texto observada após digitar em ${fields.length} campo(s). Ausência de sinal não é aprovação: atualizações por envio, Enter ou POST não são exercitadas.`,
      evidence,
    };
  },
};
