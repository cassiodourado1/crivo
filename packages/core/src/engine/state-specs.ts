import type { StateSpec } from '../contracts/findings.js';
import type { StateId } from '../contracts/result.js';

const CLICK_SAFETY =
  'Um clique num botão (nunca link, nunca botão de envio, nunca dentro de formulário sem type="button"), em contexto descartável próprio por unidade, com navegações do quadro principal (inclusive de janelas novas), downloads e requisições diferentes de GET/HEAD bloqueados. JavaScript da página ainda pode produzir efeitos locais e requisições GET.';

/**
 * Especificação dos estados aceitos pelo contrato 0.2.0. O M1 executa loaded,
 * menu-open, modal-open e form-empty-validated; cada unidade de estado interativo
 * roda em contexto descartável próprio.
 */
export const STATE_SPECS: Record<StateId, StateSpec> = {
  loaded: {
    stateId: 'loaded',
    description: 'Página após o evento load, sem nenhuma interação.',
    safety: 'Sem interação: somente leitura do DOM e da árvore de acessibilidade.',
  },
  'menu-open': {
    stateId: 'menu-open',
    description:
      'Menu expansível aberto: botão com aria-expanded="false" que controla navegação ou lista de links, acionado e verificado (aria-expanded="true" ou região controlada visível).',
    safety: CLICK_SAFETY,
  },
  'modal-open': {
    stateId: 'modal-open',
    description:
      'Primeiro diálogo controlado aberto: botão com aria-haspopup="dialog" ou que controla dialog/[role=dialog], acionado e verificado (diálogo visível).',
    safety: CLICK_SAFETY,
  },
  'form-empty-validated': {
    stateId: 'form-empty-validated',
    description:
      'Primeiro formulário visível com campos sujeitos à validação nativa, no estado carregado (sem preencher nada), após form.reportValidity(); alcançado quando ao menos um campo fica inválido.',
    safety:
      'Somente form.reportValidity(): nunca submit(), requestSubmit() nem clique em botão de envio. Contexto descartável próprio, com navegações do quadro principal, janelas novas, downloads e requisições diferentes de GET/HEAD bloqueados. Os eventos invalid podem executar JavaScript da página, inclusive requisições GET. Se a validação não produzir campo inválido, as unidades ficam not-verified com motivo.',
  },
};
