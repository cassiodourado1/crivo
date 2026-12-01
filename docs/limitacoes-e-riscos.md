# Limitações, desvios de classificação e riscos (M0 a M7)

Este documento registra decisões dos marcos M0 a M7 que não são óbvias pelo código e os riscos
conhecidos. As seções 1 a 3 são do M0 e estão preservadas como registro histórico. Cada marco
tem sua seção (M1, M2, M3, confiabilidade, M4, M5, M6 e M7).

Para o estado atual e as pendências, use [estado.md](estado.md). Este documento não descreve o
estado atual do servidor público nem funcionalidades futuras.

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
   Limite restante: a página é nova, mas a rede do contexto é compartilhada; o cache,
   os cookies e o `localStorage` do contexto podem persistir entre regras da mesma
   unidade. No M1 há um teste em que uma regra estoura o tempo e tentaria escrever no
   `localStorage` depois: a escrita não acontece porque a página já foi fechada (bloco
   "isolamento após tempo esgotado"). Regras que alteram a página podem pedir contexto
   descartável próprio (`isolation: 'context'`).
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

## 4. M1 — entrega 1 (contrato 0.2.0, migração, axe-core, estado `loaded`)

Escopo desta entrega: contrato 0.2.0 do catálogo M1 v3, migração 0.1.0 → 0.2.0,
`axe-wcag` e `axe-best-practice` e a regra `content-page-language`, somente no estado
`loaded` e nas URLs informadas. Descoberta, estados `menu-open`/`modal-open` e as demais
regras aprovadas entram nas próximas entregas.

Decisões e limitações desta entrega:

1. **Uma execução do axe por unidade.** As 64 regras WCAG A/AA e as 27 de boa prática
   rodam numa só chamada, compartilhada pelas duas unidades (`memo`). A seleção é
   calculada do pacote instalado e um teste a compara com a lista do anexo
   (`catalogo-m1-axe-conjunto.md`): são idênticas.
2. **Nós guardados.** Até 25 nós por regra e unidade viram ocorrência e ficam em
   `subResults[].nodes`; os demais são contados em `nodesOmitted`. As contagens
   originais (`counts.violations/incomplete/passes`) são sempre completas.
3. **Agrupamento.** O seletor canônico do validador só é calculado para alvos simples
   do axe no documento principal; alvos em frame ou shadow root não são agrupados ("na
   dúvida, manter separados"). A tabela de causas equivalentes é explícita
   (`packages/core/src/engine/grouping.ts`): imagem sem nome (`image-alt`,
   `role-img-alt`, `input-image-alt`), link sem nome (`link-name`) e html sem `lang`
   (`html-has-lang`). Título ausente não é agrupado: o axe aponta o elemento `html` e a
   regra própria, `title`.
4. **Defeito encontrado e corrigido durante a validação:** uma regra do axe com nós em
   `violations` e em `incomplete` deixava a unidade como `complete`. Pela seção 3.4 do
   catálogo os inconclusivos não podem ser apagados; agora a unidade fica `partial`.
5. **Migração.** Só a regra `content-page-language` 1.x tem completude comprovável pelo
   contrato original; qualquer outra regra, critério removido (4.1.1) ou nível divergente
   da tabela bloqueia a conversão inteira, com relatório.
6. **Licença.** axe-core e @axe-core/playwright são MPL-2.0; obrigações em
   [licencas.md](licencas.md).

Constatações dos protótipos (para as próximas entregas, sem mudar o catálogo):

- **Árvore de acessibilidade:** imagens com `alt=""` não aparecem na árvore do Chromium;
  a detecção de decorativas precisa combinar o atributo do DOM com a ausência do nó.
  `role="presentation"` com `tabindex` é exposta como imagem.
- **Texto a 200%:** texto em `rem` dobra; texto em `px` e controles de formulário com a
  fonte padrão do navegador não escalam (escala 1,0×). A medida registra a escala obtida.
- **Mídia:** o Chromium do Playwright, sem flags, bloqueia autoplay com som sem gesto do
  usuário (o `<audio autoplay>` fica pausado); só mídia muda toca. Sem ajuste, a
  observação nunca vê áudio tocando sozinho. Proposta para a entrega de mídia: registrar
  a tentativa bloqueada como indício (`needs-review`), sem mudar a política do navegador.

## 5. M1 — entrega 2 (descoberta de páginas, estado `loaded`)

- `--paginas n` (1 a 8) com uma única URL inicial. Fontes: links de `nav`/`header` da
  home (lidos no navegador, viewport desktop) e sitemap (`robots.txt` → `Sitemap`, depois
  `/sitemap.xml`; até 5 arquivos, 5 MB cada, um nível de índice), por GET com o
  User-Agent identificável. Redirecionamento de sitemap para outra origem é recusado.
- Seleção: uma página por "modelo de URL" (primeiro segmento, profundidade e segmentos
  numéricos), menu antes do sitemap. É uma heurística: modelos de página diferentes com
  URLs parecidas podem ficar de fora, e o contrário também. As páginas omitidas são
  registradas com motivo (até 100; o restante é contado em `omittedTruncated`).
- Exclusões: outra origem, credenciais na URL, extensões não HTML, caminhos com palavras
  de login/cadastro/conta/carrinho/pagamento/admin e `Disallow` para `User-agent: *`. O
  grupo específico do nosso User-Agent no `robots.txt` não é interpretado.
- Se houver menos candidatos que o pedido, a execução registra a limitação; nenhuma
  página é inventada. Se a home não carregar, a fonte "menu" fica `failed` com o motivo.

## 6. M1 — entrega 3 (regras próprias, zoom, mídia e estados)

- **Regras próprias** no estado `loaded`: `content-page-title`, `content-link-accessible-name`
  e `content-image-alternative` (conclusivas); `content-link-purpose`,
  `content-heading-structure`, `content-landmarks`, `content-zoom`, `media-captions` e
  `media-autoplay-audio` (revisão humana: nunca `passed` nem `failed`); `content-new-window`
  (informativa). Nome e papel vêm da árvore de acessibilidade do Chromium (CDP), só do
  documento principal.
- **Estados interativos** (`menu-open`, `modal-open`): detecção só por semântica ARIA/HTML
  (sem classes ou marcas de plataforma), um clique em página descartável, navegações do
  quadro principal e janelas novas bloqueadas. Menus e diálogos sem esses atributos não são
  detectados (estado `not-detected`, não planejado). Só o axe roda nesses estados; as
  regras próprias ficam em `loaded`, então problemas dentro do menu ou do diálogo são
  vistos apenas pelo axe.
- **Zoom:** aproximação por `font-size` do `html` a 200% em contexto descartável. Texto em
  `px` e controles com a fonte padrão do navegador não escalam; nesses casos a unidade fica
  `partial` e a escala obtida é registrada.
- **Mídia:** o navegador de teste bloqueia autoplay com som; a tentativa bloqueada é
  registrada como indício (`media-autoplay-blocked`). Web Audio, iframes e som iniciado
  depois da janela de 5 s não são observados. A presença de áudio em vídeos não é determinada.
- **Imagens:** decorativas com `alt=""` saem da árvore de acessibilidade e são reconhecidas
  pelo atributo do DOM; SVG e canvas ficam com o axe.

## 7. Fechamento técnico do M1 (estados interativos)

### Implementado

1. **`form-empty-validated`.** Detectado no primeiro formulário visível com campos de dados
   sujeitos à validação nativa (botões não contam). A transição chama só
   `form.reportValidity()`; nunca `submit()`, `requestSubmit()` nem clique em envio. Se não
   houver campo inválido no estado carregado, ou se a página tentar navegar, as unidades
   ficam `not-verified` com motivo e o estado fica `not-reached`. Página sem formulário:
   `not-detected` (registrado, não planejado). O axe roda nesse estado.
2. **Contexto descartável por unidade interativa.** Cada unidade de `menu-open`,
   `modal-open` e `form-empty-validated` abre um contexto próprio, carrega a página, aplica a
   interação e descarta o contexto. `axe-wcag` e `axe-best-practice` formam uma única
   observação: compartilham contexto, página e a mesma execução do axe.
3. **Trava de navegação no contexto.** Antes da interação, o contexto aborta qualquer
   navegação de quadro principal em qualquer página, inclusive a primeira requisição de uma
   janela nova, e fecha as janelas abertas pela página (com `opener`). Requisições diferentes de GET/HEAD são abortadas em
   todo contexto.

### Testes (servidor fixture registra as requisições recebidas)

`packages/core/test/interaction.test.ts`:

- `localStorage` e cookie gravados pelo clique do menu não aparecem na unidade de
  `modal-open` seguinte nem em `loaded` (falha se o contexto for compartilhado: verificado
  por mutação).
- `fetch` POST e `sendBeacon` disparados pelo clique não chegam ao servidor (o GET de sinal
  do mesmo handler chega, provando que o handler rodou).
- Navegação disparada pelo clique não chega ao servidor; o estado vira `not-verified`.
- A requisição inicial de `window.open` não chega ao servidor (falha sem a correção abaixo:
  verificado por mutação).
- Gatilhos inseguros (link com `role="button"`, botão dentro de formulário sem
  `type="button"`, botão de envio, `input type="button"`) não são usados.
- Eventos `invalid` com POST, beacon, pop-up, navegação e handler de `submit`: nada disso
  chega ao servidor; nenhum envio do formulário.
- Formulário observável: `aria-invalid` e mensagem de erro visíveis para as regras.
- Formulário sem restrição violada: unidades `not-verified` com motivo.

### Falhas encontradas e corrigidas nesta etapa

- **Pop-up escapava do bloqueio.** Na primeira requisição de uma janela nova o quadro ainda
  não existe e `request.frame()` lança erro; o guarda tratava isso como "não é navegação" e
  deixava passar. Agora navegação sem quadro conhecido é tratada como de quadro principal.
- **Navegação bloqueada destruía o estado.** O Chromium troca a página por uma página de
  erro quando a navegação é abortada; a regra avaliaria essa página. Agora a tentativa é
  detectada e o estado vira `not-reached`/`not-verified`, sem avaliar a página de erro.

- **A trava fechava a página do axe.** O `@axe-core/playwright` abre uma página em branco no
  contexto (`context.newPage()`) para concluir a execução; a trava fechava toda página nova e
  o axe virava `not-verified` em todos os estados interativos. Agora só são fechadas janelas
  com `opener` (abertas pela página); a primeira requisição delas continua bloqueada pelo
  roteamento. Teste de regressão com o axe real em `packages/checks/test/axe.test.ts`
  (verificado por mutação).

### Limites restantes (não há segurança absoluta)

- Requisições **GET** disparadas pelo JavaScript da página continuam permitidas (o handler
  pode, por exemplo, chamar um endpoint que altere estado no servidor via GET).
- **WebSocket** não passa pelo roteamento de requisições usado aqui; mensagens enviadas por
  WebSocket durante a interação não são bloqueadas.
- Efeitos locais do JavaScript (DOM, armazenamento) acontecem dentro da unidade; o
  descarte do contexto só impede que cheguem às unidades seguintes.
- Sites cujo menu ou validação navegam ao interagir terão esses estados `not-verified`.
- A detecção de gatilhos depende de ARIA/HTML; menus, diálogos e formulários sem essa
  semântica não são detectados.

### Pendências do M1

- **Validação externa** nos sites públicos indicados e tabela de falsos positivos/suspeitas.
- **Aceite do supervisor.**
- `content-image-of-text`: adiada por decisão do catálogo v3 (sem método confiável sem OCR).

## M2 — entrega 3: adaptação visual e ponteiro

Versão integrada pelo PR #6 (commit `6072a06`, merge `3bedf72`), com a reclassificação
posterior de quatro regras para revisão humana (ver `planejamento/catalogo-m2.md`).

As dez regras completam o catálogo local de 36 checkIds. Todas executam em `loaded`.
Reflow, aproximação de redimensionamento e hover são planejados somente no desktop;
orientação somente no mobile. A restrição é aplicada no planejamento e na execução,
inclusive em falhas de navegador. Cada medição com condições especiais tem contexto
próprio e descreve viewport, DPR ou preferência efetivos nas evidências.

- **Reflow:** inspeção de fluxo vertical a 320×256; texto sem quebra que exige ambos
  os eixos pode reprovar. Tabelas/código, cortes, fluxo não horizontal e outras causas
  ficam em revisão. Não mede o caso de texto vertical a 256px de altura.
- **Espaçamento:** compara corte geométrico antes/depois dos quatro valores WCAG e
  verifica aplicação. Truncamento deliberado/transformação/controles e aplicação
  incompleta exigem revisão. Sobreposição arbitrária e alternativas de conteúdo não
  são demonstradas automaticamente.
- **Texto a 200%:** viewport 683×384 com DPR 2 é aproximação de layout; NÃO comprova
  zoom real nem ampliação de texto. Sempre revisão quando há texto.
- **Orientação (revisão humana desde a reclassificação):** compara main/body em 390×844
  e 844×390, com captura de cada orientação; não simula sensores nem demonstra
  essencialidade. Sempre `needs-review`; diferença de visibilidade ou transformação é indício.
- **Contraste não textual (revisão humana desde a reclassificação):** mede cores sólidas
  opacas em um modelo simples. Sempre `needs-review` quando há controles; limite abaixo de
  3:1, transparência, gradiente, sombra ou aparência ambígua são indícios; razão ≥ 3:1 no
  modelo simples não é aprovação.
- **Cores forçadas:** inventário visual para revisão, sem critério WCAG próprio.
- **Movimento reduzido:** inventário com reduce, sem disparar animações por interação;
  não conclui 2.3.3 e não entra na cobertura conclusiva.
- **Alvos (revisão humana desde a reclassificação):** mede tamanho e círculos de
  espaçamento. Sempre `needs-review` quando há alvos; alvos pequenos sem exceção candidata
  são indícios (essencialidade, área clicável e equivalência exigem julgamento). A medida
  de 44px é apenas descritiva.
- **Arraste:** usa atributos/cursor/papéis e listeners drag via CDP. Listeners genéricos
  de pointer/mouse não são usados porque também são instalados pela automação e não
  demonstram arraste. Nenhum candidato resulta em not-verified, não inaplicabilidade.
- **Hover/foco:** inspeciona até 20 relações aria-describedby/aria-controls; observa
  Escape, acesso por ponteiro e 1 segundo de permanência. Janela curta, outros meios
  de dispensa e candidatos não relacionados por ARIA impedem conclusão integral;
  observado é needs-review e ausência é not-verified, nunca aprovação por ausência.
  Classificada como revisão humana desde a reclassificação.
- **Capturas antes/depois:** reflow (referência no viewport da unidade, tirada depois da
  medição a 320×256, e a medição), espaçamento (sem e com a folha 1.4.12), orientação
  (retrato e paisagem) e cores forçadas (`none` e `active`). Captura do viewport, não da
  página inteira; sem pasta de saída (testes de biblioteca) não há imagem, só a descrição
  das condições. Cores forçadas alternadas por `emulateMedia` no mesmo documento: scripts
  que reagem à mudança de mídia podem alterar a imagem.

Limites: documento principal, no máximo 300 blocos/alvos, 100 controles e 20 gatilhos.
Amostras incompletas conhecidas são parciais; o método não cobre frames, shadow DOM
fechado, todos os padrões de tooltip nem toda funcionalidade. Capturas limitadas a
20 por unidade; dados do site permanecem texto não confiável. Estes limites não são
promessa de conformidade. Nenhuma auditoria externa nem funcionalidade M3 foi executada.

## M3: conteúdo dinâmico, informativas brasileiras e análise

Catálogo M3 v1 aprovado pelo supervisor (`docs/planejamento/catalogo-m3.md`).

**Classificação.**

- As quatro regras dinâmicas (`dynamic-status-messages`, `dynamic-moving-content`,
  `dynamic-time-limits` e `dynamic-color-only`) são de revisão humana. Nunca dão `passed` nem
  `failed` e ficam fora da cobertura conclusiva.
- Ausência de sinal resulta em `not-verified`, nunca em aprovação.
- `dynamic-time-limits` não reprova nem por `meta refresh`, por decisão do supervisor.

**Informativas.** `brasil-overlay-detection` e `brasil-libras-presence` registram só sinais
observados.

- Presença não comprova acessibilidade nem recurso funcional.
- Ausência não comprova falta do recurso.
- A lista de assinaturas (versão 1.0.0) não é exaustiva. Usa domínios de script de fornecedores
  conhecidos e, no VLibras, os elementos da marcação de integração (`[vw]`,
  `[vw-access-button]`, `[vw-plugin-wrapper]`).
- Vídeo com intérprete de Libras não é detectável.

**Interação.** A única interação do M3 é digitar "a" em até três campos de busca, sem Enter e
sem envio.

- Roda em contexto descartável, com navegação travada e métodos diferentes de GET/HEAD
  bloqueados. Eventos `submit` são cancelados.
- Se a digitação tenta enviar ou navegar, o efeito é bloqueado e a unidade fica `not-verified`,
  com o motivo registrado.
- Requisições GET de autocompletar continuam permitidas. JavaScript pode ter efeitos locais
  (ex.: `localStorage`), que morrem com o contexto.

**Janela temporal.** Movimento e contagem regressiva são observados numa janela de 6 s, com
leituras no início, no meio e no fim. A janela é compartilhada pelas duas regras na mesma
página × viewport.

- A janela começa quando a primeira dessas regras roda, não exatamente no `load`. O início real
  fica registrado na mensagem.
- Conteúdo que só começa depois da janela não é observado.
- Conteúdo cíclico com período que coincida com as leituras (3 s e 6 s) não é detectado.
- Movimento por canvas ou por `requestAnimationFrame` fora dos candidatos também não é detectado.
- As capturas de início e fim pertencem à unidade de `dynamic-moving-content`. Se
  `dynamic-time-limits` abrir a janela primeiro, não há capturas.

**Falsos positivos conhecidos.**

- Relógios, cronômetros e placares podem ser registrados como contagem regressiva.
- Animações pequenas podem ser indicadores de carregamento; há causa própria
  (`possible-loading-indicator`).
- Trechos coloridos podem ser só identidade visual (fixture `cor-ambiguo.html`).
- A lista de resultados atualizada pela busca não é, em si, mensagem de status.

**Custo.** As janelas de 6 s somam cerca de 6 s por página × viewport. Na fixture com 6
páginas, a CLI passou de cerca de 27 s para 100 s. Ainda não há paralelismo entre páginas.

**Agregação (análise 1.0.0).**

- O problema agregado usa regra, causa, seletor **e** o trecho de HTML da evidência.
- Elementos diferentes com o mesmo seletor em páginas distintas não são misturados.
- O mesmo componente com atributos diferentes entre páginas fica dividido em mais de um
  problema. É uma divisão conservadora, que preserva toda a trilha de origem.

**SPA e conteúdo ainda não carregado.** Registro histórico do M3: na época não havia
tratamento no motor. Tratado na etapa de confiabilidade pré-M4 com a política de prontidão
(seção seguinte), que reduz o risco mas não o elimina.

**Sem nota numérica.** A prioridade (alta, média ou baixa) é heurística documentada.

**NBR 17225.** Atualização posterior: o mapeamento foi feito a partir do texto oficial (Anexo C
da edição de lançamento). Ver `docs/mapeamento-nbr.md`.

## Etapa de confiabilidade pré-M4: prontidão de conteúdo

Detalhes, testes e resultados em `docs/confiabilidade-prontidao.md`.

**Contrato 0.4.0.** `sampledPages.loads[].readiness` registra cada sondagem:

- status;
- tempo;
- leituras;
- sinais;
- tamanho do texto;
- trecho do texto;
- captura, quando a página não fica pronta.

Arquivos 0.1.0, 0.2.0 e 0.3.0 migram com `readiness = null` e a limitação "Prontidão de conteúdo
não avaliada".

**Política 1.0.0.** Nenhum sinal isolado prova prontidão: `load`, `networkidle`, silêncio do DOM
ou espera fixa não bastam. A página é tratada como pronta quando três condições valem juntas:

- nenhum sinal de carregamento domina a página;
- há conteúdo;
- duas leituras com 500 ms de intervalo têm estrutura estável.

O prazo máximo padrão é de 10 s por carregamento.

- **Sinais de carregamento:**
  - `aria-busy`;
  - `progressbar`/`progress`;
  - texto curto de carregamento ("carregando", "aguarde", "preparando", "loading" etc.);
  - `main` vazio.

  Cada um só conta quando domina a página: proporção do texto, área do viewport ou landmark
  principal. Na regra de página mínima (até 80 caracteres), só o texto de carregamento conta.

- **`not-ready`:** todas as unidades da página × viewport ficam `not-verified`. O motivo diz que
  a tela de carregamento não foi avaliada como conteúdo, e a evidência traz sinais, trecho de
  texto e captura.
- **`continuous-updates`:** página sem sinal e com conteúdo que nunca estabiliza. A auditoria
  segue, a limitação fica registrada e as recargas não exigem estabilidade, para não esperar o
  prazo inteiro a cada grupo de regras.
- **Recargas** (uma por grupo de regras): a primeira leitura só é aceita sem segunda leitura
  quando a impressão digital é idêntica à do estado aceito na sondagem. A impressão digital é o
  hash do texto visível renderizado mais o hash do `innerHTML`.
  - Isso não prova prontidão; indica apenas que é o mesmo DOM já aceito pela política.
  - Contagens e tamanhos iguais não bastam. Há caso adversarial com teste
    (`prontidao/provisoria.html`), e o atalho antigo por contagem falhou nesse teste.
  - Qualquer diferença, inclusive por outro viewport ou condição de contexto, usa o caminho
    conservador.

**Limites (não existe detector universal de página pronta).**

- Conteúdo provisório sem nenhum sinal e estável por mais de 500 ms é aceito como pronto, também
  pelo caminho conservador. Exemplo: placeholder trocado aos 2,5 s (teste "limite conhecido",
  `prontidao/provisoria-tardia.html`).
- Tela só com logotipo e animação, sem texto de carregamento nem ARIA no contêiner, pode passar
  como pronta.
- Um `progressbar` pequeno e vazio, ao lado de outro conteúdo, não bloqueia a página.
- Uma página legitimamente vazia, ou com `main` vazio, é indistinguível de uma casca não
  renderizada e fica `not-verified`. Por isso a fixture `m2/visual/vazio.html` deixou de dar
  `not-applicable`.
  - Os casos `not-applicable` das regras visuais passaram para `m2/visual/sem-texto.html`, só
    com uma imagem.
  - `vazio.html` foi mantida, com teste de `not-verified`.
- Palavras de carregamento são genéricas (pt, en, es). Texto como "Aguarde novidades" numa página
  mínima pode marcar a página como não pronta.
- Mudanças após a prontidão (lazy-load por rolagem, conteúdo que só chega com interação) não são
  cobertas.

**Texto visualmente oculto (correção motivada pela validação externa).**

- O inventário visual compartilhado (reflow, espaçamento e outras medições de layout) passou a
  excluir texto só para leitor de tela, no elemento ou num ancestral, em três casos:
  - `clip: rect(...)` com área nula, apenas em elemento com `position` absoluta ou fixa (a
    propriedade não se aplica aos demais);
  - `clip-path: inset(...)` que recorta toda a altura ou toda a largura;
  - caixa de até 1×1 px com overflow oculto.
- Recortes parciais (ex.: `inset(50% 0 0 0)`) e `clip` sem efeito continuam medidos (fixtures
  `oculto-parcial.html` e `clip-estatico.html`, revisão do PR #9). O recorte total por
  `clip-path` não tem fixture própria: um elemento absoluto recortado ainda amplia a área rolável
  e, sem a caixa de 1×1 px, leva a revisão.
- O falso positivo confirmado do `layout-reflow` no joaodourado está corrigido. Overflow real de
  texto visível continua reprovando (fixture `m2/visual/oculto-ruim.html`).
- Técnicas de ocultação diferentes dessas (ex.: `left: -9999px`) não são reconhecidas.
- Tempo de navegação: o limite de 30 s continua insuficiente para o faifaculdade no Chromium
  (38 unidades `not-verified` na validação desta etapa). Não foi alterado.

## M4: relatório local

Ver `docs/entrega-m4.md`, seções 2, 4 e 6.

- **Relatório:** HTML estático sem JavaScript do framework, com CSP estrita e filtros por
  melhoria progressiva.
- **Dados:** os dados do site só aparecem como texto.
- **PDF:** marcado pelo Chromium, sem validação PDF/UA.
- **Textos genéricos:** "Quem é afetado" e "Correção sugerida" são textos por família ou
  critério.
- **Aprovação:** o relatório não aprova nada além do procedimento automatizado e não declara
  conformidade.

## M5: desempenho (módulo opcional)

Ver `docs/entrega-m5.md`, seção 4.

- **Separação:** módulo separado; não altera a avaliação de acessibilidade, e Core Web Vitals
  não são requisitos WCAG.
- **Laboratório local:** varia com o ambiente; INP não é medido.
- **PageSpeed Insights:** só com autorização explícita, porque envia as URLs ao Google; as cotas
  não foram conferidas.
- **Relação com acessibilidade:** só coocorrência por `id`, nunca causalidade presumida.

## M6: pacote educacional e eixo eMAG/LBI

Ver `docs/entrega-m6.md`, seções 2 e 4.

- **Status:** implementado com decisões provisórias e conservadoras, que aguardam o supervisor.
- **PDF:** inspeção só com autorização explícita, por leitura estrutural heurística e sem
  gravar texto do documento.
- **eMAG:** cobertura como painel derivado, sem nota nem conformidade.
- **LBI:** só como contexto legal, sem verificação de cumprimento.
- **Contrato:** continua 0.4.0 (D3 pendente).

## M7: publicação segura de relatórios

Ver `docs/entrega-m7.md`, seção 3, e `docs/operacao-m7.md`.

- **Banco:** `node:sqlite` é experimental.
- **Proxy de saída:** é a defesa da aplicação contra SSRF; o isolamento de rede da
  infraestrutura é obrigatório em produção e não foi testado neste ambiente.
- **HTTPS:** fica a cargo do proxy reverso.
- **Concorrência:** 1.
- **Senha:** sem recuperação.
