# Catálogo do M2 — versão 1 (proposta)

> **Status: proposta para aprovação, não aprovada. Nenhum código do M2 foi escrito.**
> Data: 17/11/2026. Base: seção M2 de `prompts-do-agente.md` (catálogo candidato, linhas M2) e
> AGENTS.md. Níveis WCAG conferidos na tabela gerada do texto oficial da WCAG 2.2
> (`packages/core/src/contracts/wcag22-table.ts`); sobreposições calculadas a partir das tags
> do axe-core 4.14.1 instalado.
> O M1 está sem aceite e com validação externa incompleta (`estado-final-m1.md`).

## 1. O que é reaproveitado do M1 (sem nova decisão)

Contrato `findings.json` 0.2.0 (dois eixos, `subResults`, `ruleRef`, `cause`, níveis por
critério, cobertura por unidades únicas e painéis separados); estados `loaded`, `menu-open`,
`modal-open`, `form-empty-validated` e sua detecção; contexto descartável com trava de
navegação, bloqueio de mutações e de janelas novas; árvore de acessibilidade do Chromium
(CDP); agrupamento só com equivalência demonstrada em fixture; regra "nunca submeter"
(decisão 5 do catálogo M1 v3). Regras `human-review-required` nunca produzem `passed` nem
`failed`; `passed` aprova só o procedimento descrito.

## 2. Decisões novas que precisam de aprovação

| # | Tema | Proposta |
|---|---|---|
| D1 | Interação no estado `loaded` | Regras que pressionam teclas, passam o ponteiro ou disparam eventos (teclado, foco, hover, colar) declaram `interaction: true` na definição da regra (não muda o contrato). O motor dá a cada unidade um contexto descartável e arma a mesma trava do M1 logo após o carregamento. |
| D2 | Emulação por regra | Regras podem pedir opções próprias de contexto: viewport (reflow 320×256; texto a 200%; orientação), `forcedColors: 'active'`, `reducedMotion: 'reduce'`. Regras podem restringir os viewports em que são planejadas (ex.: reflow só no desktop). Não muda o contrato. |
| D3 | Capturas de tela | O contrato já prevê `evidence.screenshot`. Proposta: gravar capturas recortadas em `<saida>/capturas/` (caminho relativo no JSON), **só** para ocorrências `failed`/`needs-review` de regras visuais (foco visível, foco encoberto, contraste não textual), no máximo 20 por unidade. |
| D4 | `layout-text-resize` × `content-zoom` (M1) | `content-zoom` já simula fonte a 200% por `font-size`. Proposta: `layout-text-resize` mede o **zoom do navegador** a 200%, emulado como viewport desktop pela metade com `deviceScaleFactor` 2 (1366×768 → 683×384 CSS px), e procura texto cortado, sobreposto ou controles ocultos. São métodos complementares; não reabre o M1. |
| D5 | `form-errors` sem envio | Mantida a decisão aprovada de nunca submeter, **também na fixture** (o prompt do M2 sugeria envio na fixture). Consequência: só a validação nativa (`form-empty-validated`) é observável; validação feita por JavaScript no envio fica `not-verified` com motivo. |
| D6 | Classificação de casos especiais | `layout-reduced-motion`: assertion, `normative: wcag`, 2.3.3 (AAA), `human-review-required` (fora da cobertura; nunca falha AA). `layout-forced-colors`: assertion, `normative: best-practice`, `human-review-required`. |
| D7 | Orçamentos | Tab: até 150 passos e Shift+Tab até 150 por unidade; foco visível e encoberto: as primeiras 40 paradas de foco; hover: até 20 gatilhos; alvos de toque: todos os alvos expostos. Orçamento esgotado não prova conformidade (`needs-review` com o motivo). |
| D8 | Ouvintes de eventos | Candidatos de 2.1.1 (clicável sem foco) e 2.5.7 (arrastar) usam `DOMDebugger.getEventListeners` (CDP), sem classes ou marcas de plataforma. |
| D9 | Novos agrupamentos | Só após demonstração em fixture: `label`/`aria-input-field-name`/`select-name`/`aria-toggle-field-name` (axe) ↔ campo sem nome; `target-size` (axe) ↔ alvo pequeno; `skip-link` (axe, boa prática) ↔ link de salto quebrado. |
| D10 | `not-applicable` sem sinal | Em `form-captcha` e `pointer-drag-alternative`, ausência de sinal detectado → `not-applicable` **com a limitação explícita** de que o método não observa conteúdo que surge após envio ou interação. Alternativa: `needs-review` em toda página (gera volume sem informação). |

## 3. Resumo das regras (23)

Legenda: **Conclusiva** = `conclusive-capable`; **Revisão** = `human-review-required`.

| ID | Título | Tipo | Automação | WCAG 2.2 (nível) | Entrega | Sobreposição axe 4.14.1 |
|---|---|---|---|---|---|---|
| `keyboard-traversal` | Navegação por Tab e armadilhas | assertion | Conclusiva | 2.1.1 (A), 2.1.2 (A) | 1 | `scrollable-region-focusable`, `frame-focusable-content` (2.1.1) |
| `keyboard-focus-visible` | Indicador de foco visível | assertion | Conclusiva | 2.4.7 (AA) | 1 | — |
| `keyboard-focus-not-obscured` | Foco não encoberto | assertion | Conclusiva | 2.4.11 (AA) | 1 | — |
| `keyboard-skip-link` | Link para pular blocos | assertion | Conclusiva | 2.4.1 (A) | 1 | `bypass` (2.4.1); `skip-link` (bp) |
| `keyboard-focus-order` | Ordem de foco | assertion | Revisão | 2.4.3 (A) | 1 | `tabindex` (bp) |
| `keyboard-menu` | Menu operável por teclado | assertion | Conclusiva | 2.1.1 (A) | 1 | — |
| `keyboard-modal` | Diálogo operável por teclado | assertion | Conclusiva | 2.1.2 (A), 2.4.3 (A), 4.1.2 (A) | 1 | `aria-dialog-name` (bp) |
| `form-accessible-name` | Campo com nome acessível | assertion | Conclusiva | 3.3.2 (A), 4.1.2 (A) | 2 | `label`, `aria-input-field-name`, `select-name`, `aria-toggle-field-name`, `form-field-multiple-labels` (3.3.2); `label-title-only` (bp) |
| `form-autocomplete` | Finalidade de dados pessoais | assertion | Revisão | 1.3.5 (AA) | 2 | `autocomplete-valid` (1.3.5) |
| `form-errors` | Identificação e anúncio de erros | assertion | Revisão | 3.3.1 (A), 3.3.3 (AA), 4.1.3 (AA) | 2 | — |
| `form-required` | Obrigatoriedade só visual | assertion | Revisão | 3.3.2 (A), 1.4.1 (A) | 2 | `link-in-text-block` (1.4.1, não relacionado) |
| `form-paste-password` | Colar em campo de senha | assertion | Revisão | 3.3.8 (AA) | 2 | — |
| `form-captcha` | Desafios e CAPTCHA | assertion | Revisão | 3.3.8 (AA) | 2 | — |
| `layout-reflow` | Reflow a 320 CSS px | assertion | Conclusiva | 1.4.10 (AA) | 3 | — |
| `layout-text-resize` | Zoom do navegador a 200% | assertion | Revisão | 1.4.4 (AA) | 3 | `meta-viewport` (1.4.4) |
| `layout-text-spacing` | Espaçamento de texto | assertion | Conclusiva | 1.4.12 (AA) | 3 | `avoid-inline-spacing` (1.4.12) |
| `layout-orientation` | Restrição de orientação | assertion | Conclusiva | 1.3.4 (AA) | 3 | `css-orientation-lock` (excluída no M1: experimental) |
| `layout-nontext-contrast` | Contraste de controles | assertion | Conclusiva | 1.4.11 (AA) | 3 | — |
| `layout-forced-colors` | Visibilidade em cores forçadas | assertion | Revisão | — (boa prática) | 3 | — |
| `layout-reduced-motion` | Movimento com redução solicitada | assertion | Revisão | 2.3.3 (AAA) | 3 | — |
| `pointer-target-size` | Tamanho de alvo | assertion | Conclusiva | 2.5.8 (AA) | 3 | `target-size` (2.5.8) |
| `pointer-drag-alternative` | Alternativa a arrastar | assertion | Revisão | 2.5.7 (AA) | 3 | — |
| `pointer-hover-focus` | Conteúdo em hover ou foco | assertion | Conclusiva | 1.4.13 (AA) | 3 | — |

Com o M1, o catálogo de produção passaria de 13 para 36 checkIds. Nenhuma regra é desligada
no axe; sobreposição é tratada só por agrupamento (D9).

## 4. Detalhamento

Em todas: `not-verified` com motivo quando a execução falhar ou o estado não for alcançado.
"Paradas de foco" = elementos que recebem foco ao pressionar Tab a partir do início do
documento. Evidência sempre inclui URL, viewport, estado, seletor, HTML truncado e passos de
reprodução (padrão do M1).

### Entrega 1 — Teclado, foco, menus e modais

**`keyboard-traversal`** — 2.1.1 (A), 2.1.2 (A). Interação (D1).
- Método: a partir do início do documento, Tab até 150 vezes registrando a sequência; depois
  Shift+Tab. Candidatos 2.1.1: elementos com ouvinte de clique (D8) ou papel interativo, sem
  foco possível nem descendente focável.
- `failed`: armadilha demonstrada — a sequência entra num ciclo que não inclui o início nem o
  fim do documento, não sai com Tab, Shift+Tab nem Escape.
- `needs-review`: orçamento esgotado sem completar o ciclo; candidatos 2.1.1 encontrados.
- `passed`: a sequência volta ao início dentro do orçamento, sem armadilha nem candidatos.
  Não prova que todo conteúdo é operável por teclado.
- `not-applicable`: nenhum elemento focável.
- Exceções: contenção de foco em diálogo modal com saída por teclado não é armadilha.
- Evidência: sequência de seletores (truncada), contêiner do ciclo, número de passos, teclas.

**`keyboard-focus-visible`** — 2.4.7 (AA). Interação (D1), capturas (D3).
- Método: para as primeiras 40 paradas de foco, captura a área do elemento com margem de 8 px
  sem foco e com foco; antes, duas capturas sem foco para verificar estabilidade (animação).
- `failed`: área estável e nenhuma diferença de pixel entre sem foco e com foco.
- `needs-review`: área instável (animação, carrossel) ou indicador fora da área medida.
- `passed`: todas as paradas medidas têm diferença visível. Não avalia contraste do indicador
  (2.4.13, AAA).
- `not-applicable`: nenhuma parada de foco.
- Evidência: capturas sem foco e com foco, pixels diferentes, limiar (> 0).

**`keyboard-focus-not-obscured`** — 2.4.11 (AA). Interação (D1).
- Método: em cada parada (até 40), após o foco, testa 5 pontos internos do elemento com
  `elementsFromPoint`.
- `failed`: em todos os pontos o elemento do topo é conteúdo do autor com `position: fixed`
  ou `sticky` que não contém o elemento focado (encoberto por inteiro).
- `passed`: nenhuma parada totalmente encoberta (encobrimento parcial é registrado como
  medida; 2.4.12, AAA, não é avaliado).
- `needs-review`: encobrimento por elemento não fixo (pode ser transitório).
- Exceção: conteúdo aberto pelo usuário que ele pode fechar sem mover o foco.
- Evidência: seletores do focado e do que encobre, retângulos, captura (D3).

**`keyboard-skip-link`** — 2.4.1 (A). Interação (D1).
- Método: entre as 3 primeiras paradas de foco, procura link `href="#…"` para elemento
  existente; ativa com Enter e verifica se o foco ou a rolagem foram para o alvo.
- `failed`: link de salto encontrado com alvo inexistente ou ativação sem efeito.
- `passed`: link de salto leva ao alvo.
- `needs-review`: nenhum link de salto (2.4.1 pode ser atendido por cabeçalhos ou landmarks).
- Evidência: link, alvo, foco/rolagem antes e depois.

**`keyboard-focus-order`** — 2.4.3 (A). Revisão. Interação (D1).
- Método: sequência de foco comparada à posição visual.
- `needs-review`: sempre que houver paradas de foco, com indícios — `tabindex` positivo;
  parada seguinte acima da anterior e à esquerda dela (salto visual para trás); foco que vai
  para elemento oculto ou fora da tela.
- `not-applicable`: nenhuma parada de foco. Nunca `passed`/`failed`.
- Evidência: pares de paradas com retângulos e motivo.

**`keyboard-menu`** — 2.1.1 (A). Interação (D1). Reaproveita o gatilho de `menu-open` (M1).
- Método: Tab até o gatilho (dentro do orçamento), Enter e, se preciso, Espaço; confirma o
  estado (mesmo critério do M1) e Tab até um link da região controlada.
- `failed`: gatilho fora da sequência de Tab; ou abre por clique (M1) mas não por Enter nem
  Espaço; ou, aberto, nenhum item recebe foco por Tab.
- `passed`: abre por teclado e o primeiro item recebe foco.
- `needs-review`: comportamento ambíguo (abre e fecha, foco vai para fora).
- `not-applicable`: nenhum gatilho de menu detectado.
- Evidência: gatilho, teclas, `aria-expanded` antes/depois, sequência de foco.

**`keyboard-modal`** — 2.1.2 (A), 2.4.3 (A), 4.1.2 (A). Interação (D1). Reaproveita o
gatilho de `modal-open`.
- Método: Tab até o gatilho, Enter; verifica nome do diálogo, foco dentro do diálogo, Tab
  repetido (contenção, se modal), Escape ou controle de fechar por teclado, retorno do foco.
- `failed`: diálogo sem nome acessível (4.1.2); nenhuma saída por teclado (Escape ou controle
  focável que feche) — 2.1.2.
- `needs-review`: foco não entra no diálogo; foco escapa de diálogo modal; foco não volta ao
  gatilho (2.4.3).
- `passed`: nome presente, foco entra, saída por teclado e retorno do foco.
- `not-applicable`: nenhum gatilho de diálogo detectado.
- Exceção: diálogo não modal não precisa conter o foco.
- Evidência: diálogo, nome, sequência de foco, teclas, foco final.

### Entrega 2 — Formulários e validação segura

**`form-accessible-name`** — 3.3.2 (A), 4.1.2 (A).
- Método: campos expostos na árvore de acessibilidade (textbox, searchbox, combobox, listbox,
  checkbox, radio, spinbutton, slider, switch).
- `failed`: nome calculado vazio (4.1.2).
- `needs-review`: nome vindo só de `placeholder` ou `title` (3.3.2: rótulo pode sumir ou não
  ser instrução suficiente).
- `passed`: todos com nome de rótulo, `aria-label` ou `aria-labelledby`; adequação do texto
  é revisão manual.
- `not-applicable`: nenhum campo exposto.
- Evidência: campo, nome calculado, origem do nome.

**`form-autocomplete`** — 1.3.5 (AA). Revisão.
- Método: campos cujo nome, id, rótulo ou tipo indicam dado pessoal da lista do critério
  (nome, e-mail, telefone, endereço, CEP, data de nascimento…; lista documentada em pt-BR e
  en) e o valor de `autocomplete`.
- `needs-review`: candidato sem `autocomplete` ou com `off`. Token inválido fica com o axe
  (`autocomplete-valid`).
- `not-applicable`: nenhum campo. Exceção: campos que não pedem dado do próprio usuário.
- Evidência: campo, finalidade inferida e por quê, valor de `autocomplete`.

**`form-errors`** — 3.3.1 (A), 3.3.3 (AA), 4.1.3 (AA). Revisão. Estado
`form-empty-validated` (D5).
- Método: após `reportValidity()`, inventaria campos inválidos: `aria-invalid`, texto de erro
  associado (`aria-describedby`/`aria-errormessage`), texto visível próximo, regiões vivas
  (`role="alert"`/`status`, `aria-live`) com conteúdo e a mensagem nativa.
- `needs-review`: sempre que o estado for alcançado; indício destacado quando o erro só
  aparece no balão nativo ou não há região viva.
- Estado não alcançado → `not-verified` (motivo do M1). Validação no envio não é observada.
- Evidência: campos inválidos, mensagens, associações e regiões vivas.

**`form-required`** — 3.3.2 (A), 1.4.1 (A). Revisão.
- Método: compara indicadores visuais de obrigatoriedade (asterisco ou "obrigatório" no rótulo
  ou em `::before`/`::after`) com `required`/`aria-required` e com o nome acessível.
- `needs-review`: indicador só em pseudo-elemento ou só visual, sem atributo; atributo sem
  indicação visível.
- `not-applicable`: nenhum campo. Indicação apenas por cor não é detectada (limitação).
- Evidência: campo, rótulo visível, conteúdo do pseudo-elemento, atributos.

**`form-paste-password`** — 3.3.8 (AA). Revisão. Interação (D1).
- Método: em cada `input type="password"`, dispara um evento `paste` cancelável com o texto
  fixo `teste-colar` e verifica se foi cancelado ou se o valor não mudou. Nunca digita
  credenciais nem envia.
- `needs-review`: campo de senha presente; destaca colar bloqueado.
- `not-applicable`: nenhum campo de senha.
- Exceções do critério: alternativa sem teste cognitivo, mecanismo de ajuda, reconhecimento de
  objetos ou conteúdo pessoal.
- Evidência: campo, resultado do colar, `autocomplete`.

**`form-captcha`** — 3.3.8 (AA). Revisão.
- Método: sinais genéricos de desafio — "captcha" em `title`, `name`, `id`, classe, `src`,
  `aria-label` ou `alt` de iframes, imagens e contêineres; textos como "não sou um robô".
  Não tenta resolver.
- `needs-review`: sinal detectado (alternativas exigem julgamento).
- `not-applicable`: nenhum sinal (D10), com a limitação de que desafios que surgem após envio
  não são observados.
- Evidência: elemento e sinal encontrado.

### Entrega 3 — Adaptação visual, reflow e toque

**`layout-reflow`** — 1.4.10 (AA). Emulação (D2): viewport 320×256, só na unidade desktop.
- Método: rolagem horizontal do documento e elementos que ultrapassam 320 px; texto cortado
  por `overflow: hidden`.
- `failed`: rolagem horizontal causada por contêiner de texto (parágrafo, lista, título,
  bloco com texto) fora das exceções.
- `needs-review`: causa entre as candidatas a exceção (tabela, `pre`/código, imagem, mapa,
  vídeo, `canvas`, `svg`, `role="grid"`/`toolbar`) ou texto cortado.
- `passed`: sem rolagem horizontal e sem texto cortado detectado.
- Exceção: conteúdo que exige layout bidimensional.
- Evidência: largura do documento, elementos causadores com retângulo, captura (D3).

**`layout-text-resize`** — 1.4.4 (AA). Revisão. Emulação (D2, D4): 683×384 CSS px com
`deviceScaleFactor` 2, só desktop.
- `needs-review`: sempre que houver texto, com medidas de texto cortado, texto sobreposto,
  controles ocultos e rolagem horizontal (esta, isolada, não é falha de 1.4.4).
- `not-applicable`: sem texto visível.
- Exceções: legendas e imagens de texto.

**`layout-text-spacing`** — 1.4.12 (AA).
- Método: aplica a folha de usuário do critério (`line-height` 1,5; parágrafos 2em;
  `letter-spacing` 0,12em; `word-spacing` 0,16em, com `!important`) e compara com o estado
  original.
- `failed`: texto que passa a ser cortado (`overflow: hidden/clip`) só após o espaçamento.
- `needs-review`: sobreposição de texto nova (heurística geométrica); estilos inline com
  `!important` que impedem a aplicação (o axe cobre com `avoid-inline-spacing`).
- `passed`: nenhum corte novo nem sobreposição nova detectados.
- Exceção: idiomas/escritas que não usam essas propriedades.

**`layout-orientation`** — 1.3.4 (AA). Emulação (D2): celular em retrato 390×844 e
paisagem 844×390.
- `needs-review`: bloqueio detectado — raiz girada 90° só numa orientação, ou conteúdo
  principal oculto numa orientação e visível na outra (a exceção "essencial" exige
  julgamento).
- `passed`: conteúdo visível e sem rotação forçada nas duas orientações.
- Evidência: transformações e visibilidade nas duas orientações, capturas.

**`layout-nontext-contrast`** — 1.4.11 (AA). Capturas (D3).
- Método: campos de texto, `select`, `textarea`, botões e `[role=button]` visíveis; contraste
  da borda e do fundo do controle contra o fundo adjacente.
- `failed`: campo de entrada (texto, `select`, `textarea`) habilitado em que nem a borda nem o
  fundo atingem 3:1 contra o fundo adjacente, sem sublinhado ou sombra alternativos.
- `needs-review`: botões (o texto pode bastar), ícones, fundos com gradiente ou imagem,
  aparência possivelmente padrão do navegador.
- `passed`: todos os campos medidos com algum limite ≥ 3:1.
- Exceções: componentes inativos; aparência determinada pelo navegador sem alteração do autor.
- Evidência: cores medidas, razão de contraste, limiar 3:1, captura.

**`layout-forced-colors`** — boa prática. Revisão. Emulação (D2): `forcedColors: 'active'`.
- `needs-review`: controles cujo único limite é fundo ou sombra (removidos no modo); ícones
  SVG com cor fixa em vez de `currentColor`.
- `not-applicable`: sem controles nem ícones. Nunca reprova pelo modo em si.

**`layout-reduced-motion`** — 2.3.3 (AAA). Revisão. Emulação (D2): `reducedMotion: 'reduce'`.
- `needs-review`: animações em execução após 3 s (`document.getAnimations()`), infinitas ou
  com mais de 5 s, e vídeos em reprodução, apesar da preferência. Animações disparadas por
  interação (foco do critério) não são observadas — limitação.
- Fora da cobertura; não é falha AA.

**`pointer-target-size`** — 2.5.8 (AA). Ambos os viewports.
- Método: alvos expostos (links, botões, controles) com retângulo; menor que 24×24 CSS px.
- Exceções aplicadas antes de reprovar: espaçamento (círculo de 24 px centrado no alvo não
  cruza outro alvo nem o círculo de outro alvo pequeno); em linha (dentro de frase ou bloco de
  texto); controle do navegador sem estilo do autor; equivalente (outro alvo ≥ 24 px com o
  mesmo nome e destino).
- `failed`: alvo pequeno sem nenhuma exceção aplicável.
- `needs-review`: dúvida de exceção (essencial, aparência padrão).
- `passed`: nenhum alvo pequeno sem exceção.
- Evidência: tamanho, espaçamento medido, limiar 24 px e a exceção aplicada. A contagem de
  alvos abaixo de 44 px entra como medida informativa, sem status.

**`pointer-drag-alternative`** — 2.5.7 (AA). Revisão.
- Método: candidatos — `draggable="true"`, `role="slider"`/`scrollbar`, cursor `grab`/`move`
  e ouvintes de arrastar (D8).
- `needs-review`: candidato detectado (a alternativa de ponteiro único exige reprodução e
  julgamento).
- `not-applicable`: nenhum candidato (D10).

**`pointer-hover-focus`** — 1.4.13 (AA). Interação (D1), só desktop.
- Método: até 20 gatilhos (focáveis e elementos com `aria-describedby` para conteúdo oculto);
  passa o ponteiro e foca, registra conteúdo que aparece; então Escape com o ponteiro parado,
  move o ponteiro para o conteúdo e espera 1 s.
- `failed`: conteúdo não some com Escape quando encobre outro conteúdo (dispensável); ou some
  ao mover o ponteiro para ele (alcançável).
- `needs-review`: comportamento ambíguo ou conteúdo que some sozinho (persistente).
- `passed`: conteúdos encontrados atendem as três condições.
- `not-applicable`: nenhum conteúdo surgido por hover ou foco.
- Exceção: tooltip do navegador (`title`); conteúdo que não encobre nada (dispensável).

## 5. Impedimentos concretos

1. **Orçamento de 2 minutos da fixture.** O aceite do M2 pede a fixture em até 2 min "quando
   viável". O motor do M1 recarrega a página por regra e por unidade interativa (pendência 2
   do M1), e o M2 acrescenta 23 regras, várias interativas. Sem otimizar o motor, o orçamento
   provavelmente não será atingido. Decisão pedida: medir e reportar o tempo sem otimizar
   agora, ou tratar o desempenho antes da entrega 1.
2. **Precondição do prompt.** A seção M2 assume M0/M1 aprovados; o M1 está sem aceite e com
   validação externa incompleta. O início do M2 foi autorizado; fica registrado.

## 6. Entregas

1. **Teclado, foco, menus e modais:** as 7 regras `keyboard-*`; infraestrutura D1, D3 e D7.
2. **Formulários e validação segura:** as 6 regras `form-*`; D5 e D10.
3. **Adaptação visual, reflow e toque:** as 7 regras `layout-*` e as 3 `pointer-*`; D2.

Cada entrega: fixtures com casos aprovados, reprovados e ambíguos por regra, testes
relevantes, CLI contra a fixture e o tempo medido de execução (com hardware e ambiente).
