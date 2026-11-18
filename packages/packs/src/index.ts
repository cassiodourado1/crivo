/**
 * Módulos opcionais por segmento. M6 (primeira parte): pacote educacional, ativado por
 * --pacote educacao na CLI. Nenhum pacote altera as regras de produção.
 */
export {
  createEducacaoChecks,
  INSCRICAO,
  LOGIN,
  NBR_EDUCACAO,
  NBR_EDUCACAO_LIMITES,
  PDF_LIMITS,
  pdfTarget,
  VIDEO_HOSTS,
  VIDEO_HOSTS_VERSION,
} from './educacao/regras.js';
export {
  readPdfSignals,
  PDF_READ_LIMITS,
  type PdfSignals,
  type PdfReadLimits,
} from './educacao/pdf.js';
export { downloadLimited, type DownloadResult } from './educacao/download.js';
export { EMAG_31, EMAG_FONTE, type CoberturaEmag, type RecomendacaoEmag } from './educacao/emag.js';
export type { EducacaoOptions } from './educacao/shared.js';
export { renderEmagMarkdown } from './educacao/docs.js';

export const PACKS = ['educacao'] as const;
export type PackId = (typeof PACKS)[number];
