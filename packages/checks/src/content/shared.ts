import {
  AccessibilitySnapshot,
  truncateText,
  type CheckContext,
  type ElementInfo,
} from '@validador/core';

/** Captura a árvore de acessibilidade, executa e libera a sessão CDP. */
export async function withAccessibility<T>(
  ctx: CheckContext,
  fn: (snapshot: AccessibilitySnapshot) => Promise<T>,
): Promise<T> {
  const snapshot = await AccessibilitySnapshot.capture(ctx.page);
  try {
    return await fn(snapshot);
  } finally {
    await snapshot.dispose();
  }
}

/** Normaliza um nome acessível para comparação com listas (minúsculas, sem pontuação final). */
export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[\s.:;,!?…»›>→]+$/u, '')
    .trim();
}

/** Textos genéricos de link (lista configurável do catálogo M1 v3, em pt-BR e en). */
export const GENERIC_LINK_TEXTS: readonly string[] = [
  'clique aqui',
  'clique',
  'saiba mais',
  'leia mais',
  'aqui',
  'mais',
  'detalhes',
  'veja mais',
  'ver mais',
  'acesse',
  'link',
  'click here',
  'read more',
  'learn more',
  'more',
  'here',
  'details',
];

/** Nomes genéricos de imagem quando isolados. */
export const GENERIC_IMAGE_NAMES: readonly string[] = [
  'imagem',
  'foto',
  'fotografia',
  'figura',
  'banner',
  'logo',
  'logotipo',
  'ícone',
  'icone',
  'image',
  'img',
  'picture',
  'photo',
  'icon',
  'graphic',
];

/** Nome que parece nome de arquivo (extensão de imagem ou padrões de câmera). */
export function looksLikeFileName(name: string): boolean {
  return (
    /\.(jpe?g|png|gif|webp|svg|avif|bmp|tiff?)$/i.test(name.trim()) ||
    /^(img|dsc|dscn|pxl|photo|image)[-_]?\d{3,}/i.test(name.trim())
  );
}

export function elementEvidence(
  info: ElementInfo,
  extra: {
    reproductionStep: string;
    measurement?: { name: string; value: string | number | boolean | null };
  },
) {
  return {
    selector: info.selector,
    html: info.startTag,
    reproductionStep: extra.reproductionStep,
    ...(extra.measurement ? { measurement: extra.measurement } : {}),
  };
}

export const shortText = (text: string, max = 120) => truncateText(text, max).text;
