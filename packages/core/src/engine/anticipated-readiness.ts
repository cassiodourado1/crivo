import type { Page } from 'playwright';
import type { CheckDefinition } from './check-api.js';
import {
  DOMINANT_TEXT_SHARE,
  LAYOUT_MAX_ELEMENTS,
  LOADING_TEXT,
  READINESS_INTERVAL_MS,
  READINESS_POLICY_VERSION,
  SMALL_PAGE_TEXT,
  readinessSampleInPage,
  type ReadinessSample,
} from './readiness.js';

/**
 * Corrida entre o evento load e a prontidão, para grupos elegíveis do estado loaded (política
 * de prontidão 1.2.0). A sondagem da mesma página × viewport fornece a referência; a recarga do
 * grupo é liberada antes do load só com a validação abaixo. Qualquer falha volta ao caminho
 * original, que é o da política 1.1.0 (espera do load e prontidão a partir do zero).
 *
 * Cada ponto de validação é UMA avaliação síncrona no navegador: a leitura traz vigia, URL,
 * amostra, precondições e (quando pedida) a base de layout da mesma tarefa. A decisão é tomada
 * em Node sobre essa leitura única, sem nova chamada ao navegador.
 */

/** Referência gravada pela sondagem: só quando ela ficou pronta e o load foi observado nela. */
export interface ProbeReference {
  /** Impressão digital de texto e HTML aceita pela sondagem (mesma da política de prontidão). */
  fingerprint: string;
  /** Impressão digital de geometria, estilos, foco e rolagem no momento da sondagem. */
  layout: string;
  /** URL final da mesma amostra da sondagem: a recarga antecipada precisa estar nela. */
  finalUrl: string;
}

/**
 * Regras elegíveis à corrida, por ID. Lista explícita: regra fora dela segue pelo caminho original,
 * e todo integrante de um grupo precisa estar nela. Todas são de interação (só entradas de teclado
 * ou ponteiro, sem mudança do DOM por desenho) e rodam em contexto descartável próprio. Foco e
 * rolagem podem mudar apenas dentro da janela de entrada (ver ANTICIPATED_METHOD).
 */
export const ANTICIPATED_CHECKS: readonly string[] = [
  'keyboard-traversal',
  'keyboard-focus-order',
  'pointer-hover-focus',
];

/** Janela após uma entrada de teclado ou ponteiro em que a rolagem é atribuída à regra (ms). */
export const JANELA_ENTRADA_MS = 1000;

/**
 * Exclusões explícitas de regras, por ID, com a justificativa inspecionada na meta do método.
 * Um grupo que contém qualquer regra daqui segue inteiro pelo caminho original.
 */
export const ANTICIPATED_EXCLUDED_CHECKS: Readonly<Record<string, string>> = {
  'dynamic-moving-content':
    'observa o movimento por uma janela fixa de 5 s contada a partir da navegação; movimento que começa depois do load não é visto e a janela depende do tempo decorrido.',
  'dynamic-time-limits':
    'compartilha a janela de observação de dynamic-moving-content e lê meta refresh e contagens regressivas que mudam com o tempo.',
  'media-autoplay-audio':
    'observa a reprodução por 5 s; o autoplay pode começar no load ou depois dele, e a janela não é reproduzível com a corrida.',
  'media-captions':
    'registra se cada faixa de legenda carregou (readyState do track), o que depende do carregamento da mídia depois do load.',
  'brasil-overlay-detection':
    'procura assinaturas em performance.getEntries e em elementos de widgets que terceiros inicializam por script depois do load.',
  'brasil-libras-presence':
    'procura assinaturas em performance.getEntries e em elementos de widgets que terceiros inicializam por script depois do load.',
  'keyboard-menu':
    'abre menus por teclado; a abertura muda o DOM (atributos e conteúdo) por desenho da regra, então não há estado de referência a validar durante a regra.',
  'keyboard-modal':
    'abre diálogos por teclado; a abertura cria ou altera o DOM (diálogo, foco e atributos) por desenho da regra, então não há estado de referência a validar durante a regra.',
  'dynamic-status-messages':
    'digita texto em campos de formulário e observa as mudanças que a própria digitação produz; essas mudanças são efeito da regra, não estado da página.',
  'keyboard-skip-link':
    'ativa o link de salto, que troca o fragmento da URL durante a regra; a URL muda sempre que o link existe, então a tentativa é descartada sempre. Em site público isso é custo sem ganho, e o grupo segue pelo caminho original.',
  'axe-wcag':
    'roda no contexto compartilhado da página × viewport, que não é descartável: uma tentativa invalidada deixaria cookies e armazenamento para a repetição, que não partiria do estado do caminho original. A corrida exige contexto descartável.',
  'axe-best-practice':
    'roda no contexto compartilhado da página × viewport, que não é descartável (mesmo motivo de axe-wcag). A corrida exige contexto descartável.',
  'keyboard-focus-visible':
    'captura a tela quando reprova (evidência). Uma captura antes do load espera os recursos pendentes da página e, medida na fixture, passou de 27 s até o estouro de 30 s da regra; a tentativa acabaria invalidada por tempo ou por load, sem ganho. Reprovações são comuns em site real, então a regra segue pelo caminho original.',
  'keyboard-focus-not-obscured':
    'captura a tela quando reprova (evidência), com o mesmo custo de keyboard-focus-visible antes do load. A regra segue pelo caminho original.',
  'content-zoom':
    'redimensiona o texto alterando o estilo do elemento raiz e restaura o valor ao fim; esse efeito próprio é mudança do DOM indistinguível de mudança da página, então toda tentativa seria invalidada.',
  'layout-text-spacing':
    'aplica uma folha de estilos que altera o layout da página durante a regra; esse efeito próprio é indistinguível de mudança da página, então toda tentativa seria invalidada.',
};

export type MotivoElegibilidade = 'regra-excluida' | 'condicoes' | 'nao-listada';

export type Elegibilidade =
  { ok: true } | { ok: false; motivo: MotivoElegibilidade; detalhe: string };

/**
 * Elegibilidade por grupo inteiro: todo integrante precisa estar em ANTICIPATED_CHECKS e não pode
 * estar excluído nem ter condições próprias (viewport, cores forçadas, movimento reduzido).
 */
export function anticipatedEligibility(group: readonly CheckDefinition[]): Elegibilidade {
  for (const check of group) {
    const id = check.meta.id;
    const excluida = ANTICIPATED_EXCLUDED_CHECKS[id];
    if (excluida !== undefined) {
      return { ok: false, motivo: 'regra-excluida', detalhe: `${id}: ${excluida}` };
    }
    if (check.conditions !== undefined) {
      return {
        ok: false,
        motivo: 'condicoes',
        detalhe: `${id}: contexto com condições próprias; a sondagem não representa a condição e fazer uma sondagem nela custa a mesma carga.`,
      };
    }
    if (!ANTICIPATED_CHECKS.includes(id)) {
      return {
        ok: false,
        motivo: 'nao-listada',
        detalhe: `${id}: fora da lista explícita de regras antecipáveis (ANTICIPATED_CHECKS).`,
      };
    }
  }
  return { ok: true };
}

/** Texto do método para a execução: elegibilidade, validações e limite honesto. */
export const ANTICIPATED_METHOD = [
  `Corrida load × prontidão ${READINESS_POLICY_VERSION}, somente em grupos elegíveis do estado loaded, com referência da sondagem (pronta, com load observado; URL, impressão digital e layout da mesma amostra).`,
  `Elegíveis: lista explícita ${ANTICIPATED_CHECKS.join(', ')}; todo integrante do grupo precisa estar nela, e o grupo precisa usar contexto descartável (o contexto compartilhado não é elegível, para que a repetição parta do estado do caminho original). Não elegíveis (caminho original): regras fora da lista, regras com condições (viewport, cores forçadas, movimento reduzido), estados interativos, grupos com regra excluída.`,
  `Regras excluídas (ID: motivo): ${Object.entries(ANTICIPATED_EXCLUDED_CHECKS)
    .map(([id, motivo]) => `${id} (${motivo})`)
    .join(' ')}`,
  'Liberação antes do load: duas leituras consecutivas, a cada 500 ms, sem sinais de carregamento, com conteúdo, com impressão digital de texto/HTML e de layout idênticas à referência, sem mutação do DOM no intervalo (vigia armada antes da primeira leitura), com fontes carregadas, folhas de estilo aplicadas e imagens completas, na mesma URL final, sem evento load. Cada leitura é uma avaliação síncrona que traz vigia, URL, amostra, precondições e a base de layout da própria leitura (gravada nela, sem avaliação posterior). O prazo da graça é conferido logo após cada leitura e de novo antes da aceitação.',
  'Validação em cada ponto do grupo (antes de cada regra e depois dela): uma leitura síncrona com load não disparado, mesmo documento e URL, nenhuma mutação do DOM desde a liberação, mesma impressão digital de texto/HTML e precondições. Antes de qualquer regra de interação, o layout completo (com foco e rolagem) é comparado à referência; depois dela, o layout é comparado à base gravada na liberação. Erro de avaliação conta como invalidação.',
  `Regras de interação: a trava de navegação é armada depois da liberação; a base de layout é a da leitura que validou a liberação, sem foco e rolagem. Foco ou rolagem só valem como efeito da entrada quando ocorrem dentro de ${JANELA_ENTRADA_MS} ms de uma entrada de teclado ou ponteiro na mesma tarefa (foco) ou nessa janela (rolagem); fora disso invalidam. Perda e chegada de foco só são atribuídas à entrada quando ocorrem durante o despacho do próprio evento de teclado ou ponteiro, ou como ação padrão de um Tab ou clique ainda não cancelado (preventDefault invalida a atribuição), com no máximo uma ida e uma volta por entrada; blur sem destino por temporizador invalida, mesmo no mesmo turno. Saída de foco ou ponteiro que não chega à amostra (propagação interrompida por handler, inclusive em captura no window) invalida (motivo saida-nao-observada); foco ativo diferente do registrado pela vigia também invalida, com o mesmo motivo; entrada de foco ou ponteiro em outro elemento cuja saída anterior não foi registrada pela vigia (mesmo com o foco final coerente) também invalida, com o mesmo motivo. Enquanto um elemento tem foco ou ponteiro, a geometria dele é comparada sem as propriedades de estado (cor, fundo, opacidade, contorno, borda, transformação); ao perder o estado, volta à comparação completa. Mudança do DOM, troca de documento ou URL, texto diferente, precondições ou load invalidam sempre.`,
  'Invalidação: descarta resultados provisórios e capturas da tentativa (pasta exclusiva, publicada só se aceita), restaura o contador de capturas e repete o grupo pelo caminho original, em página nova, desde que o prazo da auditoria ainda valha.',
  'Limite: a referência prova só o que a sondagem e as leituras antecipadas observaram. Conteúdo, estilo ou efeito que chega depois da última validação e antes do fim do grupo, sem mutação do DOM nem mudança de layout observáveis, não é detectado; foco recebido por temporizador da página logo após um Tab ou clique não cancelado que não moveu o foco pode ser atribuído à entrada, porque a plataforma não identifica a tarefa do temporizador (a perda de foco e a volta, quando a entrada já moveu o foco, não são atribuídas nesse caso); rolagem disparada por temporizador logo após uma entrada também pode ser atribuída à entrada; a comparação de estado enquanto o foco ou o ponteiro está no elemento não cobre propriedades de estado; e a equivalência de tempo depende da temporização da página.',
].join(' ');

/**
 * Estado da navegação do turno. `aberto`: a entrada do turno (Tab ou clique) pode levar o foco a outro
 * elemento pela ação padrão. `saida`: uma perda de foco já foi atribuída à entrada e falta o foco de
 * chegada. `fechado`: a ida e a volta da navegação já foram atribuídas. `nenhum`: fora de navegação.
 */
type EstadoNavegacao = 'nenhum' | 'aberto' | 'saida' | 'fechado';

/** Função serializável: vigia mutações do documento, foco e rolagem (armada antes da primeira leitura). */
export function armarVigia(janelaMs: number): boolean {
  const w = window as unknown as { __validadorVigia?: VigiaPagina; __validadorBase?: unknown };
  // Vigia de tentativa anterior na mesma página: desarma antes de armar a nova.
  w.__validadorVigia?.desarmar();
  delete w.__validadorBase;
  const ouvintes: [EventTarget, string, (evento: Event) => void, boolean][] = [];
  const vigia: VigiaPagina = {
    doc: document,
    n: 0,
    obs: new MutationObserver((registros) => {
      vigia.n += registros.length;
    }),
    entradaEm: Number.NEGATIVE_INFINITY,
    navegacao: 'nenhum',
    entradaAtual: null,
    focoExterno: 0,
    perdaExterna: 0,
    rolagemExterna: 0,
    saidasPendentes: new Set<Event>(),
    saidaSemCaptura: false,
    saindoFoco: null,
    saindoPonteiro: null,
    saidaNaoObservada: false,
    perdaPendente: false,
    focado: null,
    apontado: null,
    divergencia: null,
    desarmar: () => {
      vigia.obs.disconnect();
      for (const [alvo, tipo, fn, captura] of ouvintes) alvo.removeEventListener(tipo, fn, captura);
      ouvintes.length = 0;
    },
  };
  vigia.obs.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  // Foco que já está presente no armamento (ex.: autofocus) entra como ativo.
  const focoInicial = document.activeElement;
  if (
    focoInicial instanceof Element &&
    focoInicial !== document.body &&
    focoInicial !== document.documentElement
  ) {
    vigia.focado = focoInicial;
  }
  const ouvir = (
    alvo: EventTarget,
    tipo: string,
    fn: (evento: Event) => void,
    captura: boolean,
  ) => {
    alvo.addEventListener(tipo, fn, captura);
    ouvintes.push([alvo, tipo, fn, captura]);
  };
  // Os ouvintes de captura de foco, ponteiro e entrada ficam no window: ele é o primeiro nó do caminho do
  // evento, então a vigia vê a saída antes de qualquer handler da página. stopPropagation() num handler de
  // captura do window não os impede (mesmo nó); só stopImmediatePropagation() antes deles, e essa falta
  // aparece na checagem de coerência do foco.
  // Entrada do método (teclado ou ponteiro): o foco recebido na mesma tarefa é da entrada. `entradaAtual`
  // é o próprio evento: enquanto ele é despachado, seu eventPhase não é NONE.
  const entrada = (evento: Event) => {
    vigia.entradaEm = performance.now();
    vigia.entradaAtual = evento;
    const navega = evento.type === 'keydown' ? (evento as KeyboardEvent).key === 'Tab' : true;
    vigia.navegacao = navega ? 'aberto' : 'nenhum';
    setTimeout(() => {
      vigia.navegacao = 'nenhum';
    }, 0);
  };
  for (const tipo of ['keydown', 'pointerdown', 'mousedown', 'touchstart']) {
    ouvir(window, tipo, entrada, true);
  }
  // Foco ou perda de foco é atribuído à entrada se ocorre durante o despacho dela, ou como ação padrão
  // (Tab ou clique) que ainda não foi cancelada. Uma entrada cancelada com preventDefault() não move o foco
  // por ação padrão, então qualquer foco depois dela é de script e não é atribuído. Um temporizador da
  // página, mesmo que caia no turno, não tem como provar a ação padrão: só a navegação aberta, não cancelada
  // e no máximo uma ida e uma volta por entrada são atribuídas.
  const noDespachoDaEntrada = () =>
    vigia.entradaAtual !== null && vigia.entradaAtual.eventPhase !== Event.NONE;
  const navegacaoPermitida = () =>
    vigia.entradaAtual !== null && !vigia.entradaAtual.defaultPrevented;
  // Divergência de layout observada durante a regra: amostra de forma síncrona em cada foco, em cada
  // ponteiro sobre elemento e em cada saída (perda de foco ou de ponteiro). Nesses eventos a leitura de
  // layout força o estilo novo; assim a mudança transitória de um elemento é vista mesmo que volte ao
  // normal antes do fim da regra (um temporizador chega tarde demais). `saindo` é o elemento que
  // acaba de perder foco ou ponteiro: nessa amostra ele ainda é tratado como ativo, para que o próprio
  // efeito de estado da saída não conte como divergência.
  const amostrar = (saindo: Element | null = null) => {
    const base = w.__validadorBase as
      { comparar: (saindo: Element | null) => string | null } | undefined;
    if (!base || vigia.divergencia !== null) return;
    vigia.divergencia = base.comparar(saindo);
  };
  ouvir(
    window,
    'focusin',
    (evento) => {
      // Foco que chega enquanto um elemento ainda é o registrado, sem que a saída dele tenha passado pela
      // captura do window (handler com stopImmediatePropagation antes da vigia), é uma saída não observada:
      // o foco final ficaria coerente, mas a perda não foi amostrada. Invalida, sem depender do estado final.
      // Vale também para o mesmo elemento: a ida e a volta bloqueadas deixam o registro intacto, e o foco
      // final coincide com o que a vigia guardou.
      if (
        evento.target instanceof Element &&
        vigia.focado !== null &&
        vigia.saindoFoco !== vigia.focado
      ) {
        vigia.saidaNaoObservada = true;
      }
      vigia.saindoFoco = null;
      // O elemento que perde o foco volta à comparação completa no focusout; o que recebe fica
      // comparado sem as propriedades de estado enquanto o tiver.
      if (evento.target instanceof Element) vigia.focado = evento.target;
      // Foco recebido na mesma navegação também resolve a perda pendente.
      vigia.perdaPendente = false;
      if (!noDespachoDaEntrada()) {
        const navegando = vigia.navegacao === 'aberto' || vigia.navegacao === 'saida';
        if (navegando && navegacaoPermitida()) vigia.navegacao = 'fechado';
        else vigia.focoExterno += 1;
      }
      amostrar();
    },
    true,
  );
  // Saídas são registradas na captura do window (antes de qualquer handler da página) e amostradas no
  // borbulhamento: os handlers de blur/pointerout da própria página já rodaram quando a amostra é feita,
  // então a mudança que eles provocam entra na comparação. Saída registrada na captura e sem amostra no
  // borbulhamento (propagação interrompida por handler) fica pendente, e a validação invalida.
  ouvir(
    window,
    'focusout',
    (evento) => {
      const saindo = evento.target instanceof Element ? evento.target : null;
      vigia.saidasPendentes.add(evento);
      vigia.saindoFoco = saindo;
      const naDespacho = noDespachoDaEntrada();
      // Atribuída à entrada: durante o despacho dela, ou a navegação aberta e não cancelada com destino
      // (relatedTarget). Sem destino (ex.: Tab que entra num iframe), a perda fica pendente e a validação
      // aceita só se o foco ativo é um iframe.
      const navegavel = !naDespacho && vigia.navegacao === 'aberto' && navegacaoPermitida();
      const comDestino = (evento as FocusEvent).relatedTarget instanceof Element;
      if (navegavel && comDestino) vigia.navegacao = 'saida';
      const atribuida = naDespacho || (navegavel && comDestino);
      if (saindo !== null && saindo === vigia.focado && !atribuida) {
        if (navegavel) vigia.perdaPendente = true;
        else vigia.perdaExterna += 1;
      }
    },
    true,
  );
  ouvir(
    document,
    'focusout',
    (evento) => {
      if (!vigia.saidasPendentes.delete(evento)) vigia.saidaSemCaptura = true;
      const saindo = evento.target instanceof Element ? evento.target : null;
      if (saindo !== null && saindo === vigia.focado) vigia.focado = null;
      amostrar(saindo);
    },
    false,
  );
  ouvir(
    window,
    'pointerover',
    (evento) => {
      // Mesmo caso do foco: ponteiro que entra sem a saída do elemento apontado ter sido observada
      // (stopImmediatePropagation antes da vigia) invalida, mesmo que a amostra final pareça coerente. Vale
      // também para o mesmo elemento: a saída bloqueada e a volta ao botão deixam o registro intacto.
      if (evento.target instanceof Element) {
        if (vigia.apontado !== null && vigia.saindoPonteiro !== vigia.apontado) {
          vigia.saidaNaoObservada = true;
        }
        vigia.apontado = evento.target;
      }
      vigia.saindoPonteiro = null;
      amostrar();
    },
    true,
  );
  ouvir(
    window,
    'pointerout',
    (evento) => {
      vigia.saidasPendentes.add(evento);
      vigia.saindoPonteiro = evento.target instanceof Element ? evento.target : null;
    },
    true,
  );
  ouvir(
    document,
    'pointerout',
    (evento) => {
      if (!vigia.saidasPendentes.delete(evento)) vigia.saidaSemCaptura = true;
      const saindo = evento.target instanceof Element ? evento.target : null;
      if (saindo !== null && saindo === vigia.apontado) vigia.apontado = null;
      amostrar(saindo);
    },
    false,
  );
  ouvir(
    document,
    'scroll',
    () => {
      if (performance.now() - vigia.entradaEm > janelaMs) vigia.rolagemExterna += 1;
    },
    true,
  );
  w.__validadorVigia = vigia;
  return true;
}

/** Função serializável: desarma a vigia (observador e ouvintes) e apaga a base da página. */
export function desarmarVigia(): boolean {
  const w = window as unknown as { __validadorVigia?: VigiaPagina; __validadorBase?: unknown };
  w.__validadorVigia?.desarmar();
  delete w.__validadorVigia;
  delete w.__validadorBase;
  return true;
}

interface VigiaPagina {
  doc: Document;
  n: number;
  obs: MutationObserver;
  /** performance.now() da última entrada de teclado ou ponteiro. */
  entradaEm: number;
  /** Há entrada na tarefa atual (o foco vindo de uma entrada acontece nela). */
  /** Navegação do turno atual (ver EstadoNavegacao). */
  navegacao: EstadoNavegacao;
  /** Evento de entrada mais recente; enquanto é despachado, seu eventPhase não é NONE. */
  entradaAtual: Event | null;
  /** Foco recebido sem entrada na mesma tarefa, desde o armamento. */
  focoExterno: number;
  /** Foco perdido sem entrada na mesma tarefa (ex.: blur por temporizador), desde o armamento. */
  perdaExterna: number;
  /** Saídas (foco ou ponteiro) registradas na captura e ainda sem amostra no borbulhamento. */
  saidasPendentes: Set<Event>;
  /** Saída chegou ao borbulhamento sem ter sido registrada na captura: não se sabe se foi atribuída. */
  saidaSemCaptura: boolean;
  /** Elemento cuja saída de foco foi registrada na captura e ainda não foi seguida de foco recebido. */
  saindoFoco: Element | null;
  /** Elemento cuja saída de ponteiro foi registrada na captura e ainda não foi seguida de ponteiro sobre outro. */
  saindoPonteiro: Element | null;
  /**
   * Entrada de foco ou ponteiro em outro elemento sem a saída do anterior ter sido registrada: a saída não
   * foi observada. Fica ligada até a validação, então a tentativa invalida.
   */
  saidaNaoObservada: boolean;
  /** Perda de foco sem destino numa navegação, ainda sem foco recebido para confirmá-la. */
  perdaPendente: boolean;
  /** Rolagem fora da janela de entrada, desde o armamento. */
  rolagemExterna: number;
  /** Elemento com foco agora (comparado sem as propriedades de estado enquanto o tiver). */
  focado: Element | null;
  /** Elemento sob o ponteiro agora (mesmo tratamento do foco). */
  apontado: Element | null;
  /** Primeira divergência de layout de elemento não focado observada durante a regra. */
  divergencia: string | null;
  desarmar: () => void;
}

export interface EstadoVigia {
  /** Mutações contadas desde o armamento; -1 quando a vigia não existe (documento novo). */
  mutacoes: number;
  mesmoDocumento: boolean;
  /** readyState "complete" precede o evento load: true significa que o load já começou. */
  carregou: boolean;
  focoExterno: number;
  rolagemExterna: number;
  /**
   * O foco ativo da página é o que a vigia registrou. Falso quando o foco mudou sem a vigia ver o evento
   * (evento bloqueado antes da vigia por stopImmediatePropagation): a mudança não é atribuída nem contada,
   * então a leitura invalida.
   */
  focoCoerente: boolean;
}

/** Função serializável: lê o contador da vigia e o estado de carregamento. */
export function estadoVigia(): EstadoVigia {
  const w = window as unknown as { __validadorVigia?: VigiaPagina };
  const vigia = w.__validadorVigia;
  const carregou = document.readyState === 'complete';
  if (!vigia) {
    return {
      mutacoes: -1,
      mesmoDocumento: false,
      carregou,
      focoExterno: 0,
      rolagemExterna: 0,
      focoCoerente: false,
    };
  }
  vigia.n += vigia.obs.takeRecords().length;
  const ativo = document.activeElement;
  const efetivo =
    ativo instanceof Element && ativo !== document.body && ativo !== document.documentElement
      ? ativo
      : null;
  // Tab que entra num iframe não tem focusin no documento pai: o iframe ativo sem foco registrado é o caso já
  // aceito pela validação (ver decidirChecagem).
  const focoCoerente =
    efetivo === vigia.focado || (efetivo instanceof HTMLIFrameElement && vigia.focado === null);
  return {
    mutacoes: vigia.n,
    mesmoDocumento: vigia.doc === document,
    carregou,
    focoExterno: vigia.focoExterno,
    rolagemExterna: vigia.rolagemExterna,
    focoCoerente,
  };
}

export type ResultadoBase =
  | { ok: true }
  | {
      ok: false;
      motivo:
        | 'foco-externo'
        | 'perda-foco-externa'
        | 'rolagem-externa'
        | 'saida-nao-observada'
        | 'layout';
      detalhe: string;
    };

/**
 * Função serializável. Com `capturar`, grava a base de layout (geometria em coordenadas de
 * documento, exceto fixed e sticky, e estilos relevantes) e as contagens de foco e rolagem externos,
 * no estado já validado, e uma função de comparação que a vigia também usa durante a regra.
 * Sem `capturar`, confere: nenhum foco, perda de foco ou rolagem ocorreu fora de uma entrada, nenhuma
 * divergência foi observada durante a regra (amostrada nas entradas e nas saídas de foco e ponteiro) e
 * o estado atual não tem elemento diferente da base.
 * O elemento com foco ou ponteiro agora é comparado sem as propriedades de estado; os demais, por
 * completo (inclusive os que perderam o foco ou o ponteiro). Na amostra da própria saída, o elemento
 * que sai ainda é tratado como ativo.
 */
export function baseRelativa(args: { capturar: boolean; max: number }): ResultadoBase {
  const w = window as unknown as {
    __validadorVigia?: VigiaPagina;
    __validadorBase?: {
      comparar: (saindo: Element | null) => string | null;
      focoExterno: number;
      perdaExterna: number;
      rolagemExterna: number;
    };
  };
  const vigia = w.__validadorVigia;
  if (!vigia) return { ok: false, motivo: 'layout', detalhe: 'vigia ausente' };
  const sig = (el: Element, reduzida: boolean): string => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const fixo = s.position === 'fixed' || s.position === 'sticky';
    const x = fixo ? r.left : r.left + window.scrollX;
    const y = fixo ? r.top : r.top + window.scrollY;
    const campos = [
      el.localName,
      x.toFixed(1),
      y.toFixed(1),
      r.width.toFixed(1),
      r.height.toFixed(1),
      s.display,
      s.visibility,
      s.position,
      s.fontFamily,
      s.fontSize,
      s.fontWeight,
      s.lineHeight,
      s.letterSpacing,
      s.wordSpacing,
      s.paddingTop,
    ];
    // Propriedades que o próprio foco e o próprio ponteiro costumam alterar; ficam de fora só
    // enquanto o elemento está ativo.
    if (!reduzida) {
      campos.push(s.opacity, s.color, s.backgroundColor, s.outlineStyle, s.transform);
      campos.push(s.borderTopWidth);
    }
    return campos.join('|');
  };
  const ativo = (el: Element) => el === vigia.focado || el === vigia.apontado;
  if (args.capturar) {
    // Foco já presente no armamento (ex.: autofocus) entra como ativo, com a base no mesmo estado.
    const foco = document.activeElement;
    if (foco instanceof Element && foco !== document.body && foco !== document.documentElement) {
      vigia.focado = foco;
    }
    const els = Array.from(document.body.getElementsByTagName('*')).slice(0, args.max);
    const completas = els.map((el) => sig(el, false));
    const reduzidas = els.map((el) => sig(el, true));
    const comparar = (saindo: Element | null = null): string | null => {
      for (let i = 0; i < els.length; i += 1) {
        const el = els[i] as Element;
        const estaAtivo = ativo(el) || el === saindo;
        if (!el.isConnected) {
          // Remoção de elemento ativo é mudança do DOM: a contagem da vigia a apanha.
          if (estaAtivo) continue;
          return 'elemento não focado removido';
        }
        const esperado = estaAtivo ? reduzidas[i] : completas[i];
        if (sig(el, estaAtivo) !== esperado) {
          const nome = `${el.localName}${el.id ? `#${el.id}` : ''}`.slice(0, 60);
          return `geometria ou estilo de elemento ${estaAtivo ? 'com foco ou ponteiro' : 'não focado'} mudou (${nome})`;
        }
      }
      return null;
    };
    w.__validadorBase = {
      comparar,
      focoExterno: vigia.focoExterno,
      perdaExterna: vigia.perdaExterna,
      rolagemExterna: vigia.rolagemExterna,
    };
    return { ok: true };
  }
  const base = w.__validadorBase;
  if (!base) return { ok: false, motivo: 'layout', detalhe: 'base de layout ausente' };
  // Tab que entra num iframe não gera focusin no documento pai: o destino é o próprio iframe, que é
  // o elemento ativo na validação. Blur() de temporizador deixa o foco no body e invalida.
  if (vigia.perdaPendente && !(document.activeElement instanceof HTMLIFrameElement)) {
    return {
      ok: false,
      motivo: 'perda-foco-externa',
      detalhe: 'foco perdido sem destino e sem foco recebido em seguida',
    };
  }
  if (vigia.saidaSemCaptura || vigia.saidasPendentes.size > 0 || vigia.saidaNaoObservada) {
    return {
      ok: false,
      motivo: 'saida-nao-observada',
      detalhe: 'saída de foco ou ponteiro não chegou à amostra (propagação interrompida)',
    };
  }
  if (vigia.focoExterno > base.focoExterno) {
    return {
      ok: false,
      motivo: 'foco-externo',
      detalhe: 'foco recebido sem entrada de teclado ou ponteiro',
    };
  }
  if (vigia.perdaExterna > base.perdaExterna) {
    return {
      ok: false,
      motivo: 'perda-foco-externa',
      detalhe: 'foco perdido sem entrada de teclado ou ponteiro',
    };
  }
  if (vigia.rolagemExterna > base.rolagemExterna) {
    return {
      ok: false,
      motivo: 'rolagem-externa',
      detalhe: 'rolagem fora da janela de entrada de teclado ou ponteiro',
    };
  }
  const durante = vigia.divergencia ?? base.comparar(null);
  if (durante !== null) return { ok: false, motivo: 'layout', detalhe: durante };
  return { ok: true };
}

export interface Precondicoes {
  ok: boolean;
  pendencias: string[];
}

/**
 * Função serializável: recursos que afetam geometria, contraste e axe precisam estar prontos.
 * Imagens lazy fora da área visível (ou sem caixa) não contam.
 */
export function precondicoesPagina(): Precondicoes {
  const pendencias: string[] = [];
  if (document.fonts.status !== 'loaded') pendencias.push('fontes em carregamento');
  const altura = window.innerHeight;
  const imagemPendente = Array.from(document.images).some((img) => {
    if (img.complete) return false;
    if (img.loading === 'lazy') {
      const r = img.getBoundingClientRect();
      if (r.width === 0 || r.bottom < 0 || r.top > altura) return false;
    }
    return true;
  });
  if (imagemPendente) pendencias.push('imagem incompleta');
  const folhaPendente = Array.from(document.querySelectorAll('link[rel~="stylesheet"]')).some(
    (el) => {
      const link = el as HTMLLinkElement;
      return !link.disabled && link.sheet === null;
    },
  );
  if (folhaPendente) pendencias.push('folha de estilo pendente');
  return { ok: pendencias.length === 0, pendencias };
}

/**
 * Base de layout dentro da leitura: nenhuma; capturada (na mesma avaliação que valida a liberação);
 * ou comparada com a base já gravada (modo relativo da validação).
 */
export type ModoBaseLeitura = 'nenhuma' | 'capturar' | 'comparar';

/** Argumentos da leitura única; o JSON é enviado como texto para a avaliação composta. */
export interface ArgsLeitura {
  loading: string;
  small: number;
  share: number;
  /** Elementos com impressão digital de layout nesta leitura (0 desliga). */
  layoutMax: number;
  base: ModoBaseLeitura;
  /** Máximo de elementos da base capturada (mesmo limite da impressão digital de layout). */
  baseMax: number;
}

/** Resultado de uma única leitura síncrona do navegador. */
export interface LeituraAntecipada {
  /** URL (com fragmento) no mesmo instante da vigia e da amostra. */
  url: string;
  estado: EstadoVigia;
  amostra: ReadinessSample;
  precondicoes: Precondicoes;
  base: ResultadoBase | null;
}

/**
 * Corpo da leitura única, como texto. Não é uma função do módulo: a avaliação do Playwright envia
 * só o texto, e uma referência a outro módulo (importado) não existe na página. Por isso o corpo
 * chama apenas as auxiliares de `LEITURA_AUXILIARES`, que são compostas no mesmo escopo.
 */
const CORPO_LEITURA = `function leituraNaPagina(args) {
  const estado = estadoVigia();
  const url = location.href;
  const amostra = readinessSampleInPage({
    loading: args.loading,
    small: args.small,
    share: args.share,
    layoutMax: args.layoutMax,
  });
  const precondicoes = precondicoesPagina();
  const base =
    args.base === 'capturar'
      ? baseRelativa({ capturar: true, max: args.baseMax })
      : args.base === 'comparar'
        ? baseRelativa({ capturar: false, max: 0 })
        : null;
  return { url, estado, amostra, precondicoes, base };
}`;

/**
 * Auxiliares serializáveis e autocontidas (sem referência a imports) compostas no escopo da leitura.
 * Todas dependem só do DOM e de objetos globais da página.
 */
const LEITURA_AUXILIARES = [readinessSampleInPage, estadoVigia, precondicoesPagina, baseRelativa]
  .map((f) => f.toString())
  .join('\n');

/** Texto da avaliação única: auxiliares e leitura no mesmo escopo, nada de fora dele. */
const LEITURA_TEXTO = `${LEITURA_AUXILIARES}\n${CORPO_LEITURA}`;

/** Executa uma leitura única; o resultado é decidido em Node sem nova chamada ao navegador. */
async function lerNaPagina(page: Page, args: ArgsLeitura): Promise<LeituraAntecipada> {
  const expressao = `(() => { ${LEITURA_TEXTO}\nreturn leituraNaPagina(${JSON.stringify(args)}); })()`;
  return (await page.evaluate(expressao)) as LeituraAntecipada;
}

function argsLeitura(layoutMax: number, base: ModoBaseLeitura): ArgsLeitura {
  return {
    loading: LOADING_TEXT.source,
    small: SMALL_PAGE_TEXT,
    share: DOMINANT_TEXT_SHARE,
    layoutMax,
    base,
    baseMax: LAYOUT_MAX_ELEMENTS,
  };
}

type MotivoFalhaAceite = 'load-venceu' | 'prazo' | 'navegacao';

interface AceiteOk {
  ok: true;
  mutacoesAceitas: number;
  leituras: number;
}

interface FalhaAceite {
  ok: false;
  motivo: MotivoFalhaAceite;
  detalhe: string;
  leituras: number;
}

/**
 * Resultado da liberação. Na recusa, `vigiaDesarmada` diz se a página ficou sem vigia: só então ela
 * pode seguir pelo caminho original. Se a vigia não foi desarmada, a página é descartável.
 */
export type ResultadoAceite = AceiteOk | (FalhaAceite & { vigiaDesarmada: boolean });

/**
 * Libera a recarga antes do load: duas leituras consecutivas limpas, idênticas à referência, sem
 * mutação entre elas. Termina antes do load (aceita), quando o load dispara, na navegação ou no prazo
 * da graça. Recusa desarma a vigia, para a página seguir pelo caminho original sem efeitos dela; se o
 * desarme falhar, a recusa informa `vigiaDesarmada: false` e a página não deve ser reutilizada.
 * Nunca lança por causa do conteúdo do site.
 */
export async function aceitarAntecipada(
  page: Page,
  referencia: ProbeReference,
  opcoes: { loadFired: () => boolean; deadlineAt: number; graceMs: number },
): Promise<ResultadoAceite> {
  let resultado: AceiteOk | FalhaAceite;
  try {
    resultado = await tentarAceitar(page, referencia, opcoes);
  } catch (error) {
    resultado = {
      ok: false,
      motivo: 'navegacao',
      detalhe: `liberação interrompida: ${String(error).slice(0, 120)}`,
      leituras: 0,
    };
  }
  if (resultado.ok) return resultado;
  const vigiaDesarmada = await page.evaluate(desarmarVigia).then(
    () => true,
    () => false,
  );
  return { ...resultado, vigiaDesarmada };
}

async function tentarAceitar(
  page: Page,
  referencia: ProbeReference,
  opcoes: { loadFired: () => boolean; deadlineAt: number; graceMs: number },
): Promise<AceiteOk | FalhaAceite> {
  const falha = (motivo: MotivoFalhaAceite, detalhe: string, leituras: number): FalhaAceite => ({
    ok: false,
    motivo,
    detalhe,
    leituras,
  });
  await page.evaluate(armarVigia, JANELA_ENTRADA_MS);
  let streak = 0;
  let ultimaMutacao: number | null = null;
  let leituras = 0;
  for (;;) {
    if (opcoes.loadFired()) {
      return falha('load-venceu', 'o evento load disparou antes da liberação', leituras);
    }
    if (performance.now() >= opcoes.deadlineAt) {
      return falha(
        'prazo',
        `sem duas leituras limpas antes do prazo da graça (${opcoes.graceMs} ms)`,
        leituras,
      );
    }
    // Cada leitura também captura a base de layout, na mesma avaliação que verifica o estado. A última
    // leitura antes da aceitação é a que vale: a base gravada é a do estado que ela validou.
    const leitura = await lerNaPagina(page, argsLeitura(LAYOUT_MAX_ELEMENTS, 'capturar'));
    leituras += 1;
    const { estado, amostra, precondicoes, url, base } = leitura;
    if (estado.carregou || opcoes.loadFired()) {
      return falha('load-venceu', 'o load começou durante a leitura antecipada', leituras);
    }
    if (estado.mutacoes < 0 || !estado.mesmoDocumento || url !== referencia.finalUrl) {
      return falha('navegacao', 'documento ou URL final diferente da sondagem', leituras);
    }
    // Prazo conferido logo após a leitura que captura a base.
    if (performance.now() >= opcoes.deadlineAt) {
      return falha(
        'prazo',
        `sem duas leituras limpas antes do prazo da graça (${opcoes.graceMs} ms)`,
        leituras,
      );
    }
    const mudou = ultimaMutacao !== null && estado.mutacoes !== ultimaMutacao;
    ultimaMutacao = estado.mutacoes;
    const limpa = amostra.signals.length === 0 && (amostra.textLength > 0 || amostra.semantic > 0);
    const igual =
      amostra.fingerprint === referencia.fingerprint && amostra.layout === referencia.layout;
    const baseOk = base !== null && base.ok;
    const boa = limpa && igual && precondicoes.ok && !mudou && baseOk && estado.focoCoerente;
    streak = boa ? streak + 1 : 0;
    if (streak >= 2) {
      // Prazo e load conferidos de novo depois da última leitura e antes de aceitar.
      if (opcoes.loadFired()) {
        return falha('load-venceu', 'o load disparou antes da aceitação', leituras);
      }
      if (performance.now() >= opcoes.deadlineAt) {
        return falha('prazo', 'o prazo da graça terminou antes da aceitação', leituras);
      }
      return { ok: true, mutacoesAceitas: estado.mutacoes, leituras };
    }
    await page.waitForTimeout(READINESS_INTERVAL_MS);
  }
}

export type MotivoInvalidacao =
  | 'load-disparado'
  | 'documento'
  | 'mutacao'
  | 'layout'
  | 'precondicao'
  | 'foco-externo'
  | 'perda-foco-externa'
  | 'saida-nao-observada'
  | 'rolagem-externa'
  | 'erro-validacao';

export type ResultadoChecagem =
  { ok: true } | { ok: false; motivo: MotivoInvalidacao; detalhe: string };

/** Decisão sobre uma leitura única; função pura, sem chamada ao navegador. */
export function decidirChecagem(
  leitura: LeituraAntecipada,
  referencia: ProbeReference,
  aceite: { mutacoesAceitas: number },
  completa: boolean,
  modo: 'absoluto' | 'relativo',
): ResultadoChecagem {
  const { estado, amostra, precondicoes, url, base } = leitura;
  if (estado.carregou) {
    return { ok: false, motivo: 'load-disparado', detalhe: 'o load disparou durante o grupo' };
  }
  if (estado.mutacoes < 0 || !estado.mesmoDocumento || url !== referencia.finalUrl) {
    return { ok: false, motivo: 'documento', detalhe: 'documento ou URL final mudou' };
  }
  if (!estado.focoCoerente) {
    return {
      ok: false,
      motivo: 'saida-nao-observada',
      detalhe: 'foco ativo diferente do foco registrado pela vigia (mudança não observada)',
    };
  }
  if (!completa) return { ok: true };
  if (estado.mutacoes !== aceite.mutacoesAceitas) {
    return {
      ok: false,
      motivo: 'mutacao',
      detalhe: `${estado.mutacoes - aceite.mutacoesAceitas} mutação(ões) do DOM desde a liberação`,
    };
  }
  if (amostra.fingerprint !== referencia.fingerprint) {
    return { ok: false, motivo: 'mutacao', detalhe: 'impressão digital de texto/HTML diferente' };
  }
  if (modo === 'absoluto') {
    if (amostra.layout !== referencia.layout) {
      return {
        ok: false,
        motivo: 'layout',
        detalhe: amostra.layoutErro
          ? 'coleta de layout falhou nesta leitura'
          : 'geometria, estilo, foco ou rolagem diferentes',
      };
    }
  } else {
    if (base === null || !base.ok) {
      const motivo = base?.ok === false ? base.motivo : 'layout';
      const detalhe = base?.ok === false ? base.detalhe : 'base de layout ausente';
      return { ok: false, motivo, detalhe };
    }
  }
  if (!precondicoes.ok) {
    return { ok: false, motivo: 'precondicao', detalhe: precondicoes.pendencias.join('; ') };
  }
  return { ok: true };
}

/**
 * Validação em um ponto do grupo: uma leitura síncrona, decidida sobre ela. Sempre: load não
 * disparado, mesmo documento e URL. Completa: também mutações desde a liberação, impressão digital
 * de texto/HTML e layout (absoluto, com foco e rolagem; relativo, contra a base da liberação).
 * Erro de avaliação vira invalidação (`erro-validacao`), nunca exceção para quem chama.
 */
export async function checarAntecipada(
  page: Page,
  referencia: ProbeReference,
  aceite: { mutacoesAceitas: number },
  completa: boolean,
  modo: 'absoluto' | 'relativo' = 'absoluto',
): Promise<ResultadoChecagem> {
  try {
    const leitura = await lerNaPagina(
      page,
      argsLeitura(
        completa && modo === 'absoluto' ? LAYOUT_MAX_ELEMENTS : 0,
        modo === 'relativo' ? 'comparar' : 'nenhuma',
      ),
    );
    return decidirChecagem(leitura, referencia, aceite, completa, modo);
  } catch (error) {
    return {
      ok: false,
      motivo: 'erro-validacao',
      detalhe: `avaliação da validação falhou: ${String(error).slice(0, 120)}`,
    };
  }
}
