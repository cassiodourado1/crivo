import { h, type VNodeChild } from 'vue';
import { ANONYMOUS_SESSION_HOURS, type Session } from '../../auth.ts';
import { IconeLucide } from '../icones.ts';
import { Botao, Etiqueta, Faixa, Mensagem, Titulo } from '../componentes.ts';
import { LEDE, NOTA, TITULO_SECAO } from '../tokens.ts';
import { SeletorAnalise } from './seletor.ts';

/** Atalhos para as ações principais da landing. */
export function NavegacaoLanding(): VNodeChild {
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
      h('a', { class: item, href: '/entrar' }, 'Entrar'),
      h(
        'a',
        {
          class:
            'inline-flex min-h-11 items-center gap-1 rounded-md bg-primaria px-4 py-2 text-white no-underline hover:bg-primaria-forte',
          href: '#analisar',
        },
        'Analisar grátis',
      ),
    ],
  );
}

/** Foto editorial de pessoas testando uma interface com diferentes formas de navegação. */
function FotoHero(): VNodeChild {
  return h('figure', { class: 'relative mx-auto w-full max-w-[36rem]' }, [
    h('img', {
      src: '/imagens/crivo-acessibilidade.jpg',
      alt: 'Imagem ilustrativa de duas pessoas observando uma interface em um notebook.',
      width: 1536,
      height: 1024,
      fetchpriority: 'high',
      class: 'aspect-[4/3] w-full object-cover',
    }),
    h(
      'figcaption',
      {
        class:
          'absolute bottom-5 left-5 flex max-w-[calc(100%-2.5rem)] items-center gap-3 bg-superficie px-4 py-3 text-tinta shadow-lg',
      },
      [
        h(
          'span',
          { class: 'grid size-10 shrink-0 place-items-center bg-menta text-primaria-escura' },
          [IconeLucide({ nome: 'acessibilidade' })],
        ),
        h('span', null, [
          h('b', { class: 'block text-sm' }, 'A acessibilidade faz parte da experiência.'),
          h(
            'span',
            { class: 'block text-xs text-suave' },
            'A análise mostra barreiras que merecem atenção.',
          ),
        ]),
      ],
    ),
  ]);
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
          'O Crivo analisa uma página pública e mostra evidências para sua equipe revisar. Comece sem custo e escolha se vale aprofundar o diagnóstico ou planejar correções.',
        ),
        h('div', { class: 'mt-7 flex flex-wrap gap-3' }, [
          Botao({
            variante: 'menta',
            href: '#analisar',
            children: 'Analisar uma página grátis',
          }),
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
      h('div', { class: 'grid place-items-center' }, [FotoHero()]),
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
  const linkedin = 'https://www.linkedin.com/in/cassio-dourado-b8a3ba15/';
  return Faixa({
    tom: 'escuro',
    espaco: 'py-14',
    children: h('div', { class: 'flex flex-wrap items-center justify-between gap-8' }, [
      h('div', { class: 'max-w-[52ch]' }, [
        Etiqueta({ claro: true, children: 'Comece pelo que importa' }),
        Titulo({
          nivel: 2,
          classes: 'mb-3 text-3xl font-bold tracking-tight md:text-4xl',
          children: 'Quer transformar os achados em um plano de trabalho?',
        }),
        h(
          'p',
          { class: 'text-claro' },
          'Converse sobre uma revisão humana ou apoio técnico para as próximas correções.',
        ),
      ]),
      Botao({
        variante: 'menta',
        href: linkedin,
        children: 'Conversar com um especialista',
      }),
    ]),
  });
}

function ExemploAchado(): VNodeChild {
  return Faixa({
    id: 'exemplo',
    rotuloId: 't-exemplo',
    espaco: 'py-14 md:py-20',
    children: h(
      'div',
      {
        class: 'grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-8 md:grid-cols-2 md:gap-14',
      },
      [
        h('div', { class: 'min-w-0' }, [
          Etiqueta({ children: 'Exemplo do site de testes do projeto' }),
          Titulo({
            nivel: 2,
            id: 't-exemplo',
            classes: TITULO_SECAO,
            children: 'Uma imagem sem alternativa textual.',
          }),
          h(
            'p',
            { class: LEDE },
            'Este achado vem do fixture de acessibilidade incluído no repositório. É um exemplo de teste, não um resultado de cliente nem do seu site.',
          ),
        ]),
        h('div', { class: 'min-w-0 border-l-4 border-primaria pl-5' }, [
          h(
            'p',
            { class: 'text-sm font-bold uppercase tracking-wide text-primaria' },
            'O que o relatório registrou',
          ),
          h(
            'p',
            { class: 'mt-2 leading-relaxed text-suave' },
            'Na página m1/imagens-sem-alt.html, o relatório sinalizou o mesmo elemento em celular e desktop: uma imagem exposta sem nome acessível.',
          ),
          h(
            'pre',
            {
              class: 'mt-4 overflow-x-auto border border-borda bg-fundo p-4 text-sm text-tinta',
              tabindex: '0',
              role: 'region',
              'aria-label': 'Exemplo de código do relatório, com rolagem horizontal',
            },
            [h('code', null, '<img src="/midia/foto.png" width="40" height="40">')],
          ),
          h(
            'p',
            { class: 'mt-3 leading-relaxed text-suave' },
            'A sugestão registrada é adicionar um texto que descreva o conteúdo ou a função; se a imagem for decorativa, usar alt vazio. A adequação do texto ainda precisa de revisão humana.',
          ),
        ]),
      ],
    ),
  });
}

/** Escada comercial: análise gratuita, diagnóstico aprofundado e correção especializada. */
function Ofertas(): VNodeChild {
  const linkedin = 'https://www.linkedin.com/in/cassio-dourado-b8a3ba15/';
  const acao = (texto: string, href: string) =>
    h(
      'a',
      {
        class:
          'mt-4 inline-flex min-h-11 items-center gap-2 font-bold text-primaria underline underline-offset-4 hover:text-primaria-forte',
        href,
      },
      [texto, IconeLucide({ nome: 'seta', tamanho: 18 })],
    );
  const etapa = (props: {
    numero: string;
    tipo: string;
    icone: 'busca' | 'dados' | 'escudo';
    titulo: string;
    descricao: string;
    acao: VNodeChild;
  }): VNodeChild =>
    h('li', { class: 'border-t border-borda py-8 md:py-10' }, [
      h('div', { class: 'flex items-center gap-4' }, [
        h(
          'span',
          {
            class: 'grid size-12 shrink-0 place-items-center bg-lilas text-primaria md:size-14',
            'aria-hidden': 'true',
          },
          [IconeLucide({ nome: props.icone, tamanho: 26 })],
        ),
        h('p', { class: 'text-sm font-extrabold uppercase tracking-[0.12em] text-primaria' }, [
          `${props.numero} · ${props.tipo}`,
        ]),
      ]),
      h('div', { class: 'mt-4 max-w-3xl' }, [
        h('h3', { class: 'text-2xl font-bold tracking-tight md:text-3xl' }, props.titulo),
        h('p', { class: 'mt-2 text-lg leading-relaxed text-suave' }, props.descricao),
        props.acao,
      ]),
    ]);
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
        classes: TITULO_SECAO,
        children: 'Comece pelo diagnóstico. Continue se fizer sentido.',
      }),
      h(
        'p',
        { class: `${LEDE} mb-10` },
        'Você recebe uma primeira leitura gratuita. Depois, pode aprofundar os achados com revisão humana ou partir para as correções com acompanhamento.',
      ),
      h('ol', { class: 'border-b border-borda' }, [
        etapa({
          numero: '01',
          tipo: 'Diagnóstico humano',
          icone: 'dados',
          titulo: 'Saiba o que resolver primeiro.',
          descricao:
            'Uma revisão humana considera o contexto do site, confere os achados e organiza um plano de ação por prioridade. O escopo é combinado conforme as necessidades da empresa.',
          acao: acao('Falar sobre diagnóstico detalhado', linkedin),
        }),
        etapa({
          numero: '02',
          tipo: 'Correções por hora',
          icone: 'escudo',
          titulo: 'Implemente as melhorias com apoio técnico.',
          descricao:
            'O trabalho por hora apoia a implementação e a conferência das correções acordadas. As horas são combinadas conforme as prioridades do projeto.',
          acao: acao('Falar sobre correções por hora', linkedin),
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
        classes: TITULO_SECAO,
        children: 'Encontre seu próximo passo.',
      }),
      h(
        'p',
        { class: `${LEDE} mb-6` },
        'Informe uma página, escolha o que quer entender e veja evidências reais. Acessibilidade está incluída em todas as análises.',
      ),
      props.erro ? Mensagem({ tipo: 'erro', children: props.erro }) : null,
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

export function LandingPagina(props: {
  msg: string | null;
  sessao: Session | null;
  auditoriasRecentes?: AuditoriaRecente[];
  erro: string | null;
  limitePorDia: number;
  limitePorDominio: number;
  urlInicial?: string;
  areaInicial?: string;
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
  ];
}
