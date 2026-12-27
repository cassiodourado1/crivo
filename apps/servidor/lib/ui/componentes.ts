/*
 * Componentes de interface em Vue 3 (funções de render com h()). Renderizados no servidor com
 * renderToString: sem Vite, sem compilador de SFC e sem JavaScript no navegador. O Vue escapa
 * todo texto e atributo, então dados vindos de fora não passam por HTML manual.
 */
import { h, type VNodeArrayChildren, type VNodeChild } from 'vue';
import type { Session } from '../auth.ts';
import * as t from './tokens.ts';

type Filhos = VNodeChild | VNodeChild[];

/** h() aceita array de filhos; normaliza um filho único (que pode ser nulo) para array. */
export const filhos = (x: Filhos): VNodeArrayChildren => (Array.isArray(x) ? x : [x]);

/** Links para sites externos: abrem em nova aba, sem entregar a página de origem ao destino. */
export const ATRIBUTOS_EXTERNOS = { target: '_blank', rel: 'noopener noreferrer' } as const;

/** Aviso lido por leitores de tela quando um link abre em nova aba (boa prática, WCAG 3.2.5). */
export function AvisoNovaAba(): VNodeChild {
  return h('span', { class: 'sr-only' }, ' (abre em nova aba)');
}

export type Variante = 'primario' | 'secundario' | 'menta' | 'claro' | 'perigo';

const VARIANTES: Record<Variante, string> = {
  primario: t.BOTAO_PRIMARIO,
  secundario: t.BOTAO_SECUNDARIO,
  menta: t.BOTAO_MENTA,
  claro: t.BOTAO_LINHA_CLARA,
  perigo: t.BOTAO_PERIGO,
};

/** Botão ou link com a aparência de botão. Sem href, é um <button> do formulário. */
export function Botao(props: {
  variante?: Variante;
  href?: string;
  externo?: boolean;
  tipo?: 'button' | 'submit';
  classes?: string;
  children: Filhos;
}): VNodeChild {
  const classe = `${VARIANTES[props.variante ?? 'primario']} ${props.classes ?? ''}`.trim();
  return props.href !== undefined
    ? h(
        'a',
        { class: classe, href: props.href, ...(props.externo ? ATRIBUTOS_EXTERNOS : {}) },
        props.externo ? [...filhos(props.children), AvisoNovaAba()] : filhos(props.children),
      )
    : h('button', { class: classe, type: props.tipo ?? 'button' }, filhos(props.children));
}

export function Link(props: {
  href: string;
  claro?: boolean;
  externo?: boolean;
  children: Filhos;
}): VNodeChild {
  return h(
    'a',
    {
      class: props.claro ? t.LINK_CLARO : t.LINK,
      href: props.href,
      ...(props.externo ? ATRIBUTOS_EXTERNOS : {}),
    },
    props.externo ? [...filhos(props.children), AvisoNovaAba()] : filhos(props.children),
  );
}

/** Campo com rótulo associado e ajuda ligada por aria-describedby. */
export function Campo(props: {
  id: string;
  rotulo: string;
  ajuda?: string;
  classes?: string;
  entrada: Record<string, string | number | boolean | undefined>;
}): VNodeChild[] {
  const ajudaId = props.ajuda ? `ajuda-${props.id}` : undefined;
  const itens: VNodeChild[] = [
    h('label', { class: t.ROTULO, for: props.id }, props.rotulo),
    h('input', {
      class: `${t.CAMPO} ${props.classes ?? ''}`.trim(),
      id: props.id,
      'aria-describedby': ajudaId,
      ...props.entrada,
    }),
  ];
  if (props.ajuda) itens.push(h('p', { class: t.AJUDA, id: ajudaId }, props.ajuda));
  return itens;
}

export function CampoCsrf(props: { sessao: Session }): VNodeChild {
  return h('input', { type: 'hidden', name: 'csrf', value: props.sessao.csrf });
}

export function Mensagem(props: {
  tipo: 'ok' | 'erro';
  children: Filhos;
  /**
   * Erro de envio numa página longa: o banner vira alvo de foco e rolagem ao carregar,
   * para a pessoa continuar na seção do formulário em vez de voltar ao topo da página.
   */
  foco?: boolean;
}): VNodeChild {
  return h(
    'p',
    {
      class: props.tipo === 'ok' ? t.MSG_OK : t.MSG_ERRO,
      role: props.tipo === 'ok' ? 'status' : 'alert',
      ...(props.foco
        ? { id: 'erro-analise', tabindex: '-1', autofocus: true, 'data-erro-servidor': '' }
        : {}),
    },
    filhos(props.children),
  );
}

export function Titulo(props: {
  nivel: 1 | 2 | 3;
  id?: string;
  /** Recebe o foco ao ser alvo de âncora, para o teclado e leitores de tela começarem ali. */
  foco?: boolean;
  classes?: string;
  children: Filhos;
}): VNodeChild {
  const classe = props.classes ?? (props.nivel === 1 ? t.TITULO_SECAO : t.TITULO_SUBSECAO);
  return h(
    `h${props.nivel}`,
    { id: props.id, class: classe, ...(props.foco ? { tabindex: '-1' } : {}) },
    filhos(props.children),
  );
}

const TOM_FAIXA = {
  fundo: '',
  superficie: 'border-b border-borda bg-superficie',
  escuro: 'bg-primaria-escura text-white',
} as const;

/**
 * Faixa de largura total: o fundo ocupa a janela e o conteúdo fica no grid central.
 * Todas as seções da interface passam por aqui, para o alinhamento não divergir.
 */
export function Faixa(props: {
  tom?: keyof typeof TOM_FAIXA;
  espaco?: string;
  id?: string;
  rotuloId?: string;
  nomeAcessivel?: string;
  classes?: string;
  children: Filhos;
}): VNodeChild {
  return h(
    'section',
    {
      id: props.id,
      class:
        `${TOM_FAIXA[props.tom ?? 'fundo']} ${props.espaco ?? 'py-16'} ${props.classes ?? ''}`.trim(),
      'aria-labelledby': props.rotuloId,
      'aria-label': props.nomeAcessivel,
    },
    [h('div', { class: t.CONTEUDO }, filhos(props.children))],
  );
}

export function Etiqueta(props: { claro?: boolean; children: Filhos }): VNodeChild {
  return h(
    'p',
    {
      class: props.claro
        ? 'mb-3 text-xs font-extrabold uppercase tracking-[0.12em] text-menta'
        : t.ETIQUETA,
    },
    filhos(props.children),
  );
}

/**
 * Vocabulário de avaliação da ferramenta: cada estado tem cor, ícone e rótulo próprios,
 * para que o significado não dependa só da cor. Os nomes seguem o contrato de resultado.
 */
export const SITUACOES = {
  passou: {
    rotulo: 'Passou',
    icone: '✓',
    classes: 'border-ok bg-ok-fundo text-ok',
  },
  falhou: {
    rotulo: 'Falhou',
    icone: '✕',
    classes: 'border-erro bg-erro-fundo text-erro',
  },
  revisao: {
    rotulo: 'Revisão humana',
    icone: '◐',
    classes: 'border-alerta bg-alerta-fundo text-alerta',
  },
  'nao-verificado': {
    rotulo: 'Não verificado',
    icone: '○',
    classes: 'border-borda-forte bg-fundo text-suave',
  },
} as const;

export type SituacaoChave = keyof typeof SITUACOES;

/** Etiqueta de situação a partir do vocabulário comum. */
export function SituacaoAvaliacao(props: { situacao: SituacaoChave }): VNodeChild {
  const s = SITUACOES[props.situacao];
  return Situacao({ rotulo: s.rotulo, icone: s.icone, classes: s.classes });
}

/**
 * Página simulada, desenhada só com caixas: cabeçalho, um botão focado e uma barra fixa inferior.
 * Decorativa (aria-hidden); a explicação fica ao lado, em HTML real.
 */
export function MockFoco(props: { encoberto: boolean }): VNodeChild {
  return h(
    'div',
    {
      class: 'relative h-64 overflow-hidden border border-borda bg-superficie',
      'aria-hidden': 'true',
    },
    [
      h('div', { class: 'flex items-center justify-between bg-tinta/90 px-4 py-3' }, [
        h('div', { class: 'h-2 w-16 bg-white/80' }),
        h('div', { class: 'flex gap-2' }, [
          h('div', { class: 'h-2 w-6 bg-white/40' }),
          h('div', { class: 'h-2 w-6 bg-white/40' }),
          h('div', { class: 'h-2 w-6 bg-white/40' }),
        ]),
      ]),
      h('div', { class: 'space-y-3 p-4' }, [
        h('div', { class: 'h-3 w-2/5 bg-tinta/70' }),
        h('div', { class: 'h-2 w-11/12 bg-borda' }),
        h('div', { class: 'h-2 w-4/5 bg-borda' }),
      ]),
      h('div', {
        class: `absolute left-4 h-8 w-32 bg-primaria outline-3 outline-offset-3 outline-tinta ${props.encoberto ? 'top-[11.5rem]' : 'top-[6.5rem]'}`,
      }),
      props.encoberto
        ? h(
            'span',
            {
              class:
                'absolute left-[8.75rem] top-[10.5rem] grid size-6 place-items-center rounded-full bg-erro text-xs font-extrabold text-white',
            },
            '1',
          )
        : null,
      h(
        'div',
        {
          class:
            'absolute inset-x-0 bottom-0 flex h-14 items-center justify-between bg-tinta px-4 text-xs font-bold text-white',
        },
        [h('span', null, 'Barra fixa'), h('span', { class: 'font-mono text-claro' }, 'fixed')],
      ),
    ],
  );
}

/** Situação com texto e ícone: nunca depende só de cor. */
export function Situacao(props: { rotulo: string; icone: string; classes: string }): VNodeChild {
  return h(
    'span',
    { class: `whitespace-nowrap rounded border px-2 py-0.5 text-sm font-bold ${props.classes}` },
    [h('span', { 'aria-hidden': 'true' }, props.icone), ` ${props.rotulo}`],
  );
}

/** Cartão informativo de módulo (landing e detalhe). */
export function CartaoModulo(props: {
  id: string;
  icone: VNodeChild;
  etiqueta: string;
  etiquetaInversa?: boolean;
  titulo: string;
  children: Filhos;
}): VNodeChild {
  return h('article', { class: t.CARTAO, 'aria-labelledby': props.id }, [
    h('div', { class: 'flex flex-wrap items-center justify-between gap-2' }, [
      h(
        'span',
        {
          class:
            `${t.ICONE_MODULO} ${props.etiquetaInversa ? 'bg-primaria text-white' : ''}`.trim(),
          'aria-hidden': 'true',
        },
        filhos(props.icone),
      ),
      h(
        'span',
        {
          class:
            `${t.ETIQUETA_MODULO} ${props.etiquetaInversa ? 'bg-tinta text-white' : ''}`.trim(),
        },
        props.etiqueta,
      ),
    ]),
    h('h3', { id: props.id, class: 'text-lg font-bold' }, props.titulo),
    filhos(props.children),
  ]);
}

/** Cartão de seleção: o rótulo inteiro é o alvo de clique; o input fica acessível pelo teclado. */
export function CartaoSelecao(props: {
  id: string;
  name: string;
  icone: string;
  titulo: string;
  descricao: string;
}): VNodeChild {
  return h('label', { class: `${t.CARTAO} ${t.SELECAO_MODULO}`, for: props.id }, [
    h('span', { class: t.INDICADOR_SELECAO, 'aria-hidden': 'true' }),
    h('span', { class: 'flex items-center gap-3 pr-8' }, [
      h('span', { class: t.ICONE_MODULO, 'aria-hidden': 'true' }, props.icone),
      h('span', { class: t.ETIQUETA_MODULO }, 'Opcional'),
    ]),
    h('input', { class: 'sr-only', id: props.id, name: props.name, type: 'checkbox', value: '1' }),
    h('span', { class: 'text-base font-bold' }, props.titulo),
    h('span', { class: 'text-sm text-suave' }, props.descricao),
  ]);
}
