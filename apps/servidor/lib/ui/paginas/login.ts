import { h, type VNodeChild } from 'vue';
import { LEDE, NOTA } from '../tokens.ts';
import { Botao, Campo, Faixa, Link, Mensagem, Titulo } from '../componentes.ts';

export function LoginPagina(props: { erro: string | null; csrfLogin: string }): VNodeChild {
  return Faixa({
    espaco: 'py-16',
    children: h('div', { class: 'max-w-md' }, [
      Titulo({
        nivel: 1,
        classes: 'mb-3 text-3xl font-bold tracking-tight',
        children: 'Entrar no Crivo',
      }),
      h(
        'p',
        { class: LEDE },
        'Acesso por convite. Use o e-mail e a senha que o administrador do Crivo enviou para você.',
      ),
      props.erro
        ? h('div', { class: 'mt-6' }, [Mensagem({ tipo: 'erro', children: props.erro })])
        : null,
      h('form', { method: 'post', action: '/entrar', class: 'mt-6 grid gap-1' }, [
        h('input', { type: 'hidden', name: 'csrfLogin', value: props.csrfLogin }),
        ...Campo({
          id: 'email',
          rotulo: 'E-mail',
          entrada: { name: 'email', type: 'email', autocomplete: 'username', required: true },
        }),
        ...Campo({
          id: 'senha',
          rotulo: 'Senha',
          entrada: {
            name: 'senha',
            type: 'password',
            autocomplete: 'current-password',
            required: true,
          },
        }),
        h('div', { class: 'mt-6' }, [
          Botao({ tipo: 'submit', classes: 'justify-self-start', children: 'Entrar' }),
        ]),
      ]),
      h('p', { class: `mt-8 ${NOTA}` }, [
        'Não tem acesso? Solicite um convite a quem administra o Crivo. Não há cadastro público nem recuperação de senha por e-mail nesta versão. ',
        Link({ href: '/', children: 'Voltar à página inicial' }),
        '.',
      ]),
    ]),
  });
}
