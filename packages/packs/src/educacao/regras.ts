import { USER_AGENT_TOKEN } from '@validador/core';
import type {
  AssertionCheck,
  AssertionOutcome,
  CheckDefinition,
  InformationalCheck,
  InformationalOutcome,
  OccurrenceInput,
} from '@validador/core';
import { downloadLimited } from './download.js';
import { readPdfSignals, type PdfSignals } from './pdf.js';
import {
  emagRef,
  eduAssertion,
  eduInformational,
  PACK_NOTE,
  understanding,
  type EducacaoOptions,
} from './shared.js';

/** Limites da inspeção de PDF (catálogo M6, D1): por execução, não por unidade. */
export const PDF_LIMITS = {
  /** PDFs únicos baixados por execução (cache compartilhado entre as unidades). */
  maxPorExecucao: 10,
  maxBytes: 10 * 1024 * 1024,
  timeoutMs: 20_000,
  maxRedirects: 3,
} as const;
export type PdfLimits = { -readonly [K in keyof typeof PDF_LIMITS]: number };

type PdfAnalysis = { ok: true; signals: PdfSignals; bytes: number } | { ok: false; reason: string };
export const INSCRICAO =
  /matr[íi]cula|inscri[çc][ãa]o|inscri[çc][õo]es|inscreva|vestibular|processo seletivo|seletivo/i;
export const LOGIN =
  /login|entrar|sign[ -]?in|\bsso\b|\/auth|acesso restrito|portal do aluno|[áa]rea do aluno/i;
/** Lista versionada de players de vídeo (domínios), como dado. */
export const VIDEO_HOSTS = [
  'youtube.com',
  'youtube-nocookie.com',
  'youtu.be',
  'vimeo.com',
  'dailymotion.com',
  'pandavideo.com.br',
] as const;
export const VIDEO_HOSTS_VERSION = '1.0.0';

/**
 * Endereço a baixar para um link de PDF, ou null se for de outra origem. Único ajuste: link
 * `http://` do mesmo host (porta padrão) numa página `https://` é lido pelo endereço `https`, que
 * é a origem auditada; o endereço `http` nunca é requisitado. O inverso (rebaixar para http)
 * nunca acontece.
 */
export function pdfTarget(href: string, origin: string): { url: string; upgraded: boolean } | null {
  let u: URL;
  let o: URL;
  try {
    u = new URL(href);
    o = new URL(origin);
  } catch {
    return null;
  }
  u.hash = '';
  if (u.origin === o.origin) return { url: u.href, upgraded: false };
  if (
    u.protocol === 'http:' &&
    o.protocol === 'https:' &&
    u.hostname === o.hostname &&
    u.port === '' &&
    o.port === '' &&
    !u.username &&
    !u.password
  ) {
    u.protocol = 'https:';
    return { url: u.href, upgraded: true };
  }
  return null;
}

/** Seletor e tag de abertura (o auxiliar é repetido dentro de cada função de página: sem eval). */
interface Described {
  selector: string;
  startTag: string;
}

/* ------------------------------------------------------------------ E1 */
function documentoPdf(options: EducacaoOptions): AssertionCheck {
  const limits: PdfLimits = { ...PDF_LIMITS, ...options.pdfLimits };
  const cache = new Map<string, Promise<PdfAnalysis>>();
  const analyze = async (href: string, origin: string): Promise<PdfAnalysis> => {
    const r = await downloadLimited(href, {
      origin,
      maxBytes: limits.maxBytes,
      timeoutMs: limits.timeoutMs,
      maxRedirects: limits.maxRedirects,
      egressProxy: options.egressProxy,
      userAgent: `validador-acessibilidade ${USER_AGENT_TOKEN}`,
    });
    if (!r.ok) return { ok: false, reason: r.reason };
    const signals = readPdfSignals(r.body);
    if (!signals.valid)
      return { ok: false, reason: `não é PDF válido (${r.contentType || 'sem Content-Type'})` };
    return { ok: true, signals, bytes: r.body.length };
  };
  return {
    readOnly: true,
    viewports: ['desktop'],
    meta: eduAssertion({
      id: 'edu-documento-pdf',
      family: 'content',
      version: '1.1.0',
      title: 'Documentos PDF da amostra (revisão)',
      description:
        'Registra sinais estruturais dos PDFs da mesma origem linkados na página (marcação, idioma, título, texto extraível), para revisão humana. Só com autorização explícita de download.',
      method: [
        `Links para PDF (caminho .pdf ou type="application/pdf"). Sem a opção --inspecionar-pdf, nenhum arquivo é baixado e a unidade fica not-verified. Com ela (exceção restrita ao AGENTS.md, catálogo M6 D1): GET só de PDFs da mesma origem, até ${PDF_LIMITS.maxPorExecucao} PDFs únicos por execução (download deduplicado entre as unidades) e ${PDF_LIMITS.maxBytes / 1024 / 1024} MB cada, com limite imposto durante a transferência, redirecionamentos validados antes de seguir (mesma origem), proxy de saída quando configurado e descompressão limitada; processados em memória; só sinais estruturais são registrados, nunca o texto do documento.`,
        '',
        '- Sinais: marcação (MarkInfo/Marked e StructTreeRoot), idioma (/Lang), título nos metadados e DisplayDocTitle, fontes (texto extraível) ou só imagens (indício de digitalização), criptografia.',
        '- **needs-review:** PDFs analisados, com os sinais. **not-verified:** inspeção não autorizada, nenhum PDF da mesma origem, acima do limite ou erro. **not-applicable:** nenhum link para PDF.',
        PACK_NOTE,
      ].join('\n'),
      wcag: [
        { criterion: '1.1.1', level: 'A' },
        { criterion: '1.3.1', level: 'A' },
        { criterion: '2.4.2', level: 'A' },
        { criterion: '3.1.1', level: 'A' },
      ],
      severity: 'serious',
      confidence: 'low',
      automationLevel: 'human-review-required',
      references: [
        emagRef('3.8'),
        {
          title: 'Técnicas PDF para WCAG 2.2 (W3C)',
          url: 'https://www.w3.org/WAI/WCAG22/Techniques/#pdf',
        },
      ],
      applicability: 'Páginas com links para documentos PDF, no estado loaded (desktop).',
      exceptions: [
        'PDFs de outra origem não são baixados. Exceção única: link http do mesmo host numa página https é lido pelo endereço https (mesma origem auditada), nunca pelo http.',
      ],
      manualReview: [
        'Ordem de leitura, alternativas de imagens, tabelas e formulários dentro do PDF exigem verificação com leitor de tela.',
        'A leitura estrutural é heurística: PDFs com estrutura incomum podem não ser lidos.',
      ],
    }),
    async run(ctx): Promise<AssertionOutcome> {
      const origin = new URL(ctx.finalUrl).origin;
      const links = await ctx.page.evaluate(() =>
        Array.from(document.querySelectorAll('a[href]'))
          .map((a) => ({
            href: (a as HTMLAnchorElement).href,
            text: (a.textContent ?? '').trim().slice(0, 80),
            type: a.getAttribute('type') ?? '',
          }))
          .filter((l) => {
            try {
              return /\.pdf$/i.test(new URL(l.href).pathname) || /application\/pdf/i.test(l.type);
            } catch {
              return false;
            }
          }),
      );
      const unique = [...new Map(links.map((l) => [l.href.split('#')[0] as string, l])).values()];
      if (unique.length === 0)
        return { status: 'not-applicable', reason: 'Nenhum link para PDF na página.' };
      const same = unique.flatMap((l) => {
        const t = pdfTarget(l.href, origin);
        return t ? [{ ...l, key: t.url, upgraded: t.upgraded }] : [];
      });
      const other = unique.length - same.length;
      const upgraded = same.filter((l) => l.upgraded).length;
      if (!options.inspecionarPdf) {
        return {
          status: 'not-verified',
          reason: `${unique.length} link(s) para PDF (${same.length} da mesma origem). Inspeção de PDF não autorizada nesta execução (opção --inspecionar-pdf): nenhum arquivo foi baixado.`,
        };
      }
      const occurrences: OccurrenceInput[] = [];
      const skipped: string[] = [];
      let semOrcamento = 0;
      for (const link of same) {
        const key = link.key;
        let pending = cache.get(key);
        if (!pending) {
          if (cache.size >= limits.maxPorExecucao) {
            semOrcamento += 1;
            continue;
          }
          // Download único por execução: outras unidades reutilizam o resultado (a evidência de
          // cada unidade continua sendo registrada; só a transferência é deduplicada).
          pending = analyze(key, origin);
          cache.set(key, pending);
        }
        const a = await pending;
        if (!a.ok) {
          skipped.push(`${link.href}: ${a.reason}`);
          continue;
        }
        const s = a.signals;
        const missing = [
          !(s.tagged && s.structTree) ? 'sem marcação (tags)' : '',
          !s.lang ? 'sem idioma declarado' : '',
          !s.hasTitle
            ? 'sem título nos metadados'
            : s.displayDocTitle
              ? ''
              : 'título não exibido (DisplayDocTitle)',
          !s.hasFonts && s.hasImages ? 'sem texto extraível (provável digitalização)' : '',
          s.encrypted ? 'criptografado (permissões não lidas)' : '',
          s.limitReached ? `leitura incompleta: ${s.limitReached}` : '',
        ].filter(Boolean);
        const cause = s.limitReached
          ? 'pdf-leitura-incompleta'
          : !s.hasFonts && s.hasImages
            ? 'pdf-sem-texto'
            : !(s.tagged && s.structTree)
              ? 'pdf-sem-marcacao'
              : missing.length
                ? 'pdf-sinal-ausente'
                : 'pdf-sinais-presentes';
        occurrences.push({
          cause,
          message: missing.length
            ? `PDF "${link.text || link.href}": ${missing.join('; ')}.`
            : `PDF "${link.text || link.href}": marcado, com idioma (${s.lang}) e título; conferir ordem de leitura e alternativas.`,
          evidence: {
            measurement: {
              name: 'sinais do PDF',
              value: `versão ${s.version}; marcado ${s.tagged && s.structTree ? 'sim' : 'não'}; idioma ${s.lang ?? 'ausente'}; título ${s.hasTitle ? 'sim' : 'não'}; fontes ${s.hasFonts ? 'sim' : 'não'}; imagens ${s.hasImages ? 'sim' : 'não'}; ${a.bytes} bytes${s.limitReached ? `; limite: ${s.limitReached}` : ''}`,
            },
            reproductionStep: link.upgraded
              ? `O link aponta para ${link.href} (http, mesmo host). Baixar ${key} (GET, mesma origem auditada em https, limite de ${limits.maxBytes} bytes; o endereço http não é requisitado) e ler a estrutura do arquivo; nenhum texto do documento é registrado.`
              : `Baixar ${key} (GET, mesma origem, limite de ${limits.maxBytes} bytes) e ler a estrutura do arquivo; nenhum texto do documento é registrado.`,
            suggestion:
              'Publicar o documento marcado (PDF com tags), com idioma, título e texto real, ou oferecer versão em HTML.',
          },
        });
      }
      const note = [
        upgraded
          ? `${upgraded} link(s) em http do mesmo host lido(s) pelo endereço https (mesma origem auditada).`
          : '',
        other ? `${other} PDF(s) de outra origem não baixado(s).` : '',
        semOrcamento
          ? `${semOrcamento} não baixado(s): orçamento de ${limits.maxPorExecucao} PDFs únicos por execução esgotado.`
          : '',
        skipped.length ? `Não analisados: ${skipped.slice(0, 5).join('; ')}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
      if (occurrences.length === 0) {
        return { status: 'not-verified', reason: `Nenhum PDF analisado. ${note}`.trim() };
      }
      return {
        status: 'needs-review',
        reason:
          `${occurrences.length} PDF(s) analisado(s) em memória; sinais registrados para revisão. ${note}`.trim(),
        occurrences,
      };
    },
  };
}

/* ------------------------------------------------------------------ E2 */
const inscricaoEntrada: InformationalCheck = {
  readOnly: true,
  viewports: ['desktop'],
  meta: eduInformational({
    id: 'edu-inscricao-entrada',
    family: 'form',
    title: 'Entradas de matrícula e inscrição',
    description:
      'Informa links de matrícula, inscrição, vestibular ou processo seletivo e para onde levam (mesma origem, outra origem ou área com login). Não clica nem envia.',
    method: [
      `Links cujo texto, aria-label ou endereço corresponde a ${INSCRICAO.source}. O destino é classificado como mesma origem, outra origem (ex.: sistema terceirizado) ou área com login (${LOGIN.source}).`,
      '',
      '- **observed:** entradas encontradas (incluir as páginas públicas na amostra). **not-observed:** nenhuma. Destinos com login ou de outra origem não são auditados (sem automação de login).',
      PACK_NOTE,
    ].join('\n'),
    confidence: 'medium',
    references: [emagRef('6.2')],
    applicability: 'Qualquer página, no estado loaded (desktop).',
    manualReview: [
      'Percorrer o fluxo público de inscrição com tecnologia assistiva até onde não exige login nem envio.',
    ],
  }),
  async run(ctx): Promise<InformationalOutcome> {
    const origin = new URL(ctx.finalUrl).origin;
    const links = await ctx.page.evaluate(
      ({ insc }) => {
        const describe = (node: Element): Described => {
          const parts: string[] = [];
          let cur: Element | null = node;
          while (cur && cur.nodeType === 1) {
            if (cur.id && document.querySelectorAll(`#${CSS.escape(cur.id)}`).length === 1) {
              parts.unshift(`#${CSS.escape(cur.id)}`);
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
          const startTag = `<${node.localName}${Array.from(node.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`;
          return { selector: parts.join(' > '), startTag };
        };
        const re = new RegExp(insc, 'i');
        return Array.from(document.querySelectorAll('a[href]'))
          .filter((a) =>
            re.test(
              `${a.textContent ?? ''} ${a.getAttribute('aria-label') ?? ''} ${a.getAttribute('href') ?? ''}`,
            ),
          )
          .slice(0, 20)
          .map((a) => ({
            ...describe(a),
            href: (a as HTMLAnchorElement).href,
            text: (a.textContent ?? a.getAttribute('aria-label') ?? '')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 80),
          }));
      },
      { insc: INSCRICAO.source },
    );
    if (links.length === 0) {
      return {
        status: 'not-observed',
        reason: 'Nenhum link de matrícula ou inscrição reconhecido na página.',
      };
    }
    const occurrences: OccurrenceInput[] = links.map((l) => {
      let destino = 'mesma origem';
      try {
        const u = new URL(l.href);
        if (u.origin !== origin) destino = `outra origem (${u.host})`;
        if (LOGIN.test(`${l.href} ${l.text}`)) destino += ', com indício de login';
      } catch {
        destino = 'endereço inválido';
      }
      return {
        cause:
          destino.startsWith('mesma') && !destino.includes('login')
            ? 'inscricao-publica'
            : 'inscricao-fora-do-escopo',
        message: `Entrada "${l.text || l.href}" leva a ${destino}.`,
        evidence: {
          selector: l.selector,
          html: l.startTag,
          measurement: { name: 'destino', value: l.href.slice(0, 200) },
          reproductionStep: 'Ler texto e destino dos links, sem clicar.',
        },
      };
    });
    return {
      status: 'observed',
      reason: `${occurrences.length} entrada(s) de matrícula ou inscrição. Destinos com login ou de outra origem não são auditados.`,
      occurrences,
    };
  },
};

/* ------------------------------------------------------------------ E3 */
const inscricaoFormulario: AssertionCheck = {
  readOnly: true,
  viewports: ['desktop'],
  meta: eduAssertion({
    id: 'edu-inscricao-formulario',
    family: 'form',
    title: 'Formulário público de inscrição (revisão)',
    description:
      'Em páginas de inscrição, registra grupos de opções sem fieldset/legend e campos de formato (CPF, data, telefone, CEP) sem instrução, para revisão humana. Sem envio.',
    method: [
      `Aplicável quando a página tem campos de formulário e contexto de inscrição (${INSCRICAO.source} no título, h1, formulário ou endereço).`,
      '',
      '- Grupos de radio/checkbox com o mesmo name (2 ou mais) fora de fieldset com legend e de role group/radiogroup com nome.',
      '- Campos de CPF, data, nascimento, telefone, celular, CEP ou RG (pelo name, id ou rótulo) sem instrução de formato no rótulo, em aria-describedby ou em title.',
      '- Nomes acessíveis ausentes ficam com form-accessible-name (sem duplicar unidades).',
      '- **needs-review:** sinais encontrados. **not-verified:** formulário de inscrição sem sinais (ausência de sinal não é aprovação). **not-applicable:** sem formulário de inscrição.',
      PACK_NOTE,
    ].join('\n'),
    wcag: [
      { criterion: '1.3.1', level: 'A' },
      { criterion: '3.3.2', level: 'A' },
    ],
    severity: 'serious',
    confidence: 'medium',
    automationLevel: 'human-review-required',
    references: [
      emagRef('6.5'),
      emagRef('6.7'),
      understanding('labels-or-instructions', '3.3.2 Rótulos ou instruções'),
    ],
    applicability: 'Páginas públicas de inscrição com formulário, no estado loaded (desktop).',
    exceptions: ['Grupos com nome acessível por outro meio podem ser adequados; exige revisão.'],
    manualReview: ['Se as instruções aparecem antes do campo e se o fluxo completo é acessível.'],
  }),
  async run(ctx): Promise<AssertionOutcome> {
    const data = await ctx.page.evaluate(
      ({ insc }) => {
        const describe = (node: Element): Described => {
          const parts: string[] = [];
          let cur: Element | null = node;
          while (cur && cur.nodeType === 1) {
            if (cur.id && document.querySelectorAll(`#${CSS.escape(cur.id)}`).length === 1) {
              parts.unshift(`#${CSS.escape(cur.id)}`);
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
          const startTag = `<${node.localName}${Array.from(node.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`;
          return { selector: parts.join(' > '), startTag };
        };
        const re = new RegExp(insc, 'i');
        const fields = Array.from(
          document.querySelectorAll('input:not([type=hidden]), select, textarea'),
        );
        const context = `${document.title} ${document.querySelector('h1')?.textContent ?? ''} ${location.pathname} ${Array.from(
          document.querySelectorAll('form'),
        )
          .map((f) => (f.textContent ?? '').slice(0, 400))
          .join(' ')}`;
        if (fields.length === 0 || !re.test(context))
          return { applicable: false, fields: fields.length, groups: [], formats: [] };
        const groups: (Described & { name: string; size: number })[] = [];
        const byName = new Map<string, Element[]>();
        for (const f of fields) {
          const t = (f as HTMLInputElement).type;
          if ((t === 'radio' || t === 'checkbox') && (f as HTMLInputElement).name) {
            byName.set((f as HTMLInputElement).name, [
              ...(byName.get((f as HTMLInputElement).name) ?? []),
              f,
            ]);
          }
        }
        for (const [name, els] of byName) {
          if (els.length < 2) continue;
          const first = els[0] as Element;
          const fs = first.closest('fieldset');
          const okFieldset = fs && fs.querySelector('legend') && els.every((e) => fs.contains(e));
          const grp = first.closest('[role=group],[role=radiogroup]');
          const okRole =
            grp && (grp.getAttribute('aria-label') || grp.getAttribute('aria-labelledby'));
          if (!okFieldset && !okRole) groups.push({ ...describe(first), name, size: els.length });
        }
        const FORMAT = /cpf|data|nasc|telefone|celular|fone|cep|\brg\b/i;
        const HINT =
          /dd\/mm|aaaa|000|\d{3}\.|somente n[úu]meros|apenas n[úu]meros|formato|ex\.|exemplo|\(\d{2}\)/i;
        const formats: (Described & { label: string })[] = [];
        for (const f of fields) {
          const el = f as HTMLInputElement;
          const label = (el.labels?.[0]?.textContent ?? el.getAttribute('aria-label') ?? '').trim();
          const key = `${el.name} ${el.id} ${label}`;
          if (!FORMAT.test(key) || ['radio', 'checkbox', 'submit', 'button'].includes(el.type))
            continue;
          const described = (el.getAttribute('aria-describedby') ?? '')
            .split(/\s+/)
            .map((id) => (id ? (document.getElementById(id)?.textContent ?? '') : ''))
            .join(' ');
          if (HINT.test(`${label} ${described} ${el.title ?? ''}`)) continue;
          formats.push({ ...describe(el), label: label.slice(0, 60) || el.name });
        }
        return { applicable: true, fields: fields.length, groups, formats };
      },
      { insc: INSCRICAO.source },
    );
    if (!data.applicable) {
      return {
        status: 'not-applicable',
        reason: data.fields
          ? 'Há campos, mas sem contexto de inscrição.'
          : 'Sem formulário na página.',
      };
    }
    const occurrences: OccurrenceInput[] = [
      ...data.groups.map((g) => ({
        cause: 'grupo-sem-legenda',
        message: `Grupo de opções "${g.name}" (${g.size} itens) sem fieldset com legend nem grupo nomeado.`,
        evidence: {
          selector: g.selector,
          html: g.startTag,
          reproductionStep: 'Ler a estrutura do grupo de opções, sem preencher nem enviar.',
          suggestion: 'Agrupar as opções em fieldset com legend que diga a pergunta.',
        },
      })),
      ...data.formats.map((f) => ({
        cause: 'formato-sem-instrucao',
        message: `Campo "${f.label}" exige formato (CPF, data, telefone, CEP ou RG) e não tem instrução reconhecida.`,
        evidence: {
          selector: f.selector,
          html: f.startTag,
          reproductionStep: 'Ler rótulo, aria-describedby e title do campo, sem preencher.',
          suggestion:
            'Informar o formato esperado no rótulo ou em texto associado por aria-describedby.',
        },
      })),
    ];
    if (occurrences.length === 0) {
      return {
        status: 'not-verified',
        reason: `Formulário de inscrição com ${data.fields} campo(s), sem sinais pelos critérios do método. Ausência de sinal não é aprovação.`,
      };
    }
    return {
      status: 'needs-review',
      reason: `${occurrences.length} sinal(is) no formulário de inscrição; conferir com o fluxo completo.`,
      occurrences,
    };
  },
};

/* ------------------------------------------------------------------ E4 */
const videoIncorporado: AssertionCheck = {
  readOnly: true,
  viewports: ['desktop'],
  meta: eduAssertion({
    id: 'edu-video-incorporado',
    family: 'media',
    version: '1.1.0',
    title: 'Videoaulas e vídeos incorporados (revisão)',
    description:
      'Registra vídeos incorporados (players conhecidos e <video>) e sinais próximos de transcrição, legenda, audiodescrição ou Libras, para revisão humana.',
    method: [
      `Iframes cujo src ou data-src é de player conhecido (lista ${VIDEO_HOSTS_VERSION}: ${VIDEO_HOSTS.join(', ')}) e elementos <video>. Legendas dentro de iframe de outra origem não são inspecionáveis.`,
      '',
      '- Fachada (player carregado só depois do clique, como widgets com imagem de capa): elemento `lite-youtube`/`lite-vimeo`, ou elemento cuja classe ou nome de atributo contém "video" e cujos atributos trazem endereço de player conhecido. Sem clicar. Links comuns para o player (ex.: redes sociais) não contam.',
      '- Procura, no bloco ao redor, textos de transcrição, legenda, audiodescrição ou Libras.',
      '- **needs-review:** vídeo encontrado. **not-verified:** nenhum vídeo reconhecido (players fora da lista não são detectados).',
      PACK_NOTE,
    ].join('\n'),
    wcag: [
      { criterion: '1.2.2', level: 'A' },
      { criterion: '1.2.5', level: 'AA' },
    ],
    severity: 'serious',
    confidence: 'low',
    automationLevel: 'human-review-required',
    references: [
      emagRef('5.1'),
      emagRef('5.3'),
      understanding('captions-prerecorded', '1.2.2 Legendas (pré-gravadas)'),
    ],
    applicability: 'Páginas com vídeo incorporado, no estado loaded (desktop).',
    exceptions: ['Vídeo sem áudio ou que é alternativa a texto pode não exigir legenda.'],
    manualReview: [
      'Se há legendas sincronizadas, audiodescrição e, quando pertinente, janela de Libras.',
    ],
  }),
  async run(ctx): Promise<AssertionOutcome> {
    const found = await ctx.page.evaluate(
      ({ hosts }) => {
        const describe = (node: Element): Described => {
          const parts: string[] = [];
          let cur: Element | null = node;
          while (cur && cur.nodeType === 1) {
            if (cur.id && document.querySelectorAll(`#${CSS.escape(cur.id)}`).length === 1) {
              parts.unshift(`#${CSS.escape(cur.id)}`);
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
          const startTag = `<${node.localName}${Array.from(node.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`;
          return { selector: parts.join(' > '), startTag };
        };
        const out: (Described & { provider: string; src: string; near: string[] })[] = [];
        const near = (el: Element) => {
          // Bloco do próprio vídeo: a seção, artigo, figura ou item mais próximo. Sem ele, só o
          // pai direto (não sobe até o main, para não atribuir a transcrição de outro vídeo).
          const block: Element | null =
            el.closest('section, article, figure, li') ?? el.parentElement;
          const text = (block?.textContent ?? '').toLowerCase();
          const words: [string, RegExp][] = [
            ['transcrição', /transcri/i],
            ['legenda', /legenda/i],
            ['libras', /libras/i],
            ['audiodescrição', /audiodescri/i],
          ];
          return words.filter(([, re]) => re.test(text)).map(([w]) => w);
        };
        for (const f of Array.from(document.querySelectorAll('iframe')).slice(0, 30)) {
          const src = f.getAttribute('src') ?? '';
          const lazy = f.getAttribute('data-src') ?? '';
          let host = '';
          for (const candidate of [src, lazy]) {
            try {
              const h = new URL(candidate, location.href).hostname;
              if (hosts.some((x) => h === x || h.endsWith(`.${x}`))) host = h;
            } catch {
              /* endereço inválido */
            }
          }
          if (host)
            out.push({
              ...describe(f),
              provider: host,
              src: (src.startsWith('http') ? src : lazy).slice(0, 200),
              near: near(f),
            });
        }
        // Fachadas: o iframe só nasce com o clique. Detecção declarativa, sem interação.
        const hostOf = (raw: string): string => {
          for (const m of raw.replace(/\\\//g, '/').matchAll(/https?:\/\/[^\s"'<>,]+/g)) {
            try {
              const h = new URL(m[0]).hostname;
              if (hosts.some((x) => h === x || h.endsWith(`.${x}`))) return h;
            } catch {
              /* endereço inválido */
            }
          }
          return '';
        };
        const facades: Element[] = [];
        for (const el of Array.from(document.querySelectorAll('body *')).slice(0, 5000)) {
          if (facades.length >= 20) break;
          if (el.localName === 'iframe' || el.localName === 'a' || el.localName === 'video')
            continue;
          if (facades.some((f) => f.contains(el))) continue;
          const tag = el.localName === 'lite-youtube' || el.localName === 'lite-vimeo';
          const videoish =
            tag ||
            /video/i.test(el.getAttribute('class') ?? '') ||
            Array.from(el.attributes).some((a) => /video/i.test(a.name));
          if (!videoish) continue;
          let host = '';
          for (const a of Array.from(el.attributes)) {
            if (a.name === 'class' || a.name === 'style') continue;
            host = hostOf(a.value) || host;
            if (host) break;
          }
          if (!host && tag) host = el.localName === 'lite-youtube' ? 'youtube.com' : 'vimeo.com';
          if (!host) continue;
          // Já contado por iframe de player dentro dele.
          if (
            el.querySelector('iframe') &&
            out.some((o) => el.contains(document.querySelector(o.selector)))
          )
            continue;
          facades.push(el);
          out.push({ ...describe(el), provider: `${host} (fachada)`, src: '', near: near(el) });
        }
        for (const v of Array.from(document.querySelectorAll('video')).slice(0, 20)) {
          out.push({
            ...describe(v),
            provider: 'video nativo',
            src: (v.currentSrc || v.getAttribute('src') || '').slice(0, 200),
            near: near(v),
          });
        }
        return out;
      },
      { hosts: [...VIDEO_HOSTS] },
    );
    if (found.length === 0) {
      return {
        status: 'not-verified',
        reason:
          'Nenhum vídeo reconhecido. Players fora da lista e fachadas sem endereço de player nos atributos não são detectados.',
      };
    }
    return {
      status: 'needs-review',
      reason: `${found.length} vídeo(s) incorporado(s); conferir legendas, audiodescrição e Libras.`,
      occurrences: found.map((v) => ({
        cause: v.near.length ? 'video-com-sinal-de-alternativa' : 'video-sem-sinal-de-alternativa',
        message: `Vídeo (${v.provider}) ${v.near.length ? `com menção próxima a ${v.near.join(', ')}` : 'sem menção próxima a transcrição, legenda, audiodescrição ou Libras'}.`,
        evidence: {
          selector: v.selector,
          html: v.startTag,
          measurement: { name: 'player', value: `${v.provider} ${v.src}`.trim() },
          reproductionStep:
            'Localizar iframes de players conhecidos, fachadas de player (carregadas por clique) e elementos video, sem reproduzir nem clicar.',
        },
      })),
    };
  },
};

/* ------------------------------------------------------------------ E5 */
function informacaoAcessibilidade(options: EducacaoOptions): InformationalCheck {
  return {
    readOnly: true,
    viewports: ['desktop'],
    meta: eduInformational({
      id: 'edu-informacao-acessibilidade',
      family: 'brasil',
      title: 'Informação de acessibilidade do sítio',
      description:
        'Informa sinais de página de acessibilidade e de símbolo de acessibilidade; com --instituicao-federal, também sinais do padrão federal (barra e atalhos). Não verifica cumprimento de lei.',
      method: [
        'Links cujo texto ou aria-label contém "acessibilidade"; imagens com alt ou title de acessibilidade (símbolo). Com --instituicao-federal: elemento #barra-brasil e links com accesskey 1 a 4 (atalhos do padrão federal do eMAG).',
        '',
        '- **observed:** sinais encontrados. **not-observed:** nenhum sinal. A LBI (art. 63, § 1º) aparece só como contexto: presença de sinal não comprova cumprimento da lei nem acessibilidade, e ausência de sinal não comprova descumprimento.',
        PACK_NOTE,
      ].join('\n'),
      confidence: 'medium',
      references: [
        {
          title: 'Lei 13.146/2015 (LBI), art. 63 — contexto legal (planalto.gov.br)',
          url: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm',
        },
      ],
      applicability: 'Qualquer página, no estado loaded (desktop).',
      manualReview: ['Se a página de acessibilidade descreve recursos reais e canais de contato.'],
    }),
    async run(ctx): Promise<InformationalOutcome> {
      const signals = await ctx.page.evaluate(
        ({ federal }) => {
          const describe = (node: Element): Described => {
            const parts: string[] = [];
            let cur: Element | null = node;
            while (cur && cur.nodeType === 1) {
              if (cur.id && document.querySelectorAll(`#${CSS.escape(cur.id)}`).length === 1) {
                parts.unshift(`#${CSS.escape(cur.id)}`);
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
            const startTag = `<${node.localName}${Array.from(node.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`;
            return { selector: parts.join(' > '), startTag };
          };
          const out: (Described & { kind: string; text: string })[] = [];
          for (const a of Array.from(document.querySelectorAll('a[href]'))) {
            const t = `${a.textContent ?? ''} ${a.getAttribute('aria-label') ?? ''}`
              .replace(/\s+/g, ' ')
              .trim();
            if (/acessibilidade/i.test(t))
              out.push({ ...describe(a), kind: 'link de acessibilidade', text: t.slice(0, 60) });
            if (out.length >= 5) break;
          }
          for (const img of Array.from(
            document.querySelectorAll('img, svg[aria-label], [role=img]'),
          )) {
            const t = `${img.getAttribute('alt') ?? ''} ${img.getAttribute('title') ?? ''} ${img.getAttribute('aria-label') ?? ''}`;
            if (/acessibilidade|s[íi]mbolo internacional de acesso/i.test(t)) {
              out.push({
                ...describe(img),
                kind: 'símbolo de acessibilidade',
                text: t.trim().slice(0, 60),
              });
              break;
            }
          }
          if (federal) {
            const barra = document.getElementById('barra-brasil');
            if (barra)
              out.push({
                ...describe(barra),
                kind: 'barra do governo federal',
                text: '#barra-brasil',
              });
            const keys = Array.from(document.querySelectorAll('[accesskey]')).filter((e) =>
              ['1', '2', '3', '4'].includes(e.getAttribute('accesskey') ?? ''),
            );
            if (keys.length)
              out.push({
                ...describe(keys[0] as Element),
                kind: 'atalhos de teclado (accesskey)',
                text: `${keys.length} atalho(s)`,
              });
          }
          return out;
        },
        { federal: options.instituicaoFederal === true },
      );
      const context = options.instituicaoFederal
        ? 'Instituição informada como pública federal: sinais do padrão federal do eMAG incluídos.'
        : 'Padrão federal do eMAG não avaliado (instituição não informada como federal).';
      if (signals.length === 0) {
        return {
          status: 'not-observed',
          reason: `Nenhum sinal de informação de acessibilidade. ${context} Ausência de sinal não comprova descumprimento da LBI.`,
        };
      }
      return {
        status: 'observed',
        reason: `${signals.length} sinal(is): ${[...new Set(signals.map((s) => s.kind))].join(', ')}. ${context} Presença de sinal não comprova cumprimento da LBI nem acessibilidade.`,
        occurrences: signals.map((s) => ({
          cause: `sinal-${s.kind.split(' ')[0]}`,
          message: `${s.kind}: "${s.text}".`,
          evidence: {
            selector: s.selector,
            html: s.startTag,
            reproductionStep: 'Ler links, imagens e atributos, sem clicar.',
          },
        })),
      };
    },
  };
}

/* ------------------------------------------------------------------ E6 */
const tabelaCabecalhos: AssertionCheck = {
  readOnly: true,
  meta: eduAssertion({
    id: 'edu-tabela-cabecalhos',
    family: 'content',
    title: 'Tabelas de dados com cabeçalhos',
    description:
      'Verifica se tabelas de dados (calendários, horários, notas, editais) têm células de cabeçalho; reprova só tabelas claramente de dados sem nenhum cabeçalho.',
    method: [
      'Tabelas visíveis, fora de role presentation/none e sem tabela aninhada. Tabela claramente de dados: ao menos 3 linhas e 2 colunas, 70% ou mais das células com texto e nenhum controle de formulário.',
      '',
      '- **failed:** tabela claramente de dados sem nenhuma célula de cabeçalho (th, scope ou role columnheader/rowheader).',
      '- **needs-review:** tabela ambígua (pode ser de layout, eMAG 1.6) sem cabeçalho.',
      '- **passed:** todas as tabelas de dados têm cabeçalhos. A ausência de caption (título, eMAG 3.9) é registrada no motivo, sem reprovar.',
      '- **not-applicable:** sem tabelas.',
      PACK_NOTE,
    ].join('\n'),
    wcag: [{ criterion: '1.3.1', level: 'A' }],
    severity: 'serious',
    confidence: 'high',
    automationLevel: 'conclusive-capable',
    references: [
      emagRef('3.9'),
      emagRef('3.10'),
      understanding('info-and-relationships', '1.3.1 Informações e relações'),
    ],
    applicability: 'Páginas com tabelas, no estado loaded.',
    exceptions: ['Tabelas de layout (eMAG 1.6 desaconselha) não são reprovadas: ficam em revisão.'],
    manualReview: ['Se os cabeçalhos estão associados corretamente em tabelas complexas.'],
  }),
  async run(ctx): Promise<AssertionOutcome> {
    const tables = await ctx.page.evaluate(() => {
      const describe = (node: Element): Described => {
        const parts: string[] = [];
        let cur: Element | null = node;
        while (cur && cur.nodeType === 1) {
          if (cur.id && document.querySelectorAll(`#${CSS.escape(cur.id)}`).length === 1) {
            parts.unshift(`#${CSS.escape(cur.id)}`);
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
        const startTag = `<${node.localName}${Array.from(node.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`;
        return { selector: parts.join(' > '), startTag };
      };
      // Tokens de role não distinguem caixa nem espaços ao redor: role="PRESENTATION" e
      // role=" columnheader " aparecem como presentation/columnheader na árvore de
      // acessibilidade do Chromium.
      const roleToken = (e: Element) => (e.getAttribute('role') ?? '').trim().toLowerCase();
      return Array.from(document.querySelectorAll('table'))
        .filter((t) => {
          const role = roleToken(t);
          return t.getClientRects().length > 0 && role !== 'presentation' && role !== 'none';
        })
        .slice(0, 50)
        .map((t) => {
          const rows = Array.from(t.rows);
          const cells = rows.flatMap((r) => Array.from(r.cells));
          const cols = Math.max(0, ...rows.map((r) => r.cells.length));
          const withText = cells.filter((c) => (c.textContent ?? '').trim().length > 0).length;
          return {
            ...describe(t),
            rows: rows.length,
            cols,
            textShare: cells.length ? withText / cells.length : 0,
            nested: t.querySelector('table') !== null,
            controls: t.querySelector('input, select, textarea, button') !== null,
            headers:
              t.querySelector('th, td[scope]') !== null ||
              Array.from(t.querySelectorAll('[role]')).some((e) =>
                ['columnheader', 'rowheader'].includes(roleToken(e)),
              ),
            caption: !!(
              t.caption?.textContent?.trim() ||
              t.getAttribute('aria-label') ||
              t.getAttribute('aria-labelledby')
            ),
          };
        });
    });
    const candidates = tables.filter((t) => t.rows >= 2 && t.cols >= 2);
    if (candidates.length === 0) {
      return {
        status: 'not-applicable',
        reason: tables.length ? 'Só tabelas de uma linha ou coluna.' : 'Sem tabelas.',
      };
    }
    const occurrences: OccurrenceInput[] = [];
    let failed = false;
    for (const t of candidates) {
      if (t.headers) continue;
      const clearlyData = t.rows >= 3 && t.textShare >= 0.7 && !t.nested && !t.controls;
      if (clearlyData) failed = true;
      occurrences.push({
        cause: clearlyData ? 'tabela-sem-cabecalho' : 'tabela-possivel-layout',
        message: clearlyData
          ? `Tabela de dados (${t.rows} × ${t.cols}) sem nenhuma célula de cabeçalho.`
          : `Tabela sem cabeçalho (${t.rows} × ${t.cols}) que pode ser de layout; conferir.`,
        evidence: {
          selector: t.selector,
          html: t.startTag,
          measurement: {
            name: 'linhas × colunas; células com texto',
            value: `${t.rows} × ${t.cols}; ${Math.round(t.textShare * 100)}%`,
          },
          reproductionStep: 'Ler a estrutura da tabela (th, scope, papéis), sem interagir.',
          suggestion:
            'Marcar os cabeçalhos com th (e scope quando preciso) e dar um título com caption.',
        },
      });
    }
    const semCaption = candidates.filter((t) => !t.caption).length;
    const captionNote = `${semCaption} de ${candidates.length} tabela(s) sem título (caption ou nome acessível).`;
    if (failed) {
      return {
        status: 'failed',
        reason: `Tabela de dados sem cabeçalhos. ${captionNote}`,
        occurrences: occurrences.filter((o) => o.cause === 'tabela-sem-cabecalho'),
      };
    }
    if (occurrences.length) {
      return {
        status: 'needs-review',
        reason: `Tabela ambígua sem cabeçalhos. ${captionNote}`,
        occurrences,
      };
    }
    return {
      status: 'passed',
      reason: `${candidates.length} tabela(s) de dados com cabeçalhos. ${captionNote}`,
    };
  },
};

/** Regras do pacote educacional (catálogo M6, E1 a E6), na ordem do catálogo. */
/**
 * Itens da ABNT NBR 17225:2025 por regra do pacote, pelo mesmo critério de
 * `@validador/checks/nbr.ts`: o item tem, no Anexo C, critério WCAG citado pela regra e trata do
 * que a regra verifica. Sem item: edu-documento-pdf (a norma não tem item sobre a estrutura de
 * documentos PDF), edu-inscricao-entrada e edu-informacao-acessibilidade (sem critério WCAG).
 */
export const NBR_EDUCACAO: Readonly<Record<string, readonly string[]>> = {
  'edu-inscricao-formulario': ['5.9.6'],
  'edu-tabela-cabecalhos': ['5.6.3'],
  'edu-video-incorporado': ['5.14.2', '5.14.4'],
};

/** Limites conhecidos das relações do pacote com a NBR (revisão técnica de 18/11/2026). */
export const NBR_EDUCACAO_LIMITES: Readonly<Record<string, string>> = {
  'edu-tabela-cabecalhos → 5.6.3':
    'conclusiva só em tabelas claramente de dados; as demais vão para revisão humana',
  'edu-inscricao-formulario → 5.9.6': 'só páginas de inscrição detectadas; revisão humana',
  'edu-video-incorporado → 5.14.2':
    'detecta vídeos e sinais próximos de legenda; as legendas dentro do player não são inspecionadas',
  'edu-video-incorporado → 5.14.4':
    'detecta vídeos e sinais próximos de audiodescrição; não verifica a audiodescrição',
};

export function createEducacaoChecks(options: EducacaoOptions = {}): CheckDefinition[] {
  return [
    documentoPdf(options),
    inscricaoEntrada,
    inscricaoFormulario,
    videoIncorporado,
    informacaoAcessibilidade(options),
    tabelaCabecalhos,
  ].map((c): CheckDefinition => {
    const nbr = NBR_EDUCACAO[c.meta.id];
    return nbr ? ({ ...c, meta: { ...c.meta, nbr: [...nbr] } } as CheckDefinition) : c;
  });
}
