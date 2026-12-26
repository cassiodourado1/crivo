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

const GENERIC_LINK_SET = new Set(GENERIC_LINK_TEXTS);

/**
 * Palavras que não descrevem destino: verbos de chamada, conectivos e
 * substantivos vazios ("assunto", "informações", "página").
 */
const GENERIC_LINK_FILLER: ReadonlySet<string> = new Set(
  (
    'clique aqui saiba leia veja ver acesse acessar mais detalhes detalhe informacoes ' +
    'sobre o a os as um uma isso isto assunto tema para saber conhecer agora ja neste ' +
    'nesta pagina link conteudo read learn click here more details about this now ' +
    'information info'
  ).split(' '),
);

/** Núcleo genérico: sem uma destas, o nome não é chamada vazia. */
const GENERIC_LINK_CORE: ReadonlySet<string> = new Set(
  (
    'clique saiba leia veja ver acesse acessar mais detalhes detalhe informacoes link ' +
    'read learn click more details information info'
  ).split(' '),
);

/**
 * Nome de link genérico, isolado ou só com qualificador vazio
 * ("Saiba mais sobre o assunto", "Ver mais detalhes", "Mais informações").
 * Qualquer palavra descritiva preserva o nome ("Saiba mais sobre o plano").
 */
export function isGenericLinkName(name: string): boolean {
  const normalized = normalizeName(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (GENERIC_LINK_SET.has(normalized)) return true;
  const tokens = normalized.split(' ');
  return (
    tokens.length > 1 &&
    tokens.every((token) => GENERIC_LINK_FILLER.has(token)) &&
    tokens.some((token) => GENERIC_LINK_CORE.has(token))
  );
}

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

/** Qualificadores que não descrevem conteúdo quando seguem um nome genérico de imagem. */
const GENERIC_IMAGE_QUALIFIERS: ReadonlySet<string> = new Set([
  'principal',
  'promocional',
  'ilustrativa',
  'ilustrativo',
  'decorativa',
  'decorativo',
  'de capa',
  'da capa',
  'de destaque',
  'em destaque',
  'hero',
  'main',
  'promotional',
  'illustrative',
  'decorative',
]);

/**
 * Nome de imagem genérico isolado ou seguido só de qualificador genérico
 * (ex.: "Banner Principal", visto em carrossel de e-commerce). Qualquer
 * palavra descritiva além disso preserva o nome (ex.: "Banner da campanha").
 */
export function isGenericImageName(name: string): boolean {
  const normalized = normalizeName(name);
  if (GENERIC_IMAGE_NAMES.includes(normalized)) return true;
  const [head, ...rest] = normalized.split(' ');
  return (
    head !== undefined &&
    GENERIC_IMAGE_NAMES.includes(head) &&
    GENERIC_IMAGE_QUALIFIERS.has(rest.join(' '))
  );
}

/** Nome que parece nome de arquivo (extensão de imagem ou padrões de câmera). */
/**
 * Nome que parece nome de arquivo: extensão de imagem, padrões de câmera ou
 * slug sem espaços com dois ou mais separadores (ex.: "banner_monte_seu_pc",
 * "foto-produto-final"). Um separador só preserva nomes legítimos como
 * "Wi-Fi" e "Coca-Cola"; nome com espaços é texto, não slug.
 */
export function looksLikeFileName(name: string): boolean {
  const trimmed = name.trim();
  return (
    /\.(jpe?g|png|gif|webp|svg|avif|bmp|tiff?)$/i.test(trimmed) ||
    /^(img|dsc|dscn|pxl|photo|image)[-_]?\d{3,}/i.test(trimmed) ||
    /^[a-z0-9]+(?:[-_][a-z0-9]+){2,}$/.test(trimmed)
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
