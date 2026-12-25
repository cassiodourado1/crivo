import type { Page } from 'playwright';
import type { CheckDefinition } from './check-api.js';
import {
  DOMINANT_TEXT_SHARE,
  LAYOUT_MAX_ELEMENTS,
  LOADING_TEXT,
  READINESS_INTERVAL_MS,
  READINESS_POLICY_VERSION,
  SMALL_PAGE_TEXT,
  readinessSampleInPage,
} from './readiness.js';

/**
 * Corrida entre o evento load e a prontidão, para grupos elegíveis do estado loaded (política
 * de prontidão 1.2.0). A sondagem da mesma página × viewport fornece a referência; a recarga do
 * grupo é liberada antes do load só com a validação abaixo. Qualquer falha volta ao caminho
 * original, que é o da política 1.1.0 (espera do load e prontidão a partir do zero).
 */

/** Referência gravada pela sondagem: só quando ela ficou pronta e o load foi observado nela. */
export interface ProbeReference {
  /** Impressão digital de texto e HTML aceita pela sondagem (mesma da política de prontidão). */
  fingerprint: string;
  /** Impressão digital de geometria, estilos, foco e rolagem no momento da sondagem. */
  layout: string;
  /** URL final da sondagem: a recarga antecipada precisa estar nela. */
  finalUrl: string;
}

/**
 * Regras de interação (teclado, foco, ponteiro) elegíveis à corrida, por ID. Só usam entradas de
 * teclado ou ponteiro e não mudam o DOM por desenho. Durante a regra, foco e rolagem podem mudar
 * apenas por essas entradas; mutação do DOM, troca de documento ou URL, layout de elemento não
 * focado e foco ou rolagem sem entrada invalidam o grupo (ver ANTICIPATED_METHOD).
 */
export const ANTICIPATED_INTERACTION_CHECKS: readonly string[] = [
  'keyboard-traversal',
  'keyboard-focus-visible',
  'keyboard-focus-order',
  'keyboard-focus-not-obscured',
  'pointer-hover-focus',
];

/** Janela após uma entrada de teclado ou ponteiro em que a rolagem é atribuída à regra (ms). */
export const JANELA_ENTRADA_MS = 1000;

/**
 * Exclusões explícitas de regras, por ID, com a justificativa inspecionada na meta do método.
 * Um grupo que contém qualquer regra daqui segue inteiro pelo caminho original.
 */
export const ANTICIPATED_EXCLUDED_CHECKS: Readonly<Record<string, string>> = {
  'dynamic-moving-content':
    'observa o movimento por uma janela fixa de 5 s contada a partir da navegação; movimento que começa depois do load não é visto e a janela depende do tempo decorrido.',
  'dynamic-time-limits':
    'compartilha a janela de observação de dynamic-moving-content e lê meta refresh e contagens regressivas que mudam com o tempo.',
  'media-autoplay-audio':
    'observa a reprodução por 5 s; o autoplay pode começar no load ou depois dele, e a janela não é reproduzível com a corrida.',
  'media-captions':
    'registra se cada faixa de legenda carregou (readyState do track), o que depende do carregamento da mídia depois do load.',
  'brasil-overlay-detection':
    'procura assinaturas em performance.getEntries e em elementos de widgets que terceiros inicializam por script depois do load.',
  'brasil-libras-presence':
    'procura assinaturas em performance.getEntries e em elementos de widgets que terceiros inicializam por script depois do load.',
  'keyboard-menu':
    'abre menus por teclado; a abertura muda o DOM (atributos e conteúdo) por desenho da regra, então não há estado de referência a validar durante a regra.',
  'keyboard-modal':
    'abre diálogos por teclado; a abertura cria ou altera o DOM (diálogo, foco e atributos) por desenho da regra, então não há estado de referência a validar durante a regra.',
  'dynamic-status-messages':
    'digita texto em campos de formulário e observa as mudanças que a própria digitação produz; essas mudanças são efeito da regra, não estado da página.',
  'keyboard-skip-link':
    'ativa o link de salto, que troca o fragmento da URL durante a regra; a URL muda sempre que o link existe, então a tentativa é descartada sempre. Em site público isso é custo sem ganho, e o grupo segue pelo caminho original.',
};

export type Elegibilidade =
  | { ok: true }
  | { ok: false; motivo: 'interacao' | 'condicoes' | 'regra-excluida'; detalhe: string };

/**
 * Elegibilidade por grupo inteiro. Grupos com regra excluída, com condições próprias (viewport,
 * cores forçadas, movimento reduzido) ou de interação fora da lista ANTICIPATED_INTERACTION_CHECKS
 * seguem pelo caminho original.
 */
export function anticipatedEligibility(group: readonly CheckDefinition[]): Elegibilidade {
  for (const check of group) {
    const excluida = ANTICIPATED_EXCLUDED_CHECKS[check.meta.id];
    if (excluida !== undefined) {
      return { ok: false, motivo: 'regra-excluida', detalhe: `${check.meta.id}: ${excluida}` };
    }
    if (check.conditions !== undefined) {
      return {
        ok: false,
        motivo: 'condicoes',
        detalhe: `${check.meta.id}: contexto com condições próprias; a sondagem não representa a condição e fazer uma sondagem nela custa a mesma carga.`,
      };
    }
    if (check.interaction === true && !ANTICIPATED_INTERACTION_CHECKS.includes(check.meta.id)) {
      return {
        ok: false,
        motivo: 'interacao',
        detalhe: `${check.meta.id}: regra de interação fora da lista elegível; a mudança de foco ou rolagem não tem atribuição de entrada verificável.`,
      };
    }
  }
  return { ok: true };
}

/** Texto do método para a execução: elegibilidade, validações e limite honesto. */
export const ANTICIPATED_METHOD = [
  `Corrida load × prontidão ${READINESS_POLICY_VERSION}, somente em grupos elegíveis do estado loaded, com referência da sondagem (pronta e com load observado).`,
  `Elegíveis: grupos sem regra excluída e sem condições próprias; regras de interação só se estiverem na lista ${ANTICIPATED_INTERACTION_CHECKS.join(', ')}. Não elegíveis (caminho original): demais regras de interação, regras com condições (viewport, cores forçadas, movimento reduzido), estados interativos e grupos que contêm uma regra excluída.`,
  `Regras excluídas (ID: motivo): ${Object.entries(ANTICIPATED_EXCLUDED_CHECKS)
    .map(([id, motivo]) => `${id} (${motivo})`)
    .join(' ')}`,
  'Liberação antes do load: duas leituras consecutivas, a cada 500 ms, sem sinais de carregamento, com conteúdo, com impressão digital de texto/HTML e de layout idênticas à referência, sem mutação do DOM no intervalo (observador armado antes da primeira leitura), com fontes carregadas, folhas de estilo aplicadas e imagens completas, na mesma URL final, e sem evento load.',
  'Validação antes da primeira regra do grupo: sem load, mesmo documento, sem mutação desde a liberação, mesma impressão digital, layout idêntico à referência (inclui foco e rolagem) e precondições. Depois de cada regra de leitura apenas (readOnly), a mesma validação; regras não-readOnly que não são de interação podem alterar a página e são conferidas só quanto a load e documento. Qualquer falha descarta os resultados provisórios e repete o grupo inteiro pelo caminho original, em página nova.',
  `Regras de interação: a trava de navegação é armada depois da liberação e a base de layout é gravada nesse ponto, sem foco e rolagem. Durante e depois de cada regra, mudança do DOM, troca de documento ou URL, impressão digital de texto diferente, geometria ou estilo de elemento não focado diferente da base, precondições ou load invalidam. Foco ou rolagem só valem como efeito da regra quando ocorrem dentro de ${JANELA_ENTRADA_MS} ms de uma entrada de teclado ou ponteiro na mesma tarefa; foco ou rolagem fora dessa janela invalidam. Elementos que receberam foco desde a liberação não são comparados quanto à geometria.`,
  'Limite: a referência prova só o que a sondagem e a leitura antecipada observaram. Conteúdo, estilo ou efeito que chega depois da última validação e antes do fim do grupo, sem mutação do DOM nem mudança de layout observáveis, não é detectado; foco ou rolagem disparados por temporizador logo após uma entrada podem ser atribuídos à entrada; e a equivalência de tempo depende da temporização da página.',
].join(' ');

/** Função serializável: vigia mutações do documento, foco e rolagem (armada antes da primeira leitura). */
export function armarVigia(janelaMs: number): boolean {
  const w = window as unknown as { __validadorVigia?: VigiaPagina };
  w.__validadorVigia?.obs.disconnect();
  const vigia: VigiaPagina = {
    doc: document,
    n: 0,
    obs: new MutationObserver((registros) => {
      vigia.n += registros.length;
    }),
    entradaEm: Number.NEGATIVE_INFINITY,
    turno: false,
    focoExterno: 0,
    rolagemExterna: 0,
    excl: new Set<Element>(),
    divergencia: null,
  };
  vigia.obs.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  // Entrada do método (teclado ou ponteiro): o foco recebido na mesma tarefa é da entrada.
  const entrada = () => {
    vigia.entradaEm = performance.now();
    vigia.turno = true;
    setTimeout(() => {
      vigia.turno = false;
    }, 0);
  };
  for (const tipo of ['keydown', 'pointerdown', 'mousedown', 'touchstart']) {
    document.addEventListener(tipo, entrada, true);
  }
  // Divergência de layout observada durante a regra: amostra de forma síncrona em cada foco e em
  // cada ponteiro sobre elemento. Nesses eventos o estado :focus/:hover já está definido, e a leitura
  // de layout força o estilo novo; assim a mudança transitória de um elemento não focado é vista
  // mesmo que volte ao normal antes do fim da regra (um temporizador chega tarde demais).
  const amostrar = () => {
    const base = (window as unknown as { __validadorBase?: { comparar: () => string | null } })
      .__validadorBase;
    if (!base || vigia.divergencia !== null) return;
    vigia.divergencia = base.comparar();
  };
  document.addEventListener(
    'focusin',
    (evento) => {
      if (evento.target instanceof Element) vigia.excl.add(evento.target);
      if (!vigia.turno) vigia.focoExterno += 1;
      amostrar();
    },
    true,
  );
  document.addEventListener(
    'pointerover',
    (evento) => {
      // O alvo do ponteiro muda pelo próprio ponteiro: a geometria dele não é comparada.
      if (evento.target instanceof Element) vigia.excl.add(evento.target);
      amostrar();
    },
    true,
  );
  document.addEventListener(
    'scroll',
    () => {
      if (performance.now() - vigia.entradaEm > janelaMs) vigia.rolagemExterna += 1;
    },
    true,
  );
  w.__validadorVigia = vigia;
  return true;
}

interface VigiaPagina {
  doc: Document;
  n: number;
  obs: MutationObserver;
  /** performance.now() da última entrada de teclado ou ponteiro. */
  entradaEm: number;
  /** Há entrada na tarefa atual (o foco vindo de uma entrada acontece nela). */
  turno: boolean;
  /** Foco recebido sem entrada na mesma tarefa, desde o armamento. */
  focoExterno: number;
  /** Rolagem fora da janela de entrada, desde o armamento. */
  rolagemExterna: number;
  /** Elementos que receberam foco desde o armamento: a geometria deles não é comparada. */
  excl: Set<Element>;
  /** Primeira divergência de layout de elemento não focado observada durante a regra. */
  divergencia: string | null;
}

export interface EstadoVigia {
  /** Mutações contadas desde o armamento; -1 quando a vigia não existe (documento novo). */
  mutacoes: number;
  mesmoDocumento: boolean;
  /** readyState "complete" precede o evento load: true significa que o load já começou. */
  carregou: boolean;
  focoExterno: number;
  rolagemExterna: number;
}

/** Função serializável: lê o contador da vigia e o estado de carregamento. */
export function estadoVigia(): EstadoVigia {
  const w = window as unknown as { __validadorVigia?: VigiaPagina };
  const vigia = w.__validadorVigia;
  const carregou = document.readyState === 'complete';
  if (!vigia) {
    return { mutacoes: -1, mesmoDocumento: false, carregou, focoExterno: 0, rolagemExterna: 0 };
  }
  vigia.n += vigia.obs.takeRecords().length;
  return {
    mutacoes: vigia.n,
    mesmoDocumento: vigia.doc === document,
    carregou,
    focoExterno: vigia.focoExterno,
    rolagemExterna: vigia.rolagemExterna,
  };
}

export type ResultadoBase =
  | { ok: true }
  | { ok: false; motivo: 'foco-externo' | 'rolagem-externa' | 'layout'; detalhe: string };

/**
 * Função serializável. Com `capturar`, grava a base de layout (geometria em coordenadas de
 * documento, exceto fixed e sticky, e estilos relevantes) e as contagens de foco e rolagem externos,
 * no estado já validado, e uma função de comparação que a vigia também usa durante a regra.
 * Sem `capturar`, confere: nenhum foco ou rolagem ocorreu fora de uma entrada, nenhuma divergência
 * foi observada durante a regra e o estado atual não tem elemento não focado diferente da base.
 * Elementos que receberam foco ou ponteiro desde o armamento não são comparados.
 */
export function baseRelativa(args: { capturar: boolean; max: number }): ResultadoBase {
  const w = window as unknown as {
    __validadorVigia?: VigiaPagina;
    __validadorBase?: {
      comparar: () => string | null;
      focoExterno: number;
      rolagemExterna: number;
    };
  };
  const vigia = w.__validadorVigia;
  if (!vigia) return { ok: false, motivo: 'layout', detalhe: 'vigia ausente' };
  const sig = (el: Element): string => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const fixo = s.position === 'fixed' || s.position === 'sticky';
    const x = fixo ? r.left : r.left + window.scrollX;
    const y = fixo ? r.top : r.top + window.scrollY;
    return [
      el.localName,
      x.toFixed(1),
      y.toFixed(1),
      r.width.toFixed(1),
      r.height.toFixed(1),
      s.display,
      s.visibility,
      s.position,
      s.opacity,
      s.color,
      s.backgroundColor,
      s.fontFamily,
      s.fontSize,
      s.fontWeight,
      s.lineHeight,
      s.letterSpacing,
      s.wordSpacing,
      s.outlineStyle,
      s.transform,
      s.borderTopWidth,
      s.paddingTop,
    ].join('|');
  };
  if (args.capturar) {
    if (document.activeElement) vigia.excl.add(document.activeElement);
    const els = Array.from(document.body.getElementsByTagName('*')).slice(0, args.max);
    const sigs = els.map(sig);
    const comparar = (): string | null => {
      for (let i = 0; i < els.length; i += 1) {
        const el = els[i] as Element;
        if (vigia.excl.has(el)) continue;
        if (!el.isConnected) return 'elemento não focado removido';
        if (sig(el) !== sigs[i]) {
          const nome = `${el.localName}${el.id ? `#${el.id}` : ''}`.slice(0, 60);
          return `geometria ou estilo de elemento não focado mudou (${nome})`;
        }
      }
      return null;
    };
    w.__validadorBase = {
      comparar,
      focoExterno: vigia.focoExterno,
      rolagemExterna: vigia.rolagemExterna,
    };
    return { ok: true };
  }
  const base = w.__validadorBase;
  if (!base) return { ok: false, motivo: 'layout', detalhe: 'base de layout ausente' };
  if (vigia.focoExterno > base.focoExterno) {
    return {
      ok: false,
      motivo: 'foco-externo',
      detalhe: 'foco recebido sem entrada de teclado ou ponteiro',
    };
  }
  if (vigia.rolagemExterna > base.rolagemExterna) {
    return {
      ok: false,
      motivo: 'rolagem-externa',
      detalhe: 'rolagem fora da janela de entrada de teclado ou ponteiro',
    };
  }
  const durante = vigia.divergencia ?? base.comparar();
  if (durante !== null) return { ok: false, motivo: 'layout', detalhe: durante };
  return { ok: true };
}

export interface Precondicoes {
  ok: boolean;
  pendencias: string[];
}

/**
 * Função serializável: recursos que afetam geometria, contraste e axe precisam estar prontos.
 * Imagens lazy fora da área visível (ou sem caixa) não contam.
 */
export function precondicoesPagina(): Precondicoes {
  const pendencias: string[] = [];
  if (document.fonts.status !== 'loaded') pendencias.push('fontes em carregamento');
  const altura = window.innerHeight;
  const imagemPendente = Array.from(document.images).some((img) => {
    if (img.complete) return false;
    if (img.loading === 'lazy') {
      const r = img.getBoundingClientRect();
      if (r.width === 0 || r.bottom < 0 || r.top > altura) return false;
    }
    return true;
  });
  if (imagemPendente) pendencias.push('imagem incompleta');
  const folhaPendente = Array.from(document.querySelectorAll('link[rel~="stylesheet"]')).some(
    (el) => {
      const link = el as HTMLLinkElement;
      return !link.disabled && link.sheet === null;
    },
  );
  if (folhaPendente) pendencias.push('folha de estilo pendente');
  return { ok: pendencias.length === 0, pendencias };
}

export type ResultadoAceite =
  | { ok: true; mutacoesAceitas: number; leituras: number }
  | { ok: false; motivo: 'load-venceu' | 'prazo' | 'navegacao'; detalhe: string; leituras: number };

/**
 * Libera a recarga antes do load: duas leituras consecutivas limpas, idênticas à referência, sem
 * mutação entre elas. Termina antes do load (aceita), quando o load dispara, na navegação ou no prazo
 * da graça. Nunca lança por causa do conteúdo do site.
 */
export async function aceitarAntecipada(
  page: Page,
  referencia: ProbeReference,
  opcoes: { loadFired: () => boolean; deadlineAt: number; graceMs: number },
): Promise<ResultadoAceite> {
  const falha = (
    motivo: 'load-venceu' | 'prazo' | 'navegacao',
    detalhe: string,
    leituras: number,
  ): ResultadoAceite => ({ ok: false, motivo, detalhe, leituras });
  try {
    await page.evaluate(armarVigia, JANELA_ENTRADA_MS);
  } catch (error) {
    return falha('navegacao', `vigia não armada: ${String(error).slice(0, 120)}`, 0);
  }
  let streak = 0;
  let ultimaMutacao: number | null = null;
  let leituras = 0;
  for (;;) {
    if (opcoes.loadFired()) {
      return falha('load-venceu', 'o evento load disparou antes da liberação', leituras);
    }
    if (performance.now() >= opcoes.deadlineAt) {
      return falha(
        'prazo',
        `sem duas leituras limpas antes do prazo da graça (${opcoes.graceMs} ms)`,
        leituras,
      );
    }
    let amostra;
    let estado: EstadoVigia;
    let pre: Precondicoes;
    try {
      amostra = await page.evaluate(readinessSampleInPage, {
        loading: LOADING_TEXT.source,
        small: SMALL_PAGE_TEXT,
        share: DOMINANT_TEXT_SHARE,
        layoutMax: LAYOUT_MAX_ELEMENTS,
      });
      estado = await page.evaluate(estadoVigia);
      pre = await page.evaluate(precondicoesPagina);
    } catch (error) {
      return falha(
        'navegacao',
        `leitura antecipada interrompida: ${String(error).slice(0, 120)}`,
        leituras,
      );
    }
    leituras += 1;
    if (estado.carregou || opcoes.loadFired()) {
      return falha('load-venceu', 'o load começou durante a leitura antecipada', leituras);
    }
    if (estado.mutacoes < 0 || !estado.mesmoDocumento || page.url() !== referencia.finalUrl) {
      return falha('navegacao', 'documento ou URL final diferente da sondagem', leituras);
    }
    const mudou = ultimaMutacao !== null && estado.mutacoes !== ultimaMutacao;
    ultimaMutacao = estado.mutacoes;
    const limpa = amostra.signals.length === 0 && (amostra.textLength > 0 || amostra.semantic > 0);
    const igual =
      amostra.fingerprint === referencia.fingerprint && amostra.layout === referencia.layout;
    const boa = limpa && igual && pre.ok && !mudou;
    streak = boa ? streak + 1 : 0;
    if (streak >= 2) return { ok: true, mutacoesAceitas: estado.mutacoes, leituras };
    await page.waitForTimeout(READINESS_INTERVAL_MS);
  }
}

export type MotivoInvalidacao =
  | 'load-disparado'
  | 'documento'
  | 'mutacao'
  | 'layout'
  | 'precondicao'
  | 'foco-externo'
  | 'rolagem-externa';

export type ResultadoChecagem =
  { ok: true } | { ok: false; motivo: MotivoInvalidacao; detalhe: string };

/**
 * Validação em um ponto do grupo. Sempre: load não disparado, mesmo documento e URL. Completa:
 * também mutações desde a liberação e impressão digital de texto/HTML idêntica à referência.
 * No modo `absoluto` (antes da primeira regra, ou em grupos sem interação), o layout completo é
 * comparado à referência, com foco e rolagem. No modo `relativo` (depois de uma regra de
 * interação), foco e rolagem podem ter mudado pela entrada da regra: o layout é conferido contra a
 * base gravada na liberação, sem os elementos que receberam foco.
 */
export async function checarAntecipada(
  page: Page,
  referencia: ProbeReference,
  aceite: { mutacoesAceitas: number },
  completa: boolean,
  modo: 'absoluto' | 'relativo' = 'absoluto',
): Promise<ResultadoChecagem> {
  let estado: EstadoVigia;
  try {
    estado = await page.evaluate(estadoVigia);
  } catch (error) {
    return { ok: false, motivo: 'documento', detalhe: String(error).slice(0, 120) };
  }
  if (estado.carregou) {
    return { ok: false, motivo: 'load-disparado', detalhe: 'o load disparou durante o grupo' };
  }
  if (estado.mutacoes < 0 || !estado.mesmoDocumento || page.url() !== referencia.finalUrl) {
    return { ok: false, motivo: 'documento', detalhe: 'documento ou URL final mudou' };
  }
  if (!completa) return { ok: true };
  if (estado.mutacoes !== aceite.mutacoesAceitas) {
    return {
      ok: false,
      motivo: 'mutacao',
      detalhe: `${estado.mutacoes - aceite.mutacoesAceitas} mutação(ões) do DOM desde a liberação`,
    };
  }
  const amostra = await page.evaluate(readinessSampleInPage, {
    loading: LOADING_TEXT.source,
    small: SMALL_PAGE_TEXT,
    share: DOMINANT_TEXT_SHARE,
    layoutMax: LAYOUT_MAX_ELEMENTS,
  });
  if (amostra.fingerprint !== referencia.fingerprint) {
    return { ok: false, motivo: 'mutacao', detalhe: 'impressão digital de texto/HTML diferente' };
  }
  if (modo === 'absoluto') {
    if (amostra.layout !== referencia.layout) {
      return {
        ok: false,
        motivo: 'layout',
        detalhe: 'geometria, estilo, foco ou rolagem diferentes',
      };
    }
  } else {
    const base = await page.evaluate(baseRelativa, { capturar: false, max: LAYOUT_MAX_ELEMENTS });
    if (!base.ok) return { ok: false, motivo: base.motivo, detalhe: base.detalhe };
  }
  const pre = await page.evaluate(precondicoesPagina);
  if (!pre.ok) {
    return { ok: false, motivo: 'precondicao', detalhe: pre.pendencias.join('; ') };
  }
  return { ok: true };
}
