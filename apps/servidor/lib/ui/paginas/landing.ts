import { h, type VNodeChild } from 'vue';
import type { Session } from '../../auth.ts';
import { IconeLucide } from '../icones.ts';
import { Botao, Etiqueta, Faixa, Mensagem, Titulo } from '../componentes.ts';
import { LEDE, NOTA, TITULO_SECAO } from '../tokens.ts';
import { SeletorAnalise } from './seletor.ts';

/** Atalhos para as ações principais da landing. */
export function NavegacaoLanding(): VNodeChild {
  const item = 'text-tinta hover:text-primaria hover:underline max-md:hidden';
  return h(
    'nav',
    {
      'aria-label': 'Navegação principal',
      class: 'flex flex-wrap items-center gap-x-6 gap-y-2 text-sm font-semibold',
    },
    [
      h('a', { class: item, href: '#analisar' }, 'Análise gratuita'),
      h('a', { class: item, href: '#ofertas' }, 'Como contratar'),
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

function Apresentacao(): VNodeChild {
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
            'Seu site funciona para ',
            h('span', { class: 'text-menta' }, 'todo mundo?'),
            ' Descubra por onde começar.',
          ],
        }),
        h(
          'p',
          { class: 'max-w-[52ch] text-lg leading-relaxed text-claro' },
          'Faça uma análise gratuita, veja evidências reais e escolha o próximo passo: aprofundar o diagnóstico ou contar com um especialista para corrigir os problemas.',
        ),
        h('div', { class: 'mt-7 flex flex-wrap gap-3' }, [
          Botao({
            variante: 'menta',
            href: '#analisar',
            children: 'Analisar meu site grátis',
          }),
          Botao({ variante: 'claro', href: '#ofertas', children: 'Ver opções de ajuda' }),
        ]),
        h(
          'ul',
          {
            class: 'mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm text-claro',
            'aria-label': 'O que inclui a análise gratuita',
          },
          [
            h('li', null, '✓ Sem cadastro'),
            h('li', null, '✓ Acessibilidade incluída'),
            h('li', null, '✓ Evidências para revisar'),
          ],
        ),
      ]),
      h('div', { class: 'grid place-items-center' }, [FotoHero()]),
    ]),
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
          children: 'Seu próximo passo começa com uma análise bem direcionada.',
        }),
        h(
          'p',
          { class: 'text-claro' },
          'Escolha as áreas. Receba evidências. Decida o que priorizar.',
        ),
      ]),
      Botao({
        variante: 'menta',
        href: '#analisar',
        children: 'Fazer análise gratuita',
      }),
    ]),
  });
}

function ExperienciaReal(): VNodeChild {
  return Faixa({
    id: 'experiencia-real',
    rotuloId: 't-experiencia-real',
    espaco: 'py-14 md:py-20',
    children: h('div', { class: 'grid items-center gap-8 md:grid-cols-2 md:gap-14' }, [
      h('figure', null, [
        h('img', {
          src: '/imagens/crivo-mobile.jpg',
          alt: 'Uma pessoa navega por uma loja virtual no celular; um botão de compra aparece destacado com foco visível.',
          width: 1536,
          height: 1024,
          loading: 'lazy',
          class: 'aspect-[4/3] w-full object-cover',
        }),
        h(
          'figcaption',
          { class: `mt-2 ${NOTA}` },
          'Exemplo visual de navegação em uma loja pelo celular.',
        ),
      ]),
      h('div', null, [
        Etiqueta({ children: 'Da primeira visita ao checkout' }),
        Titulo({
          nivel: 2,
          id: 't-experiencia-real',
          classes: TITULO_SECAO,
          children: 'Uma barreira pode estar a um toque de distância.',
        }),
        h(
          'p',
          { class: LEDE },
          'A análise procura sinais na página. Você recebe o contexto para decidir se quer resolver por conta própria, aprofundar com um especialista ou contratar ajuda para corrigir.',
        ),
      ]),
    ]),
  });
}

/** Escada comercial: análise gratuita, diagnóstico aprofundado e correção especializada. */
function Ofertas(): VNodeChild {
  const linkedin = 'https://www.linkedin.com/in/cassio-dourado-b8a3ba15/';
  const contato = (texto: string) =>
    h(
      'a',
      {
        class: 'font-semibold text-primaria underline underline-offset-4',
        href: linkedin,
        target: '_blank',
        rel: 'noopener noreferrer',
      },
      texto,
    );
  return Faixa({
    id: 'ofertas',
    rotuloId: 't-ofertas',
    tom: 'superficie',
    espaco: 'py-16',
    children: [
      Etiqueta({ children: 'Da primeira resposta à solução' }),
      Titulo({
        nivel: 2,
        id: 't-ofertas',
        classes: TITULO_SECAO,
        children: 'Você escolhe até onde quer ir.',
      }),
      h(
        'p',
        { class: `${LEDE} mb-8` },
        'Comece sem custo. Se precisar, avance para uma análise mais profunda ou para a correção acompanhada por um especialista.',
      ),
      h('ol', { class: 'grid gap-8' }, [
        h('li', { class: 'grid gap-3 sm:grid-cols-[4rem_1fr_auto] sm:items-center sm:gap-6' }, [
          h('span', { class: 'text-3xl font-bold text-primaria' }, '01'),
          h('div', null, [
            h('h3', { class: 'text-xl font-bold' }, 'Análise gratuita'),
            h(
              'p',
              { class: 'text-suave' },
              'Uma página e áreas à escolha. Você vê o que foi encontrado e o que não pôde ser confirmado.',
            ),
          ]),
          h(
            'a',
            {
              class: 'font-semibold text-primaria underline underline-offset-4',
              href: '#analisar',
            },
            'Começar grátis',
          ),
        ]),
        h('li', { class: 'grid gap-3 sm:grid-cols-[4rem_1fr_auto] sm:items-center sm:gap-6' }, [
          h('span', { class: 'text-3xl font-bold text-primaria' }, '02'),
          h('div', null, [
            h('h3', { class: 'text-xl font-bold' }, 'Diagnóstico detalhado'),
            h(
              'p',
              { class: 'text-suave' },
              'Revisão humana das evidências, plano priorizado e conversa de devolutiva. Escopo e valor são combinados conforme o site e as áreas escolhidas.',
            ),
          ]),
          contato('Conversar sobre o diagnóstico'),
        ]),
        h('li', { class: 'grid gap-3 sm:grid-cols-[4rem_1fr_auto] sm:items-center sm:gap-6' }, [
          h('span', { class: 'text-3xl font-bold text-primaria' }, '03'),
          h('div', null, [
            h('h3', { class: 'text-xl font-bold' }, 'Correção com especialista'),
            h(
              'p',
              { class: 'text-suave' },
              'Contrate horas de trabalho comigo para corrigir as pendências e conferir as mudanças.',
            ),
          ]),
          contato('Conversar sobre as correções'),
        ]),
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
}): VNodeChild {
  return Faixa({
    id: 'analisar',
    rotuloId: 't-analisar',
    tom: 'superficie',
    espaco: 'py-14 md:py-20',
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
        { class: `${LEDE} mb-8` },
        'Informe uma página, escolha o que quer entender e veja evidências reais. Acessibilidade está incluída em todas as análises.',
      ),
      props.erro ? Mensagem({ tipo: 'erro', children: props.erro }) : null,
      props.sessao
        ? SeletorAnalise({ csrf: props.sessao.csrf })
        : h(
            'p',
            { class: `mt-6 ${NOTA}` },
            'Análises gratuitas estão indisponíveis no momento. Tente novamente mais tarde.',
          ),
      h(
        'p',
        { class: `mt-8 ${NOTA}` },
        `Limite: ${props.limitePorDia} análises por dia nesta sessão e ${props.limitePorDominio} por domínio.`,
      ),
    ],
  });
}

export function LandingPagina(props: {
  msg: string | null;
  sessao: Session | null;
  erro: string | null;
  limitePorDia: number;
  limitePorDominio: number;
}): VNodeChild[] {
  return [
    props.msg
      ? Faixa({ espaco: 'pt-6 pb-0', children: Mensagem({ tipo: 'ok', children: props.msg }) })
      : null,
    Apresentacao(),
    AnaliseRapida(props),
    ExperienciaReal(),
    Ofertas(),
    ChamadaFinal(),
    Faixa({
      espaco: 'py-8',
      children: h(
        'p',
        { class: NOTA },
        'A análise inicial é gratuita, automatizada e parcial. Para aprofundar ou corrigir, converse com um especialista.',
      ),
    }),
  ];
}
