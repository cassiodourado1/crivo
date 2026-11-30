import { h, type VNodeChild } from 'vue';

/** Ícones Lucide selecionados e inline: sem fonte, JavaScript de ícones ou dependência extra. */
export type NomeIcone =
  | 'acessibilidade'
  | 'escudo'
  | 'email'
  | 'privacidade'
  | 'busca'
  | 'dados'
  | 'loja'
  | 'velocidade'
  | 'educacao'
  | 'seta';

const DESENHOS: Record<NomeIcone, string[]> = {
  acessibilidade: [
    'M12 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
    'm5 10 7 2 7-2',
    'M12 12v4m0 0-4 5m4-5 4 5M5 17l4-3m10 3-4-3',
  ],
  escudo: ['M12 3 20 7v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4Z', 'm9 12 2 2 4-4'],
  email: ['M4 6h16v12H4z', 'm4 7 8 6 8-6'],
  privacidade: [
    'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z',
    'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  ],
  busca: ['M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16Z', 'm17 17 4 4'],
  dados: ['M4 19V5m0 14h16', 'm7 14 4-4 3 3 5-6'],
  loja: ['M5 8h14l-1 12H6L5 8Z', 'M9 8a3 3 0 0 1 6 0'],
  velocidade: ['M3 13a9 9 0 1 1 18 0', 'M12 13l4-4', 'M7 18h10'],
  educacao: [
    'M3 5.5c3-1 6-.5 9 1v14c-3-1.5-6-2-9-1v-14Z',
    'M21 5.5c-3-1-6-.5-9 1v14c3-1.5 6-2 9-1v-14Z',
  ],
  seta: ['M5 12h14', 'm12 5 7 7-7 7'],
};

export function IconeLucide(props: {
  nome: NomeIcone;
  tamanho?: number;
  classes?: string;
}): VNodeChild {
  return h(
    'svg',
    {
      width: props.tamanho ?? 22,
      height: props.tamanho ?? 22,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
      focusable: 'false',
      class: props.classes,
    },
    DESENHOS[props.nome].map((d) => h('path', { d })),
  );
}
