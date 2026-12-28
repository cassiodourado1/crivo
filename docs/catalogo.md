# Catálogo de regras

<!-- Arquivo gerado por `pnpm docs:gerar`. Não editar manualmente. -->

Contrato do findings.json: versão `0.4.0` (esquema em [findings.schema.json](findings.schema.json)).

Total de regras no catálogo de produção: **42**.

Resultados de regras informativas são descritivos: `observed` não é aprovação e
`not-observed` não é violação. Eles não entram em cobertura nem em nota.
Nenhum resultado automático equivale a declarar conformidade com a WCAG.
Em regras avaliativas, `passed` significa que a verificação automatizada descrita
no método foi aprovada; não significa atendimento integral do critério WCAG citado.

| ID | Título | Tipo | Automação | Normativa | WCAG (nível) | Versão |
|---|---|---|---|---|---|---|
| `axe-best-practice` | Regras axe-core de boa prática | assertion | conclusive-capable | best-practice | — | 1.0.0 |
| `axe-wcag` | Regras axe-core WCAG A/AA | assertion | conclusive-capable | wcag | 21 critérios (ver seção) | 1.0.0 |
| `brasil-libras-presence` | Recurso de Libras | informational | — | best-practice | — | 1.0.0 |
| `brasil-overlay-detection` | Overlay de acessibilidade | informational | — | best-practice | — | 1.0.0 |
| `content-heading-structure` | Cabeçalhos e hierarquia (revisão) | assertion | human-review-required | wcag | 1.3.1 (A), 2.4.6 (AA) | 1.1.0 |
| `content-image-alternative` | Alternativa textual de imagens | assertion | conclusive-capable | wcag | 1.1.1 (A) | 1.1.0 |
| `content-landmarks` | Regiões (landmarks) e seus nomes (revisão) | assertion | human-review-required | wcag | 1.3.1 (A), 2.4.1 (A) | 1.1.0 |
| `content-link-accessible-name` | Links com nome acessível | assertion | conclusive-capable | wcag | 2.4.4 (A), 4.1.2 (A) | 1.1.0 |
| `content-link-purpose` | Propósito de links (revisão) | assertion | human-review-required | wcag | 2.4.4 (A), 4.1.2 (A) | 1.1.0 |
| `content-new-window` | Links que abrem nova janela sem aviso | informational | — | best-practice | — | 1.1.0 |
| `content-page-language` | Idioma primário da página declarado | assertion | conclusive-capable | wcag | 3.1.1 (A) | 1.2.0 |
| `content-page-title` | Título da página presente | assertion | conclusive-capable | wcag | 2.4.2 (A) | 1.1.0 |
| `content-zoom` | Ampliação e redimensionamento de texto (revisão) | assertion | human-review-required | wcag | 1.4.4 (AA) | 1.0.0 |
| `dynamic-color-only` | Informação transmitida só por cor (revisão) | assertion | human-review-required | wcag | 1.4.1 (A) | 1.1.0 |
| `dynamic-moving-content` | Movimento automático sem pausa (revisão) | assertion | human-review-required | wcag | 2.2.2 (A) | 1.1.0 |
| `dynamic-status-messages` | Mensagens de status após digitação (revisão) | assertion | human-review-required | wcag | 4.1.3 (AA) | 1.0.0 |
| `dynamic-time-limits` | Limite de tempo sem controle (revisão) | assertion | human-review-required | wcag | 2.2.1 (A) | 1.0.0 |
| `form-accessible-name` | Campo de formulário com nome acessível | assertion | conclusive-capable | wcag | 3.3.2 (A), 4.1.2 (A) | 1.1.0 |
| `form-autocomplete` | Finalidade de campos de dados pessoais (revisão) | assertion | human-review-required | wcag | 1.3.5 (AA) | 1.0.0 |
| `form-captcha` | Desafios e CAPTCHA (revisão) | assertion | human-review-required | wcag | 3.3.8 (AA) | 1.1.0 |
| `form-errors` | Identificação e anúncio de erros de formulário (revisão) | assertion | human-review-required | wcag | 3.3.1 (A), 3.3.3 (AA), 4.1.3 (AA) | 1.0.0 |
| `form-paste-password` | Autenticação e campos de senha (revisão) | assertion | human-review-required | wcag | 3.3.8 (AA) | 1.0.0 |
| `form-required` | Obrigatoriedade de campos (revisão) | assertion | human-review-required | wcag | 3.3.2 (A), 1.4.1 (A) | 1.1.0 |
| `keyboard-focus-not-obscured` | Foco não encoberto por conteúdo fixo | assertion | conclusive-capable | wcag | 2.4.11 (AA) | 1.0.1 |
| `keyboard-focus-order` | Ordem de foco (revisão) | assertion | human-review-required | wcag | 2.4.3 (A) | 1.0.1 |
| `keyboard-focus-visible` | Indicador de foco visível | assertion | conclusive-capable | wcag | 2.4.7 (AA) | 1.1.0 |
| `keyboard-menu` | Menu operável por teclado | assertion | conclusive-capable | wcag | 2.1.1 (A) | 1.0.1 |
| `keyboard-modal` | Diálogo operável por teclado | assertion | conclusive-capable | wcag | 2.1.2 (A), 2.4.3 (A), 4.1.2 (A) | 1.1.0 |
| `keyboard-skip-link` | Link para pular blocos funciona por teclado | assertion | conclusive-capable | wcag | 2.4.1 (A) | 1.0.1 |
| `keyboard-traversal` | Navegação por Tab e indícios de armadilha | assertion | conclusive-capable | wcag | 2.1.1 (A), 2.1.2 (A) | 1.0.1 |
| `layout-forced-colors` | Cores forçadas (revisão) | assertion | human-review-required | best-practice | — | 1.0.0 |
| `layout-nontext-contrast` | Contraste dos limites de campos | assertion | human-review-required | wcag | 1.4.11 (AA) | 1.0.0 |
| `layout-orientation` | Apresentação em retrato e paisagem | assertion | human-review-required | wcag | 1.3.4 (AA) | 1.0.0 |
| `layout-reduced-motion` | Redução de movimento (revisão) | assertion | human-review-required | wcag | 2.3.3 (AAA) | 1.0.0 |
| `layout-reflow` | Reflow a 320 CSS px | assertion | conclusive-capable | wcag | 1.4.10 (AA) | 1.1.0 |
| `layout-text-resize` | Redimensionamento: aproximação de layout (revisão) | assertion | human-review-required | wcag | 1.4.4 (AA) | 1.1.0 |
| `layout-text-spacing` | Espaçamento de texto | assertion | conclusive-capable | wcag | 1.4.12 (AA) | 1.1.1 |
| `media-autoplay-audio` | Áudio que inicia automaticamente (revisão) | assertion | human-review-required | wcag | 1.4.2 (A) | 1.0.0 |
| `media-captions` | Legendas em mídia pré-gravada (revisão) | assertion | human-review-required | wcag | 1.2.2 (A) | 1.0.0 |
| `pointer-drag-alternative` | Alternativas ao arrastar (revisão) | assertion | human-review-required | wcag | 2.5.7 (AA) | 1.1.0 |
| `pointer-hover-focus` | Conteúdo adicional em hover ou foco | assertion | human-review-required | wcag | 1.4.13 (AA) | 1.0.0 |
| `pointer-target-size` | Tamanho e espaçamento de alvos | assertion | human-review-required | wcag | 2.5.8 (AA) | 1.0.0 |

## `axe-best-practice` — Regras axe-core de boa prática

Executa as 27 regras de boa prática do axe-core 4.14.1 (sem deprecated/experimental). Fora da cobertura WCAG e de qualquer nota.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Moderada
- **Classificação normativa:** Boa prática (sem critério WCAG; fora da cobertura WCAG)
- **Critérios WCAG 2.2 (nível oficial):** —
- **Família:** axe
- **Confiança:** Alta
- **ABNT NBR 17225 (itens relacionados):** nenhum item (ver docs/mapeamento-nbr.md)
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Mesma execução do axe-core usada por axe-wcag (uma por unidade), filtrada para as regras com tag best-practice. Mapeamento de status por regra e por unidade igual ao de axe-wcag.

### Aplicabilidade

Toda página HTML carregada, em todos os estados alcançados e viewports.

### Exceções consideradas

- Boa prática não é critério WCAG: uma falha aqui não é violação normativa.

### Exige revisão manual

- Itens incomplete do axe exigem verificação humana.

### Referências

- [axe-core 4.14.1 — regras](https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md)

## `axe-wcag` — Regras axe-core WCAG A/AA

Executa as 64 regras do axe-core 4.14.1 com tags WCAG A/AA (sem deprecated/experimental) e preserva o resultado original de cada regra.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.1.1 (A), 1.2.2 (A), 1.3.1 (A), 1.3.5 (AA), 1.4.1 (A), 1.4.2 (A), 1.4.3 (AA), 1.4.4 (AA), 1.4.12 (AA), 2.1.1 (A), 2.2.1 (A), 2.2.2 (A), 2.4.1 (A), 2.4.2 (A), 2.4.4 (A), 2.5.3 (A), 2.5.8 (AA), 3.1.1 (A), 3.1.2 (AA), 3.3.2 (A), 4.1.2 (A)
- **Família:** axe
- **Confiança:** Alta
- **ABNT NBR 17225 (itens relacionados):** nenhum item (ver docs/mapeamento-nbr.md)
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

@axe-core/playwright com axe-core 4.14.1: uma execução por unidade (página × estado × viewport), com as regras WCAG A/AA e de boa prática numa única chamada; os resultados são separados em axe-wcag e axe-best-practice. A unidade pesa 1 na cobertura, qualquer que seja o número de regras.

- Por regra: violations → failed; incomplete → needs-review; erro ou regra prevista ausente da resposta → not-verified; passes → passed; sem nós aplicáveis → not-applicable. Nós de violations e de incomplete da mesma regra são mantidos.
- Unidade: failed se houver ao menos uma violação (completude partial se houver inconclusivos ou erros); needs-review se não houver violação e houver incomplete; not-verified se alguma regra não concluiu; passed só com completude complete; not-applicable se todas forem inaplicáveis.
- Excluídas: aria-roledescription, audio-caption, color-contrast-enhanced, css-orientation-lock, duplicate-id, duplicate-id-active, focus-order-semantics, hidden-content, identical-links-same-purpose, landmark-complementary-is-top-level, meta-refresh-no-exceptions, p-as-heading, table-fake-caption, td-has-header (AAA-only, obsoletas, deprecated e experimental).
- Critérios AAA de uma regra A/AA (2.1.3 em scrollable-region-focusable) ficam só nas tags originais.

### Aplicabilidade

Toda página HTML carregada, em todos os estados alcançados e viewports.

### Exceções consideradas

- Não cobre toda a WCAG e não substitui revisão humana.
- Resultados incomplete não são prova de conformidade nem de falha.
- Até 25 nós por regra e unidade são guardados como ocorrência; os demais são contados em subResults[].nodesOmitted.

### Exige revisão manual

- Itens incomplete do axe exigem verificação humana.
- Critérios sem regra automatizada no axe (ex.: qualidade de alternativas, ordem de leitura) não são avaliados.

### Referências

- [axe-core 4.14.1 — regras](https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md)
- [WCAG 2.2 (W3C)](https://www.w3.org/TR/WCAG22/)

## `brasil-libras-presence` — Recurso de Libras

Informa sinais de widgets de tradução para Libras conhecidos. Vídeo com intérprete não é detectável por este método.

- **Tipo:** Informativa (informational)
- **Classificação normativa:** Boa prática (sem critério WCAG; fora da cobertura WCAG)
- **Critérios WCAG 2.2 (nível oficial):** —
- **Família:** brasil
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** nenhum item (ver docs/mapeamento-nbr.md)
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** observed, not-observed, not-verified

### Método

No estado loaded, sem interação, procura assinaturas da lista 1.0.0 no documento principal: atributo src de <script>, recursos de script registrados em performance.getEntriesByType("resource") e elementos do widget.

- Assinaturas: VLibras (scripts de vlibras.gov.br; elementos [vw], [vw-access-button], [vw-plugin-wrapper]); Hand Talk (scripts de handtalk.me).
- **observed:** alguma assinatura encontrada. **not-observed:** documento inspecionado sem assinatura. **not-verified:** documento sem texto e só com iframes, ou falha de leitura.
- Registra apenas sinais observados: presença não comprova recurso de Libras funcional nem acessibilidade; ausência não comprova ausência de recurso de Libras. Informação descritiva, fora de cobertura e nota.

### Aplicabilidade

Qualquer página, no estado loaded.

### Exceções consideradas

- observed não é violação nem aprovação; é informação descritiva.

### Exige revisão manual

- not-observed não significa ausência de Libras nem violação: vídeos com intérprete e outros fornecedores não são detectados.
- Widget presente não garante tradução adequada do conteúdo; conferir em revisão humana.

### Referências

- [VLibras — suíte de tradução para Libras do governo federal](https://vlibras.gov.br/)

## `brasil-overlay-detection` — Overlay de acessibilidade

Informa sinais de overlays de acessibilidade conhecidos (scripts e elementos de widget). Não avalia a qualidade do overlay nem a acessibilidade da página.

- **Tipo:** Informativa (informational)
- **Classificação normativa:** Boa prática (sem critério WCAG; fora da cobertura WCAG)
- **Critérios WCAG 2.2 (nível oficial):** —
- **Família:** brasil
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** nenhum item (ver docs/mapeamento-nbr.md)
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** observed, not-observed, not-verified

### Método

No estado loaded, sem interação, procura assinaturas da lista 1.0.0 no documento principal: atributo src de <script>, recursos de script registrados em performance.getEntriesByType("resource") e elementos do widget.

- Assinaturas: accessiBe (scripts de acsbapp.com, acsbap.com); UserWay (scripts de userway.org); AudioEye (scripts de audioeye.com); EqualWeb (scripts de equalweb.com); Recite Me (scripts de reciteme.com).
- **observed:** alguma assinatura encontrada. **not-observed:** documento inspecionado sem assinatura. **not-verified:** documento sem texto e só com iframes, ou falha de leitura.
- Registra apenas sinais observados: presença não comprova overlay funcional nem acessibilidade; ausência não comprova ausência de overlay. Informação descritiva, fora de cobertura e nota.

### Aplicabilidade

Qualquer página, no estado loaded.

### Exceções consideradas

- observed não é violação nem aprovação; é informação descritiva.

### Exige revisão manual

- Overlay não substitui a correção do código; conferir se a página é acessível sem ele.
- Fornecedores fora da lista, scripts carregados por gerenciadores de tags depois da janela ou em iframes não são detectados.

### Referências

- [Overlay Fact Sheet (declaração de profissionais de acessibilidade sobre overlays)](https://overlayfactsheet.com/)

## `content-heading-structure` — Cabeçalhos e hierarquia (revisão)

Extrai o esboço de cabeçalhos calculado pelo navegador e aponta indícios (sem h1, mais de um h1, saltos de nível, cabeçalho sem nome) para revisão humana. Nenhuma contagem vira reprovação.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Moderada
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.3.1 (A), 2.4.6 (AA)
- **Família:** content
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** 5.3.1, 5.3.2, 5.3.3, 5.3.5
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Árvore de acessibilidade do Chromium no estado loaded: nós com papel heading e o nível efetivo (h1–h6 e role="heading" com aria-level).

- **needs-review:** sempre, com o esboço (até 60 cabeçalhos) como evidência e cada indício como ocorrência: nenhum cabeçalho; nenhum nível 1; mais de um nível 1; salto de nível ao descer (ex.: 2 → 4); cabeçalho sem nome; cabeçalho placeholder genérico isolado ("Título", "Lorem ipsum"…); cabeçalho com nome só de símbolos.
- Não infere not-applicable por ausência de texto ou de cabeçalhos. **not-verified:** falha de leitura. Nunca passed nem failed.

### Aplicabilidade

Toda página HTML carregada, no estado loaded.

### Exceções consideradas

- Múltiplos h1 e saltos de nível podem ser legítimos conforme o contexto.

### Exige revisão manual

- Se os cabeçalhos descrevem o conteúdo e refletem a estrutura visual.
- Texto visualmente apresentado como título mas sem marcação de cabeçalho não é detectado.

### Referências

- [WCAG 2.2 — Compreendendo o critério 1.3.1 Informações e relações](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html)
- [WCAG 2.2 — Compreendendo o critério 2.4.6 Cabeçalhos e rótulos](https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html)

## `content-image-alternative` — Alternativa textual de imagens

Verifica, pelo papel efetivo e pelo nome calculado pelo navegador, se imagens expostas têm alternativa textual ou estão corretamente marcadas como decorativas. A qualidade do texto não é avaliada.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Crítica
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.1.1 (A)
- **Família:** content
- **Confiança:** Alta
- **ABNT NBR 17225 (itens relacionados):** 5.2.1, 5.2.2, 5.2.3
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Para cada img, input type="image" e [role="img"] (exceto svg e canvas) no estado loaded, cruza o DOM com a árvore de acessibilidade do Chromium (papel efetivo e nome calculado):

1. Não renderizada ou com aria-hidden no caminho → excluída (não exposta).
2. Exposta como imagem, nome calculado vazio e sem alt, aria-label ou aria-labelledby → **failed**.
3. Nome não vazio, não genérico e que não parece nome de arquivo → aprovada.
4. Nome genérico (imagem, foto, fotografia, figura, banner, logo, logotipo, ícone, icone, image, img, picture, photo, icon, graphic, isolado ou seguido só de qualificador genérico como "principal" ou "promocional"), nome só com símbolos, nome de arquivo (inclusive slug com separadores) ou mais de 125 caracteres → **needs-review**.
5. Decorativa (alt="" ou papel none/presentation) fora da árvore, sem foco e sem nome → aprovada.
6. Decorativa com foco, dentro de link ou com nome → **needs-review**.
7. Falha de leitura → **not-verified**.

Unidade: failed se alguma imagem cair no passo 2 (completude partial se houver também itens para revisão); needs-review se houver itens para revisão; passed se todas as imagens avaliadas forem aprovadas; not-applicable se nenhuma imagem for exposta. passed aprova só esta verificação: a adequação do texto alternativo é revisão manual.

### Aplicabilidade

Páginas com imagens expostas à árvore de acessibilidade, no estado loaded.

### Exceções consideradas

- Imagens decorativas com alt="" (ou papel none/presentation) fora da árvore e sem foco.
- SVG e canvas ficam fora do M1 (avaliados pelo axe: svg-img-alt, object-alt). Imagens de fundo CSS e de iframes também.
- Imagem de texto (1.4.5) não é avaliada aqui (adiada).

### Exige revisão manual

- Se o texto alternativo transmite o conteúdo ou a função da imagem.
- Se uma imagem marcada como decorativa é de fato decorativa.

### Referências

- [WCAG 2.2 — Compreendendo o critério 1.1.1 Conteúdo não textual](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html)
- [Técnica H37: Usar atributos alt em elementos img](https://www.w3.org/WAI/WCAG22/Techniques/html/H37)
- [Falha F65: ausência de alt, aria-label ou aria-labelledby em img](https://www.w3.org/WAI/WCAG22/Techniques/failures/F65)

## `content-landmarks` — Regiões (landmarks) e seus nomes (revisão)

Mapeia as regiões expostas pelo navegador e aponta indícios (sem main, navegações sem nome quando há mais de uma, regiões duplicadas) para revisão humana.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Moderada
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.3.1 (A), 2.4.1 (A)
- **Família:** content
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** 5.4.1, 5.4.2, 5.4.4, 5.4.5
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Árvore de acessibilidade do Chromium no estado loaded: nós com papéis de região (main, navigation, banner, contentinfo, complementary, region, search, form).

- **needs-review:** sempre, com o mapa de regiões (papel e nome) como evidência e cada indício como ocorrência: nenhum main; mais de uma navigation e alguma sem nome; região com nome só de símbolos/pontuação; duas regiões com o mesmo papel e o mesmo nome (inclusive vazio).
- Não infere not-applicable (nem para páginas só com mídia). **not-verified:** falha de leitura. Nunca passed nem failed.

### Aplicabilidade

Toda página HTML carregada, no estado loaded.

### Exceções consideradas

- A WCAG não exige landmarks: 2.4.1 pode ser atendido por cabeçalhos ou link de salto, e 1.3.1 por outras estruturas.

### Exige revisão manual

- Se as regiões existentes correspondem às áreas visuais da página.
- Conteúdo relevante fora de qualquer região não é detectado por esta regra (ver region no axe-best-practice).

### Referências

- [WCAG 2.2 — Compreendendo o critério 2.4.1 Ignorar blocos](https://www.w3.org/WAI/WCAG22/Understanding/bypass-blocks.html)
- [Técnica ARIA11: Usar landmarks ARIA para identificar regiões](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA11)

## `content-link-accessible-name` — Links com nome acessível

Verifica se cada link exposto às tecnologias assistivas tem nome acessível não vazio. Não avalia se o nome descreve o propósito (ver content-link-purpose).

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 2.4.4 (A), 4.1.2 (A)
- **Família:** content
- **Confiança:** Alta
- **ABNT NBR 17225 (itens relacionados):** 5.7.4, 5.13.10
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Lê a árvore de acessibilidade calculada pelo Chromium (CDP Accessibility.getFullAXTree) no estado loaded: nós com papel link não ignorados, com o nome calculado pelo próprio navegador.

- **failed:** algum link exposto com nome calculado vazio.
- **needs-review:** nome só com símbolos/pontuação, sem letra nem número (ex.: ">>>"); pode não anunciar o destino.
- **passed:** todos os links expostos têm nome com letra ou número (o propósito não é avaliado).
- **not-applicable:** nenhum link exposto (links com aria-hidden ou fora da árvore não contam).
- **not-verified:** falha de leitura.

### Aplicabilidade

Páginas com ao menos um link exposto à árvore de acessibilidade, no estado loaded.

### Exceções consideradas

- Links com aria-hidden ou fora da árvore de acessibilidade não são avaliados.
- Somente o documento principal; links em iframes ficam fora.

### Exige revisão manual

- Se o nome descreve o destino ou a função do link.

### Referências

- [WCAG 2.2 — Compreendendo o critério 4.1.2 Nome, função, valor](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html)
- [Accessible Name and Description Computation 1.2 (W3C)](https://www.w3.org/TR/accname-1.2/)

## `content-link-purpose` — Propósito de links (revisão)

Lista links com nome acessível genérico ("clique aqui", "saiba mais"…) para revisão humana. O propósito pode estar no contexto, então a regra nunca aprova nem reprova.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Moderada
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 2.4.4 (A), 4.1.2 (A)
- **Família:** content
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** 5.7.3, 5.7.4
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Árvore de acessibilidade do Chromium no estado loaded: links expostos com nome não vazio cujo nome normalizado (minúsculas, sem acentos nem pontuação final) está na lista de textos genéricos ou é formado só por chamada e qualificador vazio ("saiba mais sobre o assunto", "ver mais detalhes", "mais informações"). Qualquer palavra descritiva preserva o nome.

- Lista: clique aqui, clique, saiba mais, leia mais, aqui, mais, detalhes, veja mais, ver mais, acesse, link, click here, read more, learn more, more, here, details.
- **needs-review:** sempre que houver links (com cada link genérico como ocorrência e o texto do bloco vizinho como contexto). Sem genéricos, continua needs-review: a adequação do propósito depende de julgamento humano.
- **not-applicable:** nenhum link exposto. **not-verified:** falha de leitura. Nunca passed nem failed.

### Aplicabilidade

Páginas com ao menos um link exposto, no estado loaded.

### Exceções consideradas

- 2.4.4 aceita o propósito determinado pelo contexto programático (frase, parágrafo, item de lista, célula, cabeçalho associado).
- Links sem nome são tratados por content-link-accessible-name.

### Exige revisão manual

- Se o propósito de cada link é claro pelo texto ou pelo contexto.
- Textos genéricos fora da lista não são detectados.

### Referências

- [WCAG 2.2 — Compreendendo o critério 2.4.4 Propósito do link (em contexto)](https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html)

## `content-new-window` — Links que abrem nova janela sem aviso

Informa links com target="_blank" sem aviso reconhecido no nome ou na descrição acessível. É informação de boa prática: não é aprovação nem violação.

- **Tipo:** Informativa (informational)
- **Classificação normativa:** Boa prática (sem critério WCAG; fora da cobertura WCAG)
- **Critérios WCAG 2.2 (nível oficial):** —
- **Família:** content
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** nenhum item (ver docs/mapeamento-nbr.md)
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** observed, not-observed, not-verified

### Método

Inspeciona a[target="_blank"] expostos à árvore de acessibilidade no estado loaded, sem clicar, e procura aviso no nome ou na descrição acessível calculados pelo Chromium (inclui ícones nomeados).

- Padrões reconhecidos: (nova|outra) (aba|janela|guia|página)|abre em (nova|outra)|new (tab|window)|opens? in (a )?new|external link|link externo.
- **observed:** há link target="_blank" sem aviso reconhecido. **not-observed:** não há candidatos ou todos têm aviso. **not-verified:** coleta incompleta.
- Não executa nem interpreta window.open; outros targets e aberturas por script ficam fora.

### Aplicabilidade

Páginas com links target="_blank", no estado loaded.

### Exceções consideradas

- observed não é violação WCAG; é informação descritiva.

### Exige revisão manual

- Avisos em outros idiomas ou com outras palavras não são reconhecidos e exigem interpretação humana.
- window.open disparado por script não é detectado.

### Referências

- [Técnica G201: Avisar o usuário quando um link abre nova janela (W3C)](https://www.w3.org/WAI/WCAG22/Techniques/general/G201)

## `content-page-language` — Idioma primário da página declarado

Verifica se o elemento html declara, no atributo lang, uma etiqueta de idioma válida para que tecnologias assistivas e navegadores apliquem pronúncia, hifenização e tradução corretas.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 3.1.1 (A)
- **Família:** content
- **Confiança:** Alta
- **ABNT NBR 17225 (itens relacionados):** 5.13.2
- **Versão da regra:** 1.2.0
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Após o evento load, lê no DOM o atributo lang do elemento html (inclusive valores definidos por JavaScript até esse momento) e analisa o valor em Node, com parser próprio da sintaxe da RFC 5646 e os dados CLDR do Node (Intl.DisplayNames). O registro IANA de subtags é consultado somente para regiões (snapshot de 2026-09-17); idioma, script e subtags extras seguem o CLDR. Não há suporte completo a BCP 47.

- **failed — comprovadamente inválido:** atributo ausente; valor vazio; espaços nas extremidades; sintaxe fora da RFC 5646 (seção 2.1); variante repetida ou singleton de extensão repetido (proibidos pela seção 2.2.9); "und".
- **failed — região não registrada:** região que não consta do registro IANA de subtags (ex.: UK; o código registrado é GB).
- **needs-review — validade indeterminada:** idioma ou script não reconhecidos pelo CLDR; região obsoleta no registro IANA ou sem nome no CLDR (inclusive ZZ e Zzzz, que significam "desconhecido"); presença de extlang, variante, extensão ou sufixo x-…, que o CLDR não permite verificar; etiqueta legada ("grandfathered").
- **needs-review — válida, mas não identifica um único idioma:** só uso privado (x-…); mul, mis ou zxx.
- **passed:** etiqueta bem-formada, sem repetições, com idioma e script reconhecidos pelo CLDR e região registrada no IANA e não obsoleta. Aprova somente esta verificação automatizada; não comprova que o idioma corresponde ao conteúdo nem o atendimento integral ao critério 3.1.1.
- **not-verified:** falha de leitura ou de carregamento, atribuída pelo motor. A regra não produz not-applicable.

### Aplicabilidade

Toda página HTML carregada com sucesso (Content-Type text/html ou application/xhtml+xml), em todos os viewports e estados.

### Exceções consideradas

- Nenhuma exceção normativa: o critério 3.1.1 se aplica a toda página web.
- O cabeçalho HTTP Content-Language e meta http-equiv="content-language" não são considerados. A especificação HTML os prevê como fallback (o meta é marcado como não conforme), mas a técnica suficiente documentada pelo W3C é o atributo lang (H57) e o suporte desses mecanismos em tecnologias assistivas não foi verificado neste projeto.
- xml:lang é ignorado: em documentos text/html ele não define o idioma sem o atributo lang.

### Exige revisão manual

- Se o idioma declarado corresponde ao idioma real predominante do conteúdo (ex.: lang="en" num site em português passa nesta regra, mas não atende ao critério).
- Partes da página em outro idioma (critério 3.1.2 Idioma das partes), não avaliado aqui.
- Etiquetas com idioma ou script não reconhecido pelo CLDR, ou subtag não verificável (extlang, variante, extensão, uso privado): confirmar no registro IANA. O CLDR desconhece idiomas raros registrados, que viram needs-review. A região é validada pelo registro IANA: região não registrada (ex.: UK) é failed; região obsoleta é needs-review.
- Página sem lang que declara o idioma só por Content-Language ou meta http-equiv é reportada como failed; avaliar caso a caso se a tecnologia assistiva usada determina o idioma corretamente.
- Documentos em iframes têm idioma próprio e não são avaliados por esta regra.

### Referências

- [WCAG 2.2 — Compreendendo o critério 3.1.1 Idioma da página (W3C)](https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html)
- [Técnica H57: Usar o atributo lang do elemento html (W3C)](https://www.w3.org/WAI/WCAG22/Techniques/html/H57)
- [RFC 5646 — Tags for Identifying Languages (BCP 47)](https://www.rfc-editor.org/rfc/rfc5646)
- [HTML Living Standard — atributos lang e xml:lang](https://html.spec.whatwg.org/multipage/dom.html#the-lang-and-xml:lang-attributes)
- [Registro IANA de subtags de idioma](https://www.iana.org/assignments/language-subtag-registry/language-subtag-registry)

## `content-page-title` — Título da página presente

Verifica se a página tem título (elemento title) não vazio, que tecnologias assistivas anunciam ao abrir a página e que identifica a aba.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 2.4.2 (A)
- **Família:** content
- **Confiança:** Alta
- **ABNT NBR 17225 (itens relacionados):** 5.13.1
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Após o evento load, lê document.title e a presença de <title>. Depois de todas as páginas, compara os títulos da mesma execução (mesmo viewport e estado).

- **failed:** sem elemento title ou título vazio/só espaços.
- **needs-review:** título placeholder genérico isolado ("Untitled", "Document", "Sem título"…), título só de símbolos/pontuação, sem letra nem número, que não identifica a página, ou título idêntico (após normalizar espaços) ao de outra página da execução (pode ser intencional). Título genérico ou só de símbolos repetido acumula as duas causas.
- **passed:** título presente, não vazio e não repetido na amostra. Aprova só esta verificação: se o título descreve o tema da página é revisão manual.
- **not-verified:** falha de leitura.

### Aplicabilidade

Toda página HTML carregada, no estado loaded.

### Exceções consideradas

- Título repetido entre páginas pode ser intencional (ex.: páginas de um mesmo aplicativo).

### Exige revisão manual

- Se o título descreve o tema ou a finalidade da página.
- Títulos repetidos só são comparados dentro das páginas amostradas desta execução.

### Referências

- [WCAG 2.2 — Compreendendo o critério 2.4.2 Página com título (W3C)](https://www.w3.org/WAI/WCAG22/Understanding/page-titled.html)
- [Técnica H25: Fornecer um título usando o elemento title](https://www.w3.org/WAI/WCAG22/Techniques/html/H25)

## `content-zoom` — Ampliação e redimensionamento de texto (revisão)

Aponta indícios de barreira ao redimensionamento de texto: restrição de zoom na meta viewport e perda de conteúdo numa simulação de texto a 200%. É uma aproximação: nunca aprova nem reprova.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.4.4 (AA)
- **Família:** content
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.13.5
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Em contexto descartável próprio, nos viewports 390×844 e 1366×768, no estado loaded:

- **Medida A:** meta viewport com user-scalable=no (ou 0) ou maximum-scale < 2. Indício de barreira; não prova falha de 1.4.4.
- **Medida B:** define o font-size do elemento html como 200% do valor calculado e mede: texto cortado (scrollWidth/scrollHeight acima da área em contêiner com overflow hidden/clip); rolagem horizontal da página que não existia antes; controles visíveis antes e ocultos depois. Registra a escala efetivamente obtida em amostras de texto (texto em px não escala).
- Depois restaura o estilo; o contexto é descartado de qualquer forma.
- **needs-review:** sempre que houver texto visível, com as medidas como evidência e os indícios como ocorrências. Completude partial quando a escala obtida não chega a 200% em parte das amostras.
- **not-applicable:** sem texto visível. **not-verified:** não foi possível aplicar a escala. Nunca passed nem failed.

### Aplicabilidade

Páginas com texto visível, no estado loaded.

### Exceções consideradas

- Legendas e imagens de texto são exceções do critério e não são distinguidas aqui.
- O zoom do navegador pode ser um mecanismo válido de redimensionamento, mas não é validado por este método.
- Rolagem horizontal isolada não prova falha de 1.4.4.

### Exige revisão manual

- Se há perda de conteúdo ou funcionalidade com texto a 200% (zoom real do navegador ou configuração de fonte).
- A simulação não equivale ao zoom do navegador e pode não ampliar textos definidos em px.

### Referências

- [WCAG 2.2 — Compreendendo o critério 1.4.4 Redimensionar texto](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html)

## `dynamic-color-only` — Informação transmitida só por cor (revisão)

Registra trechos de texto que diferem do texto vizinho apenas pela cor e indicadores de estado (erro, sucesso, aviso) sem texto nem ícone, para revisão humana.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.4.1 (A)
- **Família:** dynamic
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.11.1
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

No estado loaded, sem interação, compara estilos computados no documento principal:

- Trechos inline (span, b, i, em, strong, mark, font, small) dentro de p, li, td, dd e figcaption cuja cor difere do pai e cujo peso, estilo, família, tamanho, caixa, sublinhado, fundo e borda são iguais, sem ícone nem conteúdo ::before/::after. Trechos dentro de links ficam com o axe (link-in-text-block), sem duplicar.
- Elementos com classe de estado ((^|[-_\s])(erro|error|invalid|invalido|sucesso|success|valid|valido|aviso|warning|danger|perigo)([-_\s]|$)) ou aria-invalid ativo (presente, não vazio e diferente de "false", incluindo "grammar"/"spelling") sem texto associado: campos sem texto em aria-describedby/aria-errormessage; demais elementos sem texto, ícone nem ::before/::after.
- **needs-review:** candidatos encontrados (no máximo 50). **not-verified:** nenhum candidato; o método não cobre gráficos, legendas, mapas nem imagens.
Regra de revisão humana (catálogo M3, G1): nunca passed nem failed; fica fora da cobertura conclusiva. Ausência de sinal não prova inaplicabilidade e resulta em not-verified (G2). Somente o documento principal; iframes e shadow DOM não são inspecionados.

### Aplicabilidade

Textos e indicadores de estado no documento principal, no estado loaded.

### Exceções consideradas

- Cor que não transmite informação (ex.: identidade visual) não viola o critério.
- Informação repetida em texto, ícone ou forma não depende só da cor.

### Exige revisão manual

- Se a diferença de cor transmite informação, ação, resposta ou distingue um elemento, e se existe outro meio visual.
- Gráficos, legendas, mapas, imagens e estados aplicados depois de interação não são inspecionados.

### Referências

- [WCAG 2.2 — Compreendendo o critério 1.4.1 Uso de cor](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)
- [Falha F73: links que dependem só da cor (W3C)](https://www.w3.org/WAI/WCAG22/Techniques/failures/F73)

## `dynamic-moving-content` — Movimento automático sem pausa (revisão)

Observa, sem interação, carrosséis, animações longas ou infinitas, marquee e vídeos em autoplay com loop durante uma janela fixa, e registra se há controle de pausa próximo, para revisão humana.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 2.2.2 (A)
- **Família:** dynamic
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.15.1
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

No estado loaded, sem interação, observa a página por uma janela fixa de 6 s (compartilhada com dynamic-time-limits). O início da janela é registrado em relação ao início da navegação.

- Carrosséis: elementos com aria-roledescription carousel/carrossel ou classes carousel, carrossel, slider, swiper, slick, ticker, marquee, e seus filhos diretos; há movimento quando transform, rolagem, texto visível ou filhos ocultos mudam sozinhos entre a leitura inicial e as leituras no meio e no fim da janela (conteúdo cíclico que volta ao estado inicial no fim ainda é detectado pela leitura do meio, salvo se o ciclo coincidir também com ela).
- Animações (document.getAnimations(), CSS e Web Animations) em execução ao fim da janela, infinitas ou com duração total maior que 5 s; elementos <marquee>; <video> com autoplay e loop em reprodução.
- Controle de pausa: botão ou link cujo texto, aria-label ou title corresponda a (?<!\b(?:sem|não|nao|no|nunca|cannot|can.t|never|impossível|impossivel)\b[^.;,]{0,24})(?<![\p{L}\p{N}\p{M}_])(?:paus(?:a|as|ar|e|es|ed|ing|ando|ado|ada|ou|am)?|par(?:ar|e|ando|ado|ada)|interromp(?:er|a|e|endo|ido|ida|eu)?|stop(?:s|ping|ped)?)(?![\p{L}\p{N}\p{M}_]|-\p{L}), dentro do elemento ou sob um dos três ancestrais mais próximos do controle.
- **needs-review:** algum movimento observado, com ou sem controle (o controle precisa ser conferido). **not-verified:** nada observado na janela (movimento que começa depois, por canvas, por requestAnimationFrame sem mudança nos candidatos, ou em iframes não é detectado).
Regra de revisão humana (catálogo M3, G1): nunca passed nem failed; fica fora da cobertura conclusiva. Ausência de sinal não prova inaplicabilidade e resulta em not-verified (G2). Somente o documento principal; iframes e shadow DOM não são inspecionados.

### Aplicabilidade

Páginas com conteúdo que se move, pisca, rola ou se atualiza automaticamente, no estado loaded.

### Exceções consideradas

- Movimento essencial para a atividade.
- Movimento que começa automaticamente e termina em até 5 s (animações com duração total finita até esse limite não são registradas).
- Indicadores de carregamento curtos: animações pequenas (até 64×64 px) ou dentro de aria-busy/progressbar/status são registradas com causa própria, para revisão.

### Exige revisão manual

- Se o movimento dura mais de 5 s, se é apresentado junto de outro conteúdo e se há mecanismo para pausar, parar ou ocultar (o controle encontrado pode não funcionar).
- Movimento que começa depois da janela, após rolagem ou interação não é observado.
- prefers-reduced-motion não é aplicado nesta regra (ver layout-reduced-motion).

### Referências

- [WCAG 2.2 — Compreendendo o critério 2.2.2 Pausar, parar, ocultar](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)

## `dynamic-status-messages` — Mensagens de status após digitação (revisão)

Inventaria regiões vivas e, em contexto descartável, digita um caractere em até três campos de busca, sem Enter nem envio, registrando mudanças de texto dentro e fora de regiões vivas para revisão humana.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 4.1.3 (AA)
- **Família:** dynamic
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.13.8
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

No estado loaded, em contexto descartável com a trava de navegação armada (navegações e janelas novas abortadas; requisições diferentes de GET/HEAD bloqueadas; eventos submit cancelados):

- Inventaria regiões vivas: [role="status" i], [role="alert" i], [role="log" i], [role="progressbar" i], [role="marquee" i], [role="timer" i], output, [aria-live]:not([aria-live="off" i]).
- Até 3 campos visíveis e editáveis (input[type="search"], input[role="searchbox" i], input[role="combobox" i], textarea[role="searchbox" i], textarea[role="combobox" i], input:not([type])[role="combobox" i]): foca, digita "a" (sem Enter, sem envio), espera 1 s e registra elementos cujo texto ou visibilidade mudou, fora do próprio campo, indicando se estão dentro de região viva.
- **needs-review:** alguma mudança observada, dentro ou fora de região viva (a mudança pode ser o próprio resultado, que não é mensagem de status). **not-verified:** nenhum campo candidato; a digitação tentou enviar formulário, navegar ou fazer requisição bloqueada (efeito impedido pelas proteções); ou nenhuma mudança observada.
Regra de revisão humana (catálogo M3, G1): nunca passed nem failed; fica fora da cobertura conclusiva. Ausência de sinal não prova inaplicabilidade e resulta em not-verified (G2). Somente o documento principal; iframes e shadow DOM não são inspecionados.

### Aplicabilidade

Páginas com campos de busca ou filtro que atualizam conteúdo sem mudar o contexto, no estado loaded.

### Exceções consideradas

- Mudança que move o foco ou abre novo contexto não é mensagem de status.
- O conteúdo principal atualizado (ex.: a lista de resultados) não é, em si, mensagem de status; a contagem ou o aviso de resultados é.

### Exige revisão manual

- Se alguma mudança é mensagem de status (resultado, progresso, erro, sucesso) e se é anunciada por tecnologia assistiva sem receber foco.
- Atualizações que dependem de requisições POST, de Enter ou de envio não são observadas: as proteções as bloqueiam e o resultado fica not-verified.
- Somente busca/filtro por digitação; mensagens após outras ações (adicionar ao carrinho, salvar) não são exercitadas.

### Referências

- [WCAG 2.2 — Compreendendo o critério 4.1.3 Mensagens de status](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)
- [Técnica ARIA22: usar role=status para mensagens de status (W3C)](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA22)

## `dynamic-time-limits` — Limite de tempo sem controle (revisão)

Registra meta refresh com atraso e textos de contagem regressiva que mudam sozinhos, para revisão humana do limite de tempo e dos mecanismos para desligar, ajustar ou estender.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 2.2.1 (A)
- **Família:** dynamic
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.16.2
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

No estado loaded, sem interação:

- Lê <meta http-equiv="refresh"> do documento. Atraso maior que 0 e até 20 h é indício forte de limite de tempo (falhas documentadas F40 e F41); atraso maior que 20 h é registrado como exceção do critério; atraso 0 (redirecionamento imediato) não é limite de tempo e não é registrado.
- Compara textos curtos que lembram tempo (mm:ss, "N segundos/minutos") no início, no meio e no fim da janela de 6 s compartilhada com dynamic-moving-content; texto que muda sozinho é registrado como possível contagem regressiva, com a leitura inicial e a primeira leitura diferente.
- **needs-review:** algum sinal encontrado. **not-verified:** nenhum sinal; timeouts de sessão por script não são observáveis sem esperar o tempo esgotar.
Regra de revisão humana (catálogo M3, G1): nunca passed nem failed; fica fora da cobertura conclusiva. Ausência de sinal não prova inaplicabilidade e resulta em not-verified (G2). Somente o documento principal; iframes e shadow DOM não são inspecionados.
Decisão do supervisor (catálogo M3): esta regra não reprova, nem mesmo por meta refresh.

### Aplicabilidade

Páginas com limite de tempo definido pelo conteúdo, no estado loaded.

### Exceções consideradas

- Tempo real (ex.: leilão), limite essencial ou maior que 20 horas.
- meta refresh com atraso 0 (redirecionamento imediato) não é limite de tempo.

### Exige revisão manual

- Se o limite existe, se o usuário pode desligar, ajustar ou estender (aviso com pelo menos 20 s) e se alguma exceção se aplica.
- Texto que muda e lembra tempo pode ser relógio, cronômetro ou placar, não limite de tempo.
- Timeouts de sessão iniciados por script e avisos que aparecem depois da janela não são observados.

### Referências

- [WCAG 2.2 — Compreendendo o critério 2.2.1 Ajustável por temporização](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html)
- [Falha F40: redirecionamento temporizado com meta refresh (W3C)](https://www.w3.org/WAI/WCAG22/Techniques/failures/F40)
- [Falha F41: atualização temporizada com meta refresh (W3C)](https://www.w3.org/WAI/WCAG22/Techniques/failures/F41)

## `form-accessible-name` — Campo de formulário com nome acessível

Verifica, pelo nome calculado pelo navegador, se cada campo exposto tem nome acessível e se esse nome vem de rótulo, aria-label ou aria-labelledby, e não só de placeholder ou title.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Crítica
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 3.3.2 (A), 4.1.2 (A)
- **Família:** form
- **Confiança:** Alta
- **ABNT NBR 17225 (itens relacionados):** 5.9.1, 5.13.10
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Árvore de acessibilidade do Chromium no estado loaded: campos com papel textbox, searchbox, combobox, listbox, checkbox, radio, spinbutton, slider ou switch; origem do nome lida no DOM (aria-labelledby, aria-label, label associado, placeholder, title).

- **failed:** campo exposto com nome calculado vazio (4.1.2).
- **needs-review:** nome vindo só de placeholder ou title (3.3.2: pode não ser rótulo nem instrução suficientes), ou nome só de símbolos/pontuação, sem letra nem número. Os dois indícios podem coexistir no mesmo campo (ex.: placeholder="*") e são registrados juntos, contando o campo uma vez.
- **passed:** todos os campos com nome de rótulo, aria-label ou aria-labelledby; a adequação do texto é revisão manual.
- **not-applicable:** nenhum campo exposto (campos ocultos ou type="hidden" não são expostos).

### Aplicabilidade

Páginas com campos de formulário expostos, no estado loaded.

### Exceções consideradas

- Somente o documento principal; campos em iframes não são avaliados.

### Exige revisão manual

- Se o rótulo descreve o campo e se há instruções quando necessárias.

### Referências

- [WCAG 2.2 — Compreendendo o critério 3.3.2 Rótulos ou instruções](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html)
- [WCAG 2.2 — Compreendendo o critério 4.1.2 Nome, função, valor](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html)

## `form-autocomplete` — Finalidade de campos de dados pessoais (revisão)

Lista campos que parecem pedir dados pessoais do usuário sem autocomplete adequado, para revisão humana.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Moderada
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.3.5 (AA)
- **Família:** form
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.9.8
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Campos de texto expostos (estado loaded) cujas pistas (name, id, rótulo, placeholder, type) indicam finalidade da lista do 1.3.5: nome, e-mail, telefone, endereço, CEP, cidade, data de nascimento, organização; type="email"/"tel" também contam.

- **needs-review:** sempre que houver campos; candidatos sem autocomplete ou com autocomplete="off" viram ocorrências. Sem candidatos continua needs-review (ausência de indícios não é aprovação).
- **not-applicable:** nenhum campo exposto. Tokens inválidos ficam com o axe (autocomplete-valid). Nunca passed nem failed.

### Aplicabilidade

Páginas com campos de formulário expostos, no estado loaded.

### Exceções consideradas

- Campos que não pedem dado do próprio usuário (ex.: e-mail de um destinatário) não são abrangidos.

### Exige revisão manual

- Se o campo pede dado do próprio usuário e se o token de autocomplete é o adequado.

### Referências

- [WCAG 2.2 — Compreendendo o critério 1.3.5 Identificar a finalidade da entrada](https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html)

## `form-captcha` — Desafios e CAPTCHA (revisão)

Procura sinais genéricos de CAPTCHA para revisão humana do 3.3.8. Não tenta resolver desafios.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 3.3.8 (AA)
- **Família:** form
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.9.18
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

No estado loaded: "captcha" em title, name, id, classe, src, aria-label ou alt de iframes, imagens, campos e contêineres, e textos como "não sou um robô". Menção negada ("sem captcha", "não usa captcha", "captcha desativado") não conta como sinal, mas a negação vale só para aquela menção: outra menção positiva no mesmo texto conta. Sem listas de fornecedores.

- **needs-review:** sinal encontrado (as alternativas exigem julgamento).
- **not-applicable:** a página não tem formulário, campo nem iframe (nenhum mecanismo onde um desafio pudesse estar no estado carregado).
- **not-verified:** há formulário, campo ou iframe, mas nenhum sinal: a detecção por sinais não demonstra ausência de desafio (pode surgir após envio ou estar num iframe sem esses termos).

### Aplicabilidade

Páginas com formulários, campos ou iframes, no estado loaded.

### Exceções consideradas

- Reconhecimento de objetos e de conteúdo pessoal são exceções do 3.3.8.

### Exige revisão manual

- Se há alternativa ao desafio que não dependa de teste cognitivo.

### Referências

- [WCAG 2.2 — Compreendendo o critério 3.3.8 Autenticação acessível (mínimo)](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html)

## `form-errors` — Identificação e anúncio de erros de formulário (revisão)

Inventaria, após a validação nativa sem envio, como os erros são identificados, descritos e anunciados, para revisão humana.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 3.3.1 (A), 3.3.3 (AA), 4.1.3 (AA)
- **Família:** form
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.9.9, 5.9.10
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

No estado form-empty-validated (somente form.reportValidity(), sem envio, contexto descartável): campos inválidos, aria-invalid, texto associado (aria-describedby/aria-errormessage), regiões vivas (role="alert"/"status", aria-live) com conteúdo e a mensagem nativa do navegador.

- **needs-review:** sempre que o estado for alcançado, com o inventário. Uso só da mensagem nativa e ausência de região viva são registrados como informação, não como falha.
- Estado não alcançado: not-verified com o motivo do M1. Validação feita por JavaScript no envio não é observada (nunca há envio). Nunca passed nem failed.

### Aplicabilidade

Páginas em que o estado form-empty-validated foi alcançado.

### Exceções consideradas

- A mensagem nativa do navegador pode identificar o erro; região viva não é exigida em todos os casos.

### Exige revisão manual

- Se o erro é identificado em texto, descrito com sugestão de correção e anunciado por tecnologias assistivas.

### Referências

- [WCAG 2.2 — Compreendendo o critério 3.3.1 Identificação do erro](https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html)
- [WCAG 2.2 — Compreendendo o critério 4.1.3 Mensagens de status](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)

## `form-paste-password` — Autenticação e campos de senha (revisão)

Inventaria campos de senha para revisão humana do 3.3.8. Não testa colagem: sem método validado, nenhum indício de bloqueio é gerado.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 3.3.8 (AA)
- **Família:** form
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.9.18
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

No estado loaded, lista input[type="password"] do documento principal com autocomplete e formulário. Nenhum valor é digitado e nada é enviado. Um evento paste sintético sem mudança de valor não demonstra bloqueio de colagem, por isso não é usado.

- **needs-review:** há campo de senha (inventário; ausência de indícios continua needs-review).
- **not-applicable:** nenhum campo de senha no documento principal e nenhum iframe ou shadow root aberto que pudesse contê-lo.
- **not-verified:** nenhum campo de senha encontrado, mas há iframes ou shadow roots que o método não inspeciona.

### Aplicabilidade

Páginas com campos de senha, no estado loaded.

### Exceções consideradas

- Alternativa sem teste cognitivo, mecanismo de ajuda, reconhecimento de objetos ou de conteúdo pessoal.

### Exige revisão manual

- Se a colagem e gerenciadores de senha funcionam e se há alternativa sem teste cognitivo.

### Referências

- [WCAG 2.2 — Compreendendo o critério 3.3.8 Autenticação acessível (mínimo)](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html)

## `form-required` — Obrigatoriedade de campos (revisão)

Compara indicadores visuais de obrigatoriedade com os atributos required/aria-required, para revisão humana.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Moderada
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 3.3.2 (A), 1.4.1 (A)
- **Família:** form
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.9.7
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Campos expostos (estado loaded): texto do rótulo, conteúdo de ::before/::after do rótulo e atributos required/aria-required.

- **needs-review:** sempre que houver campos; ocorrências quando o indicador está só em pseudo-elemento (fora do nome acessível) sem atributo, quando o rótulo indica obrigatoriedade sem atributo, quando o atributo existe sem indicação no rótulo, ou quando o rótulo nega a obrigatoriedade ("não obrigatório") mas o atributo existe. Negação explícita sem atributo não é indicador.
- **not-applicable:** nenhum campo. Indicação apenas por cor não é detectada. Nunca passed nem failed.

### Aplicabilidade

Páginas com campos de formulário expostos, no estado loaded.

### Exceções consideradas

- Instrução geral ("todos os campos são obrigatórios") pode substituir a marcação campo a campo.

### Exige revisão manual

- Se a obrigatoriedade é transmitida em texto e programaticamente.

### Referências

- [WCAG 2.2 — Compreendendo o critério 3.3.2 Rótulos ou instruções](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html)

## `keyboard-focus-not-obscured` — Foco não encoberto por conteúdo fixo

Verifica se o elemento que recebe foco por Tab fica inteiramente escondido por conteúdo fixo ou sticky do autor (cabeçalhos, rodapés, banners).

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 2.4.11 (AA)
- **Família:** keyboard
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** 5.1.3
- **Versão da regra:** 1.0.1
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Para as primeiras 40 paradas de Tab, após o foco, compara o retângulo do elemento com elementos position: fixed/sticky que estão por cima, confirmando com uma grade de 5×5 pontos. Executada em contexto descartável próprio, com a trava de navegação armada após o carregamento (navegações, janelas novas e requisições diferentes de GET/HEAD bloqueadas). Somente o documento principal; iframes não são inspecionados.

- **failed:** o retângulo do elemento focado está contido no de um elemento fixo/sticky opaco (fundo sem transparência e opacidade 1) que está por cima em todos os pontos da grade.
- **needs-review:** todos os pontos encobertos, mas sem contenção num elemento opaco (translúcido ou vários elementos); elemento focado fora da tela; mais paradas que o orçamento.
- **passed:** nenhuma parada medida totalmente encoberta (encobrimento parcial não reprova o 2.4.11 e é registrado).
- **not-applicable:** nenhuma parada de foco.

### Aplicabilidade

Páginas com elementos focáveis por Tab, no estado loaded.

### Exceções consideradas

- Conteúdo aberto pelo usuário que ele pode fechar sem mover o foco.
- Pontos amostrados encobertos não demonstram, sozinhos, encobrimento total: exige contenção geométrica.

### Exige revisão manual

- Encobrimento por conteúdo translúcido ou por composição de vários elementos.
- 2.4.12 (AAA) não é avaliado.

### Referências

- [WCAG 2.2 — Compreendendo o critério 2.4.11 Foco não obscurecido (mínimo)](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)

## `keyboard-focus-order` — Ordem de foco (revisão)

Registra a sequência de foco por Tab e aponta indícios de ordem que não preserva o significado, para revisão humana.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Moderada
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 2.4.3 (A)
- **Família:** keyboard
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.1.4
- **Versão da regra:** 1.0.1
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Tab até 150 vezes, com a posição de cada parada. Executada em contexto descartável próprio, com a trava de navegação armada após o carregamento (navegações, janelas novas e requisições diferentes de GET/HEAD bloqueadas). Somente o documento principal; iframes não são inspecionados.

- **needs-review:** sempre que houver paradas, com indícios: tabindex positivo; parada seguinte inteiramente acima e à esquerda da anterior (salto visual para trás); foco em elemento sem área visível ou fora da tela. Ausência de indícios continua needs-review.
- **not-applicable:** nenhuma parada de foco. Nunca passed nem failed.

### Aplicabilidade

Páginas com elementos focáveis por Tab, no estado loaded.

### Exceções consideradas

- Ordens diferentes da visual podem preservar o significado (ex.: layouts em colunas).

### Exige revisão manual

- Se a ordem de foco preserva o significado e a operabilidade.

### Referências

- [WCAG 2.2 — Compreendendo o critério 2.4.3 Ordem do foco](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html)

## `keyboard-focus-visible` — Indicador de foco visível

Compara a página com e sem foco em cada parada de Tab para verificar se algo visível muda quando o elemento recebe foco. Só reprova quando nada visível muda em todo o viewport estável.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 2.4.7 (AA)
- **Família:** keyboard
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** 5.1.1
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Para as primeiras 40 paradas de Tab: captura a área do elemento (margem de 8 px) com foco, tira o foco com blur() sem rolar e captura de novo, duas vezes (estabilidade). Se a área mudou e está estável, a parada é aprovada. Caso contrário, repete com capturas do viewport inteiro. Executada em contexto descartável próprio, com a trava de navegação armada após o carregamento (navegações, janelas novas e requisições diferentes de GET/HEAD bloqueadas). Somente o documento principal; iframes não são inspecionados.

- **failed:** numa parada, o viewport está estável e nenhum pixel do viewport muda entre com foco e sem foco. Se o elemento focado está escondido (opacity 0 num ancestral, recortado por overflow ou coberto), a ocorrência diz isso: o foco foi para algo que não aparece.
- **needs-review:** viewport instável (animação); mudança só fora da área do elemento (diferença de pixel não comprova indicador); mais paradas que o orçamento; elemento em iframe.
- **passed:** todas as paradas da página medidas, cada uma com mudança estável na área do elemento. Não avalia contraste do indicador (2.4.13, AAA).
- **not-applicable:** nenhuma parada de foco.

### Aplicabilidade

Páginas com elementos focáveis por Tab, no estado loaded.

### Exceções consideradas

- Diferença de pixel não comprova indicador; ausência de diferença num recorte não comprova ausência fora dele.
- Em campos de texto, o cursor de inserção pode ser a única mudança medida.

### Exige revisão manual

- Se a mudança medida é de fato percebida como indicador de foco.
- Contraste e tamanho do indicador (2.4.11/2.4.13) não são avaliados aqui.

### Referências

- [WCAG 2.2 — Compreendendo o critério 2.4.7 Foco visível](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html)

## `keyboard-menu` — Menu operável por teclado

Abre por teclado o menu detectado no M1 (gatilho de menu-open) e verifica se um item recebe foco por Tab ou por setas (foco composto).

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Crítica
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 2.1.1 (A)
- **Família:** keyboard
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** 5.1.13
- **Versão da regra:** 1.0.1
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Tab até o gatilho (até 150 vezes); Enter e, se preciso, Espaço; confirma a abertura (aria-expanded="true" ou região controlada visível); procura um item da região por Tab, seta para baixo ou seta para a direita. Executada em contexto descartável próprio, com a trava de navegação armada após o carregamento (navegações, janelas novas e requisições diferentes de GET/HEAD bloqueadas). Somente o documento principal; iframes não são inspecionados.

- **failed:** o menu não abre por teclado ou nenhum item é alcançável, **e** num ciclo completo de Tab nenhum destino do menu é alcançável por outro caminho.
- **needs-review:** barreira com alternativa possível (destinos alcançáveis em outro lugar, ou ciclo incompleto); abertura ambígua.
- **passed:** abre por teclado e um item recebe foco por Tab ou setas.
- **not-applicable:** nenhum gatilho de menu detectado.

### Aplicabilidade

Páginas com gatilho de menu detectado pelo M1 (botão com aria-expanded que controla navegação).

### Exceções consideradas

- Itens de menu com foco por setas (roving tabindex, aria-activedescendant) não precisam receber Tab.

### Exige revisão manual

- Se as demais teclas do padrão (Escape, Home/End) funcionam; não são exigidas pelo 2.1.1.

### Referências

- [WCAG 2.2 — Compreendendo o critério 2.1.1 Teclado](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html)
- [WAI-ARIA APG — Menu Button](https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/)

## `keyboard-modal` — Diálogo operável por teclado

Abre por teclado o diálogo detectado no M1 (gatilho de modal-open) e verifica nome, entrada do foco, contenção, saída por teclado e retorno do foco.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 2.1.2 (A), 2.4.3 (A), 4.1.2 (A)
- **Família:** keyboard
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** 5.1.4, 5.1.6
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Tab até o gatilho (até 150 vezes), Enter (e Espaço). Com o diálogo aberto: nome acessível; foco dentro do diálogo; Tab repetido (contenção se modal); Escape ou controle de fechar focado com Enter; foco de volta ao gatilho. Executada em contexto descartável próprio, com a trava de navegação armada após o carregamento (navegações, janelas novas e requisições diferentes de GET/HEAD bloqueadas). Somente o documento principal; iframes não são inspecionados.

- **needs-review:** não abre por teclado; diálogo sem nome; foco não entra; foco escapa de diálogo modal; sem saída por Escape nem controle de fechar (indício de armadilha: saída não padrão informada não é descartável); foco não volta ao gatilho.
- **passed:** abre por teclado, tem nome, o foco entra, há saída por teclado e o foco volta ao gatilho.
- **not-applicable:** nenhum gatilho de diálogo detectado.
- **failed:** não usado nesta versão.

### Aplicabilidade

Páginas com gatilho de diálogo detectado pelo M1.

### Exceções consideradas

- Diálogo não modal não precisa conter o foco.
- Nome do diálogo: o axe trata aria-dialog-name como boa prática.

### Exige revisão manual

- Se o conteúdo do diálogo é operável por teclado e se a ordem dentro dele faz sentido.

### Referências

- [WCAG 2.2 — Compreendendo o critério 2.1.2 Sem bloqueio do teclado](https://www.w3.org/WAI/WCAG22/Understanding/no-keyboard-trap.html)
- [WAI-ARIA APG — Dialog (Modal)](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)

## `keyboard-skip-link` — Link para pular blocos funciona por teclado

Procura um link de salto entre as primeiras paradas de foco, ativa com Enter e verifica se a navegação por Tab continua a partir do alvo.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Moderada
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 2.4.1 (A)
- **Família:** keyboard
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** 5.7.11, 5.7.12
- **Versão da regra:** 1.0.1
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Entre as 3 primeiras paradas de Tab, procura link com href="#…". Ativa com Enter, pressiona Tab e verifica a continuidade: a nova parada deve estar dentro do alvo ou depois dele na ordem do documento. Executada em contexto descartável próprio, com a trava de navegação armada após o carregamento (navegações, janelas novas e requisições diferentes de GET/HEAD bloqueadas). Somente o documento principal; iframes não são inspecionados.

- **failed:** link de salto quebrado (alvo inexistente ou sem continuidade) e a página não expõe outro mecanismo de salto (região main nem cabeçalhos).
- **needs-review:** link quebrado, mas há main ou cabeçalhos; nenhum link de salto (2.4.1 pode ser atendido por cabeçalhos ou landmarks).
- **passed:** o alvo existe e o Tab continua a partir dele.

### Aplicabilidade

Toda página HTML carregada, no estado loaded.

### Exceções consideradas

- 2.4.1 pode ser atendido por cabeçalhos, landmarks ou outros mecanismos além do link de salto.

### Exige revisão manual

- Se os mecanismos existentes (cabeçalhos, landmarks) de fato permitem pular os blocos repetidos.

### Referências

- [WCAG 2.2 — Compreendendo o critério 2.4.1 Ignorar blocos](https://www.w3.org/WAI/WCAG22/Understanding/bypass-blocks.html)

## `keyboard-traversal` — Navegação por Tab e indícios de armadilha

Percorre a página com Tab e registra a sequência de foco, indícios de armadilha e elementos interativos que não recebem foco. Não reprova nesta versão: barreiras e alternativas não são descartáveis automaticamente.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Crítica
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 2.1.1 (A), 2.1.2 (A)
- **Família:** keyboard
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** 5.1.6, 5.1.13
- **Versão da regra:** 1.0.1
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Tab até 150 vezes a partir do início do documento. Executada em contexto descartável próprio, com a trava de navegação armada após o carregamento (navegações, janelas novas e requisições diferentes de GET/HEAD bloqueadas). Somente o documento principal; iframes não são inspecionados.

- **needs-review:** ciclo de foco que não inclui o início nem o fim do documento e do qual Shift+Tab, Escape e setas não saem (indício de armadilha; o critério 2.1.2 admite saída não padrão informada ao usuário, que o método não descarta); orçamento esgotado (não demonstra inacessibilidade); candidatos a 2.1.1 — papel interativo sem foco fora de widget composto, ou elemento com ouvinte de clique e cursor de ponteiro sem foco (ouvintes são candidatos, não prova).
- **passed:** a sequência volta ao início dentro do orçamento, sem indícios. Não prova que todo o conteúdo é operável por teclado.
- **not-applicable:** nenhum elemento focável.
- **failed:** não usado nesta versão.

### Aplicabilidade

Toda página HTML carregada, no estado loaded.

### Exceções consideradas

- Contenção de foco em diálogo modal com saída por teclado não é armadilha.
- Itens de widgets compostos (menu, listbox, toolbar, grid, tablist, tree, radiogroup) usam foco por setas ou aria-activedescendant e não precisam receber Tab.
- Funções que dependem do caminho do movimento (2.1.1, exceção) não são distinguidas.

### Exige revisão manual

- Se todas as funções estão disponíveis por teclado (o método só vê o que recebe foco).
- Se um ciclo de foco é armadilha ou contenção legítima, e se há instrução para sair.

### Referências

- [WCAG 2.2 — Compreendendo o critério 2.1.1 Teclado](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html)
- [WCAG 2.2 — Compreendendo o critério 2.1.2 Sem bloqueio do teclado](https://www.w3.org/WAI/WCAG22/Understanding/no-keyboard-trap.html)

## `layout-forced-colors` — Cores forçadas (revisão)

Cores forçadas (revisão)

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** Boa prática (sem critério WCAG; fora da cobertura WCAG)
- **Critérios WCAG 2.2 (nível oficial):** —
- **Família:** layout
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** nenhum item (ver docs/mapeamento-nbr.md)
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Inventaria controles e ícones em forced-colors: active. Não julga WCAG nem legibilidade automaticamente; sempre revisão se houver candidatos.

### Aplicabilidade

Documento principal no estado loaded; condições efetivas registradas na reprodução.

### Exceções consideradas

- Frames e shadow DOM não são inspecionados por este método. Casos ambíguos exigem revisão.

### Exige revisão manual

- Aprovação limitada ao procedimento e à amostra observados; não declara conformidade integral.

### Referências

- [WCAG 2.2 — 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

## `layout-nontext-contrast` — Contraste dos limites de campos

Contraste dos limites de campos

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.4.11 (AA)
- **Família:** layout
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.11.4
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Mede borda/fundo de campos e fundo adjacente com cores sólidas opacas (até 100 controles). Revisão humana nesta versão: sempre needs-review quando há controles, com as razões medidas como evidência; contraste baixo, gradientes, transparência, sombra, imagens, botões e aparência do navegador são apontados como indícios. Razão ≥ 3:1 no modelo simples não é aprovação.

### Aplicabilidade

Documento principal no estado loaded; condições efetivas registradas na reprodução.

### Exceções consideradas

- Frames e shadow DOM não são inspecionados por este método. Casos ambíguos exigem revisão.

### Exige revisão manual

- Aprovação limitada ao procedimento e à amostra observados; não declara conformidade integral.

### Referências

- [WCAG 2.2 — 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

## `layout-orientation` — Apresentação em retrato e paisagem

Apresentação em retrato e paisagem

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.3.4 (AA)
- **Família:** layout
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.10.3
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Compara visibilidade de main (ou body) e transformação em duas proporções, com captura de cada uma. Revisão humana nesta versão: sempre needs-review, com as medições e indícios de bloqueio como evidência; a essencialidade e o suporte real à rotação exigem julgamento. Não prova suporte a sensores ou rotação física.

### Aplicabilidade

Documento principal no estado loaded; condições efetivas registradas na reprodução.

### Exceções consideradas

- Frames e shadow DOM não são inspecionados por este método. Casos ambíguos exigem revisão.

### Exige revisão manual

- Aprovação limitada ao procedimento e à amostra observados; não declara conformidade integral.

### Referências

- [WCAG 2.2 — 1.3.4](https://www.w3.org/WAI/WCAG22/Understanding/orientation.html)

## `layout-reduced-motion` — Redução de movimento (revisão)

Redução de movimento (revisão)

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 2.3.3 (AAA)
- **Família:** layout
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.15.2
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Inventaria animações ativas com preferência reduce. Não dispara interações e não demonstra 2.3.3: sempre revisão, inclusive sem animação observada. Fora da cobertura conclusiva.

### Aplicabilidade

Documento principal no estado loaded; condições efetivas registradas na reprodução.

### Exceções consideradas

- Frames e shadow DOM não são inspecionados por este método. Casos ambíguos exigem revisão.

### Exige revisão manual

- Aprovação limitada ao procedimento e à amostra observados; não declara conformidade integral.

### Referências

- [WCAG 2.2 — 2.3.3](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html)

## `layout-reflow` — Reflow a 320 CSS px

Reflow a 320 CSS px

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.4.10 (AA)
- **Família:** layout
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** 5.10.4
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Mede texto e rolagem a 320×256. Reprova texto comum sem quebra que exige rolagem nos dois eixos, fora de tabelas/código. Corte, outras causas e exceções são revisão. Amostra máxima 1500 blocos; fluxo vertical apenas.

### Aplicabilidade

Documento principal no estado loaded; condições efetivas registradas na reprodução.

### Exceções consideradas

- Frames e shadow DOM não são inspecionados por este método. Casos ambíguos exigem revisão.

### Exige revisão manual

- Aprovação limitada ao procedimento e à amostra observados; não declara conformidade integral.

### Referências

- [WCAG 2.2 — 1.4.10](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)

## `layout-text-resize` — Redimensionamento: aproximação de layout (revisão)

Redimensionamento: aproximação de layout (revisão)

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.4.4 (AA)
- **Família:** layout
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.12.7
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Observa corte em viewport reduzido com DPR 2. Não altera nem comprova escala real do texto; nunca aprova/reprova. Requer conferência manual com zoom real a 200%.

### Aplicabilidade

Documento principal no estado loaded; condições efetivas registradas na reprodução.

### Exceções consideradas

- Frames e shadow DOM não são inspecionados por este método. Casos ambíguos exigem revisão.

### Exige revisão manual

- Aprovação limitada ao procedimento e à amostra observados; não declara conformidade integral.

### Referências

- [WCAG 2.2 — 1.4.4](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html)

## `layout-text-spacing` — Espaçamento de texto

Espaçamento de texto

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.4.12 (AA)
- **Família:** layout
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** 5.12.1, 5.12.2, 5.12.3, 5.12.4
- **Versão da regra:** 1.1.1
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Aplica line-height 1.5, margem após parágrafos 2em, letter-spacing .12em e word-spacing .16em. Compara cortes de texto antes/depois e verifica aplicação real. Corte novo em texto comum sem alternativa é falha; truncamento deliberado, scripts e aplicação incompleta são revisão. Até 1500 blocos; até 5% dos blocos sem os valores (estilo do site com prioridade) não invalidam a medição.

### Aplicabilidade

Documento principal no estado loaded; condições efetivas registradas na reprodução.

### Exceções consideradas

- Frames e shadow DOM não são inspecionados por este método. Casos ambíguos exigem revisão.

### Exige revisão manual

- Aprovação limitada ao procedimento e à amostra observados; não declara conformidade integral.

### Referências

- [WCAG 2.2 — 1.4.12](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html)

## `media-autoplay-audio` — Áudio que inicia automaticamente (revisão)

Observa por 5 segundos, sem interação, elementos audio e video e registra indícios de reprodução potencialmente audível e os controles encontrados, para revisão humana.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.4.2 (A)
- **Família:** media
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.14.7
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

No estado loaded, sem interação, coleta a cada 500 ms durante 5 s: paused, currentTime, muted, volume e o atributo autoplay de cada <audio>/<video> do documento principal. A política de autoplay do navegador fica registrada em environment.autoplayPolicy.

- **needs-review:** há mídia no escopo, mesmo sem reprodução observada. Destaca reprodução sem mudo com volume > 0 por mais de 3 s e autoplay declarado que o navegador bloqueou, junto dos controles (atributo controls).
- Os dados são indícios de reprodução potencialmente audível: não comprovam trilha sonora, som efetivo nem ausência de mecanismo de pausa.
- **not-applicable:** nenhum audio ou video no documento principal (Web Audio e iframes não são avaliados). **not-verified:** falha de leitura. Nunca passed nem failed.

### Aplicabilidade

Páginas com audio ou video nativos, no estado loaded.

### Exceções consideradas

- Áudio de até 3 segundos.
- Mecanismo de pausa, parada ou volume independente atende ao critério.

### Exige revisão manual

- Se há som audível, por quanto tempo, e se existe mecanismo de pausa/parada/volume no início da página.
- O navegador de teste bloqueia autoplay com som sem gesto do usuário; navegadores reais podem se comportar diferente.
- Som por Web Audio API, em iframes ou iniciado após a janela de observação não é detectado.

### Referências

- [WCAG 2.2 — Compreendendo o critério 1.4.2 Controle de áudio](https://www.w3.org/WAI/WCAG22/Understanding/audio-control.html)

## `media-captions` — Legendas em mídia pré-gravada (revisão)

Inventaria elementos video e audio nativos e as faixas de legenda declaradas, para revisão humana. Legendas abertas (embutidas) não são detectáveis pelo DOM, então a regra nunca aprova.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Crítica
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.2.2 (A)
- **Família:** media
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** 5.14.2
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

No estado loaded, lista <video> e <audio> do documento principal e suas <track kind="captions|subtitles"> (srclang, label e se a faixa carregou).

- **needs-review:** há video ou audio. Destaca video sem track de legenda e legenda que não pôde ser lida. A presença de áudio no vídeo não é determinada.
- **not-applicable:** nenhum video ou audio nativo no documento principal (players em iframe não são inspecionados).
- **not-verified:** falha de leitura. Nunca passed nem failed.

### Aplicabilidade

Páginas com video ou audio nativos, no estado loaded.

### Exceções consideradas

- Mídia alternativa a texto, rotulada como tal, não precisa de legenda.
- Legendas abertas e soluções fora do elemento track existem e não são detectadas.
- Players embutidos por iframe (ex.: serviços de vídeo) ficam fora; o núcleo não se acopla a plataformas.

### Exige revisão manual

- Existência, sincronia e qualidade das legendas.
- Se o vídeo tem áudio.

### Referências

- [WCAG 2.2 — Compreendendo o critério 1.2.2 Legendas (pré-gravadas)](https://www.w3.org/WAI/WCAG22/Understanding/captions-prerecorded.html)

## `pointer-drag-alternative` — Alternativas ao arrastar (revisão)

Alternativas ao arrastar (revisão)

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 2.5.7 (AA)
- **Família:** pointer
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.8.13
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Procura draggable, papéis slider/scrollbar, cursor grab/move e listeners drag/dragstart/dragend via CDP. Candidatos exigem revisão da alternativa de ponteiro único; ausência não demonstra inaplicabilidade, retorna not-verified. Não executa arraste.

### Aplicabilidade

Documento principal no estado loaded; condições efetivas registradas na reprodução.

### Exceções consideradas

- Frames e shadow DOM não são inspecionados por este método. Casos ambíguos exigem revisão.

### Exige revisão manual

- Aprovação limitada ao procedimento e à amostra observados; não declara conformidade integral.

### Referências

- [WCAG 2.2 — 2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)

## `pointer-hover-focus` — Conteúdo adicional em hover ou foco

Conteúdo adicional em hover ou foco

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.4.13 (AA)
- **Família:** pointer
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.1.8, 5.1.9
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Até 20 gatilhos com aria-describedby/aria-controls. Observa conteúdo antes/depois de hover e foco, Escape, deslocamento ao conteúdo e permanência por 1s. Falta de Escape não prova ausência de outro mecanismo; desaparecimento exige revisar atraso, trajeto e validade da informação. Revisão humana nesta versão: conteúdo observado é needs-review, ausência de candidato é not-verified. Nunca ativa por clique.

### Aplicabilidade

Documento principal no estado loaded; condições efetivas registradas na reprodução.

### Exceções consideradas

- Frames e shadow DOM não são inspecionados por este método. Casos ambíguos exigem revisão.

### Exige revisão manual

- Aprovação limitada ao procedimento e à amostra observados; não declara conformidade integral.

### Referências

- [WCAG 2.2 — 1.4.13](https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html)

## `pointer-target-size` — Tamanho e espaçamento de alvos

Tamanho e espaçamento de alvos

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 2.5.8 (AA)
- **Família:** pointer
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.8.7
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Mede caixas de links/botões/controles (até 300). Calcula círculos de 24px para pequenos e distância a caixas dos demais; texto em linha e links equivalentes são tratados como candidatos a exceção. Revisão humana nesta versão: sempre needs-review quando há alvos, com as medidas como evidência; alvos pequenos sem espaçamento são indícios (área clicável real, essencialidade e aparência nativa exigem julgamento). Abaixo de 44px é só medida.

### Aplicabilidade

Documento principal no estado loaded; condições efetivas registradas na reprodução.

### Exceções consideradas

- Frames e shadow DOM não são inspecionados por este método. Casos ambíguos exigem revisão.

### Exige revisão manual

- Aprovação limitada ao procedimento e à amostra observados; não declara conformidade integral.

### Referências

- [WCAG 2.2 — 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
