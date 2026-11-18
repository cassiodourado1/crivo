import type { AssertionCheckMeta, CheckFamily, InformationalCheckMeta } from '@validador/core';
import { EMAG_31, EMAG_FONTE } from './emag.js';

/** Opções do pacote educacional (catálogo M6, D1 e D7). */
export interface EducacaoOptions {
  /** Autoriza baixar PDFs da mesma origem em memória (exceção restrita ao AGENTS.md; D1). */
  inspecionarPdf?: boolean;
  /** O usuário informa que a instituição é pública federal (padrão federal do eMAG; D7). */
  instituicaoFederal?: boolean;
  /** Proxy de saída (servidor do M7): o download de PDF passa por ele, com os bloqueios de SSRF. */
  egressProxy?: string | undefined;
  /** Só para testes: limites menores da inspeção de PDF. */
  pdfLimits?: Partial<{
    maxPorExecucao: number;
    maxBytes: number;
    timeoutMs: number;
    maxRedirects: number;
  }>;
}

/** Referência a uma recomendação do eMAG 3.1 (título conferido na fonte oficial). */
export function emagRef(n: string): { title: string; url: string } {
  const rec = EMAG_31.find((r) => r.n === n);
  if (!rec) throw new Error(`Recomendação eMAG ${n} inexistente na tabela 3.1.`);
  return {
    title: `eMAG ${EMAG_FONTE.versao} — Recomendação ${rec.n}: ${rec.titulo}`,
    url: EMAG_FONTE.url,
  };
}

export const understanding = (slug: string, title: string) => ({
  title: `WCAG 2.2 — Compreendendo o critério ${title}`,
  url: `https://www.w3.org/WAI/WCAG22/Understanding/${slug}.html`,
});

export const PACK_NOTE =
  'Pacote educacional (opcional, ativado por --pacote educacao). Somente páginas públicas: sem login, sem cadastro e sem envio de formulários.';

type AssertionFields = Pick<
  AssertionCheckMeta,
  | 'id'
  | 'title'
  | 'description'
  | 'method'
  | 'wcag'
  | 'severity'
  | 'confidence'
  | 'automationLevel'
  | 'references'
  | 'applicability'
  | 'exceptions'
  | 'manualReview'
> & { family: CheckFamily; version?: string };

export function eduAssertion(fields: AssertionFields): AssertionCheckMeta {
  const { version = '1.0.0', ...rest } = fields;
  return {
    ...rest,
    kind: 'assertion',
    normative: 'wcag',
    nbr: [],
    aggregator: false,
    version,
  };
}

type InformationalFields = Pick<
  InformationalCheckMeta,
  | 'id'
  | 'title'
  | 'description'
  | 'method'
  | 'confidence'
  | 'references'
  | 'applicability'
  | 'manualReview'
> & { family: CheckFamily };

export function eduInformational(fields: InformationalFields): InformationalCheckMeta {
  return {
    ...fields,
    kind: 'informational',
    normative: 'best-practice',
    wcag: [],
    nbr: [],
    version: '1.0.0',
    exceptions: ['observed não é violação nem aprovação; é informação descritiva.'],
  };
}
