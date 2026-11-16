# Catálogo do M1 — versão 3 (ajustes finais de especificação)

> **Aprovado para implementação local** pelo supervisor em 16/11/2026, com as condições registradas na entrega do M1 (validação dos métodos em fixtures; auditoria externa e aceite só após a indicação dos sites). Texto original do status: **proposta para aprovação, não aprovada**. Nenhum código do M1 foi escrito e nenhum site foi auditado.
> Data: 16/11/2026. Contrato proposto: **schemaVersion 0.2.0** (seção 2).
> Verificado nesta versão: conjunto do axe-core 4.14.1 (pacote publicado no npm, licença MPL-2.0) e níveis dos 86 critérios do WCAG 2.2 (texto oficial em https://www.w3.org/TR/WCAG22/). Detalhes na seção 4 e no anexo `catalogo-m1-axe-conjunto.md`.

## 1. Decisões incorporadas

| # | Tema | Decisão |
|---|---|---|
| 1 | `axe-best-practice` | Aprovado como conjunto separado. Fora da cobertura WCAG e de qualquer nota. Não vira informativa automaticamente. |
| 2 | Deduplicação | Nenhuma regra do axe é desligada no M1. Resultados originais são preservados. A deduplicação é só de apresentação (mesma causa, mesmo elemento, mesma página, estado e viewport; checkId pode diferir). Desativação futura só com equivalência demonstrada por fixtures. |
| 3 | `content-image-of-text` | Fora do M1, sem método confiável (exige OCR). Registrado como adiado. |
| 4 | Nível por critério | Adotado, com migração na seção 6. |
| 5 | `form-validation` | Só inspeção e validação nativa sem submissão. Nunca `submit()`, `requestSubmit()` ou clique em envio. Sem execução segura, `not-verified`. |
| 6 | axe-core (MPL-2.0) | Aceito como dependência de produção, com preservação da licença e avisos, registro das obrigações de distribuição e versão fixa 4.14.1. A licença MIT do projeto não substitui a das dependências. |
| 7 | Sites públicos | **Pendente.** Nenhum site escolhido nem auditado por iniciativa própria. |

## 2. Contrato 0.2.0

Mudanças incompatíveis. Exigem migração declarada (seção 6) e testes.

1. **Critério com nível próprio.** `wcag: [{ criterion: "1.1.1", level: "A" }]`. Níveis aceitos: `A`, `AA`, `AAA`. `level` único da regra sai do contrato.
2. **Separação normativa.** `normative: "wcag" | "best-practice"`. Regra `best-practice` não tem critério WCAG e fica fora da cobertura.
3. **Dois eixos por unidade avaliativa (`kind: assertion`).** Os nomes internos são `status` e `completeness`; resultado e completude são seus rótulos em português. Cada unidade avaliativa tem:
   - `resultado`: `failed`, `passed`, `needs-review`, `not-applicable`, `not-verified`;
   - `completude`: `complete`, `partial` ou `not-executed`, que mede se todas as verificações previstas para a unidade foram concluídas.
   Não há mais um único status que esconda o outro (seção 3).
   Unidades `informational` preservam exclusivamente `observed`, `not-observed` e `not-verified`, sem `automationLevel` e sem entrar na cobertura. Não recebem os status avaliativos; `completeness` é exclusivo de assertion nesta versão.
4. **Regra de automationLevel no contrato.**
   - `conclusive-capable`: aceita `passed`, `failed`, `needs-review`, `not-applicable`, `not-verified`.
   - `human-review-required`: aceita somente `needs-review`, `not-applicable` e `not-verified`. **Nunca `passed` nem `failed`.** A validação cruza o `automationLevel` da regra com o resultado no nível do arquivo.
5. **`subResults`** em unidades agregadoras (`axe-wcag`, `axe-best-practice`): lista com `ruleId`, `impact`, `tags`, critério(s), status e nós. Preserva o resultado original de cada regra do axe.
6. **`ruleRef`** opcional na evidência: `{ engine, ruleId, version }`, para reprodução e deduplicação.
7. **Estados.** `executionPlan.states` aceita `loaded`, `menu-open`, `modal-open` e `form-empty-validated`, cada um com descrição e critério de segurança.
8. **Campos de cobertura.** `coverage` ganha `partialUnits` e `failedInPartialUnits` (seção 3).

## 3. Cobertura e completude

**Regra geral: a unidade é o peso (1 por unidade), nunca por regra ou ocorrência.** Uma unidade `axe-wcag` com 60 regras conta como uma unidade.

### 3.1 Como a unidade é classificada

Para unidades agregadoras (axe), a completude é calculada sobre as regras previstas:

- `complete`: todas as regras foram executadas e nenhuma ficou `incomplete` nem com erro.
- `partial`: alguma regra ficou `incomplete` (o axe não conseguiu determinar) ou não executou por erro/timeout. As regras concluídas continuam válidas e listadas.
- `not-executed`: a unidade não rodou (estado não permitido, página não carregada, orçamento esgotado, navegador indisponível).

O **resultado** da unidade:

- `failed` se houver ao menos uma violação confirmada, **independentemente da completude**. Violação encontrada não é apagada por inconclusivos.
- `needs-review` se não houver violação e houver `incomplete`.
- `not-verified` se a unidade não concluiu e não há violação.
- `passed` somente se a completude for `complete` e todas as regras aplicáveis tiverem passado.
- `not-applicable` somente se todas as regras forem não aplicáveis.

### 3.2 Fórmula de cobertura (cabeçalho)

- **Numerador:** unidades de regras `assertion`, `normative: wcag`, `conclusive-capable`, com `resultado` `passed` ou `failed` **e** `completude: complete`.
- **Denominador:** número de unidades elegíveis únicas, identificadas por unitId, exceto as comprovadamente `not-applicable`. Cada unidade entra uma única vez, mesmo quando possui mais de uma condição de incompletude. Aplicabilidade desconhecida por falha ou bloqueio não permite exclusão.
- `not-applicable` fica fora dos dois.
- Unidade com violação e completude parcial **não entra no numerador**. Ela entra no denominador e é contada em `failedInPartialUnits`. A violação aparece nas reprovações, sem ser apagada.

### 3.3 Painéis separados (nunca somados à cobertura)

- Revisão humana: unidades `needs-review` de regras `human-review-required`.
- Boa prática: resultados de `axe-best-practice`.
- Informativas: `observed`, `not-observed`, `not-verified`.

### 3.4 Invariantes e deduplicação

- `passed` exige `complete`; `not-applicable` exige inaplicabilidade demonstrada e `complete`. Unidade não executada exige `not-verified` e motivo. `failed` pode ser `complete` ou `partial`.
- Para regras próprias conclusivas, `needs-review` implica `partial`; falha técnica após início implica `partial`. Para regras humanas, `complete` significa coleta automática prevista concluída, nunca julgamento humano concluído; seu status continua `needs-review`.
- A completude do axe considera todos os nós e categorias originais: uma mesma regra com nós em violations e incomplete conserva ambos. Não reduzir cada ruleId a um status que apague inconclusivos. Regra prevista ausente da resposta não é automaticamente inapplicable.
- Deduplicação de apresentação usa página + estado + viewport + identidade do elemento (incluindo frame/shadow root) + causa demonstrada. Não exige checkId igual: axe e regra própria são unidades distintas. Na dúvida, manter achados separados. Preservar IDs, evidências e proveniência de ambos; nunca recalcular cobertura a partir dos grupos.

### 3.5 Publicação obrigatória

Ao publicar qualquer percentual: numerador, denominador, total do catálogo, unidades não verificadas, unidades parciais, reprovações em unidades parciais e pendências humanas. Sem percentual de conformidade.

## 4. Conjunto axe-core 4.14.1 (fechado)

### 4.1 Verificação

- O pacote 4.14.1 tem **105 regras**: 70 com tags WCAG A/AA, 30 com `best-practice` e 5 fora dos dois grupos (3 AAA-only e 2 obsoletas de duplicidade de ID).
- Os níveis A/AA usam as tags `wcag2a`, `wcag21a`, `wcag2aa`, `wcag21aa`, `wcag22aa`. Não existe tag `wcag22a` na versão.
- Critério a partir da tag: `wcagNNN` → `N.N.N`. Ex.: `wcag244` → 2.4.4; `wcag1411` → 1.4.11. Todas as tags de critério existem na tabela do WCAG 2.2, exceto `wcag411` (obsoleto).

### 4.2 Seleção no M1

| Grupo | Regras | Critério |
|---|---|---|
| WCAG A/AA executadas | **64** | 70, menos 2 `deprecated` (`aria-roledescription`, `audio-caption`) e 4 `experimental` (`css-orientation-lock`, `p-as-heading`, `table-fake-caption`, `td-has-header`) |
| Boa prática | **27** | 30, menos 3 `deprecated`/`experimental` (`focus-order-semantics`, `hidden-content`, `landmark-complementary-is-top-level`) |
| Excluídas | 14 | 3 AAA-only (`color-contrast-enhanced`, `identical-links-same-purpose`, `meta-refresh-no-exceptions`); 2 obsoletas (`duplicate-id`, `duplicate-id-active`); 6 `deprecated`/`experimental` acima; e 3 de boa prática (acima) |

**Execução:** uma chamada `axe.run` por unidade, com `runOnly` `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa, best-practice` e as regras excluídas desabilitadas. Os resultados são separados por tag em `axe-wcag` e `axe-best-practice`. Assim, o axe roda uma vez por unidade, sem multiplicação.

**Critério AAA numa regra A/AA:** `scrollable-region-focusable` tem 2.1.1 (A) e 2.1.3 (AAA). No M1 ela é reportada somente como 2.1.1. O 2.1.3 fica fora da cobertura e registrado como limitação.

### 4.3 Anexo

Lista completa das 64 regras com critérios e das 27 de boa prática: `docs/planejamento/catalogo-m1-axe-conjunto.md`.

## 5. Catálogo de regras

Regra geral de status: toda regra admite `not-verified` com motivo quando não puder ser executada. Nas regras `human-review-required`, uma unidade aplicável permanece `needs-review` mesmo sem indícios automáticos, com inventário e a mensagem de que a adequação depende de julgamento humano. Ausência de indícios não é aprovação. `not-applicable` exige justificativa de inaplicabilidade; uma página só com mídia não basta para excluir cabeçalhos ou estrutura. Não confundir ausência de conteúdo no DOM com ausência de conteúdo relevante.

`passed` aprova somente o procedimento automatizado descrito. Os critérios WCAG são referências normativas, não declarações de atendimento integral. A cobertura mede unidades de verificação, não critérios inteiros.

Legenda: **Conclusiva** = `conclusive-capable`; **Revisão** = `human-review-required`. Critérios WCAG com nível conforme a tabela do WCAG 2.2 (seção 4.1).

### 5.1 Axe

**`axe-wcag`** — assertion, conclusive-capable, normative `wcag`, critérios das regras selecionadas (seção 4.2).
- Método: `@axe-core/playwright`, uma execução por unidade (página × estado × viewport), tags da seção 4.2.
- Status por regra: `violations` → `failed`; `incomplete` → `needs-review` (completude parcial); erro → `not-verified`; `passes` → `passed`; sem nós aplicáveis → `not-applicable`.
- Exceções: não cobre toda a WCAG; não substitui revisão humana; regras `incomplete` não são prova de conformidade.
- Evidência mínima por ocorrência: regra, impacto, tags, critério, seletor, HTML truncado a 300 caracteres, nome acessível quando relevante, `ruleRef` com versão 4.14.1.

**`axe-best-practice`** — assertion, conclusive-capable, normative `best-practice`, `wcag: []`.
- Mesmo método, somente tag `best-practice` (27 regras).
- Fora da cobertura WCAG e de qualquer nota. Pode apontar problema, sem virar regra informativa.
- Mesma evidência mínima.

### 5.2 Regras próprias

**`content-page-title`** — assertion, conclusive-capable, 2.4.2 (A).
- Método: lê `document.title` após o load.
- `failed`: ausente ou só espaços. `passed`: não vazio e não repetido. `needs-review`: igual ao título de outra página da mesma execução (checado na agregação).
- Exceção: título repetido pode ser intencional.
- Evidência: valor lido (truncado a 120 caracteres), seletor `title`, HTML truncado.
- Sobreposição: `document-title` do axe. Ambos mantidos; a apresentação agrupa.

**`content-page-language`** — assertion, conclusive-capable, 3.1.1 (A). Regra do M0 (versão 1.1.0).
- `passed`: etiqueta BCP 47 válida e reconhecida. `failed`: ausente, vazia, espaços, sintaxe inválida, repetição proibida, `und`. `needs-review`: validade não determinável ou valores especiais.
- Limite declarado: não verifica correspondência com o idioma do conteúdo; o `passed` aprova só a verificação automatizada, não o critério inteiro (seção 7, pendência 4).
- Sobreposição: `html-has-lang` e `html-lang-valid`: possível agrupamento apenas quando coincidem elemento e causa. `valid-lang` avalia idioma das partes (3.1.2), permanece separado de `content-page-language` (3.1.1).

**`content-link-accessible-name`** — assertion, conclusive-capable, 2.4.4 (A) e 4.1.2 (A). **Separada** da avaliação de propósito.
- Método: para cada link visível e exposto ao acessibilidade (não `aria-hidden`), lê o nome calculado pelo Chromium (CDP `Accessibility`).
- `failed`: nome calculado vazio. `passed`: nome não vazio. `not-applicable`: sem links visíveis. `not-verified`: falha de leitura.
- Exceção: links com `aria-hidden` ou fora da árvore de acessibilidade ficam `not-applicable`, com motivo.
- Sobreposição: `link-name` do axe.

**`content-link-purpose`** — **Revisão**, 2.4.4 (A), 4.1.2 (A) como referência.
- Método: nome acessível não vazio mas genérico (lista configurável, com início em "clique aqui", "saiba mais", "leia mais", "aqui", "mais", "detalhes") → `needs-review`.
- Nunca `passed`: o propósito depende do contexto.
- `not-applicable`: sem links. `not-verified`: falha de leitura.
- Evidência: nome calculado, seletor, HTML truncado, contexto textual vizinho truncado.

**`content-heading-structure`** — **Revisão**, 1.3.1 (A), 2.4.6 (AA).
- Método: sequência de `h1`–`h6` em árvore de acessibilidade (heading level via CDP).
- `needs-review`: ausência de `h1`, mais de um `h1`, saltos de nível. Nenhuma contagem vira reprovação.
- Não inferir `not-applicable` apenas por ausência de texto; retornar `needs-review` com o esboço e os limites da coleta.
- `not-verified`: falha de leitura. Nunca `passed`.
- Sobreposição: `page-has-heading-one`, `heading-order`, `empty-heading`. Mantidos; agrupados.

**`content-landmarks`** — **Revisão**, 1.3.1 (A), 2.4.1 (A).
- Método: landmarks na árvore de acessibilidade. `needs-review`: ausência de `main`; `nav` sem nome em grupo com mais de uma navegação; regiões duplicadas.
- Nunca `passed`. Não inferir inaplicabilidade por página somente com mídia; manter `needs-review` com o mapa de regiões. `not-verified`: falha.
- Sobreposição: `landmark-*`, `region`. Mantidos; agrupados.

**`content-image-alternative`** — assertion, conclusive-capable para ausência, 1.1.1 (A).

Método, a partir da árvore de acessibilidade do Chromium (papel efetivo e nome calculado), não de atributos isolados:
1. Imagem não renderizada ou `aria-hidden` no caminho → `not-applicable` (não é exposta ao AT).
2. Papel efetivo `img` com nome calculado **vazio**, sem `alt`, `aria-label` ou `aria-labelledby` e não decorativa → **`failed`**.
3. Nome calculado não vazio e não genérico, e não nome de arquivo → `passed`.
4. Nome genérico ("imagem", "foto", "banner", "logo" isolado), nome de arquivo ou nome muito longo (>125 caracteres) → `needs-review`.
5. Imagem decorativa: `alt=""` ou papel `none`/`presentation` na árvore **e** não focável **e** sem nome → `passed`. Papel `presentation` declarado sem essa verificação **não** basta para presumir exclusão correta.
6. Decorativa com foco, dentro de link ou com nome → `needs-review`.
7. Falha de leitura → `not-verified`.

Exceções: SVG e `canvas` ficam fora do M1 (regras `svg-img-alt`, `object-alt` do axe). Imagem de texto não é avaliada aqui (adiada).
Sobreposição: `image-alt`, `input-image-alt`, `role-img-alt`, `aria-*-name`. Mantidos; agrupados.

**`content-zoom`** — **Revisão**, 1.4.4 (AA). Mudança em relação à v1: deixa de ser conclusiva.

Medições e limites (aproximação, não equivale ao zoom do navegador):
- Medida A (restrição da meta viewport): `user-scalable=no` ou `maximum-scale` < 2. Indício de barreira; não prova falha de 1.4.4.
- Medida B (redimensionamento de texto simulado): define o tamanho base do `html` para 200% do valor calculado, em viewport 390×844 e 1366×768, e mede:
  - texto cortado: elemento de texto visível com `scrollHeight` ou `scrollWidth` maior que a área em contêiner com `overflow: hidden`;
  - rolagem horizontal da página acima da largura do viewport;
  - controles ocultos ou inacessíveis após a escala.
  Após a medida, restaura o estilo original.

Status:
- `needs-review`: medida A positiva, ou medida B com texto cortado ou rolagem horizontal, com evidência do seletor e da medida.
- `not-applicable`: página sem texto visível.
- `not-verified`: não foi possível aplicar a escala (erro de script, página bloqueada).
- Nunca `passed` nem `failed` nesta versão, porque a aproximação não prova ausência de perda de conteúdo.

A simulação do tamanho base não equivale ao zoom do navegador e pode não ampliar textos definidos em px. Registrar a escala efetivamente obtida em amostras de texto; se não atingir 200%, registrar a limitação. Zoom do navegador pode ser mecanismo válido de redimensionamento, mas não é validado por este método. Rolagem horizontal isolada não prova falha de 1.4.4. Executar a simulação em contexto descartável, sem confiar apenas na restauração de estilos.
Sobreposição: `meta-viewport`, `meta-viewport-large`, `avoid-inline-spacing`. Mantidos; agrupados.

**`media-captions`** — **Revisão**, 1.2.2 (A).
- `needs-review`: `video` com áudio e sem `track` de legenda (`kind="captions"` ou `subtitles`), ou com legenda que não pôde ser lida.
- `not-applicable`: sem `video` ou `audio` na unidade.
- `not-verified`: falha de leitura.
- Nunca `passed`: legenda embutida no vídeo não é detectável pelo DOM.
- Sobreposição: `video-caption`, `audio-caption` (deprecated, fora do M1). Mantido `video-caption`; agrupado.

**`media-autoplay-audio`** — assertion, human-review-required, 1.4.2 (A).

Condições (todas exigidas para reprovação):
- áudio que toca sozinho, sem interação, por mais de 3 segundos;
- ausência de mecanismo de pausa, parada ou controle de volume independente do sistema.

Método: janela de 5 segundos após o load, sem interação. Registra amostras temporais de `paused`, `currentTime`, `muted`, `volume` e `autoplay`, além da política de autoplay do navegador. Esses dados são indícios de reprodução potencialmente audível: não comprovam trilha sonora, som efetivo nem ausência de silêncio. Web Audio, frames não inspecionados e reprodução após a janela permanecem limitações explícitas.

Status:
- `needs-review`: há mídia ou sinais de geração de áudio no escopo, mesmo sem reprodução observada. Registrar a janela e os indícios; ausência de observação não vira `passed`.
- Destacar em `needs-review` o indício de reprodução por mais de 3 segundos e os controles encontrados, sem afirmar audibilidade ou ausência de mecanismo apenas pelos atributos.
- `not-applicable`: ausência comprovada dos elementos de mídia contemplados pelo método; declarar que isso não avalia Web Audio nem frames fora do escopo.
- `not-verified`: falha de leitura.
- **`passed` e `failed` não são usados no M1.** A observação proposta não conclui o critério; a regra fica fora da cobertura conclusiva.

Sobreposição: `no-autoplay-audio` do axe. Mantido; agrupado.

### 5.3 Informativa

**`content-new-window`** — informational, normative `best-practice`, `wcag: []`.
- Método: inspeciona `a[target="_blank"]`, sem clicar. Procura aviso no nome ou descrição acessível, incluindo ícones nomeados. Não executa nem interpreta `window.open`. Outros targets e aberturas por script ficam fora deste método.
- `observed`: existe link `target="_blank"` sem aviso reconhecido no nome/descrição acessível. `not-observed`: não há candidatos ou todos os candidatos inspecionados possuem aviso reconhecido. `not-verified`: coleta incompleta que impede a conclusão. A detecção textual é limitada aos padrões e idiomas documentados; aviso não reconhecido exige interpretação humana, não constitui violação.
- `observed` não é aprovação nem violação.
- Limitação: `window.open` disparado por script não é detectado.
- Evidência: seletor, `href` truncado (valor do site, tratado como texto), nome acessível, `target`.

### 5.4 Fora do M1

- `content-image-of-text`: adiado (sem método confiável sem OCR).
- `form-validation` (estado): só inspeção e validação nativa sem submissão. Sem execução segura, `not-verified` com motivo. Antes de implementar, precisa de contexto descartável com bloqueio de mutações testado e com a limitação de que `checkValidity`/`reportValidity` podem disparar código do site.

## 6. Migração 0.1.0 → 0.2.0

Princípio: **nenhuma informação é inventada.** A migração preserva o tipo, usa mapeamento verificado e sinaliza o que não converte.

1. **`normative`.** Para informational, preservar `kind` e os três status, sem inventar critério ou automationLevel; usar `best-practice` como classificação não normativa do novo contrato. Para assertion, vem dos campos existentes: `level: "best-practice"` → `best-practice`; `wcag` não vazio → `wcag`. Nenhuma inferência. Regra sem um dos dois casos é erro de migração.
2. **Nível por critério.** Vem da tabela do WCAG 2.2, não do `level` antigo. A tabela tem **86 critérios: 31 A, 24 AA e 31 AAA**, extraída do texto oficial em 16/11/2026 e registrada com o hash do arquivo de origem.
3. **Conferência.** Se o `level` antigo divergir da tabela, a migração registra a divergência e não escolhe um lado.
4. **Critério não encontrado** (ex.: `4.1.1`, removido no 2.2): a migração falha para esse item e lista no relatório. Nada é convertido em silêncio.
5. **Relatório de migração** lista, para cada arquivo: itens convertidos, divergências, itens não convertidos e a versão da tabela usada.
6. **Completude legada:** em assertion 0.1.0, unidade não executada vira `not-executed`; `needs-review` e falha técnica após início viram `partial`. `passed`, `failed` ou `not-applicable` só recebem `complete` quando o método/versionamento de origem permite comprovar a conclusão. Para a regra única do M0, documentar esse mapeamento pelo contrato original. Para agregadores ou métodos desconhecidos, bloquear a conversão do item quando faltar evidência, sem apagar falhas nem inventar completude. Recalcular os indicadores somente após conversão válida e preservar o arquivo original. Informational não recebe completude.
7. **Testes:** o `findings-fixture.json` atual (0.1.0) é migrado e comparado com o resultado esperado; um critério inexistente e um nível divergente são casos de teste.

## 7. Pendências do M0

Atualizado com o commit `067c25c` (`fix(m0): corrige validação de idioma e documenta escopo e riscos`).

**Fechadas**
- Espaços nas extremidades de `lang` → `failed` (era `needs-review`).
- Entradas longas: testes de 12 mil a 100 mil caracteres, em menos de 1 ms na máquina de desenvolvimento.
- Política de rede documentada (`README.md` e `docs/limitacoes-e-riscos.md`, seção 2).
- Desvios de classificação documentados (`docs/limitacoes-e-riscos.md`, seção 1).
- Pasta de saída reutilizada: risco documentado (seção 3, item 4).

**Abertas**
1. **Região `UK` aprovada.** O CLDR reconhece `UK`, mas o registro IANA não registra `UK` (é `GB`). Hoje `pt-UK` passa, um falso negativo conhecido. Proposta: validar a região contra o registro IANA fixado, e não só contra o CLDR. Afeta vereditos; resolver antes do M1.
2. **Isolamento entre regras.** Timeout não cancela a regra, e as regras de uma unidade compartilham a mesma `Page`. **Precisa estar resolvido antes das interações do M1** (menu, modal, validação), não só antes do M2. Opções: página ou contexto por regra, sinal de cancelamento, ou descarte do contexto após timeout.
3. **Escopo do `passed` do 3.1.1 — definido nesta revisão.** Manter conclusive-capable para a verificação do idioma declarado. `passed` aprova apenas o método descrito, não a correspondência com o conteúdo nem o critério inteiro. Não adicionar criterionCoverage apenas para esta regra. A correção do uso de CLDR permanece pendente no item 1.
4. **Relatório de entrega e licenças.** Pendência do AGENTS. A licença do axe-core (MPL-2.0) foi verificada no pacote; falta registrar as obrigações de distribuição e a verificação das demais dependências.

## 8. Próximos passos

1. Aprovar ou ajustar esta versão, em especial: o contrato 0.2.0 (seção 2), os dois eixos (seção 3), a seleção do axe (seção 4) e as regras revisadas (`content-link-purpose`, `content-zoom`, `media-autoplay-audio`, `content-image-alternative`).
2. Decidir as pendências abertas da seção 7.
3. Iniciar por protótipos em fixtures locais para validar leitura/mapeamento da árvore de acessibilidade, escala efetiva de texto e observação de mídia, após aprovação do catálogo e fechamento dos bloqueios técnicos. Protótipo não equivale a regra aprovada: se o método não se comprovar, manter not-verified ou propor revisão do catálogo, sem inventar fallback conclusivo.
4. Indicar dois sites públicos autorizados antes da validação externa. A ausência dos sites bloqueia o aceite externo do M1, não o desenvolvimento local já aprovado.
5. Manter o gate de aprovação explícita do catálogo. Esta edição documental não é autorização para iniciar código ou auditar sites.
