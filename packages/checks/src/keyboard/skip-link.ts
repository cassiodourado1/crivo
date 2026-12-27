import { AccessibilitySnapshot, type AssertionCheck } from '@validador/core';
import { activeStop, pageIntact } from './focus.js';
import { INTERACTION_NOTE, KEYBOARD_BASE, UNDERSTANDING } from './shared.js';

const FIRST_STOPS = 3;

/**
 * Alvo do fragmento: o literal vem primeiro ("#a%20b%" com id="a%20b%"
 * funciona no navegador); sem alvo literal, vale o decodificado.
 * Fragmento com percent-encoding malformado (ex.: "#100%") faz
 * decodeURIComponent lançar URIError: decodificar só as sequências %XX
 * válidas (UTF-8) e manter o "%" malformado literal reproduz o navegador
 * ("#a%20b%" sem id literal aponta para id="a b%") sem quebrar a unidade;
 * byte UTF-8 inválido vira U+FFFD, como no navegador.
 */
const decodeFragment = (raw: string): string =>
  raw.replace(/(?:%[0-9a-fA-F]{2})+/g, (seq) =>
    new TextDecoder('utf-8', { ignoreBOM: true }).decode(
      Uint8Array.from(seq.match(/[0-9a-fA-F]{2}/g) ?? [], (hex) => Number.parseInt(hex, 16)),
    ),
  );

export const skipLinkCheck: AssertionCheck = {
  interaction: true,
  meta: {
    ...KEYBOARD_BASE,
    id: 'keyboard-skip-link',
    title: 'Link para pular blocos funciona por teclado',
    description:
      'Procura um link de salto entre as primeiras paradas de foco, ativa com Enter e verifica se a navegação por Tab continua a partir do alvo.',
    method: [
      `Entre as ${FIRST_STOPS} primeiras paradas de Tab, procura link com href="#…". Ativa com Enter, pressiona Tab e verifica a continuidade: a nova parada deve estar dentro do alvo ou depois dele na ordem do documento. ${INTERACTION_NOTE}`,
      '',
      '- **failed:** link de salto quebrado (alvo inexistente ou sem continuidade) e a página não expõe outro mecanismo de salto (região main nem cabeçalhos).',
      '- **needs-review:** link quebrado, mas há main ou cabeçalhos; nenhum link de salto (2.4.1 pode ser atendido por cabeçalhos ou landmarks).',
      '- **passed:** o alvo existe e o Tab continua a partir dele.',
    ].join('\n'),
    wcag: [{ criterion: '2.4.1', level: 'A' }],
    severity: 'moderate',
    confidence: 'medium',
    automationLevel: 'conclusive-capable',
    references: [UNDERSTANDING('bypass-blocks', '2.4.1 Ignorar blocos')],
    applicability: 'Toda página HTML carregada, no estado loaded.',
    exceptions: [
      '2.4.1 pode ser atendido por cabeçalhos, landmarks ou outros mecanismos além do link de salto.',
    ],
    manualReview: [
      'Se os mecanismos existentes (cabeçalhos, landmarks) de fato permitem pular os blocos repetidos.',
    ],
  },

  async run(ctx) {
    const page = ctx.page;
    let link: { selector: string; startTag: string; hash: string; decoded: string } | null = null;
    for (let i = 0; i < FIRST_STOPS; i += 1) {
      await page.keyboard.press('Tab');
      const stop = await activeStop(page);
      if (stop.isBody) break;
      if (stop.tag === 'a' && stop.href) {
        const url = new URL(stop.href);
        const base = new URL(ctx.finalUrl);
        if (url.hash.length > 1 && url.origin + url.pathname === base.origin + base.pathname) {
          const raw = url.hash.slice(1);
          link = {
            selector: stop.selector,
            startTag: stop.startTag,
            hash: raw,
            decoded: decodeFragment(raw),
          };
          break;
        }
      }
    }
    const ax = await AccessibilitySnapshot.capture(page);
    const mechanisms = { main: ax.exposed('main').length, headings: ax.exposed('heading').length };
    await ax.dispose();
    const mechanismText = `região main: ${mechanisms.main}; cabeçalhos: ${mechanisms.headings}`;
    if (!link) {
      return {
        status: 'needs-review',
        reason: `Nenhum link de salto entre as ${FIRST_STOPS} primeiras paradas de foco (${mechanismText}). 2.4.1 pode ser atendido por outros mecanismos.`,
        occurrences: [
          {
            cause: 'skip-link-absent',
            message: 'Nenhum link de salto entre as primeiras paradas de foco.',
            evidence: {
              measurement: { name: 'mecanismos expostos', value: mechanismText },
              reproductionStep: `Pressionar Tab ${FIRST_STOPS} vezes a partir do início do documento.`,
            },
          },
        ],
      };
    }
    // Literal primeiro, decodificado como segunda tentativa. `name` só é
    // alvo de fragmento em âncora <a>: um input name="a%20b" não pode
    // vencer o id decodificado id="a b" do main, que é para onde o
    // navegador vai ao ativar href="#a%20b".
    const targetId = await page.evaluate(
      ([raw, decoded]) => {
        const existe = (id: string) =>
          document.getElementById(id) !== null ||
          Array.from(document.getElementsByName(id)).some((el) => el.tagName === 'A');
        if (existe(raw)) return raw;
        if (decoded !== raw && existe(decoded)) return decoded;
        return null;
      },
      [link.hash, link.decoded] as const,
    );
    const targetExists = targetId !== null;
    const hash = targetId ?? link.decoded;
    let continuity = false;
    let after = '';
    if (targetExists) {
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
      if (!pageIntact(page, ctx.finalUrl))
        throw new Error('A ativação do link de salto navegou para outra página.');
      await page.keyboard.press('Tab');
      const next = await activeStop(page);
      after = next.selector;
      continuity = await page.evaluate((id) => {
        // Mesma restrição da busca do alvo: `name` só conta em <a>, senão
        // a continuidade seria medida a partir de um input homônimo.
        const target =
          document.getElementById(id) ??
          Array.from(document.getElementsByName(id)).find((el) => el.tagName === 'A') ??
          null;
        let el: Element | null = document.activeElement;
        while (
          el &&
          (el as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot?.activeElement
        ) {
          el = (el as Element & { shadowRoot: ShadowRoot }).shadowRoot.activeElement;
        }
        if (!target || !el || el === document.body) return false;
        return (
          target.contains(el) ||
          (target.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
        );
      }, hash);
    }
    const evidence = {
      selector: link.selector,
      html: link.startTag,
      measurement: { name: 'alvo', value: `#${hash}${targetExists ? '' : ' (inexistente)'}` },
      reproductionStep: `Focar o link de salto, pressionar Enter e depois Tab${after ? ` (foco foi para ${after})` : ''}.`,
    };
    if (targetExists && continuity) {
      return {
        status: 'passed',
        reason: `O link de salto leva a #${hash} e a navegação por Tab continua a partir do alvo.`,
        evidence: [evidence],
      };
    }
    const problem = targetExists
      ? 'Após ativar o link de salto, o Tab não continua a partir do alvo.'
      : `O link de salto aponta para #${hash}, que não existe.`;
    const hasMechanism = mechanisms.main > 0 || mechanisms.headings > 0;
    return {
      status: hasMechanism ? 'needs-review' : 'failed',
      reason: hasMechanism
        ? `${problem} A página expõe outros mecanismos (${mechanismText}); verifique se atendem ao 2.4.1.`
        : `${problem} A página não expõe região main nem cabeçalhos como alternativa.`,
      occurrences: [
        {
          cause: 'skip-link-broken',
          message: problem,
          evidence: {
            ...evidence,
            suggestion:
              'Aponte o link para o início do conteúdo principal e garanta que o foco ou o ponto de partida da navegação vá para lá.',
          },
        },
      ],
    };
  },
};
