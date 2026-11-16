/**
 * Contrato 0.1.0 congelado (M0). Usado somente para ler e migrar arquivos
 * antigos. Não alterar: qualquer mudança aqui reinterpretaria dados históricos.
 */
export {
  AuditRunSchema as AuditRunSchemaV010,
  SCHEMA_VERSION as SCHEMA_VERSION_V010,
  type AuditRun as AuditRunV010,
} from './findings.js';
export type { CheckMeta as CheckMetaV010 } from './check-meta.js';
export type { UnitResult as UnitResultV010 } from './result.js';
