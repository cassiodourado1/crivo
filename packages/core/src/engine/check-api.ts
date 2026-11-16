import type { Page } from 'playwright';
import { z } from 'zod';
import type { AssertionCheckMeta, InformationalCheckMeta } from '../contracts/check-meta.js';
import {
  AssertionStatusSchema,
  HTML_SNIPPET_MAX,
  InformationalStatusSchema,
  MeasurementSchema,
} from '../contracts/result.js';
import type { ViewportSpec } from '../contracts/findings.js';

/** Contexto entregue a uma regra para uma unidade de execução. */
export interface CheckContext {
  /** Página já carregada no estado da unidade. Conteúdo é não confiável. */
  readonly page: Page;
  readonly unitId: string;
  readonly pageId: string;
  readonly stateId: string;
  readonly viewport: ViewportSpec;
  readonly requestedUrl: string;
  readonly finalUrl: string;
}

/**
 * Evidência informada pela regra. URL, viewport, estado e passos básicos de
 * reprodução são preenchidos pelo motor.
 */
export const EvidenceInputSchema = z.strictObject({
  selector: z.string().min(1).optional(),
  /** Texto bruto; o motor trunca para HTML_SNIPPET_MAX caracteres. */
  html: z.string().optional(),
  measurement: MeasurementSchema.optional(),
  threshold: z.string().min(1).optional(),
  /** Passo específico da regra, acrescentado à reprodução padrão. */
  reproductionStep: z.string().min(1),
  suggestion: z.string().min(1).optional(),
});
export type EvidenceInput = z.infer<typeof EvidenceInputSchema>;

export const OccurrenceInputSchema = z.strictObject({
  message: z.string().min(1),
  evidence: EvidenceInputSchema,
});
export type OccurrenceInput = z.infer<typeof OccurrenceInputSchema>;

const outcomeBase = {
  reason: z.string().min(1),
  evidence: z.array(EvidenceInputSchema).default([]),
  occurrences: z.array(OccurrenceInputSchema).default([]),
};

export const AssertionOutcomeSchema = z.strictObject({
  ...outcomeBase,
  status: AssertionStatusSchema,
});
export const InformationalOutcomeSchema = z.strictObject({
  ...outcomeBase,
  status: InformationalStatusSchema,
});

export type AssertionOutcome = z.input<typeof AssertionOutcomeSchema>;
export type InformationalOutcome = z.input<typeof InformationalOutcomeSchema>;

export interface AssertionCheck {
  readonly meta: AssertionCheckMeta;
  run(ctx: CheckContext): Promise<AssertionOutcome>;
}

export interface InformationalCheck {
  readonly meta: InformationalCheckMeta;
  run(ctx: CheckContext): Promise<InformationalOutcome>;
}

export type CheckDefinition = AssertionCheck | InformationalCheck;

export function truncateText(
  text: string,
  max: number = HTML_SNIPPET_MAX,
): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  return { text: `${text.slice(0, max - 1)}…`, truncated: true };
}
