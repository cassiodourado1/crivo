import type { InformationalCheck, InformationalCheckMeta } from '@validador/core';
import {
  LIBRAS_SIGNATURES,
  observeSignatures,
  OVERLAY_SIGNATURES,
  renderSignatures,
  SIGNATURES_VERSION,
  type Signature,
} from './signatures.js';

function brasilMeta(
  id: string,
  title: string,
  description: string,
  list: readonly Signature[],
  what: string,
  references: InformationalCheckMeta['references'],
  manualReview: string[],
): InformationalCheckMeta {
  return {
    id,
    kind: 'informational',
    normative: 'best-practice',
    wcag: [],
    title,
    description,
    method: [
      `No estado loaded, sem interação, procura assinaturas da lista ${SIGNATURES_VERSION} no documento principal: atributo src de <script>, recursos de script registrados em performance.getEntriesByType("resource") e elementos do widget.`,
      '',
      `- Assinaturas: ${renderSignatures(list)}.`,
      `- **observed:** alguma assinatura encontrada. **not-observed:** documento inspecionado sem assinatura. **not-verified:** documento sem texto e só com iframes, ou falha de leitura.`,
      `- Registra apenas sinais observados: presença não comprova ${what} funcional nem acessibilidade; ausência não comprova ausência de ${what}. Informação descritiva, fora de cobertura e nota.`,
    ].join('\n'),
    family: 'brasil',
    nbr: [],
    confidence: 'medium',
    references,
    applicability: 'Qualquer página, no estado loaded.',
    version: '1.0.0',
    exceptions: ['observed não é violação nem aprovação; é informação descritiva.'],
    manualReview,
  };
}

export const overlayDetectionCheck: InformationalCheck = {
  readOnly: true,
  meta: brasilMeta(
    'brasil-overlay-detection',
    'Overlay de acessibilidade',
    'Informa sinais de overlays de acessibilidade conhecidos (scripts e elementos de widget). Não avalia a qualidade do overlay nem a acessibilidade da página.',
    OVERLAY_SIGNATURES,
    'overlay',
    [
      {
        title: 'Overlay Fact Sheet (declaração de profissionais de acessibilidade sobre overlays)',
        url: 'https://overlayfactsheet.com/',
      },
    ],
    [
      'Overlay não substitui a correção do código; conferir se a página é acessível sem ele.',
      'Fornecedores fora da lista, scripts carregados por gerenciadores de tags depois da janela ou em iframes não são detectados.',
    ],
  ),
  run: (ctx) => observeSignatures(ctx, OVERLAY_SIGNATURES, 'overlay'),
};

export const librasPresenceCheck: InformationalCheck = {
  readOnly: true,
  meta: brasilMeta(
    'brasil-libras-presence',
    'Recurso de Libras',
    'Informa sinais de widgets de tradução para Libras conhecidos. Vídeo com intérprete não é detectável por este método.',
    LIBRAS_SIGNATURES,
    'recurso de Libras',
    [
      {
        title: 'VLibras — suíte de tradução para Libras do governo federal',
        url: 'https://vlibras.gov.br/',
      },
    ],
    [
      'not-observed não significa ausência de Libras nem violação: vídeos com intérprete e outros fornecedores não são detectados.',
      'Widget presente não garante tradução adequada do conteúdo; conferir em revisão humana.',
    ],
  ),
  run: (ctx) => observeSignatures(ctx, LIBRAS_SIGNATURES, 'recurso de Libras'),
};
