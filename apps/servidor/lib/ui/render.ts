import { h, type VNodeChild } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { CONTEUDO } from './tokens.ts';
import { filhos } from './componentes.ts';

/**
 * Versão dos recursos da interface, usada nas URLs de /estilo.css, /seletor.js e
 * /progresso.js para invalidar o cache do navegador. Atualize ao mudar qualquer um deles.
 */
export const CSS_VERSAO = '20261227-2';

export interface Pagina {
  titulo: string;
  robots: 'noindex' | 'index,follow';
  /** Atualização automática sem script (ex.: análise em andamento). */
  atualizarEm?: number | undefined;
  /** Itens do cabeçalho à direita (ex.: navegação da landing). */
  navegacao?: VNodeChild;
  /** Script opcional de interação progressiva da página. */
  script?: 'seletor' | 'progresso';
  corpo: VNodeChild;
}

/** Documento completo: head, cabeçalho com link de pular e <main>. Retorna HTML pronto. */
export async function renderPagina(pagina: Pagina): Promise<string> {
  const documento = h('html', { lang: 'pt-BR' }, [
    h('head', [
      h('meta', { charset: 'utf-8' }),
      h('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1' }),
      h('meta', { name: 'robots', content: pagina.robots }),
      ...(pagina.atualizarEm
        ? [
            h('noscript', null, [
              h('meta', { 'http-equiv': 'refresh', content: String(pagina.atualizarEm) }),
            ]),
          ]
        : []),
      h('title', `${pagina.titulo} · CRIVO`),
      h('link', { rel: 'stylesheet', href: `/estilo.css?v=${CSS_VERSAO}` }),
      ...(pagina.script === 'seletor'
        ? [h('script', { src: `/seletor.js?v=${CSS_VERSAO}`, defer: true })]
        : []),
      ...(pagina.script === 'progresso'
        ? [h('script', { src: `/progresso.js?v=${CSS_VERSAO}`, defer: true })]
        : []),
    ]),
    h('body', [
      h(
        'a',
        {
          class:
            'sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-10 focus:rounded-md focus:bg-primaria-escura focus:px-4 focus:py-2 focus:text-white',
          href: '#conteudo',
        },
        'Pular para o conteúdo',
      ),
      h('header', { class: 'border-b border-borda bg-superficie' }, [
        h(
          'div',
          { class: `${CONTEUDO} flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4` },
          [
            h(
              'a',
              {
                class:
                  'inline-flex items-center gap-3 text-base font-extrabold tracking-[0.15em] text-tinta no-underline',
                href: '/',
              },
              [
                h(
                  'span',
                  {
                    class:
                      'grid size-9 place-items-center rounded-md bg-primaria text-lg font-bold tracking-normal text-white',
                    'aria-hidden': 'true',
                  },
                  'C',
                ),
                h('span', null, 'CRIVO'),
              ],
            ),
            pagina.navegacao,
          ],
        ),
      ]),
      h('main', { id: 'conteudo' }, filhos(pagina.corpo)),
    ]),
  ]);
  return `<!doctype html>${await renderToString(documento)}`;
}
