import type { StateSpec } from '../contracts/findings.js';
import type { StateId } from '../contracts/result.js';

/**
 * Especificação dos estados aceitos pelo contrato 0.2.0. Nesta entrega do M1
 * somente `loaded` é executado; os demais entram nas próximas entregas.
 */
export const STATE_SPECS: Record<StateId, StateSpec> = {
  loaded: {
    stateId: 'loaded',
    description: 'Página após o evento load, sem nenhuma interação.',
    safety: 'Sem interação: somente leitura do DOM e da árvore de acessibilidade.',
  },
  'menu-open': {
    stateId: 'menu-open',
    description: 'Menu expansível aberto por um clique em botão com aria-expanded="false".',
    safety: 'Ainda não executado nesta entrega.',
  },
  'modal-open': {
    stateId: 'modal-open',
    description: 'Primeiro diálogo controlado aberto por um clique.',
    safety: 'Ainda não executado nesta entrega.',
  },
  'form-empty-validated': {
    stateId: 'form-empty-validated',
    description: 'Validação nativa de formulário vazio, sem submissão.',
    safety:
      'Fora do M1: não executado. Nunca submit(), requestSubmit() ou clique em envio; sem execução segura, not-verified.',
  },
};
