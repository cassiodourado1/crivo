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
};

export type Elegibilidade =
  | { ok: true }
  | { ok: false; motivo: 'interacao' | 'condicoes' | 'regra-excluida'; detalhe: string };

/**
 * Elegibilidade por grupo inteiro. Grupos de interação (teclado, foco, ponteiro) e grupos com
 * condições próprias (viewport, cores forçadas, movimento reduzido) não entram: ver ANTICIPATED_METHOD.
 */
export function anticipatedEligibility(group: readonly CheckDefinition[]): Elegibilidade {
  for (const check of group) {
    if (check.interaction === true) {
      return {
        ok: false,
        motivo: 'interacao',
        detalhe: `${check.meta.id}: regra de interação; mudança de foco ou rolagem feita pela própria regra não se distingue de mudança espontânea sem atribuição de entrada.`,
      };
    }
    if (check.conditions !== undefined) {
      return {
        ok: false,
        motivo: 'condicoes',
        detalhe: `${check.meta.id}: contexto com condições próprias; a sondagem não representa a condição e fazer uma sondagem nela custa a mesma carga.`,
      };
    }
    const excluida = ANTICIPATED_EXCLUDED_CHECKS[check.meta.id];
    if (excluida !== undefined) {
      return { ok: false, motivo: 'regra-excluida', detalhe: `${check.meta.id}: ${excluida}` };
    }
  }
  return { ok: true };
}

/** Texto do método para a execução: exclusões, validações e limite honesto. */
export const ANTICIPATED_METHOD = [
  `Corrida load × prontidão ${READINESS_POLICY_VERSION}, somente em grupos elegíveis do estado loaded, com referência da sondagem (pronta e com load observado).`,
  'Elegíveis: grupos sem interação, sem condições próprias e sem regra excluída. Não elegíveis (caminho original): regras de interação (teclado, foco, ponteiro), regras com condições (viewport, cores forçadas, movimento reduzido), estados interativos e grupos que contêm uma regra excluída.',
  `Regras excluídas (ID: motivo): ${Object.entries(ANTICIPATED_EXCLUDED_CHECKS)
    .map(([id, motivo]) => `${id} (${motivo})`)
    .join(' ')}`,
  'Liberação antes do load: duas leituras consecutivas, a cada 500 ms, sem sinais de carregamento, com conteúdo, com impressão digital de texto/HTML e de layout idênticas à referência, sem mutação do DOM no intervalo (observador armado antes da primeira leitura), com fontes carregadas, folhas de estilo aplicadas e imagens completas, na mesma URL final, e sem evento load.',
  'Validação antes da primeira regra do grupo: sem load, mesmo documento, sem mutação desde a liberação, mesma impressão digital e precondições. Depois de cada regra de leitura apenas (readOnly), a mesma validação; regras não-readOnly podem alterar a página e são conferidas só quanto a load e documento. Qualquer falha descarta os resultados provisórios e repete o grupo inteiro pelo caminho original, em página nova.',
  'Limite: a referência prova só o que a sondagem e a leitura antecipada observaram. Conteúdo, estilo ou efeito que chega depois da última validação e antes do fim do grupo, sem mutação do DOM nem mudança de layout observáveis, não é detectado; e a equivalência de tempo depende da temporização da página.',
].join(' ');

/** Função serializável: vigia mutações do documento (armada antes da primeira leitura). */
export function armarVigia(): boolean {
  const w = window as unknown as {
    __validadorVigia?: { doc: Document; n: number; obs: MutationObserver };
  };
  w.__validadorVigia?.obs.disconnect();
  const vigia = {
    doc: document,
    n: 0,
    obs: new MutationObserver((registros) => {
      vigia.n += registros.length;
    }),
  };
  vigia.obs.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  w.__validadorVigia = vigia;
  return true;
}

export interface EstadoVigia {
  /** Mutações contadas desde o armamento; -1 quando a vigia não existe (documento novo). */
  mutacoes: number;
  mesmoDocumento: boolean;
  /** readyState "complete" precede o evento load: true significa que o load já começou. */
  carregou: boolean;
}

/** Função serializável: lê o contador da vigia e o estado de carregamento. */
export function estadoVigia(): EstadoVigia {
  const w = window as unknown as {
    __validadorVigia?: { doc: Document; n: number; obs: MutationObserver };
  };
  const vigia = w.__validadorVigia;
  const carregou = document.readyState === 'complete';
  if (!vigia) return { mutacoes: -1, mesmoDocumento: false, carregou };
  vigia.n += vigia.obs.takeRecords().length;
  return { mutacoes: vigia.n, mesmoDocumento: vigia.doc === document, carregou };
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
    await page.evaluate(armarVigia);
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
  'load-disparado' | 'documento' | 'mutacao' | 'layout' | 'precondicao';

export type ResultadoChecagem =
  { ok: true } | { ok: false; motivo: MotivoInvalidacao; detalhe: string };

/**
 * Validação em um ponto do grupo. Sempre: load não disparado, mesmo documento e URL. Completa
 * (antes da primeira regra e depois de regras de leitura): também mutações desde a liberação,
 * impressão digital de texto/HTML e de layout idênticas à referência e precondições de recursos.
 */
export async function checarAntecipada(
  page: Page,
  referencia: ProbeReference,
  aceite: { mutacoesAceitas: number },
  completa: boolean,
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
  if (amostra.layout !== referencia.layout) {
    return {
      ok: false,
      motivo: 'layout',
      detalhe: 'geometria, estilo, foco ou rolagem diferentes',
    };
  }
  const pre = await page.evaluate(precondicoesPagina);
  if (!pre.ok) {
    return { ok: false, motivo: 'precondicao', detalhe: pre.pendencias.join('; ') };
  }
  return { ok: true };
}
