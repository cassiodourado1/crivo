import { h, type VNodeChild } from 'vue';
import { ANONYMOUS_SESSION_HOURS, type Session } from '../../auth.ts';
import { IconeLucide } from '../icones.ts';
import {
  ATRIBUTOS_EXTERNOS,
  AvisoNovaAba,
  Botao,
  Etiqueta,
  Faixa,
  MockFoco,
  Mensagem,
  SituacaoAvaliacao,
  type SituacaoChave,
  Titulo,
} from '../componentes.ts';
import { AJUDA, CAMPO, LEDE, MSG_ERRO, MSG_OK, NOTA, TITULO_SECAO } from '../tokens.ts';
import {
  ASSUNTOS_CONTATO,
  CONTATO_RETENCAO_DIAS,
  type ErrosContato,
  type ValoresContato,
} from '../../contato.ts';
import { SeletorAnalise } from './seletor.ts';

/** Destinos de contato autorizados. O número e o e-mail não aparecem em texto na página. */
export const LINK_WHATSAPP =
  'https://wa.me/5571996090599?text=Oi%2C%20quero%20falar%20com%20o%20especialista%20sobre%20consultoria%20do%20Crivo.';
export const LINK_LINKEDIN = 'https://www.linkedin.com/in/cassio-dourado';

/** Estado do formulário de contato ao renderizar a landing (erro, sucesso e valores). */
export interface EstadoContato {
  envioId: string;
  valores: ValoresContato;
  erros: ErrosContato;
  erroGeral: string | null;
  sucesso: boolean;
}

export const VALORES_CONTATO_VAZIOS: ValoresContato = {
  nome: '',
  email: '',
  empresaSite: '',
  assunto: '',
  mensagem: '',
};

/** Atalhos para as ações principais da landing. */
export function NavegacaoLanding(logado = false): VNodeChild {
  const item = 'text-tinta hover:text-primaria hover:underline';
  return h(
    'nav',
    {
      'aria-label': 'Navegação principal',
      class: 'flex flex-wrap items-center gap-x-6 gap-y-2 text-sm font-semibold',
    },
    [
      h('a', { class: item, href: '#analisar' }, 'Análise gratuita'),
      h('a', { class: item, href: '#ofertas' }, 'Como contratar'),
      h('a', { class: item, href: '#contato' }, 'Contato'),
      h('a', { class: item, href: logado ? '/painel' : '/entrar' }, logado ? 'Painel' : 'Entrar'),
      h(
        'a',
        {
          class:
            'hidden min-h-11 items-center gap-1 rounded-md bg-primaria px-4 py-2 text-white no-underline hover:bg-primaria-forte md:inline-flex',
          href: '#analisar',
        },
        'Analisar grátis',
      ),
    ],
  );
}

/**
 * Prévia do relatório no hero: a prova do produto no lugar de uma foto de stock.
 * Mostra um achado real do fixture (foco encoberto por barra fixa) e os quatro estados.
 */
function PreviaRelatorio(): VNodeChild {
  const estados: [SituacaoChave, string][] = [
    ['passou', 'Atende ao que foi testado.'],
    ['falhou', 'Barreira observada, com evidência.'],
    ['revisao', 'Indício que precisa de julgamento humano.'],
    ['nao-verificado', 'Não foi possível testar nesta análise.'],
  ];
  return h(
    'section',
    {
      class: 'mx-auto w-full max-w-[36rem] border border-borda bg-superficie text-tinta',
      'aria-label': 'Exemplo de relatório do Crivo',
    },
    [
      h(
        'div',
        {
          class:
            'flex flex-wrap items-center justify-between gap-2 border-b border-borda px-5 py-3',
        },
        [
          h('p', { class: 'text-xs font-bold text-suave' }, [
            'Relatório · ',
            h('span', { class: 'font-mono text-tinta' }, 'm2/teclado/foco-encoberto.html'),
          ]),
          h('p', { class: 'text-xs font-semibold text-suave' }, 'Teclado'),
        ],
      ),
      h('div', { class: 'grid gap-4 p-5 sm:grid-cols-[1fr_auto]' }, [
        h('div', null, [
          h('p', { class: 'mb-3 text-sm font-bold' }, 'Foco do teclado encoberto'),
          MockFoco({ encoberto: true }),
        ]),
        h('div', { class: 'grid content-start gap-2 text-sm sm:w-44' }, [
          SituacaoAvaliacao({ situacao: 'falhou' }),
          h('p', { class: 'text-suave' }, 'Critério WCAG 2.4.11: foco não encoberto.'),
        ]),
      ]),
      h(
        'ul',
        { class: 'grid gap-px border-t border-borda bg-borda', 'aria-label': 'Estados possíveis' },
        estados.map(([situacao, texto]) =>
          h('li', { class: 'flex items-center gap-3 bg-superficie px-5 py-3 text-sm' }, [
            h('span', { class: 'w-40 shrink-0' }, [SituacaoAvaliacao({ situacao })]),
            h('span', { class: 'text-suave' }, texto),
          ]),
        ),
      ),
    ],
  );
}

interface AuditoriaRecente {
  id: string;
  status: 'fila' | 'executando' | 'concluida' | 'falhou';
  criada: string;
}

function Apresentacao(auditoriasRecentes: AuditoriaRecente[]): VNodeChild {
  const acaoPorStatus = {
    fila: 'Acompanhar análise na fila',
    executando: 'Acompanhar análise em andamento',
    concluida: 'Ver resultado concluído',
    falhou: 'Ver detalhes da análise',
  } as const;
  const statusPorStatus = {
    fila: 'Na fila',
    executando: 'Em andamento',
    concluida: 'Concluída',
    falhou: 'Não concluída',
  } as const;
  return Faixa({
    tom: 'escuro',
    espaco: 'py-16 md:py-24',
    children: h('div', { class: 'grid items-center gap-12 md:grid-cols-[1.1fr_0.9fr]' }, [
      h('div', null, [
        Etiqueta({ claro: true, children: 'Acessibilidade que vira ação' }),
        Titulo({
          nivel: 1,
          classes: 'mb-5 max-w-[17ch] text-4xl font-bold leading-tight tracking-tight md:text-6xl',
          children: [
            'Transforme barreiras do seu site em ',
            h('span', { class: 'text-menta' }, 'prioridades claras.'),
          ],
        }),
        h(
          'p',
          { class: 'max-w-[52ch] text-lg leading-relaxed text-claro' },
          'Você pode testar o Crivo nesta página, sem custo. Ele analisa uma página pública e mostra evidências para sua equipe revisar. Se quiser uma avaliação completa, contrate a consultoria do especialista.',
        ),
        h('div', { class: 'mt-7 flex flex-wrap gap-3' }, [
          Botao({
            variante: 'menta',
            href: '#analisar',
            children: 'Analisar uma página grátis',
          }),
          Botao({ variante: 'claro', href: '#contato', children: 'Contratar consultoria' }),
          Botao({ variante: 'claro', href: '#exemplo', children: 'Ver exemplo de teste' }),
        ]),
        h(
          'ul',
          {
            class: 'mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm text-claro',
            'aria-label': 'Resumo da análise gratuita',
          },
          [
            h('li', null, '✓ Uma página pública'),
            h('li', null, '✓ Acessibilidade incluída'),
            h('li', null, '✓ Sem cadastro'),
          ],
        ),
        auditoriasRecentes.length
          ? h('section', { class: 'mt-8 border-t border-white/30 pt-5' }, [
              h('h2', { class: 'text-sm font-bold text-white' }, 'Análises recentes nesta sessão'),
              h(
                'ul',
                { class: 'mt-3 grid gap-3', 'aria-label': 'Análises recentes' },
                auditoriasRecentes.map((auditoria) =>
                  h(
                    'li',
                    { class: 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1' },
                    [
                      h('span', { class: 'text-sm text-claro' }, [
                        `${new Date(auditoria.criada).toLocaleString('pt-BR')} · ${statusPorStatus[auditoria.status]}`,
                      ]),
                      h(
                        'a',
                        {
                          class: 'font-semibold text-menta underline underline-offset-4',
                          href: `/auditorias/${auditoria.id}`,
                        },
                        acaoPorStatus[auditoria.status],
                      ),
                    ],
                  ),
                ),
              ),
            ])
          : null,
      ]),
      h('div', { class: 'grid place-items-center' }, [PreviaRelatorio()]),
    ]),
  });
}

/** Benefícios práticos da análise gratuita, com limites explicitados. */
function VantagensCrivo(): VNodeChild {
  const vantagem = (icone: 'acessibilidade' | 'dados' | 'escudo', titulo: string, texto: string) =>
    h('li', { class: 'flex items-start gap-4' }, [
      h(
        'span',
        {
          class: 'grid size-11 shrink-0 place-items-center bg-lilas text-primaria',
          'aria-hidden': 'true',
        },
        [IconeLucide({ nome: icone, tamanho: 23 })],
      ),
      h('div', null, [
        h('h3', { class: 'text-lg font-bold' }, titulo),
        h('p', { class: 'mt-1 leading-relaxed text-suave' }, texto),
      ]),
    ]);

  return Faixa({
    tom: 'superficie',
    espaco: 'py-12 md:py-16',
    children: [
      h('div', { class: 'grid gap-8 md:grid-cols-[0.9fr_1.1fr] md:gap-14' }, [
        h('div', null, [
          Etiqueta({ children: 'Para sua equipe decidir com contexto' }),
          Titulo({
            nivel: 2,
            classes: TITULO_SECAO,
            children: 'Saiba onde olhar e o que ainda precisa de avaliação.',
          }),
          h(
            'p',
            { class: LEDE },
            'O relatório conecta cada achado à página analisada e separa resultados automáticos do que pede revisão humana. Assim, o time pode conferir os pontos antes de definir prioridades.',
          ),
        ]),
        h('ul', { class: 'grid content-start gap-6' }, [
          vantagem(
            'acessibilidade',
            'Veja diferenças entre celular e desktop',
            'A mesma página é analisada em telas pequenas e grandes para ajudar a equipe a conferir a experiência em cada contexto.',
          ),
          vantagem(
            'dados',
            'Confira a evidência de cada achado',
            'O relatório aponta o que foi observado e onde conferir. Sua equipe consegue localizar o elemento e avaliar o contexto.',
          ),
          vantagem(
            'escudo',
            'Entenda os limites da automação',
            'O resultado indica o que passou, falhou, precisa de revisão ou não foi verificado. Não é um selo nem uma declaração de conformidade com a WCAG.',
          ),
        ]),
      ]),
      h('p', { class: 'mt-8 border-t border-borda pt-5 text-suave' }, [
        h('strong', { class: 'text-tinta' }, 'Acessibilidade está incluída. '),
        'Em cada análise, você também pode escolher uma área complementar: segurança, privacidade, buscas, velocidade, educação, medição de visitas ou loja virtual. E-mail e domínio ainda não estão disponíveis na análise pública porque dependem de consultas DNS.',
      ]),
    ],
  });
}

function ChamadaFinal(): VNodeChild {
  return Faixa({
    tom: 'escuro',
    espaco: 'py-14',
    children: h('div', { class: 'flex flex-wrap items-center justify-between gap-8' }, [
      h('div', { class: 'max-w-[52ch]' }, [
        Etiqueta({ claro: true, children: 'Comece pelo que importa' }),
        Titulo({
          nivel: 2,
          classes: 'mb-3 text-3xl font-bold tracking-tight md:text-4xl',
          children: 'Quer que o especialista faça esse trabalho por você?',
        }),
        h(
          'p',
          { class: 'text-claro' },
          'A consultoria do especialista inclui auditoria completa, plano de correção e reauditoria com evidências. Envie pelo formulário ou fale direto com o especialista.',
        ),
      ]),
      h('div', { class: 'flex flex-wrap gap-3' }, [
        Botao({
          variante: 'menta',
          href: '#contato',
          children: 'Enviar mensagem ao especialista',
        }),
        Botao({
          variante: 'claro',
          href: LINK_WHATSAPP,
          externo: true,
          children: 'Conversar com o especialista pelo WhatsApp',
        }),
      ]),
    ]),
  });
}

function ExemploAchado(): VNodeChild {
  const quadro = (encoberto: boolean, rotulo: string, situacao: SituacaoChave) =>
    h(
      'figure',
      { class: 'm-0 flex min-w-0 flex-col gap-3 border border-borda bg-superficie p-4' },
      [
        h('div', { class: 'flex flex-wrap items-center justify-between gap-2' }, [
          h('figcaption', { class: 'text-sm font-bold' }, rotulo),
          SituacaoAvaliacao({ situacao }),
        ]),
        MockFoco({ encoberto }),
      ],
    );
  const bloco = (titulo: string, corpo: VNodeChild) =>
    h('div', { class: 'min-w-0 border-t-2 border-primaria pt-4' }, [
      h('p', { class: 'text-sm font-extrabold uppercase tracking-wide text-primaria' }, titulo),
      h('div', { class: 'mt-2 leading-relaxed text-suave' }, [corpo]),
    ]);
  return Faixa({
    id: 'exemplo',
    rotuloId: 't-exemplo',
    espaco: 'py-14 md:py-20',
    children: [
      h('div', { class: 'grid gap-6 md:grid-cols-[1fr_1fr] md:items-end md:gap-14' }, [
        h('div', { class: 'min-w-0' }, [
          Etiqueta({ children: 'Exemplo do site de testes do projeto' }),
          Titulo({
            nivel: 2,
            id: 't-exemplo',
            foco: true,
            classes: TITULO_SECAO,
            children: 'Um foco que some atrás de uma barra fixa.',
          }),
        ]),
        h(
          'p',
          { class: `${LEDE} md:pb-4` },
          'Ao navegar com o teclado, o botão recebe o foco, mas a barra fixa da parte inferior o cobre. Esse tipo de barreira só aparece medindo a página aberta no navegador. Este é um exemplo de teste do repositório, não um resultado de cliente.',
        ),
      ]),
      h('div', { class: 'mt-10 grid gap-6 md:grid-cols-2' }, [
        quadro(true, 'Foco encoberto', 'falhou'),
        quadro(false, 'Foco visível', 'passou'),
      ]),
      h('div', { class: 'mt-12 grid gap-10 md:grid-cols-3' }, [
        bloco(
          'O que o relatório registra',
          'O elemento focado, a fração dele coberta e o conteúdo fixo que o encobre, na página m2/teclado/foco-encoberto.html.',
        ),
        bloco(
          'Trecho do fixture',
          h(
            'code',
            {
              class:
                'block overflow-x-auto border border-borda bg-fundo p-3 font-mono text-sm text-tinta',
            },
            '.fixo { position: fixed; bottom: 0; height: 120px; }',
          ),
        ),
        bloco(
          'Como corrigir',
          'Deixe a área do foco livre de conteúdo fixo ou role a página até o elemento. A variante parcialmente livre (foco-encoberto-parcial.html) é aprovada. O resultado ainda precisa de revisão humana.',
        ),
      ]),
    ],
  });
}

/** Caminho de contratação em três passos: a análise gratuita é o ponto de partida. */
function Ofertas(): VNodeChild {
  const passo = (props: {
    numero: string;
    rotulo: string;
    titulo: string;
    texto: string;
    destaque?: boolean;
    acao: VNodeChild;
  }): VNodeChild =>
    h(
      'li',
      {
        class: `flex flex-col gap-4 p-6 md:p-8 ${props.destaque ? 'bg-primaria-escura text-white' : 'border border-borda bg-superficie'}`,
      },
      [
        h('div', { class: 'flex items-center justify-between gap-3' }, [
          h(
            'span',
            {
              class: `font-mono text-sm font-bold ${props.destaque ? 'text-menta' : 'text-primaria'}`,
              'aria-hidden': 'true',
            },
            props.numero,
          ),
          h(
            'span',
            {
              class: `text-xs font-extrabold uppercase tracking-[0.12em] ${props.destaque ? 'text-menta' : 'text-suave'}`,
            },
            props.rotulo,
          ),
        ]),
        h('h3', { class: 'text-2xl font-bold tracking-tight' }, props.titulo),
        h('p', { class: props.destaque ? 'text-claro' : 'text-suave' }, props.texto),
        h('div', { class: 'mt-auto pt-2' }, [props.acao]),
      ],
    );
  const linkSecundario = (texto: string, href: string) =>
    h(
      'a',
      {
        class:
          'inline-flex min-h-11 items-center gap-2 font-bold text-primaria underline underline-offset-4 hover:text-primaria-forte',
        href,
      },
      [texto, IconeLucide({ nome: 'seta', tamanho: 18 })],
    );
  return Faixa({
    id: 'ofertas',
    rotuloId: 't-ofertas',
    tom: 'superficie',
    espaco: 'py-16 md:py-24',
    children: [
      Etiqueta({ children: 'Um caminho claro para melhorar seu site' }),
      Titulo({
        nivel: 2,
        id: 't-ofertas',
        foco: true,
        classes: TITULO_SECAO,
        children: 'Teste o Crivo. Contrate o especialista se precisar.',
      }),
      h(
        'p',
        { class: `${LEDE} mb-10` },
        'A ferramenta você testa aqui mesmo. A consultoria é um trabalho contratado com o especialista, com auditoria completa, plano de correção e reauditoria com evidências.',
      ),
      h('ol', { class: 'grid gap-4 md:grid-cols-3', 'aria-label': 'Caminho de contratação' }, [
        passo({
          numero: '01',
          rotulo: 'Gratuito · agora',
          titulo: 'Teste o Crivo',
          texto:
            'Faça uma análise gratuita de uma página pública, sem cadastro. Corrija os problemas encontrados e compare os resultados de uma nova análise.',
          destaque: true,
          acao: Botao({
            variante: 'menta',
            href: '#analisar',
            children: 'Analisar meu site gratuitamente',
          }),
        }),
        passo({
          numero: '02',
          rotulo: 'Diagnóstico humano',
          titulo: 'Contrate o especialista',
          texto:
            'Precisa de uma avaliação mais completa? O especialista oferece consultoria em acessibilidade com auditoria, plano de correção e reauditoria com evidências dos resultados.',
          acao: linkSecundario(
            'Solicitar uma proposta ao especialista',
            '/?assunto=consultoria#contato',
          ),
        }),
        passo({
          numero: '03',
          rotulo: 'Correções por hora',
          titulo: 'Implementação com apoio',
          texto:
            'Apoio na implementação e na conferência das correções combinadas, com horas acordadas. Você acompanha o que foi resolvido na reauditoria.',
          acao: linkSecundario(
            'Falar com o especialista sobre correções',
            '/?assunto=correcoes#contato',
          ),
        }),
      ]),
    ],
  });
}

/** Corpo da landing. A mensagem de retorno (ex.: sessão encerrada) aparece antes da apresentação. */
/** Formulário público de análise: exige sessão (anônima) para o token CSRF e para a posse do resultado. */
function AnaliseRapida(props: {
  sessao: Session | null;
  erro: string | null;
  limitePorDia: number;
  limitePorDominio: number;
  urlInicial?: string;
  areaInicial?: string;
}): VNodeChild {
  return Faixa({
    id: 'analisar',
    rotuloId: 't-analisar',
    tom: 'superficie',
    espaco: 'py-10 md:py-14',
    children: [
      Etiqueta({ children: 'Análise gratuita · uma página · sem cadastro' }),
      Titulo({
        nivel: 2,
        id: 't-analisar',
        foco: true,
        classes: TITULO_SECAO,
        children: 'Encontre seu próximo passo.',
      }),
      h(
        'p',
        { class: `${LEDE} mb-6` },
        'Informe uma página, escolha o que quer entender e veja evidências reais. Acessibilidade está incluída em todas as análises.',
      ),
      props.erro ? Mensagem({ tipo: 'erro', foco: true, children: props.erro }) : null,
      props.sessao
        ? SeletorAnalise({
            csrf: props.sessao.csrf,
            ...(props.urlInicial !== undefined ? { urlInicial: props.urlInicial } : {}),
            ...(props.areaInicial !== undefined ? { areaInicial: props.areaInicial } : {}),
          })
        : h(
            'p',
            { class: `mt-6 ${NOTA}` },
            'Análises gratuitas estão indisponíveis no momento. Tente novamente mais tarde.',
          ),
      h(
        'p',
        { class: `mt-4 ${NOTA}` },
        `Limite: ${props.limitePorDia} análises por dia nesta sessão e ${props.limitePorDominio} por domínio.`,
      ),
      h(
        'p',
        { class: `mt-2 ${NOTA}` },
        `Usamos um cookie necessário para manter sua sessão por até ${ANONYMOUS_SESSION_HOURS} horas. Salve o relatório enquanto a sessão estiver ativa; depois, você não conseguirá recuperar o resultado. Os dados são removidos na limpeza automática após o fim da sessão.`,
      ),
    ],
  });
}

/** Links alternativos de contato, com destino e pessoa no nome acessível. */
function LinksAlternativosContato(claro = false): VNodeChild {
  const classe = claro
    ? 'inline-flex min-h-11 items-center font-bold text-menta underline underline-offset-4 focus-visible:outline-menta'
    : 'inline-flex min-h-11 items-center font-bold text-primaria underline underline-offset-4 hover:text-primaria-forte';
  return h(
    'ul',
    { class: 'mt-4 grid gap-1', 'aria-label': 'Outras formas de falar com o especialista' },
    [
      h('li', null, [
        h('a', { class: classe, href: LINK_WHATSAPP, ...ATRIBUTOS_EXTERNOS }, [
          'Conversar com o especialista pelo WhatsApp',
          AvisoNovaAba(),
        ]),
      ]),
      h('li', null, [
        h('a', { class: classe, href: LINK_LINKEDIN, ...ATRIBUTOS_EXTERNOS }, [
          'Ver o perfil do especialista no LinkedIn',
          AvisoNovaAba(),
        ]),
      ]),
    ],
  );
}

/**
 * Formulário de contato, canal principal: a mensagem fica gravada no servidor e
 * Cassio lê pelo admin CLI. Sem JavaScript, com erro por campo e resumo focado.
 */
function Contato(props: { csrfContato: string | null; contato: EstadoContato }): VNodeChild {
  const { contato } = props;
  const rotulo = (id: string, texto: string, obrigatorio = true) =>
    h('label', { class: 'font-semibold', for: id }, [
      texto,
      obrigatorio
        ? h('span', { class: 'text-erro', 'aria-hidden': 'true' }, ' *')
        : h('span', { class: 'font-normal text-suave' }, ' (opcional)'),
      obrigatorio ? h('span', { class: 'sr-only' }, ' (obrigatório)') : null,
    ]);
  const erroCampo = (campo: keyof ValoresContato) =>
    contato.erros[campo]
      ? h(
          'p',
          { id: `erro-contato-${campo}`, class: 'mt-1 text-sm font-semibold text-erro' },
          contato.erros[campo],
        )
      : null;
  const descritoPor = (campo: keyof ValoresContato, ajudaId?: string) =>
    [ajudaId, contato.erros[campo] ? `erro-contato-${campo}` : null].filter(Boolean).join(' ') ||
    undefined;
  const campoTexto = (config: {
    campo: 'nome' | 'email' | 'empresaSite';
    id: string;
    texto: string;
    tipo: string;
    autocomplete: string;
    maxlength: number;
    obrigatorio?: boolean;
    ajuda?: string;
  }) =>
    h('div', null, [
      rotulo(config.id, config.texto, config.obrigatorio ?? true),
      h('input', {
        id: config.id,
        class: CAMPO,
        name: config.campo,
        type: config.tipo,
        value: contato.valores[config.campo],
        autocomplete: config.autocomplete,
        maxlength: config.maxlength,
        required: config.obrigatorio ?? true,
        'aria-invalid': contato.erros[config.campo] ? 'true' : undefined,
        'aria-describedby': descritoPor(
          config.campo,
          config.ajuda ? `ajuda-${config.id}` : undefined,
        ),
      }),
      config.ajuda ? h('p', { id: `ajuda-${config.id}`, class: AJUDA }, config.ajuda) : null,
      erroCampo(config.campo),
    ]);

  const listaErros = (Object.keys(contato.erros) as (keyof ValoresContato)[]).filter(
    (campo) => contato.erros[campo],
  );
  const idsCampo: Record<keyof ValoresContato, string> = {
    nome: 'contato-nome',
    email: 'contato-email',
    empresaSite: 'contato-empresa-site',
    assunto: 'contato-assunto',
    mensagem: 'contato-mensagem',
  };

  const formulario = props.csrfContato
    ? h(
        'form',
        {
          id: 'form-contato',
          method: 'post',
          action: '/contato',
          novalidate: true,
          class: 'grid gap-4 border border-borda bg-superficie p-5 md:p-6',
          'aria-label': 'Formulário de contato com o especialista',
        },
        [
          h('input', { type: 'hidden', name: 'csrf', value: props.csrfContato }),
          h('input', { type: 'hidden', name: 'envioId', value: contato.envioId }),
          contato.sucesso
            ? h(
                'p',
                {
                  id: 'contato-sucesso',
                  class: MSG_OK,
                  role: 'status',
                  tabindex: '-1',
                  autofocus: true,
                },
                'Sua mensagem foi recebida e será lida pelo especialista.',
              )
            : null,
          contato.erroGeral || listaErros.length
            ? h(
                'div',
                {
                  id: 'erro-contato',
                  class: MSG_ERRO,
                  role: 'alert',
                  tabindex: '-1',
                  autofocus: true,
                },
                [
                  h(
                    'p',
                    { class: 'font-bold' },
                    contato.erroGeral ?? 'Confira os campos marcados e envie de novo.',
                  ),
                  listaErros.length
                    ? h(
                        'ul',
                        { class: 'mt-2 list-disc pl-6' },
                        listaErros.map((campo) =>
                          h('li', null, [
                            h(
                              'a',
                              {
                                class: 'font-semibold underline underline-offset-4',
                                href: `#${idsCampo[campo]}`,
                              },
                              contato.erros[campo] as string,
                            ),
                          ]),
                        ),
                      )
                    : null,
                ],
              )
            : null,
          h('p', { class: NOTA }, 'Campos marcados com * são obrigatórios.'),
          h('div', { class: 'grid gap-4 sm:grid-cols-2' }, [
            campoTexto({
              campo: 'nome',
              id: 'contato-nome',
              texto: 'Seu nome',
              tipo: 'text',
              autocomplete: 'name',
              maxlength: 100,
            }),
            campoTexto({
              campo: 'email',
              id: 'contato-email',
              texto: 'Seu e-mail para resposta',
              tipo: 'email',
              autocomplete: 'email',
              maxlength: 254,
            }),
          ]),
          campoTexto({
            campo: 'empresaSite',
            id: 'contato-empresa-site',
            texto: 'Empresa ou site',
            tipo: 'text',
            autocomplete: 'organization',
            maxlength: 200,
            obrigatorio: false,
            ajuda:
              'Se for sobre um site, informe o endereço. Não acessamos o endereço automaticamente.',
          }),
          h('div', null, [
            rotulo('contato-assunto', 'Assunto'),
            h(
              'select',
              {
                id: 'contato-assunto',
                class: CAMPO,
                name: 'assunto',
                required: true,
                'aria-invalid': contato.erros.assunto ? 'true' : undefined,
                'aria-describedby': descritoPor('assunto'),
              },
              [
                h(
                  'option',
                  { value: '', selected: contato.valores.assunto === '' },
                  'Selecione um assunto',
                ),
                ...ASSUNTOS_CONTATO.map((assunto) =>
                  h(
                    'option',
                    {
                      value: assunto.id,
                      selected: contato.valores.assunto === assunto.id,
                    },
                    assunto.rotulo,
                  ),
                ),
              ],
            ),
            erroCampo('assunto'),
          ]),
          h('div', null, [
            rotulo('contato-mensagem', 'Mensagem'),
            h(
              'textarea',
              {
                id: 'contato-mensagem',
                class: `${CAMPO} min-h-32`,
                name: 'mensagem',
                rows: 6,
                maxlength: 2000,
                required: true,
                'aria-describedby': descritoPor('mensagem', 'ajuda-contato-mensagem'),
                'aria-invalid': contato.erros.mensagem ? 'true' : undefined,
              },
              contato.valores.mensagem,
            ),
            h(
              'p',
              { id: 'ajuda-contato-mensagem', class: AJUDA },
              'Conte o que você precisa. Não envie senhas nem informações sensíveis.',
            ),
            erroCampo('mensagem'),
          ]),
          // Honeypot: invisível, sem foco e fora do preenchimento automático de pessoas.
          h('div', { hidden: true, 'aria-hidden': 'true' }, [
            h('label', { for: 'contato-confirmacao-extra' }, 'Não preencha este campo'),
            h('input', {
              id: 'contato-confirmacao-extra',
              name: 'confirmacaoExtra',
              type: 'text',
              tabindex: '-1',
              autocomplete: 'off',
            }),
          ]),
          h('p', { class: NOTA }, [
            `O especialista usará seus dados para responder à sua mensagem. Os dados serão armazenados por até ${CONTATO_RETENCAO_DIAS} dias. `,
            'O formulário é o canal principal porque o e-mail do especialista não fica exposto na página.',
          ]),
          Botao({
            variante: 'primario',
            tipo: 'submit',
            classes: 'w-full sm:w-auto',
            children: 'Enviar mensagem ao especialista',
          }),
        ],
      )
    : h('div', { class: 'border border-borda bg-superficie p-5 md:p-6' }, [
        h(
          'p',
          { class: 'leading-relaxed text-suave' },
          'O formulário está indisponível no momento. Você ainda pode falar com o especialista pelo WhatsApp ou pelo LinkedIn, nos links ao lado.',
        ),
      ]);

  return Faixa({
    id: 'contato',
    rotuloId: 't-contato',
    espaco: 'py-14 md:py-20',
    children: h('div', { class: 'grid items-start gap-10 md:grid-cols-[0.9fr_1.1fr] md:gap-14' }, [
      h('div', null, [
        Etiqueta({ children: 'Contato direto' }),
        Titulo({
          nivel: 2,
          id: 't-contato',
          foco: true,
          classes: TITULO_SECAO,
          children: 'Fale com o especialista',
        }),
        h(
          'p',
          { class: LEDE },
          'Quer testar o Crivo, tirar uma dúvida ou contratar uma consultoria de acessibilidade? Envie sua mensagem diretamente ao especialista pelo formulário.',
        ),
        h(
          'p',
          { class: `mt-4 ${NOTA}` },
          'O Crivo está em beta. A análise gratuita está disponível nesta página. O acesso à versão completa é por convite. Os testes automáticos não certificam conformidade com as WCAG.',
        ),
        h('h3', { class: 'mt-8 text-lg font-bold' }, 'Prefere outro canal?'),
        LinksAlternativosContato(),
      ]),
      formulario,
    ]),
  });
}

export function LandingPagina(props: {
  msg: string | null;
  sessao: Session | null;
  auditoriasRecentes?: AuditoriaRecente[];
  erro: string | null;
  limitePorDia: number;
  limitePorDominio: number;
  urlInicial?: string;
  areaInicial?: string;
  contato: EstadoContato;
  csrfContato: string | null;
}): VNodeChild[] {
  return [
    props.msg
      ? Faixa({ espaco: 'pt-6 pb-0', children: Mensagem({ tipo: 'ok', children: props.msg }) })
      : null,
    Apresentacao(props.auditoriasRecentes ?? []),
    VantagensCrivo(),
    ExemploAchado(),
    AnaliseRapida(props),
    Ofertas(),
    ChamadaFinal(),
    Contato({ csrfContato: props.csrfContato, contato: props.contato }),
  ];
}
