import type { StateSpec } from '../contracts/findings.js';
import type { StateId } from '../contracts/result.js';

const CLICK_SAFETY =
  'Um clique num botão (nunca link, nunca botão de envio, nunca dentro de formulário sem type="button"), em página descartável, com navegações do quadro principal, novas janelas, downloads e requisições diferentes de GET/HEAD bloqueados. JavaScript da página ainda pode produzir efeitos locais.';

/**
 * Especificação dos estados aceitos pelo contrato 0.2.0. O M1 executa loaded,
 * menu-open e modal-open; form-empty-validated está previsto no catálogo v3 e
 * PENDENTE: aceito pelo contrato, mas não planejado nem executado nesta versão.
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
    description: 'Validação nativa de formulário vazio, sem submissão.',
    safety:
      'Pendente no M1: não executado nesta versão. Quando implementado: só inspeção e validação nativa, nunca submit(), requestSubmit() ou clique em envio, em contexto descartável com bloqueio de mutações testado; sem execução segura, not-verified.',
  },
};
