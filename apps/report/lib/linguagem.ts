/**
 * Linguagem simples do relatório (M4). Para cada causa registrada pelas regras: título em
 * português, tarefa que fica prejudicada, entregável de correção e benefício esperado. São
 * textos gerais por tipo de problema, não diagnóstico do caso; a mensagem bruta da regra (ou do
 * axe-core) continua nos dados técnicos. Nenhum texto fala em receita, risco jurídico, horas ou
 * preço.
 */
export interface Plain {
  titulo: string;
  tarefa: string;
  entrega: string;
  beneficio: string;
}

const P = (titulo: string, tarefa: string, entrega: string, beneficio: string): Plain => ({
  titulo,
  tarefa,
  entrega,
  beneficio,
});

const LINK = P(
  'Links sem nome compreensível',
  'Navegar entre páginas e saber para onde cada link leva.',
  'Dar a cada link um nome acessível que descreva o destino.',
  'Quem usa leitor de tela ou comando de voz identifica e aciona os links.',
);
const IMAGE = P(
  'Imagens sem descrição adequada',
  'Entender o que as imagens informativas mostram.',
  'Escrever texto alternativo para imagens informativas e marcar as decorativas.',
  'Quem não enxerga a imagem recebe a mesma informação.',
);
const FIELD = P(
  'Campos de formulário sem rótulo',
  'Preencher formulários de contato, inscrição ou busca.',
  'Associar um rótulo visível e programático a cada campo.',
  'Quem usa leitor de tela sabe o que digitar em cada campo.',
);
const CONTRAST = P(
  'Texto com pouco contraste',
  'Ler textos, rótulos e botões.',
  'Ajustar cores de texto e fundo para contraste mínimo de 4,5:1 (3:1 em texto grande).',
  'Leitura possível para pessoas com baixa visão e em telas sob luz forte.',
);
const FOCUS = P(
  'Foco do teclado invisível ou instável',
  'Usar o site sem mouse, sabendo onde se está na página.',
  'Garantir indicador de foco visível e estável em todos os elementos interativos.',
  'Quem navega por teclado acompanha onde está e o que vai acionar.',
);
const KEYBOARD = P(
  'Partes do site inacessíveis pelo teclado',
  'Usar menus, botões e controles sem mouse.',
  'Tornar os controles focáveis e operáveis por teclado, sem armadilhas.',
  'O site passa a ser usável por teclado e por tecnologias assistivas.',
);
const REFLOW = P(
  'Conteúdo que exige rolagem lateral ao ampliar',
  'Ler a página ampliada ou em tela estreita sem rolar para os lados.',
  'Ajustar o CSS para que o conteúdo se reorganize em 320 px de largura.',
  'Leitura contínua para quem amplia a página e em celulares.',
);
const SPACING = P(
  'Texto cortado ao aumentar o espaçamento',
  'Ler textos com espaçamento personalizado.',
  'Remover alturas fixas e cortes que escondem texto quando o espaçamento aumenta.',
  'Pessoas com dislexia ou baixa visão podem ajustar o texto sem perder conteúdo.',
);
const LANG = P(
  'Idioma da página ausente ou inválido',
  'Ouvir o conteúdo com a pronúncia correta no leitor de tela.',
  'Declarar o idioma correto no elemento html.',
  'O leitor de tela lê o português com a voz e a pronúncia certas.',
);
const TITLE = P(
  'Título da página ausente ou repetido',
  'Identificar a página e alternar entre abas.',
  'Dar a cada página um título único e descritivo.',
  'Orientação imediata para quem usa leitor de tela ou muitas abas.',
);
const ZOOM = P(
  'Ampliação bloqueada ou prejudicada',
  'Ampliar o texto e a página no celular.',
  'Permitir o zoom do navegador e evitar perda de conteúdo ao ampliar.',
  'Pessoas com baixa visão leem no tamanho de que precisam.',
);
const MOTION = P(
  'Conteúdo em movimento sem controle',
  'Ler sem distração e pausar o que se move sozinho.',
  'Oferecer botão de pausa ou parar movimento automático com mais de 5 segundos.',
  'Pessoas com déficit de atenção ou leitura lenta acompanham o conteúdo.',
);
const TIME = P(
  'Atualização ou limite de tempo automático',
  'Concluir a leitura ou a tarefa no próprio ritmo.',
  'Remover a atualização automática ou permitir desligar, ajustar ou estender o tempo.',
  'Ninguém perde a tarefa por causa de um tempo que não controla.',
);
const ARIA = P(
  'Marcação ARIA inválida ou contraditória',
  'Usar componentes com leitor de tela e outras tecnologias assistivas.',
  'Corrigir papéis, estados e propriedades ARIA conforme a especificação.',
  'Componentes anunciados de forma correta e previsível.',
);
const STRUCTURE = P(
  'Estrutura da página mal marcada',
  'Navegar por títulos, listas e regiões com leitor de tela.',
  'Marcar títulos, listas, tabelas e regiões com os elementos semânticos corretos.',
  'Navegação rápida e compreensão da organização da página.',
);
const MEDIA = P(
  'Vídeo ou áudio sem alternativa ou controle',
  'Acompanhar vídeos e áudios.',
  'Incluir legendas e garantir controle de reprodução e volume.',
  'Pessoas surdas e quem está sem som acompanham o conteúdo.',
);
const COLOR = P(
  'Informação transmitida só por cor',
  'Perceber destaques, erros e estados indicados por cor.',
  'Acrescentar texto, ícone ou forma onde a cor transmite informação.',
  'Pessoas com daltonismo recebem a mesma informação.',
);
const STATUS = P(
  'Mensagens de status possivelmente não anunciadas',
  'Saber o resultado de uma busca ou ação sem procurar na tela.',
  'Anunciar mensagens de status por região viva (role=status ou alert).',
  'Quem usa leitor de tela é avisado do resultado da ação.',
);
const TARGET = P(
  'Alvos de toque pequenos',
  'Tocar no botão ou link certo no celular.',
  'Aumentar a área de toque ou o espaçamento entre alvos pequenos.',
  'Menos toques errados para quem tem limitações motoras.',
);
const SKIP = P(
  'Atalho para o conteúdo ausente ou quebrado',
  'Ir direto ao conteúdo sem atravessar todo o menu.',
  'Incluir um link "pular para o conteúdo" funcional no início da página.',
  'Navegação por teclado mais rápida em todas as páginas.',
);

/** Regras do axe-core por identificador (causa `axe:<regra>` ou `axe:<regra>:incomplete`). */
const AXE: Record<string, Plain> = {
  'color-contrast': CONTRAST,
  'color-contrast-enhanced': CONTRAST,
  'link-name': LINK,
  'link-in-text-block': COLOR,
  'image-alt': IMAGE,
  'input-image-alt': IMAGE,
  'role-img-alt': IMAGE,
  'svg-img-alt': IMAGE,
  'object-alt': IMAGE,
  'area-alt': IMAGE,
  'image-redundant-alt': IMAGE,
  label: FIELD,
  'select-name': FIELD,
  'input-button-name': FIELD,
  'button-name': P(
    'Botões sem nome compreensível',
    'Acionar botões sabendo o que cada um faz.',
    'Dar a cada botão um nome acessível que descreva a ação.',
    'Quem usa leitor de tela ou comando de voz aciona o botão certo.',
  ),
  'autocomplete-valid': FIELD,
  'label-content-name-mismatch': P(
    'Nome acessível diferente do texto visível',
    'Acionar controles por comando de voz.',
    'Fazer o nome acessível começar pelo texto visível do controle.',
    'Comandos de voz funcionam com o texto que a pessoa vê.',
  ),
  'html-has-lang': LANG,
  'html-lang-valid': LANG,
  'valid-lang': LANG,
  'document-title': TITLE,
  'meta-viewport': ZOOM,
  'meta-viewport-large': ZOOM,
  'meta-refresh': TIME,
  marquee: MOTION,
  blink: MOTION,
  list: STRUCTURE,
  listitem: STRUCTURE,
  'definition-list': STRUCTURE,
  dlitem: STRUCTURE,
  'td-headers-attr': STRUCTURE,
  'th-has-data-cells': STRUCTURE,
  'heading-order': STRUCTURE,
  'empty-heading': STRUCTURE,
  'page-has-heading-one': STRUCTURE,
  region: STRUCTURE,
  bypass: SKIP,
  'frame-title': P(
    'Quadros (iframes) sem título',
    'Entender o conteúdo incorporado (mapas, vídeos, formulários).',
    'Dar um título descritivo a cada iframe.',
    'Quem usa leitor de tela sabe o que há em cada quadro.',
  ),
  'video-caption': MEDIA,
  'audio-caption': MEDIA,
  'no-autoplay-audio': MEDIA,
  'aria-allowed-attr': ARIA,
  'aria-allowed-role': ARIA,
  'aria-hidden-body': ARIA,
  'aria-hidden-focus': ARIA,
  'aria-required-attr': ARIA,
  'aria-required-children': ARIA,
  'aria-required-parent': ARIA,
  'aria-roles': ARIA,
  'aria-valid-attr': ARIA,
  'aria-valid-attr-value': ARIA,
  'aria-prohibited-attr': ARIA,
  'aria-command-name': ARIA,
  'aria-input-field-name': FIELD,
  'aria-toggle-field-name': FIELD,
  'landmark-one-main': STRUCTURE,
  'landmark-unique': STRUCTURE,
  'landmark-no-duplicate-banner': STRUCTURE,
  'landmark-no-duplicate-contentinfo': STRUCTURE,
  'landmark-complementary-is-top-level': STRUCTURE,
  'presentation-role-conflict': ARIA,
  'server-side-image-map': IMAGE,
  'summary-name': KEYBOARD,
  'target-size': TARGET,
  'nested-interactive': KEYBOARD,
  'scrollable-region-focusable': KEYBOARD,
  tabindex: KEYBOARD,
  'duplicate-id-aria': ARIA,
};

/** Causas das regras próprias (prefixo ou nome exato). */
const OWN: [RegExp, Plain][] = [
  [
    /-budget(-exhausted)?$/,
    P(
      'Verificação de teclado incompleta',
      'Usar todos os controles da página pelo teclado.',
      'Completar o teste de teclado manualmente nas paradas que o teste automático não mediu.',
      'Diagnóstico de teclado completo antes de corrigir.',
    ),
  ],
  [
    /^reduced-motion/,
    P(
      'Animações que ignoram a preferência por menos movimento',
      'Usar o site sem animações que causam desconforto.',
      'Reduzir ou desligar animações quando o sistema pede movimento reduzido.',
      'Pessoas com sensibilidade a movimento usam o site sem desconforto.',
    ),
  ],
  [
    /^forced-colors/,
    P(
      'Elementos que podem sumir no alto contraste',
      'Usar o site com cores forçadas (alto contraste do sistema).',
      'Garantir que bordas, ícones e estados continuem visíveis em cores forçadas.',
      'Quem usa alto contraste vê todos os controles.',
    ),
  ],
  [
    /^nontext-contrast/,
    P(
      'Contraste de bordas e ícones de controles',
      'Perceber campos, botões e ícones.',
      'Garantir contraste de 3:1 em bordas de campos, ícones e indicadores de estado.',
      'Controles identificáveis para pessoas com baixa visão.',
    ),
  ],
  [
    /^orientation/,
    P(
      'Conteúdo preso a uma orientação de tela',
      'Usar o site com o celular na posição preferida.',
      'Permitir o uso em retrato e em paisagem.',
      'Quem usa o aparelho fixo numa orientação consegue usar o site.',
    ),
  ],
  [
    /^text-resize/,
    P(
      'Texto que pode falhar ao ser ampliado',
      'Ler o texto ampliado a 200%.',
      'Conferir e ajustar o layout com texto a 200%, sem perda de conteúdo.',
      'Pessoas com baixa visão leem o texto ampliado.',
    ),
  ],
  [
    /^drag-/,
    P(
      'Ações de arrastar sem alternativa',
      'Usar controles que exigem arrastar.',
      'Oferecer alternativa de toque ou clique simples para cada ação de arrastar.',
      'Pessoas com limitações motoras concluem a ação.',
    ),
  ],
  [
    /^hover-focus/,
    P(
      'Conteúdo que aparece ao passar o mouse ou focar',
      'Ler dicas e menus que aparecem sob o ponteiro ou o foco.',
      'Permitir dispensar, manter visível e alcançar o conteúdo adicional.',
      'Quem usa ampliação lê o conteúdo sem perdê-lo.',
    ),
  ],
  [
    /^(modal-|dialog-)/,
    P(
      'Diálogos difíceis de usar pelo teclado',
      'Abrir, usar e fechar janelas de diálogo sem mouse.',
      'Levar o foco ao diálogo, mantê-lo dentro, permitir sair com Esc e devolver o foco.',
      'Quem usa teclado ou leitor de tela conclui a tarefa no diálogo.',
    ),
  ],
  [
    /^menu-/,
    P(
      'Menu que não funciona pelo teclado',
      'Abrir o menu e chegar às páginas sem mouse.',
      'Tornar o menu operável por teclado, com estado aberto/fechado anunciado.',
      'Navegação completa pelo teclado.',
    ),
  ],
  [
    /^form-captcha/,
    P(
      'Verificação humana (CAPTCHA) possivelmente sem alternativa',
      'Concluir formulários protegidos por CAPTCHA.',
      'Oferecer alternativa acessível ao CAPTCHA ou método sem teste cognitivo.',
      'Mais pessoas concluem o envio do formulário.',
    ),
  ],
  [
    /^form-password/,
    P(
      'Campo de senha: colar e preenchimento automático',
      'Entrar ou cadastrar sem memorizar a senha.',
      'Permitir colar e o preenchimento automático no campo de senha.',
      'Acesso sem depender da memória.',
    ),
  ],
  [/^link-/, LINK],
  [/^image-/, IMAGE],
  [/^form-(missing-name|name-)/, FIELD],
  [
    /^form-required/,
    P(
      'Campos obrigatórios sem indicação clara',
      'Saber quais campos precisam ser preenchidos.',
      'Indicar a obrigatoriedade em texto e de forma programática.',
      'Menos erros e retrabalho no preenchimento.',
    ),
  ],
  [
    /^form-error/,
    P(
      'Erros de formulário pouco identificados',
      'Entender e corrigir erros no formulário.',
      'Descrever cada erro em texto, associado ao campo e anunciado.',
      'A pessoa sabe o que corrigir sem depender de cor ou posição.',
    ),
  ],
  [
    /^form-autocomplete/,
    P(
      'Campos pessoais sem preenchimento automático',
      'Preencher dados pessoais com menos esforço.',
      'Declarar o atributo autocomplete nos campos de dados pessoais.',
      'Menos digitação para pessoas com limitações motoras ou cognitivas.',
    ),
  ],
  [/^focus-visible/, FOCUS],
  [
    /^focus-obscured/,
    P(
      'Foco escondido por conteúdo fixo',
      'Ver o elemento em foco ao navegar por teclado.',
      'Evitar que barras fixas cubram o elemento em foco.',
      'O foco permanece visível durante a navegação.',
    ),
  ],
  [
    /^focus-order/,
    P(
      'Ordem de foco confusa',
      'Navegar por teclado numa sequência lógica.',
      'Alinhar a ordem de foco à ordem visual e de leitura.',
      'Navegação previsível por teclado.',
    ),
  ],
  [/^keyboard-/, KEYBOARD],
  [/^skip-link/, SKIP],
  [/^landmark-/, STRUCTURE],
  [/^heading-/, STRUCTURE],
  [/^title-/, TITLE],
  [/^(lang|language)-/, LANG],
  [/^zoom-/, ZOOM],
  [/^reflow-/, REFLOW],
  [/^text-spacing/, SPACING],
  [/^target-size/, TARGET],
  [/^(media-autoplay|media-audible)/, MEDIA],
  [/^media-/, MEDIA],
  [/^(auto-advancing-carousel|marquee|long-animation|autoplay-loop-video)$/, MOTION],
  [/^(meta-refresh|countdown)/, TIME],
  [/^(color-only|state-color-only)/, COLOR],
  [/^status-change/, STATUS],
];

/** Título, tarefa, entregável e benefício para uma causa; recai no título da regra. */
export function plainFor(cause: string, _family: string, ruleTitle: string): Plain {
  const axe = /^axe:([a-z0-9-]+)/.exec(cause);
  const fromAxe = axe?.[1] ? AXE[axe[1]] : undefined;
  if (fromAxe) return fromAxe;
  if (axe?.[1]) {
    return P(
      `Item reprovado na verificação automática (regra ${axe[1]})`,
      'Usar a página com tecnologias assistivas.',
      'Corrigir conforme a documentação da regra indicada nos dados técnicos.',
      'Remove um obstáculo detectado pela verificação automática.',
    );
  }
  for (const [re, plain] of OWN) if (re.test(cause)) return plain;
  // Sem mapeamento: texto neutro com o título da regra (nunca um texto de outra família).
  return P(
    ruleTitle,
    'Usar a página com tecnologias assistivas.',
    'Revisar o item conforme o método descrito na regra.',
    'Decisão fundamentada sobre a correção.',
  );
}

/**
 * Título condicional para indícios (needs-review): pede verificação e nunca afirma o problema.
 * Ex.: "Ações de arrastar sem alternativa" vira "Verificar alternativa para arrastar".
 */
const VERIFY: Record<string, string> = {
  'Links sem nome compreensível': 'Verificar nomes dos links',
  'Imagens sem descrição adequada': 'Verificar descrições das imagens',
  'Campos de formulário sem rótulo': 'Verificar rótulos dos campos',
  'Texto com pouco contraste': 'Verificar contraste do texto',
  'Foco do teclado invisível ou instável': 'Verificar a visibilidade do foco',
  'Partes do site inacessíveis pelo teclado': 'Verificar uso pelo teclado',
  'Conteúdo que exige rolagem lateral ao ampliar': 'Verificar adaptação a telas estreitas',
  'Texto cortado ao aumentar o espaçamento': 'Verificar texto com espaçamento aumentado',
  'Idioma da página ausente ou inválido': 'Verificar o idioma declarado',
  'Título da página ausente ou repetido': 'Verificar títulos das páginas',
  'Ampliação bloqueada ou prejudicada': 'Verificar a ampliação da página',
  'Conteúdo em movimento sem controle': 'Verificar controle do movimento automático',
  'Atualização ou limite de tempo automático': 'Verificar limites de tempo',
  'Marcação ARIA inválida ou contraditória': 'Verificar marcação ARIA',
  'Estrutura da página mal marcada': 'Verificar estrutura da página',
  'Vídeo ou áudio sem alternativa ou controle': 'Verificar alternativas e controles de mídia',
  'Informação transmitida só por cor': 'Verificar informação transmitida por cor',
  'Mensagens de status possivelmente não anunciadas': 'Verificar anúncio de mensagens de status',
  'Alvos de toque pequenos': 'Verificar tamanho dos alvos de toque',
  'Atalho para o conteúdo ausente ou quebrado': 'Verificar atalho para o conteúdo',
  'Botões sem nome compreensível': 'Verificar nomes dos botões',
  'Nome acessível diferente do texto visível': 'Verificar nome acessível e texto visível',
  'Quadros (iframes) sem título': 'Verificar títulos dos quadros',
  'Verificação de teclado incompleta': 'Completar o teste de teclado',
  'Animações que ignoram a preferência por menos movimento':
    'Verificar a preferência por menos movimento',
  'Elementos que podem sumir no alto contraste': 'Verificar elementos em alto contraste',
  'Contraste de bordas e ícones de controles': 'Verificar contraste de bordas e ícones',
  'Conteúdo preso a uma orientação de tela': 'Verificar uso em retrato e paisagem',
  'Texto que pode falhar ao ser ampliado': 'Verificar texto ampliado a 200%',
  'Ações de arrastar sem alternativa': 'Verificar alternativa para arrastar',
  'Conteúdo que aparece ao passar o mouse ou focar':
    'Verificar conteúdo exibido ao passar o mouse ou focar',
  'Diálogos difíceis de usar pelo teclado': 'Verificar diálogos pelo teclado',
  'Menu que não funciona pelo teclado': 'Verificar o menu pelo teclado',
  'Verificação humana (CAPTCHA) possivelmente sem alternativa': 'Verificar alternativa ao CAPTCHA',
  'Campo de senha: colar e preenchimento automático':
    'Verificar colar e preencher no campo de senha',
  'Campos obrigatórios sem indicação clara': 'Verificar indicação de campos obrigatórios',
  'Erros de formulário pouco identificados': 'Verificar identificação de erros',
  'Campos pessoais sem preenchimento automático': 'Verificar preenchimento automático',
  'Foco escondido por conteúdo fixo': 'Verificar se o foco fica encoberto',
  'Ordem de foco confusa': 'Verificar a ordem de foco',
};

export function verifyTitle(plain: Plain): string {
  return VERIFY[plain.titulo] ?? `Verificar: ${plain.titulo.replace(/\s*\(revisão\)$/i, '')}`;
}
