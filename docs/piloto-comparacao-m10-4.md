# Piloto controlado da comparação (M10.4)

Registro da reauditoria antes/depois executada sobre a fixture do próprio repositório
(`fixtures/site/pages`), com a CLI real e o relatório comparativo. Os dados são sintéticos.
**Não é piloto em site real**: o protocolo de [pilotos em sites reais](protocolo-pilotos.md)
continua pendente e não foi executado.

## Como reproduzir

```sh
pnpm build
node scripts/piloto-comparacao.mjs --saida <pasta-nova>
```

O script sobe a fixture em `127.0.0.1:4188` (uma porta fixa, para que as duas execuções tenham a
mesma origem), audita o "antes" (fixture como está) e o "depois" (cópia temporária em que
`idioma/sem-lang.html` ganha `lang="pt-BR"`), depois roda `comparar` e gera o relatório. A pasta
de saída não pode existir. Os `findings.json` gerados contêm o parâmetro de query sintético da
URL inicial (ver [privacidade](#privacidade)); não os envie para fora da equipe.

## Ambiente

| Item                             | Valor                                                    |
| -------------------------------- | -------------------------------------------------------- |
| Ferramenta                       | validador-acessibilidade 0.1.0                           |
| Node / ICU / CLDR                | v22.24.0 / 78.3 / 48.0                                   |
| Navegador                        | Chromium 159.0.8154.6 (Playwright)                       |
| axe-core                         | 4.14.1                                                   |
| Tabela WCAG                      | recomendação de 12/12/2024                               |
| Esquema de comparação / política | 1.1.0 / 1.2.0 (redação e ambiente; registro da execução) |
| Viewports                        | celular 390×844 e desktop 1366×768                       |

## Execuções

Cinco URLs de `fixtures/site`, nas duas execuções (a inicial traz `?token=…&etapa=2#…`
sintéticos; o servidor ignora a query):

- `idioma/sem-lang.html` (com o parâmetro sintético), `idioma/lang-ingles.html`,
  `m1/imagens-sem-alt.html`, `prontidao/continua.html` e `nao-existe.html` (404, de propósito).

| Execução | Situação | Unidades planejadas | Executadas | Aprovadas | Reprovadas | Revisão | Não verificadas | Cobertura conclusiva |
| -------- | -------- | ------------------- | ---------- | --------- | ---------- | ------- | --------------- | -------------------- |
| Antes    | parcial  | 390                 | 312        | 61        | 7          | 72      | 118             | 61/97 (62,9%)        |
| Depois   | parcial  | 390                 | 312        | 66        | 4          | 72      | 116             | 62/97 (63,9%)        |

Esta tabela é da execução original do piloto (política 1.1.0). Após as correções da revisão, o piloto
foi refeito com a política 1.2.0: a comparação deu o mesmo resultado (7 itens, 2 resolvidos, 5 não
comparáveis, 0 novos, 0 persistentes), mas a reauditoria "antes" saiu com 60 aprovadas em vez de 61.
A diferença é uma única unidade, `keyboard-traversal` da página `sem-lang.html` (p1) no celular, que
excedeu o limite de 30 s e ficou não verificada. Não houve mudança na regra; é a mesma classe de
timeout de navegador que aparece na suíte completa deste ambiente.

A situação é "parcial" porque a página 404 (`nao-existe.html`) não tem conteúdo a verificar: as
78 unidades não executadas são todas dela. A página `prontidao/continua.html` foi executada, mas
o conteúdo se atualizava continuamente, e por isso não gera conclusão. A cobertura é a do próprio
denominador da execução e não se soma entre execuções.

## Transições: conferência manual contra as evidências

A comparação tem 7 itens: 2 transições confirmadas e 5 não comparáveis. Cada item foi conferido
contra as unidades correspondentes nos dois `findings.json`.

| Status         | Regra (versão)                    | Página             | Viewport | Antes                               | Depois                              | Motivo                       | Conferido        |
| -------------- | --------------------------------- | ------------------ | -------- | ----------------------------------- | ----------------------------------- | ---------------------------- | ---------------- |
| resolvido      | content-page-language (1.2.0)     | idioma/sem-lang    | desktop  | reprovado: `html` sem `lang`        | aprovado: `lang` pt-BR              | documentary-absence-proved   | sim              |
| resolvido      | content-page-language (1.2.0)     | idioma/sem-lang    | celular  | reprovado: `html` sem `lang`        | aprovado: `lang` pt-BR              | documentary-absence-proved   | sim              |
| não comparável | axe-wcag (1.0.0)                  | idioma/sem-lang    | desktop  | reprovado (1 regra axe)             | aprovado (0 regras)                 | method-without-absence-proof | sim (ver nota 1) |
| não comparável | axe-wcag (1.0.0)                  | m1/imagens-sem-alt | desktop  | reprovado (1 regra axe)             | reprovado (1 regra axe)             | element-identity-unproven    | sim (ver nota 2) |
| não comparável | axe-wcag (1.0.0)                  | m1/imagens-sem-alt | celular  | reprovado (1 regra axe)             | reprovado (1 regra axe)             | element-identity-unproven    | sim (ver nota 2) |
| não comparável | content-image-alternative (1.0.0) | m1/imagens-sem-alt | desktop  | reprovado: 1 imagem sem alternativa | reprovado: 1 imagem sem alternativa | element-identity-unproven    | sim (ver nota 2) |
| não comparável | content-image-alternative (1.0.0) | m1/imagens-sem-alt | celular  | reprovado: 1 imagem sem alternativa | reprovado: 1 imagem sem alternativa | element-identity-unproven    | sim (ver nota 2) |

Notas:

1. **axe-wcag em sem-lang.** A correção é real (o `lang` foi adicionado e a regra
   `content-page-language` confirma), mas o método axe não prova ausência de barreira de forma
   comparável. Por isso o item não vira "resolvido". A decisão está conforme a política.
2. **Falhas que continuam em imagens-sem-alt.** Ambas as execuções reprovam a mesma imagem,
   mas a identidade do elemento não é demonstrável para regras não documentais. O comparativo não
   declara essas falhas como "persistentes": aparecem como não comparáveis. **É uma limitação
   real**: o relatório não mostra que a barreira continua; só mostra que não pode afirmar o
   contrário. Registrado em [limitações](#limitacoes).

Lacunas registradas (sem transição): 49 unidades com método sem prova de ausência; 72 com página
que não carregou (o 404); 34 com conteúdo em atualização contínua (`prontidao/continua`); 44 com
resultado não verificado; 72 em revisão humana; 72 não executadas; 52 (depois) e 54 (antes) com
verificação parcial.

## Privacidade

Verificado nos artefatos gerados:

- `comparison.json`: **sem** o parâmetro `token` nem o fragmento; URLs de página redigidas
  (`http://127.0.0.1:4188/idioma/sem-lang.html`). Origem sem caminho.
- `relatorio/index.html` e `relatorio/comparison.json`: nenhuma ocorrência do valor sintético.
- Nenhum caminho do usuário, e-mail ou nome de usuário em `comparison.json`, `index.html`,
  `findings.json`, nem em arquivos CSS e JS do relatório. As capturas (PNG) não foram inspecionadas
  como texto.
- `findings.json` das duas execuções **contêm** o valor sintético (no `target.requestedUrls` e nas
  evidências). Isso é esperado: os artefatos de origem não são redigidos (ver o
  [guia de uso](guia-de-uso.md#relatório-comparativo-m103)). O piloto guarda essas cópias fora do
  repositório.
- Capturas: copiadas pelo relatório apenas quando um item as referencia; neste piloto nenhum item
  referencia captura (0 copiadas).

## Acessibilidade do relatório

Checado no próprio relatório gerado a partir da fixture (teste automatizado em
`apps/report/test/comparacao-acessibilidade.test.ts`) e no relatório do piloto:

- **axe-core 4.14.1**, tags WCAG 2.0/2.1/2.2 A e AA e boas práticas: **0 violações** no relatório
  do piloto (49 regras que passam) e no relatório da fixture de teste.
- **Controle negativo**: o mesmo axe, na página `idioma/sem-lang.html` sem `lang`, acusa
  `html-has-lang` (serious). O axe está ativo e não passa por vazio.
- **Estrutura para leitor de tela**: um único `h1`, títulos sem salto de nível, idioma `pt-BR`,
  tabela de itens com cabeçalhos `th scope="col"` e legenda.
- **Teclado**: os controles visíveis têm nome acessível (rótulos, incluindo caixas dentro de
  `label`); o primeiro Tab leva a um elemento focável.

Limites desta checagem: não há teste com leitor de tela real (NVDA, JAWS, VoiceOver); a
navegação por teclado é uma verificação mínima, sem percurso completo nem conferência visual do
indicador de foco.

## Limitações

<a id="limitacoes"></a>

- **Falha persistente de regra não documental não vira "persistente".** Só regras documentais
  (hoje, `content-page-language` 1.2.0) comprovam ausência ou presença repetida. Nas demais, a
  falha que continua aparece como não comparável (`element-identity-unproven`), não como
  persistente. Isso é conservador, mas esconde falhas que continuam.
- **Páginas distintas que só diferem na query não geram comparison.json compartilhável.** Por
  exemplo, `/lista?pagina=1` e `/lista?pagina=2`: depois da redação ficariam com a mesma URL. A
  CLI recusa com código 2 e não grava nada, em vez de publicar itens duplicados. Sites com paginação
  por parâmetro não conseguem gerar o comparativo nesta versão.
- **Segredo em segmento de caminho.** Um segmento com 20 ou mais caracteres, letras e dígitos e
  sem hífen é trocado por marcador. Desde a política 1.3.0, um segmento com hífen de mais de 20
  caracteres, com bloco de 8 ou mais dígitos e letras, sai como `redigido-segredo`. Segredo com hífen
  sem bloco numérico longo pode passar. Os `comparison.json` deste piloto foram gerados com a
  política 1.2.0, antes dessa mudança: gere-os de novo com a CLI para ter a 1.3.0.
- **Origem não redigida.** `findings.json`, capturas e a comparação interna mantêm as URLs
  completas. Só o `comparison.json` gravado pela CLI e a cópia do relatório são redigidos.
- **Sem leitor de tela real** e sem percurso completo de teclado (ver acima).
- **Fixture própria, não site real.** O piloto prova que o fluxo funciona de ponta a ponta e que
  as transições são as esperadas para essa fixture. Não mede acerto em sites reais.

## O que este piloto não prova

Não declara conformidade com a WCAG. A cobertura é a de unidades de verificação concluídas, não
uma nota de acessibilidade. As 72 unidades em revisão humana continuam pendentes de julgamento de
uma pessoa.
