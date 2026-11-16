# Limitações, desvios de classificação e riscos (M0)

Este documento registra decisões do M0 que não são óbvias pelo código e os riscos
conhecidos que precisam de decisão antes do M1. Ele não descreve funcionalidades
futuras.

## 1. Classificação da regra `content-page-language`

A regra é `assertion` com `automationLevel=conclusive-capable`: ela consegue
concluir sozinha sobre o que verifica, ou seja, se o atributo `lang` do elemento
`html` é uma etiqueta de idioma válida e reconhecida. A correspondência entre o
idioma declarado e o idioma do conteúdo está **fora** da verificação, por
determinação do M0, e fica como revisão manual. Isso não muda o `automationLevel`.

`passed` aprova apenas essa verificação automatizada. Não declara atendimento
integral ao critério WCAG 3.1.1.

### Valores comprovadamente inválidos → `failed`

| Caso                                 | Exemplo          | Justificativa                                                                                                                                  |
| ------------------------------------ | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Atributo ausente                     | `<html>`         | O idioma não pode ser determinado programaticamente.                                                                                           |
| Valor vazio                          | `lang=""`        | Pela especificação HTML, o valor vazio declara idioma desconhecido.                                                                            |
| Espaços nas extremidades             | `lang=" pt-BR "` | Não é etiqueta BCP 47 válida, como exige a especificação HTML. No Chromium 159, o elemento não corresponde a `:lang(pt)` nem a `:lang(pt-BR)`. |
| Sintaxe fora da RFC 5646 (seção 2.1) | `lang="pt_BR"`   | Não é etiqueta bem-formada.                                                                                                                    |
| Variante repetida                    | `en-1901-1901`   | A RFC 5646, seção 2.2.9, proíbe variantes repetidas.                                                                                           |
| Singleton de extensão repetido       | `en-a-foo-a-bar` | A RFC 5646, seção 2.2.9, proíbe extensões com o mesmo singleton.                                                                               |
| `und`                                | `lang="und"`     | Código registrado que declara explicitamente "idioma indeterminado".                                                                           |

**Desvio corrigido nesta revisão:** a versão 1.0.0 da regra tratava espaços nas
extremidades como `needs-review`, sem justificativa técnica. Também aprovava
`en-1901-1901`, `en-a-foo-a-bar`, `pt-ZZ` e `pt-Abcd`, porque só conferia a sintaxe
geral e a subtag primária. A versão 1.1.0 corrige esses casos.

### Validade não determinável com os dados disponíveis → `needs-review`

| Caso                                                | Exemplo                                  | Por que não é `failed`                                                                                                       |
| --------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Idioma, script ou região não reconhecidos pelo CLDR | `xx`, `qaa`, `pt-Abcd`, `pt-AA`, `pt-ZZ` | O registro IANA não é consultado; o CLDR desconhece idiomas raros que são registrados (`qaa` é faixa de uso privado válida). |
| Subtags que o CLDR não permite verificar            | `pt-BR-abl1943`, `zh-yue`, `en-u-ca-…`   | Extlang, variantes, extensões e sufixos `x-…` não constam do CLDR; a etiqueta inteira não pôde ser validada.                 |
| Etiqueta legada ("grandfathered")                   | `i-klingon`                              | Consta do registro, mas a maioria está obsoleta; a regra não mapeia o valor preferido.                                       |

`ZZ` (região) e `Zzzz` (script) são registrados, mas significam "desconhecido". O
CLDR devolve um nome para eles ("Região desconhecida"), e a regra não conta esses
nomes como reconhecimento.

### Etiqueta válida que não identifica um único idioma → `needs-review`

| Caso                | Exemplo        | Justificativa                                                                    |
| ------------------- | -------------- | -------------------------------------------------------------------------------- |
| Somente uso privado | `x-meu-idioma` | Significado definido por acordo privado; não identifica idioma para o navegador. |
| `mul`, `mis`, `zxx` | `lang="mul"`   | Códigos registrados para vários idiomas, sem código ou sem conteúdo linguístico. |

### Dependência do CLDR

- O reconhecimento usa `Intl.DisplayNames` com os dados ICU/CLDR do Node. As versões
  ficam gravadas em `environment.nodeIntl` no `findings.json`; com o Node 22.22.0 são
  ICU 77.1 e CLDR 47.0. Outra versão do Node pode mudar o resultado.
- O CLDR não coincide com o registro IANA. Conferido no registro de File-Date
  2026-09-17: a região `UK` **não** está registrada (o código registrado é `GB`). A
  validade de regiões agora usa o registro IANA (snapshot em
  `packages/checks/src/content/iana-regions.ts`), de modo que `pt-UK` é `failed`.
  O CLDR continua sendo a fonte para idioma e script.
- Não há suporte completo a BCP 47: a regra verifica a sintaxe completa, as
  repetições proibidas e o reconhecimento de idioma, script e região pelo CLDR.

## 2. Política de rede

Está descrita em [README.md](../README.md#segurança-e-política-de-rede). Em resumo:
regras são executadas só nas páginas informadas. Sub-recursos por GET/HEAD, de
qualquer origem, são carregados para não alterar a página avaliada. Requisições
com outros métodos e navegações do quadro principal para outra origem são
abortadas. Um redirecionamento HTTP para outra origem chega a ser solicitado antes
de a auditoria recusar a página.

## 3. Riscos a decidir antes do M1

1. **Isolamento entre regras (resolvido).** Cada regra roda numa página nova, aberta
   no mesmo contexto do viewport e estado. Estado JavaScript e DOM não chegam às regras
   seguintes. Quando uma regra estoura o tempo limite, o motor registra `not-verified` e
   fecha a página, o que interrompe a promessa pendente. O custo é uma navegação extra
   por regra. Teste: `packages/core/test/engine.test.ts`, bloco "isolamento entre regras".
   Limite restante: a página é nova, mas a rede do contexto é compartilhada; o cache
   e os cookies do contexto podem persistir entre regras da mesma unidade.
2. **Valores longos no atributo `lang`.** O analisador é um parser linear. Testes com
   entradas de 12 mil a 100 mil caracteres terminam em menos de 1 ms na máquina de
   desenvolvimento (o teste tolera até 250 ms). Nenhum problema de desempenho foi
   reproduzido. O valor gravado na evidência é truncado (120 caracteres na medida,
   300 no trecho HTML).
3. **`not-observed` ponta a ponta.** Não há regra informativa de produção no M0. A
   rota `not-observed` é exercitada ponta a ponta apenas por uma regra registrada
   somente no teste do motor. As regras informativas reais (M3) precisarão de
   fixtures próprias.
4. **Pasta de saída reutilizada.** Gravar numa pasta que já tem `findings.json` o
   sobrescreve sem aviso. Qualquer mudança (recusar, versionar, pedir confirmação)
   deve ser proposta separadamente; não faz parte do aceite do M0.
