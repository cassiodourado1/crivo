/**
 * Utilidades de segurança do relatório. Todo dado vindo do findings.json (e, portanto, do
 * site auditado) é não confiável: só vira texto (interpolação do Vue, que escapa), URLs só
 * viram link quando são http(s) e caminhos de captura só são aceitos num formato fixo.
 */

/** Devolve a URL normalizada se for http(s); caso contrário null (renderizar como texto). */
export function safeHref(value: string | null | undefined): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  return url.href;
}

/** Caminhos de captura aceitos: `capturas/<nome>.png`, sem barra, `..` nem esquema. */
export const CAPTURE_PATH = /^capturas\/[A-Za-z0-9][A-Za-z0-9._-]{0,200}\.png$/;

export function safeCapturePath(value: string | null | undefined): string | null {
  if (!value || !CAPTURE_PATH.test(value) || value.includes('..')) return null;
  return value;
}

/** Cor hexadecimal #rrggbb; qualquer outra coisa é recusada (evita injeção em CSS). */
export function safeHexColor(value: unknown): string | null {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : null;
}

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (lin[0] ?? 0) + 0.7152 * (lin[1] ?? 0) + 0.0722 * (lin[2] ?? 0);
}

/** Razão de contraste WCAG entre duas cores #rrggbb. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Lê largura e altura do cabeçalho IHDR de um PNG; null se não for PNG válido. */
export function pngSize(buf: Uint8Array): { width: number; height: number } | null {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < 24 || sig.some((b, i) => buf[i] !== b)) return null;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width > 0 && height > 0 && width < 100_000 && height < 100_000 ? { width, height } : null;
}
