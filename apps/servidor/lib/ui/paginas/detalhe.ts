import { h, type VNodeChild } from 'vue';
import type { Session } from '../../auth.ts';
import type { Config } from '../../config.ts';
import type { AuditRow, ShareRow } from '../../db.ts';
import type { Progresso } from '../../servico.ts';
import {
  ATRIBUTOS_EXTERNOS,
  AvisoNovaAba,
  Botao,
  CampoCsrf,
  Faixa,
  Link,
  Situacao,
  Titulo,
} from '../componentes.ts';
import { opcoesTexto, STATUS_COR, STATUS_ICONE, STATUS_LABEL } from '../dados.ts';
import { CAMPO, NOTA, ROTULO, TITULO_SUBSECAO } from '../tokens.ts';

/** Andamento de análise em fila ou execução: contagens reais do worker, sem previsão de término. */
function Andamento(props: {
  status: AuditRow['status'];
  progresso: Progresso | null;
  parcialDisponivel: boolean;
  auditId: string;
}): VNodeChild {
  const p = props.progresso;
  return Faixa({
    tom: 'superficie',
    espaco: 'py-8',
    rotuloId: 't-andamento',
    children: [
      h(
        'div',
        {
          class: 'andamento-cartao',
          'data-progresso-url': `/auditorias/${props.auditId}/progresso.json`,
          'data-parcial-url': `/auditorias/${props.auditId}/parcial/`,
          'data-status': props.status,
        },
        [
          h('div', { class: 'andamento-cabecalho' }, [
            h('span', {
              class: `andamento-loader${props.status === 'fila' ? ' em-fila' : ''}`,
              'aria-hidden': 'true',
            }),
            h('div', null, [
              Titulo({
                nivel: 2,
                id: 't-andamento',
                classes: `${TITULO_SUBSECAO} text-2xl`,
                children:
                  props.status === 'fila'
                    ? 'Aguardando início da sua análise'
                    : 'Sua análise está em andamento',
              }),
              h(
                'p',
                { class: 'max-w-3xl text-suave', 'data-andamento-descricao': '' },
                props.status === 'fila'
                  ? 'Recebemos o pedido. A análise começa assim que o Crivo liberar a próxima execução.'
                  : 'O Crivo está carregando páginas e executando verificações. Os números abaixo mostram atividade, não uma porcentagem nem previsão de término.',
              ),
            ]),
          ]),
          // Barra indeterminada: mostra que o trabalho acontece sem inventar porcentagem.
          h('div', { class: 'andamento-barra' }, [
            h(
              'div',
              {
                class: 'progresso-barra',
                'data-status': props.status,
                role: 'progressbar',
                'aria-label': props.status === 'fila' ? 'Análise na fila' : 'Análise em andamento',
                'aria-valuetext':
                  props.status === 'fila'
                    ? 'Na fila, aguardando início'
                    : 'Em execução, sem percentual: a duração depende do site',
              },
              [h('span', { class: 'progresso-faixa', 'aria-hidden': 'true' })],
            ),
            h(
              'p',
              { class: 'mt-2 text-sm text-suave', 'data-andamento-status': '' },
              props.status === 'fila'
                ? 'Na fila, aguardando a próxima execução.'
                : 'Em execução agora.',
            ),
          ]),
        ],
      ),
      h(
        'div',
        { class: 'andamento-dados' },
        p
          ? h('dl', { class: 'andamento-metricas mt-5 grid gap-3 sm:grid-cols-3' }, [
              h('div', { class: 'rounded-md border border-borda bg-fundo px-4 py-3' }, [
                h('dt', { class: 'text-sm text-suave' }, 'Páginas carregadas'),
                h(
                  'dd',
                  { class: 'mt-1 text-2xl font-bold tabular-nums', 'data-contador': 'navegacoes' },
                  String(p.navegacoes),
                ),
              ]),
              h('div', { class: 'rounded-md border border-borda bg-fundo px-4 py-3' }, [
                h('dt', { class: 'text-sm text-suave' }, 'Verificações executadas'),
                h(
                  'dd',
                  {
                    class: 'mt-1 text-2xl font-bold tabular-nums',
                    'data-contador': 'verificacoes',
                  },
                  String(p.verificacoes),
                ),
              ]),
              h('div', { class: 'rounded-md border border-borda bg-fundo px-4 py-3' }, [
                h('dt', { class: 'text-sm text-suave' }, 'Última atualização (UTC)'),
                h(
                  'dd',
                  { class: 'mt-1 text-2xl font-bold tabular-nums', 'data-campo': 'atualizado' },
                  p.atualizado.slice(11, 19).replace('T', ''),
                ),
              ]),
            ])
          : h(
              'p',
              { class: 'mt-4 text-suave', 'data-sem-progresso': '' },
              props.status === 'fila'
                ? 'Ainda sem progresso registrado. Esta página vai se atualizar automaticamente.'
                : 'A execução começou; o primeiro registro de atividade ainda não chegou.',
            ),
      ),
      props.parcialDisponivel
        ? h(
            'div',
            {
              class: 'mt-5 rounded-md border border-borda p-4',
              'data-resultados-parciais': '',
            },
            [
              h('p', { class: 'font-bold' }, 'Primeiros resultados disponíveis: acessibilidade'),
              h(
                'p',
                { class: `mt-1 ${NOTA}` },
                'Este relatório é parcial e contém verificações automáticas. Os módulos opcionais continuam em execução; alguns pontos ainda precisam de revisão humana.',
              ),
              Link({
                href: `/auditorias/${props.auditId}/parcial/`,
                children: 'Ver resultado parcial',
              }),
            ],
          )
        : null,
      h(
        'p',
        { class: `mt-4 ${NOTA}` },
        'Os dados são atualizados em segundo plano a cada 5 segundos. Quando a análise terminar, o relatório aparece aqui. O tempo total depende do site e não é previsto.',
      ),
      h(
        'noscript',
        { class: `mt-4 ${NOTA}` },
        'Sem JavaScript, esta página recarrega automaticamente a cada 5 segundos.',
      ),
    ],
  });
}

/** Resultado pronto: o relatório é a ação principal; os PDFs são saídas para públicos diferentes. */
function ResultadoConcluido(props: { audit: AuditRow }): VNodeChild {
  const a = props.audit;
  const opcao = (titulo: string, texto: string, acao: VNodeChild) =>
    h('li', { class: 'flex flex-col gap-3 border border-borda bg-superficie p-5' }, [
      h('h3', { class: 'text-lg font-bold' }, titulo),
      h('p', { class: 'text-sm leading-relaxed text-suave' }, texto),
      h('div', { class: 'mt-auto pt-2' }, [acao]),
    ]);
  return h(
    'section',
    {
      class: 'mt-6 border-t-4 border-ok bg-fundo p-6',
      'aria-labelledby': 'titulo-resultado',
    },
    [
      h(
        'p',
        { class: 'text-xs font-extrabold uppercase tracking-[0.12em] text-ok' },
        'Resultado pronto',
      ),
      h(
        'h2',
        { id: 'titulo-resultado', class: 'mt-2 text-2xl font-bold tracking-tight' },
        'Leia o relatório e escolha o formato para compartilhar',
      ),
      h(
        'p',
        { class: 'mt-2 max-w-3xl text-suave' },
        `Solicitado em ${a.criada.slice(0, 16).replace('T', ' ')} UTC. O resultado é automático e parcial: os pontos de revisão humana precisam ser conferidos antes de qualquer conclusão.`,
      ),
      h('ul', { class: 'mt-6 grid gap-4 md:grid-cols-3' }, [
        opcao(
          'Relatório completo',
          'Achados por área, evidências e o que precisa de revisão humana. Abre no navegador.',
          Botao({ href: `/auditorias/${a.id}/relatorio/`, children: 'Abrir relatório' }),
        ),
        opcao(
          'PDF executivo',
          'Resumo para compartilhar com quem decide. Sem o detalhe de cada achado.',
          Link({
            href: `/auditorias/${a.id}/relatorio/relatorio-executivo.pdf`,
            children: 'Baixar PDF executivo',
          }),
        ),
        opcao(
          'PDF técnico',
          'Todos os achados, com seletores e trechos de HTML, para quem vai corrigir.',
          Link({
            href: `/auditorias/${a.id}/relatorio/relatorio-tecnico.pdf`,
            children: 'Baixar PDF técnico',
          }),
        ),
      ]),
    ],
  );
}

function CabecalhoDetalhe(props: { audit: AuditRow; session: Session }): VNodeChild {
  const { audit: a, session } = props;
  return Faixa({
    tom: 'superficie',
    espaco: 'py-10',
    children: [
      Titulo({
        nivel: 1,
        classes: 'mb-3 text-3xl font-bold tracking-tight',
        children: 'Auditoria',
      }),
      h('p', { class: 'break-all' }, [
        `${a.url} · versão ${a.versao} · `,
        h('span', { 'data-status-auditoria': '' }, [
          Situacao({
            rotulo: STATUS_LABEL[a.status],
            icone: STATUS_ICONE[a.status],
            classes: STATUS_COR[a.status],
          }),
        ]),
      ]),
      h('p', { class: `mt-2 ${NOTA}` }, `Áreas selecionadas: ${opcoesTexto(a.opcoes)}`),
      a.status === 'falhou'
        ? h(
            'div',
            { class: 'mt-4 max-w-3xl border-l-4 border-erro bg-erro-fundo px-4 py-3 text-erro' },
            [
              h('p', { class: 'font-bold' }, 'A análise não foi concluída.'),
              a.erro ? h('p', { class: 'mt-1' }, a.erro) : null,
              h(
                'p',
                { class: 'mt-2' },
                'Confira se o endereço abre sem login e tente novamente. Se o problema continuar, peça ajuda antes de repetir a análise.',
              ),
            ],
          )
        : null,
      a.status === 'concluida' ? ResultadoConcluido({ audit: a }) : null,
      a.status === 'falhou'
        ? h('div', { class: 'mt-3 flex flex-wrap gap-x-6 gap-y-3' }, [
            Link({
              href: session.anonimo ? '/#analisar' : '/painel',
              children: session.anonimo
                ? 'Rever o endereço e iniciar outra análise'
                : 'Voltar ao painel e iniciar outra análise',
            }),
            h(
              'a',
              {
                class: 'font-semibold text-primaria underline underline-offset-4',
                href: 'https://www.linkedin.com/in/cassio-dourado/',
                ...ATRIBUTOS_EXTERNOS,
              },
              ['Pedir ajuda com este resultado', AvisoNovaAba()],
            ),
          ])
        : null,
    ],
  });
}

function Compartilhamento(props: {
  session: Session;
  audit: AuditRow;
  shares: ShareRow[];
  cfg: Config;
  now: string;
}): VNodeChild {
  const { session, audit, shares, cfg, now } = props;
  const linhas = shares.map((sh) => {
    const estado = sh.revogado ? 'Revogado' : sh.expira && sh.expira < now ? 'Expirado' : 'Ativo';
    const validade = sh.expira ? `expira em ${sh.expira.slice(0, 10)}` : 'sem expiração';
    const revogar =
      estado === 'Ativo'
        ? h(
            'form',
            { class: 'inline', method: 'post', action: `/compartilhamentos/${sh.id}/revogar` },
            [
              CampoCsrf({ sessao: session }),
              Botao({
                variante: 'secundario',
                tipo: 'submit',
                classes: 'min-h-9 py-1.5 text-sm',
                children: 'Revogar',
              }),
            ],
          )
        : null;
    return h('li', { class: 'py-3' }, [
      `Criado em ${sh.criado.slice(0, 10)} · ${validade} · ${estado} `,
      revogar,
    ]);
  });
  return Faixa({
    espaco: 'py-12',
    rotuloId: 't-comp',
    children: h('div', { class: 'max-w-3xl' }, [
      Titulo({
        nivel: 2,
        id: 't-comp',
        classes: `${TITULO_SUBSECAO} text-2xl`,
        children: 'Compartilhamento',
      }),
      h(
        'p',
        null,
        'O relatório é privado. Um link individual dá acesso de leitura a quem o receber, até ser revogado ou expirar.',
      ),
      h(
        'form',
        {
          method: 'post',
          action: `/auditorias/${audit.id}/compartilhar`,
          class: 'mt-4 grid gap-1',
        },
        [
          CampoCsrf({ sessao: session }),
          h('label', { class: ROTULO, for: 'dias' }, 'Expiração'),
          h('select', { class: `${CAMPO} max-w-xs`, id: 'dias', name: 'dias' }, [
            h('option', { value: '7' }, '7 dias'),
            h(
              'option',
              { value: String(cfg.compartilhamentoDiasPadrao), selected: true },
              `${cfg.compartilhamentoDiasPadrao} dias`,
            ),
            h('option', { value: '90' }, '90 dias'),
            h('option', { value: 'sem' }, 'Sem expiração'),
          ]),
          Botao({ tipo: 'submit', classes: 'mt-4 justify-self-start', children: 'Criar link' }),
        ],
      ),
      shares.length
        ? h('ul', { class: 'mt-6 divide-y divide-borda border-t border-borda' }, linhas)
        : h('p', { class: 'mt-6' }, 'Nenhum link criado.'),
    ]),
  });
}

function ProximosPassos(): VNodeChild {
  const linkedin = 'https://www.linkedin.com/in/cassio-dourado/';
  return Faixa({
    tom: 'superficie',
    espaco: 'py-8',
    rotuloId: 't-proximos-passos',
    children: [
      Titulo({
        nivel: 2,
        id: 't-proximos-passos',
        classes: `${TITULO_SUBSECAO} text-2xl`,
        children: 'Quer ir além deste resultado gratuito?',
      }),
      h(
        'p',
        { class: 'max-w-3xl text-suave' },
        'A análise automática é um primeiro levantamento. Se quiser entender prioridades e contexto, posso fazer um diagnóstico detalhado com revisão humana. Também posso ajudar por hora na correção e conferência das pendências. O escopo e o valor são combinados depois de entender o site.',
      ),
      h('div', { class: 'mt-4 flex flex-wrap gap-x-6 gap-y-3' }, [
        h(
          'a',
          {
            class: 'font-semibold text-primaria underline underline-offset-4',
            href: linkedin,
            ...ATRIBUTOS_EXTERNOS,
          },
          ['Conversar sobre diagnóstico detalhado', AvisoNovaAba()],
        ),
        h(
          'a',
          {
            class: 'font-semibold text-primaria underline underline-offset-4',
            href: linkedin,
            ...ATRIBUTOS_EXTERNOS,
          },
          ['Conversar sobre correções por hora', AvisoNovaAba()],
        ),
      ]),
    ],
  });
}

/** Detalhe de uma análise do próprio usuário: compartilhamento (se concluída) e remoção. */
export function DetalhePagina(props: {
  session: Session;
  audit: AuditRow;
  shares: ShareRow[];
  cfg: Config;
  now: string;
  progresso: Progresso | null;
  parcialDisponivel: boolean;
}): VNodeChild[] {
  const { session, audit } = props;
  // Visitante anônimo não cria links de compartilhamento: o resultado fica só na sua sessão.
  const pode = audit.status === 'concluida' && !session.anonimo;
  const emAndamento = audit.status === 'fila' || audit.status === 'executando';
  return [
    CabecalhoDetalhe({ audit, session }),
    emAndamento
      ? Andamento({
          status: audit.status,
          progresso: props.progresso,
          parcialDisponivel: props.parcialDisponivel,
          auditId: audit.id,
        })
      : null,
    audit.status === 'concluida' ? ProximosPassos() : null,
    pode ? Compartilhamento(props) : null,
    Faixa({
      espaco: 'py-12',
      rotuloId: 't-rem',
      classes: 'border-t border-borda',
      children: h('div', { class: 'max-w-3xl' }, [
        Titulo({
          nivel: 2,
          id: 't-rem',
          classes: `${TITULO_SUBSECAO} text-2xl`,
          children: 'Remover',
        }),
        h('form', { method: 'post', action: `/auditorias/${audit.id}/remover` }, [
          CampoCsrf({ sessao: session }),
          Botao({
            variante: 'perigo',
            tipo: 'submit',
            children: 'Remover auditoria, relatório e links',
          }),
        ]),
        h('p', { class: 'mt-6' }, [
          // Visitante anônimo não tem painel: volta à página de análise.
          session.anonimo
            ? Link({ href: '/', children: 'Voltar ao início' })
            : Link({ href: '/painel', children: 'Voltar ao painel' }),
        ]),
      ]),
    }),
  ];
}
