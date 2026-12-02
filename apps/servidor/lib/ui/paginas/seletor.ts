import { h, type VNodeChild } from 'vue';
import { AJUDA, CAMPO, NOTA } from '../tokens.ts';

/** Seletor acessível em três etapas; sem JS, todos os campos continuam disponíveis no formulário. */
export function SeletorAnalise(props: {
  csrf: string;
  urlInicial?: string;
  areaInicial?: string;
}): VNodeChild {
  const option = (value: string, label: string) =>
    h(
      'option',
      { value, selected: props.areaInicial ? props.areaInicial === value : value === '' },
      label,
    );
  return h(
    'form',
    {
      id: 'form-nova-analise',
      method: 'post',
      action: '/analisar',
      class: 'mx-auto grid w-full max-w-3xl gap-4 border-t border-borda pt-5 md:gap-5 md:pt-6',
      'data-wizard': '',
    },
    [
      h('input', { id: 'csrf', type: 'hidden', name: 'csrf', value: props.csrf }),
      h('div', {
        id: 'erros-formulario',
        class: 'border-l-4 border-erro bg-erro-fundo px-4 py-3 text-erro',
        hidden: true,
        role: 'alert',
        tabindex: '-1',
        'data-erros': '',
      }),
      h(
        'nav',
        {
          class: 'grid gap-1',
          'aria-label': 'Etapas da análise gratuita',
          'data-wizard-nav': '',
          hidden: true,
        },
        [
          h(
            'p',
            {
              id: 'wizard-progresso',
              class: 'text-sm font-bold text-tinta',
              'aria-live': 'polite',
              'aria-atomic': 'true',
              'data-wizard-progress': '',
            },
            'Etapa 1 de 3: Endereço do site',
          ),
          h('ol', { class: 'grid grid-cols-3 gap-2 text-xs sm:text-sm' }, [
            ['Site', 'O que verificar', 'Confirmação'].map((nome, indice) =>
              h(
                'li',
                {
                  class:
                    'border-t-2 border-borda py-2 text-suave aria-[current=step]:border-primaria aria-[current=step]:font-bold aria-[current=step]:text-primaria',
                  'data-wizard-indicator': String(indice),
                },
                `${indice + 1}. ${nome}`,
              ),
            ),
          ]),
        ],
      ),
      h(
        'fieldset',
        {
          class: 'grid gap-2',
          'aria-labelledby': 'titulo-etapa-site',
          'data-wizard-panel': '0',
        },
        [
          h(
            'legend',
            { id: 'titulo-etapa-site', class: 'text-lg font-bold md:text-xl', tabindex: '-1' },
            '1. Endereço do site',
          ),
          h(
            'p',
            { class: AJUDA },
            'Informe uma página pública que você tem autorização para analisar. Campos marcados com * são obrigatórios.',
          ),
          h('label', { class: 'font-semibold', for: 'url' }, [
            'Endereço do site',
            h('span', { class: 'text-erro', 'aria-hidden': 'true' }, ' *'),
            h('span', { class: 'sr-only' }, ' (obrigatório)'),
          ]),
          h('input', {
            id: 'url',
            class: CAMPO,
            name: 'url',
            type: 'url',
            value: props.urlInicial ?? '',
            required: true,
            maxlength: 2000,
            autocomplete: 'url',
            placeholder: 'https://www.exemplo.com.br',
            'aria-describedby': 'ajuda-url',
          }),
          h(
            'p',
            { id: 'ajuda-url', class: AJUDA },
            'A análise gratuita verifica uma página por vez. Não precisa informar uma página de login.',
          ),
          h('input', { name: 'paginas', type: 'hidden', value: 1 }),
        ],
      ),
      h(
        'fieldset',
        {
          class: 'grid gap-2',
          'aria-labelledby': 'titulo-etapa-modulos',
          'data-wizard-panel': '1',
        },
        [
          h(
            'legend',
            { id: 'titulo-etapa-modulos', class: 'text-lg font-bold md:text-xl', tabindex: '-1' },
            '2. O que quer verificar?',
          ),
          h(
            'p',
            { class: AJUDA },
            'Acessibilidade está incluída. Se quiser, escolha uma área extra para esta análise gratuita.',
          ),
          h('label', { class: 'font-semibold', for: 'areaGratuita' }, 'Área extra (opcional)'),
          h(
            'select',
            {
              id: 'areaGratuita',
              name: 'areaGratuita',
              class: CAMPO,
              'aria-describedby': 'ajuda-area-gratuita',
              'data-area-gratuita': '',
            },
            [
              option('', 'Nenhuma — só acessibilidade'),
              h('optgroup', { label: 'Segurança e privacidade' }, [
                option('seguranca', 'Proteção do site'),
                option('privacidade', 'Privacidade e cookies'),
              ]),
              h('optgroup', { label: 'Busca, visitas e vendas' }, [
                option('seo', 'Aparecer em buscas'),
                option('tracking', 'Medição de visitas'),
                option('ecommerce', 'Loja virtual e compra'),
              ]),
              h('optgroup', { label: 'Outras áreas' }, [
                option('desempenho', 'Velocidade da página'),
                option('educacao', 'Páginas educacionais'),
                option('emag', 'Padrão eMAG — órgão público federal'),
              ]),
            ],
          ),
          h(
            'p',
            {
              id: 'ajuda-area-gratuita',
              class: AJUDA,
              'aria-live': 'polite',
              'aria-atomic': 'true',
              'data-area-description': '',
            },
            'Escolha uma área para ver o que ela verifica. O eMAG se aplica a órgãos públicos federais.',
          ),
          h(
            'p',
            { class: NOTA },
            'E-mail e domínio ainda não estão disponíveis nesta análise porque o serviço não faz consultas DNS.',
          ),
        ],
      ),
      h(
        'fieldset',
        {
          class: 'grid gap-2',
          'aria-labelledby': 'titulo-etapa-revisao',
          'data-wizard-panel': '2',
        },
        [
          h(
            'legend',
            { id: 'titulo-etapa-revisao', class: 'text-lg font-bold md:text-xl', tabindex: '-1' },
            '3. Confirme e inicie',
          ),
          h(
            'section',
            { class: 'border-t border-borda py-3', 'aria-labelledby': 'titulo-resumo' },
            [
              h('h3', { id: 'titulo-resumo', class: 'font-bold' }, 'Resumo da análise'),
              h(
                'p',
                { class: `mt-1 ${AJUDA}` },
                'Ao iniciar, o Crivo valida o endereço e coloca a análise de uma página pública na fila. Você recebe achados e evidências para revisar.',
              ),
              h(
                'ul',
                {
                  class: 'mt-2 list-disc pl-6',
                  'data-wizard-summary': '',
                },
                [
                  h('li', null, 'Acessibilidade (incluída)'),
                  h('li', { 'data-summary-empty': '' }, 'Nenhuma área extra selecionada.'),
                ],
              ),
            ],
          ),
          h(
            'div',
            { class: 'grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 border-t border-borda pt-3' },
            [
              h('input', {
                id: 'declaracao',
                class: 'mt-1 size-5 accent-primaria',
                name: 'declaracao',
                type: 'checkbox',
                value: '1',
                required: true,
                'aria-describedby': 'ajuda-declaracao',
              }),
              h('div', null, [
                h('label', { class: 'cursor-pointer font-semibold', for: 'declaracao' }, [
                  'Confirmo que tenho autorização para analisar este site.',
                  h('span', { class: 'text-erro', 'aria-hidden': 'true' }, ' *'),
                  h('span', { class: 'sr-only' }, ' (obrigatório)'),
                ]),
                h(
                  'p',
                  { id: 'ajuda-declaracao', class: AJUDA },
                  'O Crivo acessa páginas públicas; não faz login nem envia formulários.',
                ),
              ]),
            ],
          ),
        ],
      ),
      h(
        'div',
        {
          class: 'flex flex-wrap items-center justify-between gap-3 border-t border-borda pt-4',
          'data-wizard-controls': '',
        },
        [
          h(
            'button',
            {
              class:
                'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md border border-primaria bg-superficie px-4 py-2.5 font-semibold text-primaria hover:bg-lilas',
              type: 'button',
              'data-wizard-back': '',
              hidden: true,
            },
            'Voltar',
          ),
          h(
            'button',
            {
              class:
                'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md border border-primaria bg-primaria px-5 py-2.5 font-bold text-white hover:bg-primaria-forte',
              type: 'button',
              'data-wizard-next': '',
              hidden: true,
            },
            'Continuar',
          ),
          h(
            'button',
            {
              class:
                'inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-md border border-primaria bg-primaria px-5 py-2.5 font-bold text-white hover:bg-primaria-forte sm:w-auto',
              type: 'submit',
              'data-wizard-submit': '',
            },
            'Iniciar análise gratuita',
          ),
        ],
      ),
      h(
        'p',
        { class: `max-w-3xl ${NOTA}` },
        'A análise é automatizada e parcial. Resultados podem exigir revisão humana e não representam declaração de conformidade.',
      ),
    ],
  );
}
