import { h, type VNodeChild } from 'vue';
import { Faixa, Titulo } from '../componentes.ts';

/** Página de mensagem simples (erro, link indisponível, link criado). */
export function MensagemPagina(props: { titulo: string; children: VNodeChild }): VNodeChild {
  return Faixa({
    espaco: 'py-16',
    children: h('div', { class: 'max-w-2xl' }, [
      Titulo({
        nivel: 1,
        classes: 'mb-4 text-3xl font-bold tracking-tight',
        children: props.titulo,
      }),
      props.children,
    ]),
  });
}
