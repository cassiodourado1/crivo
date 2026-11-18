import { z } from 'zod';

/**
 * Contrato do diagnostico.json (M8). Módulo independente da acessibilidade: não altera o
 * findings.json, a cobertura nem a avaliação WCAG. Não há nota nem estimativa de horas.
 */
export const DIAGNOSTICO_SCHEMA_VERSION = 'diagnostico-0.1.0';

export const ModuloSchema = z.enum([
  'seguranca',
  'email',
  'privacidade',
  'seo',
  'tracking',
  'ecommerce',
]);
export type Modulo = z.infer<typeof ModuloSchema>;

/**
 * aprovado/reprovado: a verificação concluiu sobre o que o método mede.
 * revisar: indício que exige conferência humana. observado: informação descritiva (não é
 * aprovação nem falha). nao-aplicavel: não havia o que verificar. nao-verificado: não foi
 * possível medir (com motivo).
 */
export const StatusSchema = z.enum([
  'aprovado',
  'reprovado',
  'revisar',
  'observado',
  'nao-aplicavel',
  'nao-verificado',
]);
export type Status = z.infer<typeof StatusSchema>;

export const SeveridadeSchema = z.enum(['importante', 'a-melhorar', 'informativo']);
export type Severidade = z.infer<typeof SeveridadeSchema>;

export const VerificacaoSchema = z.strictObject({
  id: z.string().regex(/^[a-z]+(?:-[a-z0-9]+)+$/),
  modulo: ModuloSchema,
  titulo: z.string().min(1),
  metodo: z.string().min(1),
  /** Por que importa, em linguagem de leigo. */
  impacto: z.string().min(1),
  versao: z.string().regex(/^\d+\.\d+\.\d+$/),
  /** Só sites brasileiros (critério de mercado ou legislação local). */
  somenteBrasil: z.boolean(),
  referencias: z.array(z.strictObject({ titulo: z.string().min(1), url: z.url() })),
});
export type Verificacao = z.infer<typeof VerificacaoSchema>;

export const ResultadoSchema = z.strictObject({
  checkId: z.string().min(1),
  modulo: ModuloSchema,
  /** Página do resultado, ou null quando é do site (DNS, robots.txt, certificado). */
  pageId: z.string().nullable(),
  status: StatusSchema,
  severidade: SeveridadeSchema,
  confianca: z.enum(['confirmado', 'provavel']),
  mensagem: z.string().min(1),
  evidencia: z.array(z.string().max(600)).max(30),
  sugestao: z.string().nullable(),
});
export type Resultado = z.infer<typeof ResultadoSchema>;

export const PaginaSchema = z.strictObject({
  pageId: z.string().min(1),
  url: z.string().min(1),
  finalUrl: z.string().nullable(),
  status: z.enum(['carregada', 'falhou']),
  motivo: z.string().nullable(),
  tipo: z.enum(['produto', 'outra']),
});

export const ContextoSchema = z.strictObject({
  pais: z.enum(['BR', 'outro']),
  sinais: z.array(z.string()),
  plataforma: z.string().nullable(),
});
export type Contexto = z.infer<typeof ContextoSchema>;

export const DiagnosticoRunSchema = z.strictObject({
  schemaVersion: z.literal(DIAGNOSTICO_SCHEMA_VERSION),
  runId: z.string().min(1),
  createdAt: z.iso.datetime(),
  tool: z.strictObject({ name: z.string(), version: z.string(), browser: z.string() }),
  target: z.strictObject({ origin: z.string().min(1) }),
  contexto: ContextoSchema,
  paginas: z.array(PaginaSchema).min(1),
  verificacoes: z.array(VerificacaoSchema),
  resultados: z.array(ResultadoSchema),
  limitacoes: z.array(z.string().min(1)),
});
export type DiagnosticoRun = z.infer<typeof DiagnosticoRunSchema>;

export function parseDiagnostico(data: unknown): DiagnosticoRun {
  return DiagnosticoRunSchema.parse(data);
}
