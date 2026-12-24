import { z } from 'zod';
import { CheckIdSchema, SemverSchema } from '../contracts/check-meta.js';
import { SCHEMA_VERSION } from '../contracts/findings.js';

/*
 * Três versões independentes: esquema do comparison.json, política de comparação (normalização,
 * redação, prova mínima e decisões) e mapa de compatibilidade (equivalências de versão de regra
 * revisadas). Mudar qualquer uma delas não altera as outras.
 */
export const VERSAO_ESQUEMA_COMPARACAO = '1.1.0';
/**
 * 1.1.0: o artefato passa a redigir URLs (query, fragmento, credenciais e dados sensíveis no caminho).
 * 1.2.0: o ambiente publica só o campo divergente e, para o valor, só formato estritamente permitido
 * (ver FORMATO_VALOR_AMBIENTE). A decisão de comparabilidade continua usando os valores completos.
 * 1.3.0: a redação do caminho cobre segredo com hífen (secret-1234567890-abcd, marcado como
 * redigido-segredo) e telefone com hífen e prefixo (telefone-1191234-5678 → telefone-redigido-telefone),
 * também com hífen codificado (telefone%2D1191234%2D5678 → telefone%2Dredigido-telefone).
 * Na 1.2.0 esses segmentos saíam intactos.
 * 1.4.0: páginas que só diferem pela query deixam de ser recusadas e recebem alias público
 * (`<caminho>/~variante-N`, sufixo de apresentação); colisões por fragmento, por caminho ou mistas
 * continuam recusadas. Os aliases são numerados pela ordem do par, sem entrar na query.
 * 1.5.0: CPF formatado (ddd.ddd.ddd-dd) dentro de um trecho com outros caracteres, como
 * catalogo-2026-123.456.789-00.foo, sai como redigido-cpf (catalogo-2026-redigido-cpf.foo), também com
 * separadores e dígitos percent-encoded (totais ou parciais, em qualquer mistura de até três níveis de
 * codificação), e colado a um caractere UTF-8 codificado (é, emoji), que não conta como dígito. Na 1.4.0 o CPF saía no comparison.json;
 * a tela já o redigia.
 */
export const VERSAO_POLITICA_COMPARACAO = '1.5.0';
/**
 * Políticas anteriores: o contrato as lê para que o relatório possa recusá-las com a mensagem de
 * geração nova. Nenhuma delas é aceita como artefato compartilhável atual.
 */
export const POLITICAS_ANTERIORES_COMPARACAO = [
  '1.0.0',
  '1.1.0',
  '1.2.0',
  '1.3.0',
  '1.4.0',
] as const;
export const VERSAO_MAPA_COMPATIBILIDADE = '1.0.0';

/** Marca no lugar de um valor de ambiente que não sai do artefato. */
export const VALOR_AMBIENTE_OMITIDO = '[omitido]';

/*
 * Formato estrito dos valores de ambiente publicáveis. Valores livres (userAgent, texto de política
 * de autoplay) e campos fora desta tabela nunca saem: o artefato mostra só o nome do campo divergente.
 */
const FORMATO_VALOR_AMBIENTE = new Map<string, RegExp>([
  ['ferramenta.nome', /^[A-Za-z][A-Za-z0-9-]{0,63}$/],
  ['ferramenta.versao', /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,32})?$/],
  ['node', /^v\d+(?:\.\d+){0,2}$/],
  ['icu', /^\d+(?:\.\d+){0,3}$/],
  ['cldr', /^\d+(?:\.\d+){0,3}$/],
  ['plataforma', /^[a-z0-9_]{1,32}(?:-[a-z0-9_]{1,32})?$/],
  ['navegador.versao', /^\d+(?:\.\d+){0,3}$/],
  ['axe.usado', /^(?:true|false)$/],
  ['axe.versao', /^(?:null|\d+\.\d+\.\d+)$/],
  ['tabelaWcag.recomendacao', /^\d{1,2} \p{L}+ \d{4}$/u],
  ['tabelaWcag.sha256', /^[0-9a-f]{64}$/],
]);

/** Verdadeiro se o valor (já convertido para texto) pode ser publicado no campo indicado. */
export function valorAmbientePublicavel(campo: string, valor: string): boolean {
  return FORMATO_VALOR_AMBIENTE.get(campo)?.test(valor) === true;
}

/** Esquema de findings.json usado na decisão, inclusive após migração. */
export const ESQUEMA_FINDINGS_ACEITO = SCHEMA_VERSION;

/** Orçamentos da comparação. Excedê-los gera erro explícito, nunca resumo parcial. */
export interface LimitesComparacao {
  /** Bytes de cada arquivo, medidos antes de qualquer parse. */
  maxBytesPorArquivo: number;
  maxPaginasPorArquivo: number;
  maxUnidadesPorArquivo: number;
  /** Cardinalidade da união de unidades indexadas (candidatos ao pareamento). */
  maxChavesComparadas: number;
}

export const LIMITES_COMPARACAO_PADRAO: LimitesComparacao = Object.freeze({
  maxBytesPorArquivo: 32 * 1024 * 1024,
  maxPaginasPorArquivo: 2_000,
  maxUnidadesPorArquivo: 100_000,
  maxChavesComparadas: 200_000,
});

export const LimitesComparacaoSchema = z.strictObject({
  maxBytesPorArquivo: z.number().int().positive(),
  maxPaginasPorArquivo: z.number().int().positive(),
  maxUnidadesPorArquivo: z.number().int().positive(),
  maxChavesComparadas: z.number().int().positive(),
});

/**
 * Regra cujo alvo é documental: um único alvo, o próprio documento (ex.: elemento html). Só
 * regras desta lista podem concluir ausência; as demais não passam de “aprovado sem prova”.
 * `versoesComProvaDeAusencia` lista as versões cujo método foi revisado para isso.
 */
export interface RegraDocumental {
  checkId: string;
  versoesComProvaDeAusencia: readonly string[];
  justificativa: string;
}

export const REGRAS_DOCUMENTAIS: readonly RegraDocumental[] = Object.freeze([
  {
    checkId: 'content-page-language',
    versoesComProvaDeAusencia: ['1.2.0'],
    justificativa:
      'Alvo documental único (o elemento html). Uma aprovação prova que o atributo lang é válido no documento inteiro, sob prontidão ready e carregamento HTTP bem-sucedido. Não há elementos a reparear.',
  },
]);

/** Equivalência explícita entre duas versões de uma regra, em um sentido (base → atual). */
export const EquivalenciaRegraSchema = z.strictObject({
  checkId: CheckIdSchema,
  versaoBase: SemverSchema,
  versaoAtual: SemverSchema,
  justificativa: z.string().min(1),
});
export type EquivalenciaRegra = z.infer<typeof EquivalenciaRegraSchema>;

export const MapaCompatibilidadeSchema = z
  .strictObject({
    versao: SemverSchema,
    equivalencias: z.array(EquivalenciaRegraSchema),
  })
  .superRefine((mapa, ctx) => {
    const chaves = mapa.equivalencias.map((e) => `${e.checkId}|${e.versaoBase}|${e.versaoAtual}`);
    if (new Set(chaves).size !== chaves.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['equivalencias'],
        message: 'equivalência repetida no mapa de compatibilidade',
      });
    }
  });
export type MapaCompatibilidade = z.infer<typeof MapaCompatibilidadeSchema>;

/** Mapa vazio: nenhuma mudança de versão de regra é tratada como equivalente. */
export const MAPA_COMPATIBILIDADE_PADRAO: MapaCompatibilidade = Object.freeze({
  versao: VERSAO_MAPA_COMPATIBILIDADE,
  equivalencias: [],
});

export function regraDocumental(checkId: string): RegraDocumental | undefined {
  return REGRAS_DOCUMENTAIS.find((r) => r.checkId === checkId);
}

/** Verdadeiro quando a versão da regra tem método revisado que prova ausência. */
export function provaAusencia(checkId: string, versao: string): boolean {
  return regraDocumental(checkId)?.versoesComProvaDeAusencia.includes(versao) ?? false;
}

export function temEquivalencia(
  mapa: MapaCompatibilidade,
  checkId: string,
  versaoBase: string,
  versaoAtual: string,
): boolean {
  return mapa.equivalencias.some(
    (e) => e.checkId === checkId && e.versaoBase === versaoBase && e.versaoAtual === versaoAtual,
  );
}
