import { z } from 'zod';
import { CheckIdSchema, SemverSchema } from '../contracts/check-meta.js';
import { SCHEMA_VERSION_V010 } from '../contracts/legacy/v0_1_0/index.js';
import { SCHEMA_VERSION_V020, SCHEMA_VERSION_V030 } from '../contracts/findings.js';
import { StateIdSchema, ViewportIdSchema } from '../contracts/result.js';
import {
  ESQUEMA_FINDINGS_ACEITO,
  POLITICAS_ANTERIORES_COMPARACAO,
  VALOR_AMBIENTE_OMITIDO,
  valorAmbientePublicavel,
  VERSAO_ESQUEMA_COMPARACAO,
  VERSAO_POLITICA_COMPARACAO,
} from './politica.js';
import { redigirUrlCompartilhavel } from './url.js';

/** Categorias de motivo: transição confirmada, incompatibilidade demonstrada, verificação insuficiente. */
export type CategoriaMotivo = 'transicao' | 'incompativel' | 'nao-verificado';

/**
 * Motivos codificados. Os códigos são estáveis para integração; os textos são para pessoas (pt-BR).
 * Cada item tem um motivo principal, cuja categoria deve corresponder ao status do item.
 */
export const MOTIVOS = {
  // Transições confirmadas (somente regras documentais, com prova de ausência e unidade comparável).
  'documentary-absence-proved': {
    categoria: 'transicao',
    mensagem:
      'Regra documental: a reauditoria comprova a ausência da barreira no mesmo alvo, com unidade completa e prontidão ready.',
  },
  'documentary-absence-in-base': {
    categoria: 'transicao',
    mensagem:
      'Regra documental: a auditoria anterior comprova a ausência da barreira e a atual a encontra no mesmo alvo.',
  },
  'documentary-failure-paired': {
    categoria: 'transicao',
    mensagem:
      'Regra documental: a mesma barreira aparece nas duas execuções, no mesmo alvo e com a mesma causa.',
  },
  // Incompatibilidades demonstradas.
  'environment-mismatch': {
    categoria: 'incompativel',
    mensagem:
      'O ambiente de execução diverge em dimensão relevante (ferramenta, Node, ICU/CLDR, navegador e user agent, axe, tabela WCAG, plataforma ou política de autoplay).',
  },
  'rule-version-mismatch': {
    categoria: 'incompativel',
    mensagem:
      'A versão da regra diverge e não há equivalência registrada no mapa de compatibilidade.',
  },
  'rule-missing-in-base': {
    categoria: 'incompativel',
    mensagem: 'A regra existe só na execução atual.',
  },
  'rule-missing-in-current': {
    categoria: 'incompativel',
    mensagem: 'A regra existe só na execução anterior.',
  },
  'viewport-config-mismatch': {
    categoria: 'incompativel',
    mensagem:
      'A configuração efetiva do viewport diverge (largura, altura, toque, modo móvel ou escala).',
  },
  'state-definition-mismatch': {
    categoria: 'incompativel',
    mensagem: 'A definição do estado diverge entre as execuções.',
  },
  'readiness-policy-mismatch': {
    categoria: 'incompativel',
    mensagem: 'A política de prontidão de conteúdo diverge entre os carregamentos.',
  },
  'destination-mismatch': {
    categoria: 'incompativel',
    mensagem:
      'A URL final diverge entre as execuções: a página redirecionou para destinos diferentes.',
  },
  'identity-ambiguous': {
    categoria: 'incompativel',
    mensagem:
      'Mais de uma página tem a mesma URL solicitada numa execução; a identidade é ambígua.',
  },
  'page-additional-in-sample': {
    categoria: 'incompativel',
    mensagem:
      'Página presente só na amostra atual. Falhas detectadas aqui não têm base comparável e não datam surgimento.',
  },
  'applicability-mismatch': {
    categoria: 'incompativel',
    mensagem: 'A regra se aplica numa execução e não se aplica na outra.',
  },
  'cause-mismatch': {
    categoria: 'incompativel',
    mensagem:
      'As causas demonstradas diferem entre as execuções; não há prova de que a barreira é a mesma.',
  },
  'method-without-absence-proof': {
    categoria: 'incompativel',
    mensagem:
      'O método desta regra não prova ausência de forma comparável. Uma aprovação aqui não confirma correção.',
  },
  'element-identity-unproven': {
    categoria: 'incompativel',
    mensagem:
      'A ocorrência está em elemento cuja identidade não é demonstrável entre as execuções. Não há correspondência segura.',
  },
  // Verificação insuficiente: a conclusão não pode ser afirmada.
  'page-not-sampled': {
    categoria: 'nao-verificado',
    mensagem: 'A página consta da amostra de apenas uma das execuções.',
  },
  'unit-not-planned': {
    categoria: 'nao-verificado',
    mensagem: 'A unidade não consta do plano de uma das execuções.',
  },
  'unit-not-executed': {
    categoria: 'nao-verificado',
    mensagem: 'A unidade foi planejada e não executada.',
  },
  'unit-partial': {
    categoria: 'nao-verificado',
    mensagem: 'A unidade tem verificação parcial; a conclusão ficaria incompleta.',
  },
  'result-not-verified': {
    categoria: 'nao-verificado',
    mensagem: 'O resultado da regra não foi verificado (falha de execução).',
  },
  'review-pending': {
    categoria: 'nao-verificado',
    mensagem: 'O resultado depende de revisão humana e não conclui sozinho.',
  },
  'page-load-missing': {
    categoria: 'nao-verificado',
    mensagem: 'Não há carregamento registrado para o viewport da unidade.',
  },
  'page-load-failed': {
    categoria: 'nao-verificado',
    mensagem: 'A página não carregou (falha de navegação ou resposta sem conteúdo).',
  },
  'page-load-skipped': {
    categoria: 'nao-verificado',
    mensagem: 'O carregamento foi ignorado pela execução.',
  },
  'http-status-unsuccessful': {
    categoria: 'nao-verificado',
    mensagem:
      'A resposta HTTP não foi bem-sucedida. Um documento de erro não comprova a ausência de barreiras.',
  },
  'content-type-not-html': {
    categoria: 'nao-verificado',
    mensagem: 'O tipo de conteúdo não é HTML.',
  },
  'destination-missing': {
    categoria: 'nao-verificado',
    mensagem:
      'O carregamento não registrou a URL final. Sem o destino, a página não se associa ao alvo com segurança.',
  },
  'destination-outside-origin': {
    categoria: 'nao-verificado',
    mensagem:
      'A URL final está fora da origem auditada. A conclusão não se aplica ao alvo desta execução.',
  },
  'readiness-missing': {
    categoria: 'nao-verificado',
    mensagem: 'A prontidão do conteúdo não foi registrada no carregamento.',
  },
  'readiness-not-ready': {
    categoria: 'nao-verificado',
    mensagem: 'O conteúdo não estava pronto no prazo de prontidão.',
  },
  'readiness-continuous-updates': {
    categoria: 'nao-verificado',
    mensagem: 'O conteúdo estava em atualização contínua; a observação não é estável.',
  },
  'state-not-reached': {
    categoria: 'nao-verificado',
    mensagem: 'O estado pretendido não foi atingido.',
  },
  'zero-executed-units': {
    categoria: 'nao-verificado',
    mensagem:
      'A execução não verificou nenhuma unidade de regra avaliativa; não há correção comprovada.',
  },
} as const satisfies Record<string, { categoria: CategoriaMotivo; mensagem: string }>;

export type Motivo = keyof typeof MOTIVOS;

const CODIGOS_MOTIVO = Object.keys(MOTIVOS) as [Motivo, ...Motivo[]];
export const MotivoSchema = z.enum(CODIGOS_MOTIVO);

export function categoriaDoMotivo(motivo: Motivo): CategoriaMotivo {
  return MOTIVOS[motivo].categoria;
}

export const STATUS_ITEM = [
  'resolved',
  'new',
  'persistent',
  'not-comparable',
  'not-verified',
] as const;
export type StatusItem = (typeof STATUS_ITEM)[number];

/** Categoria exigida para o motivo principal de cada status. */
const CATEGORIA_DO_STATUS: Record<StatusItem, CategoriaMotivo> = {
  resolved: 'transicao',
  new: 'transicao',
  persistent: 'transicao',
  'not-comparable': 'incompativel',
  'not-verified': 'nao-verificado',
};

/** Referência a unidade e ocorrências de uma execução. Sem ocorrências, aponta só a unidade. */
export const ReferenciaSchema = z.strictObject({
  runId: z.uuid(),
  unitId: z.string().min(1),
  occurrenceIds: z.array(z.string().min(1)),
});
export type Referencia = z.infer<typeof ReferenciaSchema>;

const ItemBaseShape = {
  checkId: CheckIdSchema,
  pageUrl: z.url(),
  stateId: StateIdSchema,
  viewportId: ViewportIdSchema,
  motivos: z.array(MotivoSchema).min(1),
};

/**
 * Motivo principal exigido por transição: cada uma prova uma coisa diferente (ausência na atual,
 * ausência na base, mesma falha nas duas). A categoria sozinha não basta.
 */
const MOTIVO_PRINCIPAL_DA_TRANSICAO: Partial<Record<StatusItem, Motivo>> = {
  resolved: 'documentary-absence-proved',
  new: 'documentary-absence-in-base',
  persistent: 'documentary-failure-paired',
};

function exigirCategoria(
  item: { status: StatusItem; motivos: readonly Motivo[] },
  ctx: z.RefinementCtx,
): void {
  const principal = item.motivos[0];
  if (principal === undefined) return;
  const exigido = MOTIVO_PRINCIPAL_DA_TRANSICAO[item.status];
  const conforme =
    exigido !== undefined
      ? principal === exigido
      : categoriaDoMotivo(principal) === CATEGORIA_DO_STATUS[item.status];
  if (!conforme) {
    ctx.addIssue({
      code: 'custom',
      path: ['motivos', 0],
      message:
        exigido !== undefined
          ? `motivo principal ${principal} não corresponde ao status ${item.status}: esperado ${exigido}`
          : `motivo principal ${principal} não corresponde ao status ${item.status}`,
    });
  }
}

const ItemTransicaoShape = {
  ...ItemBaseShape,
  baseRef: ReferenciaSchema,
  atualRef: ReferenciaSchema,
};

/**
 * Itens do comparison.json, discriminados por status. Transições exigem referências nos dois
 * lados; quem está aprovado aponta só a unidade (sem ocorrências).
 */
export const ItemComparacaoSchema = z.discriminatedUnion('status', [
  z
    .strictObject({ ...ItemTransicaoShape, status: z.literal('resolved') })
    .superRefine((item, ctx) => {
      exigirCategoria(item, ctx);
      if (item.baseRef.occurrenceIds.length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['baseRef'],
          message: 'resolvido exige ocorrência na base',
        });
      }
      if (item.atualRef.occurrenceIds.length > 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['atualRef'],
          message: 'resolvido: lado atual aprovado não tem ocorrências',
        });
      }
    }),
  z.strictObject({ ...ItemTransicaoShape, status: z.literal('new') }).superRefine((item, ctx) => {
    exigirCategoria(item, ctx);
    if (item.baseRef.occurrenceIds.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['baseRef'],
        message: 'novo: lado base aprovado não tem ocorrências',
      });
    }
    if (item.atualRef.occurrenceIds.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['atualRef'],
        message: 'novo exige ocorrência na atual',
      });
    }
  }),
  z
    .strictObject({ ...ItemTransicaoShape, status: z.literal('persistent') })
    .superRefine((item, ctx) => {
      exigirCategoria(item, ctx);
      if (item.baseRef.occurrenceIds.length === 0 || item.atualRef.occurrenceIds.length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['status'],
          message: 'persistente exige ocorrências nos dois lados',
        });
      }
    }),
  ...(['not-comparable', 'not-verified'] as const).map((status) =>
    z
      .strictObject({
        ...ItemBaseShape,
        status: z.literal(status),
        baseRef: ReferenciaSchema.nullable(),
        atualRef: ReferenciaSchema.nullable(),
      })
      .superRefine((item, ctx) => {
        exigirCategoria(item, ctx);
        if (item.baseRef === null && item.atualRef === null) {
          ctx.addIssue({
            code: 'custom',
            path: ['baseRef'],
            message: 'item sem nenhuma referência',
          });
        }
      }),
  ),
]);
export type ItemComparacao = z.infer<typeof ItemComparacaoSchema>;

const EXECUCAO_LADOS = ['base', 'atual'] as const;

export const MigracaoComparacaoSchema = z.strictObject({
  esquemaOrigem: z.enum([SCHEMA_VERSION_V010, SCHEMA_VERSION_V020, SCHEMA_VERSION_V030]),
  versao: SemverSchema,
  limitacoes: z.array(z.string().min(1)).min(1),
});
export type MigracaoComparacao = z.infer<typeof MigracaoComparacaoSchema>;

export const ExecucaoComparadaSchema = z.strictObject({
  runId: z.uuid(),
  schemaVersion: z.literal(ESQUEMA_FINDINGS_ACEITO),
  migracao: MigracaoComparacaoSchema.optional(),
  createdAt: z.iso.datetime({ offset: true }),
  paginasAmostradas: z.number().int().nonnegative(),
  unidadesPlanejadas: z.number().int().nonnegative(),
  unidadesExecutadas: z.number().int().nonnegative(),
  /** Unidades com falha ou ausência conclusivas (completas, com prontidão ready). */
  unidadesConclusivas: z.number().int().nonnegative(),
});

const DiferencaAmbienteSchema = z.strictObject({
  campo: z.string().min(1),
  base: z.string(),
  atual: z.string(),
});

const ListaIdsSchema = <T extends z.ZodType>(item: T) =>
  z.strictObject({
    comuns: z.array(item),
    somenteBase: z.array(item),
    somenteAtual: z.array(item),
  });

export const EscopoComparacaoSchema = z.strictObject({
  paginas: z.strictObject({
    comuns: z.number().int().nonnegative(),
    somenteBase: z.array(z.url()),
    somenteAtual: z.array(z.url()),
  }),
  regras: ListaIdsSchema(CheckIdSchema),
  viewports: ListaIdsSchema(ViewportIdSchema),
  estados: ListaIdsSchema(StateIdSchema),
  /** Unidades (regra, página, estado, viewport) presentes nos dois lados. */
  unidadesCruzadas: z.number().int().nonnegative(),
  /** Unidades cruzadas com falha ou ausência conclusivas nos dois lados e sem incompatibilidade. */
  unidadesVerificadasNosDoisLados: z.number().int().nonnegative(),
});

export const LacunaSchema = z.strictObject({
  lado: z.enum(EXECUCAO_LADOS),
  motivo: MotivoSchema,
  unidades: z.number().int().nonnegative(),
});

export const ResumoComparacaoSchema = z.strictObject({
  itens: z.number().int().nonnegative(),
  resolvidos: z.number().int().nonnegative(),
  novos: z.number().int().nonnegative(),
  persistentes: z.number().int().nonnegative(),
  naoComparaveis: z.number().int().nonnegative(),
  naoVerificados: z.number().int().nonnegative(),
  /** Resolvidos + novos + persistentes. Zero quando nenhuma unidade foi verificada nos dois lados. */
  transicoesConfirmadas: z.number().int().nonnegative(),
});
export type ResumoComparacao = z.infer<typeof ResumoComparacaoSchema>;

/** Ordem canônica dos itens: checkId, página, estado e viewport, por ordem de código. */
export function compararChaveItem(
  a: { checkId: string; pageUrl: string; stateId: string; viewportId: string },
  b: { checkId: string; pageUrl: string; stateId: string; viewportId: string },
): number {
  for (const campo of ['checkId', 'pageUrl', 'stateId', 'viewportId'] as const) {
    if (a[campo] !== b[campo]) return a[campo] < b[campo] ? -1 : 1;
  }
  return 0;
}

/** Resumo derivado exclusivamente dos itens. */
export function resumirItens(itens: readonly ItemComparacao[]): ResumoComparacao {
  const conta = (status: StatusItem) => itens.filter((i) => i.status === status).length;
  const resolvidos = conta('resolved');
  const novos = conta('new');
  const persistentes = conta('persistent');
  return {
    itens: itens.length,
    resolvidos,
    novos,
    persistentes,
    naoComparaveis: conta('not-comparable'),
    naoVerificados: conta('not-verified'),
    transicoesConfirmadas: resolvidos + novos + persistentes,
  };
}

export const ComparacaoSchema = z
  .strictObject({
    schemaVersion: z.enum(['1.0.0', VERSAO_ESQUEMA_COMPARACAO]),
    /** Políticas anteriores são lidas para recusa explícita no relatório (ver ComparacaoCompartilhavelSchema). */
    policyVersion: z.enum([...POLITICAS_ANTERIORES_COMPARACAO, VERSAO_POLITICA_COMPARACAO]),
    compatibilityMapVersion: SemverSchema,
    origem: z.url(),
    execucoes: z.strictObject({
      base: ExecucaoComparadaSchema,
      atual: ExecucaoComparadaSchema,
    }),
    ambiente: z
      .strictObject({
        comparavel: z.boolean(),
        diferencas: z.array(DiferencaAmbienteSchema),
      })
      .superRefine((a, ctx) => {
        if (a.comparavel !== (a.diferencas.length === 0)) {
          ctx.addIssue({
            code: 'custom',
            path: ['comparavel'],
            message: 'comparavel diverge das diferenças',
          });
        }
      }),
    escopo: EscopoComparacaoSchema,
    lacunas: z.array(LacunaSchema),
    itens: z.array(ItemComparacaoSchema),
    resumo: ResumoComparacaoSchema,
  })
  .superRefine((c, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    if (c.execucoes.base.runId === c.execucoes.atual.runId) {
      issue(['execucoes'], 'base e atual têm o mesmo runId');
    }
    if (Date.parse(c.execucoes.base.createdAt) >= Date.parse(c.execucoes.atual.createdAt)) {
      issue(['execucoes', 'atual', 'createdAt'], 'a atual deve ser posterior à base');
    }
    c.itens.forEach((item, i) => {
      const path = ['itens', i];
      const anterior = i > 0 ? c.itens[i - 1] : undefined;
      if (anterior !== undefined && compararChaveItem(anterior, item) >= 0) {
        issue(path, 'itens fora de ordem canônica ou duplicados');
      }
      if (
        'baseRef' in item &&
        item.baseRef !== null &&
        item.baseRef.runId !== c.execucoes.base.runId
      ) {
        issue([...path, 'baseRef', 'runId'], 'referência da base aponta para outra execução');
      }
      if (
        'atualRef' in item &&
        item.atualRef !== null &&
        item.atualRef.runId !== c.execucoes.atual.runId
      ) {
        issue([...path, 'atualRef', 'runId'], 'referência da atual aponta para outra execução');
      }
    });
    for (const lado of EXECUCAO_LADOS) {
      const execucao = c.execucoes[lado];
      if (execucao.migracao !== undefined) {
        if (c.schemaVersion === '1.0.0') {
          issue(['execucoes', lado, 'migracao'], 'proveniência requer o esquema 1.1.0');
        }
        if (execucao.unidadesConclusivas !== 0 || c.escopo.unidadesVerificadasNosDoisLados !== 0) {
          issue(['execucoes', lado], 'migração sem prontidão impede conclusões');
        }
      }
    }
    const esperado = resumirItens(c.itens);
    for (const campo of Object.keys(esperado) as (keyof ResumoComparacao)[]) {
      if (c.resumo[campo] !== esperado[campo]) {
        issue(
          ['resumo', campo],
          `resumo.${campo} diverge dos itens (${c.resumo[campo]} ≠ ${esperado[campo]})`,
        );
      }
    }
    if (esperado.transicoesConfirmadas > c.escopo.unidadesVerificadasNosDoisLados) {
      issue(
        ['escopo', 'unidadesVerificadasNosDoisLados'],
        'transições superam as unidades verificadas nos dois lados',
      );
    }
  });

export type Comparacao = z.infer<typeof ComparacaoSchema>;

const urlSemDadosSensiveis = (valor: string): boolean => {
  try {
    return redigirUrlCompartilhavel(valor) === valor;
  } catch {
    return false;
  }
};

/** Origem sem caminho, query, fragmento nem credenciais. */
const origemSemCaminho = (valor: string): boolean => {
  try {
    const url = new URL(valor);
    return (
      url.pathname === '/' &&
      url.search === '' &&
      url.hash === '' &&
      url.username === '' &&
      url.password === ''
    );
  } catch {
    return false;
  }
};

/**
 * Contrato do artefato copiável: a estrutura de ComparacaoSchema mais a redação. Na política
 * atual, toda URL de página precisa estar redigida (sem query, fragmento ou credencial, e sem dado
 * sensível no caminho), e cada valor de ambiente é omitido ou tem o formato publicável do campo.
 * Artefatos de política anterior não passam por essas exigências, por isso a leitura deles
 * continua possível, mas o relatório recusa a conferência.
 */
export const ComparacaoCompartilhavelSchema = ComparacaoSchema.superRefine((c, ctx) => {
  if (c.policyVersion !== VERSAO_POLITICA_COMPARACAO) return;
  c.ambiente.diferencas.forEach((d, i) => {
    for (const lado of ['base', 'atual'] as const) {
      const valor = d[lado];
      if (valor !== VALOR_AMBIENTE_OMITIDO && !valorAmbientePublicavel(d.campo, valor)) {
        ctx.addIssue({
          code: 'custom',
          path: ['ambiente', 'diferencas', i, lado],
          message: `valor de ambiente fora do formato publicável para ${d.campo}`,
        });
      }
    }
  });
  const pagina = (valor: string, path: (string | number)[]) => {
    if (!urlSemDadosSensiveis(valor)) {
      ctx.addIssue({
        code: 'custom',
        path,
        message: 'URL de página com query, fragmento, credencial ou dado sensível no caminho',
      });
    }
  };
  c.itens.forEach((item, i) => pagina(item.pageUrl, ['itens', i, 'pageUrl']));
  c.escopo.paginas.somenteBase.forEach((url, i) =>
    pagina(url, ['escopo', 'paginas', 'somenteBase', i]),
  );
  c.escopo.paginas.somenteAtual.forEach((url, i) =>
    pagina(url, ['escopo', 'paginas', 'somenteAtual', i]),
  );
  if (!origemSemCaminho(c.origem)) {
    ctx.addIssue({
      code: 'custom',
      path: ['origem'],
      message: 'origem com caminho, query, fragmento ou credencial',
    });
  }
});

/** Lê um comparison.json. Na política atual, exige a redação; ver ComparacaoCompartilhavelSchema. */
export function parseComparacao(dados: unknown): Comparacao {
  return ComparacaoCompartilhavelSchema.parse(dados);
}
