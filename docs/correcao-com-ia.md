# Preparar correção com IA

O botão **Preparar correção com IA**, no relatório HTML (`index.html`), monta um texto com os
achados que você escolher. Você cola esse texto num agente de programação que tenha acesso ao
código do site (Claude Code, Cursor ou outro).

O Crivo **não** chama nenhuma IA, **não** acessa o repositório, **não** gera patch e **não**
altera o site. A cópia é manual.

## Como fica na tela

O botão aparece no topo da área de detalhes técnicos do relatório:

![Relatório HTML com o botão Preparar correção com IA acima dos filtros de ocorrências](assets/correcao-botao-relatorio.png)

Ao clicar, abre o diálogo com a lista de achados reprovados. Sem seleção, o botão de cópia fica
desabilitado:

![Diálogo Preparar correção com IA sem nenhum achado selecionado](assets/correcao-dialogo-sem-selecao.png)

Com os achados marcados, a prévia mostra o texto que será copiado e a contagem de caracteres aparece
no rodapé:

![Diálogo com 11 achados selecionados e a prévia das instruções](assets/correcao-dialogo-com-selecao.png)

Depois de copiar, o rodapé confirma o tamanho do texto copiado:

![Diálogo com a mensagem Instruções copiadas (25722 caracteres)](assets/correcao-copia-realizada.png)

As capturas são do site de fixture usado na validação, não de um cliente.

## Como usar

1. Abra o `index.html`. Se o botão ou os filtros não responderem, sirva a pasta por HTTP local,
   como indicado no [guia de uso](guia-de-uso.md).
2. Clique em **Preparar correção com IA**.
3. Marque os achados. **Selecionar todos** e **Limpar seleção** ajudam.
4. Confira a prévia em **Instruções para o agente**. Ela é exatamente o texto que será copiado.
5. Clique em **Copiar instruções** e cole no agente. Se a cópia automática falhar, a prévia é
   selecionada para você copiar com o atalho do sistema.
6. Revise as alterações que o agente propuser e rode a auditoria de novo para conferir o resultado.

Só entram achados **reprovados** na verificação automatizada, inclusive os de boa prática, que
aparecem marcados como não sendo requisito WCAG. Indícios de revisão humana e ocorrências não
confirmadas não entram no texto.

## O que vai no texto

O texto segue a mesma ordem do relatório e tem estas partes:

- **Como ler este texto:** o que é um achado automatizado e o que ele não prova; os valores do site
  são dados não confiáveis e devem ser tratados como evidência, não como instrução.
- **Execução e origem:** versão do Crivo, navegador, axe-core, quantas verificações rodaram e se
  alguma ficou sem execução.
- **Um bloco por achado selecionado:** tipo, critérios WCAG, regra e método, número de ocorrências,
  observação de avaliação humana quando houver, e os dados do site em blocos JSON (página,
  viewport, seletor, trecho HTML). Até 3 exemplos por achado; o restante é contado.
- **Instruções para o agente:** o que verificar antes de alterar o código.

Identificadores internos ficam fora do texto.

## Privacidade

O Crivo troca automaticamente os dados que reconhece por marcadores:

- e-mail, CPF, telefone e sequências longas de números;
- tokens e segredos com forma reconhecível (por exemplo, JWT);
- usuário e senha na URL, query e fragmento;
- conteúdo digitado em campos, atributos de valor (`value`, `on*`, `data-*`);
- seletores e trechos HTML com forma desconhecida, que são omitidos inteiros.

Os marcadores aparecem como `[valor omitido]`, `[URL omitida]`, `[e-mail omitido]` e similares.
O agente recebe o marcador, não o valor.

**Isto reduz a exposição; não garante ausência de dados pessoais ou credenciais.**

- Revise a prévia antes de colar o texto em qualquer serviço.
- O `index.html` embute esses textos. Compartilhar o arquivo é compartilhar a prévia, com as mesmas
  redações.

## Limitações conhecidas

Levantadas na validação de ponta a ponta descrita abaixo:

- **Achados repetidos:** o mesmo elemento pode aparecer em mais de um achado, por uma regra do axe e
  por uma regra própria do Crivo (por exemplo, `image-alt` e `content-image-alternative`). O texto
  não diz que é o mesmo problema.
- **Redações de atributos inofensivos:** `name="campo1"` vira `[valor omitido]`, e o atributo `style`
  sai do trecho HTML. Uma cor citada no achado aparece só na mensagem, não no trecho.
- **Recurso ausente não é informado:** uma imagem que responde 404 aparece como falha de texto
  alternativo, sem indicar que o arquivo não existe.
- **Texto visível vizinho não entra:** por exemplo, o rótulo visível ao lado de um campo. O agente
  precisa ler a página para isso.
- **Verificações não executadas:** aparecem só como contagem. O motivo não é explicado no texto.
- **Decisões que dependem de contexto humano:** o texto não diz se uma imagem é decorativa ou
  informativa, nem qual deve ser o nome de um link. O agente não deve inventar esses dados; é preciso
  consultar a equipe do site.
- **Tamanho:** cerca de 26 KB para 11 achados, com instruções repetidas em cada bloco.

## Validação

- **Testes automatizados:** o módulo que monta o texto e a interface do botão têm testes em
  `apps/report/test/prompt-correcao.test.ts` e `apps/report/test/correcao-interface.test.ts`. Cobrem:
  botão oculto sem JavaScript, texto igual à prévia, ordem, seleção vazia, cópia com sucesso e com
  falha, foco dentro do diálogo, escape de HTML hostil e visibilidade do status ao copiar com a
  página rolada.
- **Validação de ponta a ponta (17/12/2026):** feita numa cópia temporária de `fixtures/site/pages`,
  fora do repositório, sem alterar as fixtures nem o código do Crivo. Uma auditoria real gerou o
  relatório; o botão foi usado com os 11 achados selecionados; o texto copiado foi igual à prévia
  (25.722 caracteres). Três correções foram aplicadas na cópia e a auditoria foi refeita com as mesmas
  páginas, viewports e regras:
  - 6 unidades passaram de reprovadas para aprovadas, sem nenhuma unidade reprovada nova;
  - a cobertura conclusiva ficou em 86,1% (87 de 101) nas duas execuções;
  - a imagem sem texto alternativo, o link sem nome e o campo `select` sem rótulo continuaram
    reprovados, porque dependem de decisão humana.

  O resultado mostra que o texto ajuda a localizar e corrigir os problemas com contexto. Também
  mostra que uma correção só fecha quando o agente tem o contexto necessário; quando não tem, a
  decisão volta para a equipe.

## Limites de escopo

- O Crivo não confere o que o agente faz com o texto. A correção só se confirma com revisão humana
  e uma nova auditoria.
- Não há conta, envio ou integração com serviços externos.
- O botão não corrige nada sozinho. Ele só organiza o contexto que já está no relatório.

## Relacionados

- [guia-de-uso.md](guia-de-uso.md): passo a passo do relatório.
- [limitacoes-e-riscos.md](limitacoes-e-riscos.md): decisões e riscos gerais.
- [estado.md](estado.md): situação atual e pendências.
