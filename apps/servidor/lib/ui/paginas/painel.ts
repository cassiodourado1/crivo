import { h, type VNodeChild } from 'vue';
import type { Session } from '../../auth.ts';
import type { Config } from '../../config.ts';
import type { AuditRow } from '../../db.ts';
import {
  CartaoModulo,
  CartaoSelecao,
  CampoCsrf,
  Botao,
  Campo,
  Faixa,
  Link,
  Mensagem,
  Situacao,
  Titulo,
} from '../componentes.ts';
import {
  DIAGNOSTICO_MODULOS,
  opcoesTexto,
  STATUS_COR,
  STATUS_ICONE,
  STATUS_LABEL,
} from '../dados.ts';
import { AJUDA, GRADE_MODULOS, LEDE, NOTA, TITULO_SUBSECAO } from '../tokens.ts';

function CabecalhoPainel(props: {
  sessao: Session;
  msg: string | null;
  erro: string | null;
}): VNodeChild {
  return Faixa({
    tom: 'superficie',
    espaco: 'py-10',
    children: [
      Titulo({
        nivel: 1,
        classes: 'mb-3 text-3xl font-bold tracking-tight md:text-4xl',
        children: 'Analise seu site com o Crivo',
      }),
      h(
        'p',
        { class: LEDE },
        'Escolha o que quer avaliar e receba um relatório com resultados, evidências e pontos que precisam de revisão.',
      ),
      h(
        'div',
        {
          class:
            'mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-borda py-3 text-sm text-suave',
        },
        [
          h('span', null, ['Conectado como ', h('b', { class: 'text-tinta' }, props.sessao.email)]),
          h('form', { method: 'post', action: '/sair', class: 'inline' }, [
            CampoCsrf({ sessao: props.sessao }),
            Botao({
              variante: 'secundario',
              tipo: 'submit',
              classes: 'min-h-9 py-1.5 text-sm',
              children: 'Sair',
            }),
          ]),
        ],
      ),
      props.msg
        ? h('div', { class: 'mt-6' }, [Mensagem({ tipo: 'ok', children: props.msg })])
        : null,
      props.erro
        ? h('div', { class: 'mt-6' }, [Mensagem({ tipo: 'erro', children: props.erro })])
        : null,
    ],
  });
}

/** Extra do pacote educacional: checkbox com rótulo e ajuda, em uma linha de divisória. */
function Extra(props: { id: string; name: string; rotulo: string; ajuda: string }): VNodeChild {
  return h(
    'div',
    { class: 'grid grid-cols-[auto_1fr] gap-x-3 border-t border-borda py-3 max-md:grid-cols-1' },
    [
      h('input', {
        class: 'mt-1 size-[1.15rem] accent-primaria',
        id: props.id,
        name: props.name,
        type: 'checkbox',
        value: '1',
      }),
      h('div', null, [
        h('label', { class: 'm-0 font-semibold', for: props.id }, props.rotulo),
        h('p', { class: AJUDA }, props.ajuda),
      ]),
    ],
  );
}

function Analise(props: { sessao: Session; cfg: Config }): VNodeChild {
  return Faixa({
    espaco: 'py-12',
    rotuloId: 't-nova',
    children: [
      Titulo({
        nivel: 2,
        id: 't-nova',
        classes: `${TITULO_SUBSECAO} text-2xl`,
        children: 'Nova análise',
      }),
      h('form', { method: 'post', action: '/auditorias', class: 'grid max-w-4xl gap-2' }, [
        CampoCsrf({ sessao: props.sessao }),
        h('fieldset', { class: 'grid gap-1 border-t border-borda pt-6' }, [
          h('legend', { class: 'mb-2 text-lg font-bold' }, '1. Site e páginas'),
          ...Campo({
            id: 'url',
            rotulo: 'Endereço do site',
            ajuda:
              'Informe a página inicial do site. A análise acessa páginas públicas da mesma origem.',
            entrada: {
              name: 'url',
              type: 'url',
              required: true,
              maxlength: 2000,
              autocomplete: 'url',
              placeholder: 'https://www.exemplo.com.br',
            },
          }),
          ...Campo({
            id: 'paginas',
            rotulo: 'Quantidade de páginas',
            ajuda: `De 1 a ${props.cfg.maxPaginas} páginas. O Crivo seleciona páginas a partir dos links e do sitemap.`,
            classes: 'max-w-40',
            entrada: {
              name: 'paginas',
              type: 'number',
              min: 1,
              max: props.cfg.maxPaginas,
              value: 1,
            },
          }),
        ]),
        h('fieldset', { class: 'grid gap-3 border-t border-borda pt-6' }, [
          h('legend', { class: 'mb-1 text-lg font-bold' }, '2. O que analisar'),
          h(
            'p',
            { class: AJUDA },
            'Acessibilidade faz parte de toda análise. Os outros módulos são opcionais e geram seções separadas no relatório.',
          ),
          h('div', { class: GRADE_MODULOS }, [
            CartaoModulo({
              id: 'mod-acessibilidade',
              icone: 'A',
              etiqueta: 'Incluído em todas as análises',
              etiquetaInversa: true,
              titulo: 'Acessibilidade e experiência front-end',
              children: [
                h(
                  'p',
                  { class: 'text-suave' },
                  'Conteúdo e estrutura, teclado e foco, formulários, mídia, adaptação visual e conteúdo dinâmico. A análise observa o site no navegador, não o código-fonte.',
                ),
                h(
                  'p',
                  { class: 'text-sm text-suave' },
                  'Resultados parciais; itens que exigem avaliação humana são identificados no relatório.',
                ),
              ],
            }),
            ...DIAGNOSTICO_MODULOS.map(({ id, nome, resumo, simbolo }) =>
              CartaoSelecao({
                id: `diag-${id}`,
                name: `diagnostico_${id}`,
                icone: simbolo,
                titulo: nome,
                descricao: resumo,
              }),
            ),
            CartaoSelecao({
              id: 'desempenho',
              name: 'desempenho',
              icone: '07',
              titulo: 'Desempenho',
              descricao: 'Medições de laboratório em seção própria. Não consulta o PageSpeed.',
            }),
            CartaoSelecao({
              id: 'pacote',
              name: 'pacoteEducacao',
              icone: '08',
              titulo: 'Educação e eMAG',
              descricao: 'Verificações para páginas de ensino, com opções para inspecionar PDFs.',
            }),
          ]),
          h(
            'p',
            { class: NOTA },
            'E-mail depende de consultas DNS. No serviço atual, esses itens aparecem como não verificados. O módulo não altera os achados nem a cobertura de acessibilidade.',
          ),
          h('fieldset', { class: 'mt-2 grid gap-1 border border-borda p-4' }, [
            h('legend', { class: 'px-1 font-bold' }, 'Extras do pacote educacional'),
            h('p', { class: AJUDA }, 'Marcar qualquer extra também inclui o pacote educacional.'),
            Extra({
              id: 'pdf',
              name: 'inspecionarPdf',
              rotulo: 'Inspecionar PDFs do mesmo domínio',
              ajuda:
                'Até 10 arquivos da mesma origem, com limite de 10 MB cada. O Crivo registra sinais estruturais, não o texto dos documentos.',
            }),
            Extra({
              id: 'federal',
              name: 'instituicaoFederal',
              rotulo: 'Incluir referência ao padrão federal do eMAG',
              ajuda: 'Marque somente para instituição pública federal.',
            }),
          ]),
        ]),
        h('fieldset', { class: 'grid gap-2 border-t border-borda pt-6' }, [
          h('legend', { class: 'mb-1 text-lg font-bold' }, '3. Autorização'),
          h('label', { class: 'flex items-start gap-3 font-normal', for: 'declaracao' }, [
            h('input', {
              class: 'mt-1 size-[1.15rem] shrink-0 accent-primaria',
              id: 'declaracao',
              name: 'declaracao',
              type: 'checkbox',
              value: '1',
              required: true,
            }),
            h(
              'span',
              null,
              'Declaro que tenho autorização do responsável pelo site para realizar esta análise e tratar o relatório. O Crivo acessa páginas públicas; não faz login nem envia formulários.',
            ),
          ]),
        ]),
        h('label', { class: 'flex items-start gap-3 font-normal', for: 'permitirAutoPostPouso' }, [
          h('input', {
            class: 'mt-1 size-[1.15rem] shrink-0 accent-primaria',
            id: 'permitirAutoPostPouso',
            name: 'permitirAutoPostPouso',
            type: 'checkbox',
            value: '1',
          }),
          h(
            'span',
            null,
            'Autorizo o auto-post de pouso nesta análise: se o site redirecionar para outra porta do mesmo domínio e a página se postar para criar sessão (ex.: IntraWeb), um único envio desse formulário é aceito. Sem marcar, nenhum formulário é enviado.',
          ),
        ]),
        Botao({ tipo: 'submit', classes: 'mt-4 justify-self-start', children: 'Iniciar análise' }),
      ]),
      h(
        'p',
        { class: `mt-4 ${NOTA}` },
        `Limites desta conta: ${props.cfg.limiteUsuarioDia} análises por dia e ${props.cfg.limiteDominioDia} por domínio. Os relatórios são privados e mantidos por ${props.cfg.retencaoDias} dias.`,
      ),
    ],
  });
}

function LinhaAnalise(props: { analise: AuditRow }): VNodeChild {
  const a = props.analise;
  const acoes =
    a.status === 'concluida'
      ? [
          Link({ href: `/auditorias/${a.id}/relatorio/`, children: 'Abrir relatório' }),
          Link({ href: `/auditorias/${a.id}`, children: 'Compartilhar e detalhes' }),
        ]
      : [Link({ href: `/auditorias/${a.id}`, children: 'Detalhes' })];
  const campo = (rotulo: string, valor: VNodeChild) =>
    h('div', null, [
      h('dt', { class: 'text-sm font-medium text-suave' }, rotulo),
      h('dd', { class: 'm-0' }, [valor]),
    ]);
  return h('li', { class: 'grid gap-3 py-5' }, [
    h('div', { class: 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2' }, [
      h('b', { class: 'break-all text-base' }, a.url),
      Situacao({
        rotulo: STATUS_LABEL[a.status],
        icone: STATUS_ICONE[a.status],
        classes: STATUS_COR[a.status],
      }),
    ]),
    h('dl', { class: 'grid grid-cols-2 gap-x-5 gap-y-2 sm:grid-cols-4' }, [
      campo('Solicitada', `${a.criada.slice(0, 16).replace('T', ' ')} UTC`),
      campo('Versão', String(a.versao)),
      campo('Páginas', String(a.paginas)),
      campo('Módulos', opcoesTexto(a.opcoes)),
    ]),
    a.erro ? Mensagem({ tipo: 'erro', children: a.erro }) : null,
    h('div', { class: 'flex flex-wrap gap-x-5 gap-y-2' }, acoes),
  ]);
}

function Historico(props: { audits: AuditRow[] }): VNodeChild {
  return Faixa({
    tom: 'superficie',
    espaco: 'py-12',
    rotuloId: 't-lista',
    classes: 'border-t',
    children: [
      Titulo({
        nivel: 2,
        id: 't-lista',
        classes: `${TITULO_SUBSECAO} text-2xl`,
        children: 'Análises recentes',
      }),
      props.audits.length
        ? h(
            'ul',
            {
              class: 'divide-y divide-borda border-t border-borda',
              'aria-label': 'Análises solicitadas',
            },
            props.audits.map((analise) => LinhaAnalise({ analise })),
          )
        : h('div', { class: 'border-t border-borda py-6' }, [
            h('p', { class: 'mb-1 font-bold' }, 'Nenhuma análise ainda.'),
            h(
              'p',
              { class: 'text-suave' },
              'Preencha a nova análise acima. Ela aparece aqui assim que entrar na fila, com a situação atualizada.',
            ),
          ]),
    ],
  });
}

/** Painel do usuário autenticado: cabeçalho, nova análise e histórico. */
export function PainelPagina(props: {
  sessao: Session;
  audits: AuditRow[];
  msg: string | null;
  erro: string | null;
  cfg: Config;
}): VNodeChild[] {
  return [CabecalhoPainel(props), Analise(props), Historico(props)];
}
