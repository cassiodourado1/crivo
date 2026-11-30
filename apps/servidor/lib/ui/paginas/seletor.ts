import { h, type VNodeChild } from 'vue';
import { AJUDA, CAMPO, NOTA, ROTULO } from '../tokens.ts';

/** Seletor SSR progressivo de três etapas. O formulário funciona sem JavaScript. */
export function SeletorAnalise(props: { csrf: string }): VNodeChild {
  return h(
    'form',
    {
      id: 'form-nova-analise',
      method: 'post',
      action: '/analisar',
      class: 'mx-auto grid w-full max-w-5xl gap-6',
      'data-wizard': '',
    },
    [
      h('input', { id: 'csrf', type: 'hidden', name: 'csrf', value: props.csrf }),
      h(
        'nav',
        {
          class: 'grid gap-2',
          'aria-label': 'Etapas da configuração',
          'data-wizard-nav': '',
          hidden: true,
        },
        [
          h(
            'p',
            {
              id: 'wizard-progresso',
              class: 'font-semibold',
              'aria-live': 'polite',
              'aria-atomic': 'true',
              'data-wizard-progress': '',
            },
            'Etapa 1 de 3: Site e páginas',
          ),
          h('ol', { class: 'grid grid-cols-3 gap-3 text-sm' }, [
            ['Site', 'Módulos', 'Autorização'].map((nome, indice) =>
              h(
                'li',
                {
                  class: 'border-t-2 border-borda py-2 text-suave',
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
          class: 'grid gap-3',
          'aria-labelledby': 'titulo-etapa-site',
          'data-wizard-panel': '0',
        },
        [
          h(
            'legend',
            { id: 'titulo-etapa-site', class: 'text-xl font-bold', tabindex: '-1' },
            '1. Site e páginas',
          ),
          h('p', { class: AJUDA }, 'Informe o site que você tem autorização para analisar.'),
          h('label', { class: ROTULO, for: 'url' }, 'Endereço do site'),
          h('input', {
            id: 'url',
            class: CAMPO,
            name: 'url',
            type: 'url',
            required: true,
            maxlength: 2000,
            autocomplete: 'url',
            placeholder: 'https://www.exemplo.com.br',
            'aria-describedby': 'ajuda-url',
          }),
          h(
            'p',
            { id: 'ajuda-url', class: AJUDA },
            'A análise acessa páginas públicas da mesma origem. Não informe páginas que exigem login.',
          ),
          h('input', { name: 'paginas', type: 'hidden', value: 1 }),
          h('p', { class: AJUDA }, 'A análise gratuita verifica uma página pública por vez.'),
        ],
      ),

      h(
        'fieldset',
        {
          class: 'grid gap-4',
          'aria-labelledby': 'titulo-etapa-modulos',
          'data-wizard-panel': '1',
        },
        [
          h(
            'legend',
            { id: 'titulo-etapa-modulos', class: 'text-xl font-bold', tabindex: '-1' },
            '2. Escolha o que quer analisar',
          ),
          h(
            'p',
            { class: AJUDA },
            'Acessibilidade é analisada sempre. Para esta análise gratuita, escolha só mais uma área; você pode aprofundar as outras depois.',
          ),
          h('label', { class: ROTULO, for: 'areaGratuita' }, 'Qual área extra quer analisar?'),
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
              h('option', { value: '' }, 'Nenhuma — só acessibilidade'),
              h('optgroup', { label: 'Segurança e privacidade' }, [
                h('option', { value: 'seguranca' }, 'Proteção e segurança do site'),
                h('option', { value: 'privacidade' }, 'Privacidade e cookies'),
                h('option', { value: 'email' }, 'Proteção dos e-mails do domínio'),
              ]),
              h('optgroup', { label: 'Busca, visitas e vendas' }, [
                h('option', { value: 'seo' }, 'Aparecer em buscas'),
                h('option', { value: 'tracking' }, 'Medição de visitas'),
                h('option', { value: 'ecommerce' }, 'Loja virtual e compra'),
              ]),
              h('optgroup', { label: 'Outras áreas' }, [
                h('option', { value: 'desempenho' }, 'Velocidade da página'),
                h('option', { value: 'educacao' }, 'Páginas educacionais'),
                h('option', { value: 'emag' }, 'Padrão eMAG — órgão público federal'),
              ]),
            ],
          ),
          h(
            'p',
            { id: 'ajuda-area-gratuita', class: AJUDA },
            'Uma área extra sem custo. O eMAG é específico para instituições públicas federais. Algumas verificações podem não encontrar evidências nesta página.',
          ),
        ],
      ),

      h(
        'fieldset',
        {
          class: 'grid gap-4',
          'aria-labelledby': 'titulo-etapa-revisao',
          'data-wizard-panel': '2',
        },
        [
          h(
            'legend',
            { id: 'titulo-etapa-revisao', class: 'text-xl font-bold', tabindex: '-1' },
            '3. Revise e autorize',
          ),
          h('section', { class: 'py-3', 'aria-labelledby': 'titulo-resumo' }, [
            h('h3', { id: 'titulo-resumo', class: 'text-lg font-bold' }, 'Resumo da análise'),
            h(
              'p',
              { class: `mt-1 ${AJUDA}` },
              'Acessibilidade estará sempre incluída. As outras áreas aparecem separadas no relatório.',
            ),
            h(
              'ul',
              {
                class: 'mt-3 list-disc pl-6',
                'aria-live': 'polite',
                'aria-relevant': 'additions removals text',
                'data-wizard-summary': '',
              },
              [
                h('li', null, 'Acessibilidade (incluída)'),
                h('li', { 'data-summary-empty': '' }, 'Nenhum módulo opcional selecionado.'),
              ],
            ),
          ]),
          h('div', { class: 'grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 pt-5' }, [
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
              h(
                'label',
                { class: 'm-0 cursor-pointer font-semibold', for: 'declaracao' },
                'Confirmo que tenho autorização para analisar este site.',
              ),
              h(
                'p',
                { id: 'ajuda-declaracao', class: `mt-1 ${AJUDA}` },
                'O Crivo acessa páginas públicas da mesma origem. Não faz login nem envia formulários.',
              ),
            ]),
          ]),
        ],
      ),

      h(
        'div',
        {
          class: 'flex flex-wrap justify-between gap-3 pt-5',
          'data-wizard-controls': '',
          hidden: true,
        },
        [
          h(
            'button',
            {
              class:
                'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-primaria bg-superficie px-4 py-2.5 font-semibold text-primaria hover:bg-lilas',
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
                'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-primaria bg-primaria px-4 py-2.5 font-semibold text-white hover:bg-primaria-forte',
              type: 'button',
              'data-wizard-next': '',
            },
            'Continuar',
          ),
          h(
            'button',
            {
              class:
                'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-primaria bg-primaria px-4 py-2.5 font-semibold text-white hover:bg-primaria-forte',
              type: 'submit',
              'data-wizard-submit': '',
              hidden: true,
            },
            'Iniciar análise',
          ),
        ],
      ),
      h(
        'p',
        { class: NOTA },
        'A análise é automatizada e parcial. Resultados podem exigir revisão humana e não representam declaração de conformidade.',
      ),
    ],
  );
}
