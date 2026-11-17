// Relatório local (M4). O Nuxt é usado só como gerador estático: o JavaScript do framework é
// removido do HTML final por scripts/gerar.ts, e a interatividade (filtros) fica em
// estatico/filtros.js, sob CSP estrita, sem script inline.
export default defineNuxtConfig({
  compatibilityDate: '2026-08-01',
  ssr: true,
  devtools: { enabled: false },
  telemetry: false,
  features: { inlineStyles: false },
  experimental: { payloadExtraction: false },
  app: {
    head: {
      htmlAttrs: { lang: 'pt-BR' },
      title: 'Relatório de acessibilidade',
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'robots', content: 'noindex' },
      ],
      link: [
        { rel: 'stylesheet', href: './relatorio.css' },
        { rel: 'stylesheet', href: './marca.css' },
      ],
    },
  },
  nitro: { prerender: { routes: ['/'], crawlLinks: false } },
});
