/*
 * Tokens visuais da interface: classes Tailwind em um único lugar.
 * As cores e a largura máxima são definidas em apps/servidor/styles/crivo.css (@theme).
 * Strings literais de propósito: o Tailwind só gera o CSS das classes escritas por inteiro.
 */

/** Faixa de conteúdo: centralizada, até 1240 px. O fundo da faixa ocupa a janela inteira. */
export const CONTEUDO = 'mx-auto w-full max-w-conteudo px-5 md:px-8';

const BOTAO =
  'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border px-4 py-2.5 font-semibold no-underline';

export const BOTAO_PRIMARIO = `${BOTAO} border-primaria bg-primaria text-white hover:bg-primaria-forte`;
export const BOTAO_SECUNDARIO = `${BOTAO} border-primaria bg-superficie text-primaria hover:bg-lilas`;
export const BOTAO_PERIGO = `${BOTAO} border-erro bg-superficie text-erro hover:bg-erro-fundo`;
/** Sobre faixa escura: foco em menta para manter contraste. */
export const BOTAO_MENTA = `${BOTAO} border-menta bg-menta text-primaria-escura hover:bg-menta/85 focus-visible:outline-menta`;
export const BOTAO_LINHA_CLARA = `${BOTAO} border-white/60 text-white hover:bg-white/10 focus-visible:outline-menta`;

export const LINK = 'font-semibold text-primaria underline underline-offset-4';
export const LINK_CLARO =
  'font-semibold text-menta underline underline-offset-4 focus-visible:outline-menta';

export const ROTULO = 'mt-4 block font-semibold';
export const CAMPO =
  'mt-1 block w-full max-w-xl min-h-11 rounded-md border border-borda-forte bg-superficie px-3 py-2 text-tinta';
export const NOTA = 'text-sm text-suave';
export const AJUDA = 'mt-1 text-sm text-suave';
export const LEDE = 'max-w-[62ch] text-lg leading-relaxed text-suave';
export const ETIQUETA = 'mb-3 text-xs font-extrabold uppercase tracking-[0.12em] text-primaria';
export const TITULO_SECAO = 'mb-4 text-3xl font-bold tracking-tight md:text-4xl';
export const TITULO_SUBSECAO = 'mb-2 text-2xl font-bold tracking-tight';
export const MSG_OK = 'rounded-md border-l-4 border-ok bg-ok-fundo px-4 py-3 text-ok';
export const MSG_ERRO = 'rounded-md border-l-4 border-erro bg-erro-fundo px-4 py-3 text-erro';

/** Cartão de módulo: fundo sólido e divisórias finas; a grade usa gap-px sobre bg-borda. */
export const CARTAO = 'relative flex flex-col gap-2 bg-superficie p-5';
export const GRADE_MODULOS =
  'grid gap-px border border-borda bg-borda sm:grid-cols-2 lg:grid-cols-3';
export const ICONE_MODULO =
  'grid size-9 shrink-0 place-items-center rounded-md bg-lilas text-sm font-extrabold text-primaria';
export const ETIQUETA_MODULO =
  'inline-block rounded border border-borda-forte px-2 py-0.5 text-xs font-extrabold tracking-wide';
export const SELECAO_MODULO =
  'group cursor-pointer has-[:checked]:bg-lilas has-[:checked]:outline-2 has-[:checked]:-outline-offset-2 has-[:checked]:outline-primaria has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-tinta';
export const INDICADOR_SELECAO =
  'absolute right-5 top-5 size-5 rounded border-2 border-borda-forte bg-white group-has-[:checked]:border-primaria group-has-[:checked]:bg-primaria';
