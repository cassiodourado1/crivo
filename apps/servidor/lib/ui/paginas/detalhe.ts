import { h, type VNodeChild } from 'vue';
import type { Session } from '../../auth.ts';
import type { Config } from '../../config.ts';
import type { AuditRow, ShareRow } from '../../db.ts';
import type { Progresso, ResumoResultado } from '../../servico.ts';
import { Botao, CampoCsrf, Faixa, Link, Situacao, Titulo } from '../componentes.ts';
import { opcoesTexto, STATUS_COR, STATUS_ICONE, STATUS_LABEL } from '../dados.ts';
import { CAMPO, NOTA, ROTULO, TITULO_SUBSECAO } from '../tokens.ts';

/** Estado de cada etapa da análise. As regras são espelhadas em progresso.js (atualização ao vivo). */
export type EstadoEtapa = 'feito' | 'atual' | 'pendente';

export const ETAPAS_ANDAMENTO = [
  { rotulo: 'Pedido recebido', detalhe: 'O endereço foi validado.' },
  { rotulo: 'Lendo as páginas do site', detalhe: 'As páginas pedidas estão sendo carregadas.' },
  {
    rotulo: 'Verificando a acessibilidade',
    detalhe: 'Cada item é conferido e a evidência é registrada.',
  },
  {
    rotulo: 'Finalizando o relatório',
    detalhe: 'Acessibilidade pronta; o relatório aparece nesta página quando terminar.',
  },
] as const;

/** Etapa atual (1 a 4) e o estado de cada uma, a partir do que o worker registrou. */
export function etapasDoAndamento(
  status: AuditRow['status'],
  p: (Pick<Progresso, 'navegacoes' | 'verificacoes'> & { fase?: string | null }) | null,
): { atual: number; estados: EstadoEtapa[] } {
  const fila = status === 'fila';
  const carregando = p !== null && p.navegacoes > 0;
  const verificando = p !== null && p.verificacoes > 0;
  // Fase de finalização publicada pelo worker (caso 03): a etapa 4 é a atual,
  // nunca "feita" nesta tela; concluída/falhou só o servidor confirma.
  const finalizando =
    !fila &&
    p !== null &&
    (p.fase === 'finalizacao' ||
      p.fase === 'desempenho' ||
      p.fase === 'diagnostico' ||
      p.fase === 'relatorio');
  const estados: EstadoEtapa[] = finalizando
    ? ['feito', 'feito', 'feito', 'atual']
    : [
        'feito',
        fila ? 'pendente' : verificando ? 'feito' : 'atual',
        fila || !carregando ? 'pendente' : verificando ? 'atual' : 'pendente',
        'pendente',
      ];
  const idx = estados.indexOf('atual');
  const atual = idx >= 0 ? idx + 1 : estados.filter((e) => e === 'feito').length;
  return { atual, estados };
}

/** Classes de cada etapa (linha e marca). Espelhadas em progresso.js. */
const classeLinha = (e: EstadoEtapa) =>
  `flex items-start gap-3 border-t-2 pt-3 ${e === 'atual' ? 'border-primaria' : 'border-borda'}`;
const classeMarca = (e: EstadoEtapa) =>
  `grid size-7 shrink-0 place-items-center rounded-full border-2 text-xs font-extrabold ${
    e === 'feito'
      ? 'border-ok bg-ok text-white'
      : e === 'atual'
        ? 'border-primaria bg-superficie text-primaria'
        : 'border-borda bg-superficie text-suave'
  }`;

/**
 * Andamento de análise em fila ou execução. Etapas em linguagem de quem espera; sem percentual
 * nem previsão, porque o total de trabalho depende do site. Contagens técnicas ficam recolhidas.
 */
function Andamento(props: {
  status: AuditRow['status'];
  progresso: Progresso | null;
  parcialDisponivel: boolean;
  auditId: string;
  paginas: number;
}): VNodeChild {
  const p = props.progresso;
  const fila = props.status === 'fila';
  const { atual, estados } = etapasDoAndamento(props.status, p);
  const detalhes = ETAPAS_ANDAMENTO.map((e, i) =>
    i === 1
      ? `${props.paginas} ${props.paginas === 1 ? 'página pedida' : 'páginas pedidas'} nesta análise.`
      : e.detalhe,
  );
  return Faixa({
    tom: 'superficie',
    espaco: 'py-8',
    rotuloId: 't-andamento',
    children: [
      Titulo({
        nivel: 2,
        id: 't-andamento',
        classes: `${TITULO_SUBSECAO} text-2xl`,
        children: fila ? 'Sua análise está na fila' : 'Sua análise está em andamento',
      }),
      h(
        'p',
        { class: 'max-w-3xl text-suave' },
        fila
          ? 'Recebemos o pedido. Ela começa quando o Crivo liberar a próxima execução.'
          : 'Não há porcentagem nem previsão de término: o tempo depende do site analisado.',
      ),
      h('div', { class: 'mt-5 max-w-xl' }, [
        h(
          'div',
          {
            class: 'progresso-barra',
            'data-status': props.status,
            'data-progresso-url': `/auditorias/${props.auditId}/progresso.json`,
            role: 'progressbar',
            'aria-label': fila ? 'Análise na fila' : 'Análise em andamento',
            'aria-valuetext': fila
              ? 'Na fila, aguardando início'
              : 'Em execução, sem percentual: a duração depende do site',
          },
          [h('span', { class: 'progresso-faixa', 'aria-hidden': 'true' })],
        ),
      ]),
      h(
        'p',
        { class: 'mt-6 text-sm font-bold text-tinta', 'data-etapa-resumo': '' },
        `Etapa ${atual} de ${ETAPAS_ANDAMENTO.length}: ${ETAPAS_ANDAMENTO[atual - 1]?.rotulo ?? ''}`,
      ),
      h(
        'ol',
        { class: 'mt-3 grid gap-4 md:grid-cols-4', 'aria-label': 'Etapas da análise' },
        ETAPAS_ANDAMENTO.map((e, i) =>
          h(
            'li',
            {
              class: classeLinha(estados[i] ?? 'pendente'),
              'data-etapa': String(i),
              ...(estados[i] === 'atual' ? { 'aria-current': 'step' } : {}),
            },
            [
              h(
                'span',
                {
                  class: classeMarca(estados[i] ?? 'pendente'),
                  'data-marca': '',
                  'aria-hidden': 'true',
                },
                estados[i] === 'feito' ? '✓' : estados[i] === 'atual' ? '•' : '',
              ),
              h('div', { class: 'min-w-0' }, [
                h(
                  'p',
                  {
                    class: `font-bold ${estados[i] === 'pendente' ? 'text-suave' : 'text-tinta'}`,
                    'data-rotulo': '',
                  },
                  e.rotulo,
                ),
                h('p', { class: 'mt-1 text-sm text-suave' }, detalhes[i]),
              ]),
            ],
          ),
        ),
      ),
      p
        ? h('p', { class: 'mt-5 text-sm text-suave' }, [
            'Última atividade registrada ',
            h(
              'span',
              { 'data-campo': 'atualizado', 'data-iso': p.atualizado },
              tempoDesde(p.atualizado),
            ),
            '. A página se atualiza sozinha, sem recarregar.',
          ])
        : h(
            'p',
            { class: 'mt-5 text-sm text-suave' },
            'Ainda sem registros de atividade. A página se atualiza sozinha, sem recarregar.',
          ),
      h(
        'p',
        {
          class: 'mt-3 max-w-3xl border border-borda bg-superficie p-3 text-sm text-tinta',
          'data-acompanhamento': '',
          role: 'status',
          hidden: true,
        },
        '',
      ),
      p
        ? h('details', { class: 'mt-4 text-sm text-suave' }, [
            h(
              'summary',
              { class: 'cursor-pointer font-semibold text-primaria' },
              'Detalhes técnicos',
            ),
            h('ul', { class: 'mt-2 grid gap-1' }, [
              h('li', null, [
                'Eventos de navegação registrados: ',
                h('span', { 'data-contador': 'navegacoes' }, String(p.navegacoes)),
                '.',
              ]),
              h('li', null, [
                'Fase atual: ',
                h('span', { 'data-campo': 'fase' }, p.fase ?? 'acessibilidade'),
                '.',
              ]),
              h('li', null, [
                'Verificações registradas: ',
                h('span', { 'data-contador': 'verificacoes' }, String(p.verificacoes)),
                '.',
              ]),
            ]),
          ])
        : null,
      props.parcialDisponivel
        ? h('div', { class: 'mt-5 border border-borda bg-superficie p-4' }, [
            h('p', { class: 'font-bold' }, 'Primeiros resultados disponíveis: acessibilidade'),
            h(
              'p',
              { class: `mt-1 ${NOTA}` },
              'Este resultado é parcial. Os módulos opcionais continuam em execução, e alguns pontos ainda precisam de revisão humana.',
            ),
            Link({
              href: `/auditorias/${props.auditId}/parcial/`,
              children: 'Ver resultado parcial',
            }),
          ])
        : null,
    ],
  });
}

/** Tempo desde um registro, em linguagem simples (ex.: "há 12 s", "há 3 min"). */
export function tempoDesde(iso: string, agora: number = Date.now()): string {
  const segundos = Math.max(0, Math.round((agora - Date.parse(iso)) / 1000));
  if (!Number.isFinite(segundos)) return 'há pouco';
  if (segundos < 60) return `há ${segundos} s`;
  return `há ${Math.round(segundos / 60)} min`;
}

/**
 * Resumo do resultado (Lote 2): contagens e os principais títulos, antes dos formatos. Só usa o
 * resumo gravado na geração; sem resumo (relatório antigo), a seção não aparece.
 */
function ResumoDoResultado(props: { resumo: ResumoResultado }): VNodeChild {
  const r = props.resumo;
  return h(
    'div',
    { class: 'mt-6 border border-borda bg-superficie p-5', 'aria-labelledby': 'titulo-resumo' },
    [
      h('h3', { id: 'titulo-resumo', class: 'text-lg font-bold' }, 'Resumo do resultado'),
      h('p', { class: 'mt-2' }, [
        `${r.barreirasConfirmadas} ${r.barreirasConfirmadas === 1 ? 'barreira confirmada' : 'barreiras confirmadas'} pelo teste automatizado · `,
        `${r.pontosRevisao} ${r.pontosRevisao === 1 ? 'ponto de revisão humana' : 'pontos de revisão humana'}`,
      ]),
      r.principais.length
        ? h(
            'ol',
            { class: 'mt-3 grid list-decimal gap-1 pl-5' },
            r.principais.map((t) => h('li', null, t)),
          )
        : h(
            'p',
            { class: 'mt-3 text-suave' },
            'Nenhuma barreira confirmada pelo teste automatizado.',
          ),
      h(
        'p',
        { class: 'mt-3 text-sm text-suave' },
        'Os pontos de revisão humana precisam ser conferidos antes de qualquer conclusão.',
      ),
    ],
  );
}

/** Resultado pronto: o relatório é a ação principal; os PDFs são saídas para públicos diferentes. */
function ResultadoConcluido(props: {
  audit: AuditRow;
  resumo: ResumoResultado | null;
}): VNodeChild {
  const a = props.audit;
  const opcao = (titulo: string, texto: string, acao: VNodeChild) =>
    h('li', { class: 'flex flex-col gap-3 bg-superficie p-5' }, [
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
      props.resumo ? ResumoDoResultado({ resumo: props.resumo }) : null,
      h('ul', { class: 'mt-6 grid gap-px border border-borda bg-borda md:grid-cols-3' }, [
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

function CabecalhoDetalhe(props: {
  audit: AuditRow;
  session: Session;
  resumo: ResumoResultado | null;
}): VNodeChild {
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
      h('p', { class: `mt-2 ${NOTA}` }, `Área extra: ${opcoesTexto(a.opcoes)}`),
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
      a.status === 'concluida' ? ResultadoConcluido({ audit: a, resumo: props.resumo }) : null,
      a.status === 'falhou'
        ? h('div', { class: 'mt-3 flex flex-wrap gap-x-6 gap-y-3' }, [
            Link({
              href: session.anonimo ? '/#analisar' : '/painel',
              children: session.anonimo
                ? 'Rever o endereço e iniciar outra análise'
                : 'Voltar ao painel e iniciar outra análise',
            }),
            Link({
              href: '/?contato=1#contato',
              children: 'Pedir ajuda com este resultado',
            }),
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
        'A análise automática é um primeiro levantamento. Um especialista pode realizar um diagnóstico detalhado com revisão humana e apoiar, por hora, a correção e a conferência das pendências. O escopo e o valor são combinados depois de entender o site.',
      ),
      h('div', { class: 'mt-4 flex flex-wrap gap-x-6 gap-y-3' }, [
        Link({
          href: '/?assunto=consultoria#contato',
          children: 'Conversar sobre diagnóstico detalhado',
        }),
        Link({
          href: '/?assunto=correcoes#contato',
          children: 'Conversar sobre correções por hora',
        }),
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
  resumo: ResumoResultado | null;
}): VNodeChild[] {
  const { session, audit } = props;
  // Visitante anônimo não cria links de compartilhamento: o resultado fica só na sua sessão.
  const pode = audit.status === 'concluida' && !session.anonimo;
  const emAndamento = audit.status === 'fila' || audit.status === 'executando';
  return [
    CabecalhoDetalhe({ audit, session, resumo: props.resumo }),
    emAndamento
      ? Andamento({
          status: audit.status,
          progresso: props.progresso,
          parcialDisponivel: props.parcialDisponivel,
          auditId: audit.id,
          paginas: audit.paginas,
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
