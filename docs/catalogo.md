# Catálogo de regras

<!-- Arquivo gerado por `pnpm docs:gerar`. Não editar manualmente. -->

Contrato do findings.json: versão `0.2.0` (esquema em [findings.schema.json](findings.schema.json)).

Total de regras no catálogo de produção: **13**.

Resultados de regras informativas são descritivos: `observed` não é aprovação e
`not-observed` não é violação. Eles não entram em cobertura nem em nota.
Nenhum resultado automático equivale a declarar conformidade com a WCAG.
Em regras avaliativas, `passed` significa que a verificação automatizada descrita
no método foi aprovada; não significa atendimento integral do critério WCAG citado.

| ID | Título | Tipo | Automação | Normativa | WCAG (nível) | Versão |
|---|---|---|---|---|---|---|
| `axe-best-practice` | Regras axe-core de boa prática | assertion | conclusive-capable | best-practice | — | 1.0.0 |
| `axe-wcag` | Regras axe-core WCAG A/AA | assertion | conclusive-capable | wcag | 21 critérios (ver seção) | 1.0.0 |
| `content-heading-structure` | Cabeçalhos e hierarquia (revisão) | assertion | human-review-required | wcag | 1.3.1 (A), 2.4.6 (AA) | 1.0.0 |
| `content-image-alternative` | Alternativa textual de imagens | assertion | conclusive-capable | wcag | 1.1.1 (A) | 1.0.0 |
| `content-landmarks` | Regiões (landmarks) e seus nomes (revisão) | assertion | human-review-required | wcag | 1.3.1 (A), 2.4.1 (A) | 1.0.0 |
| `content-link-accessible-name` | Links com nome acessível | assertion | conclusive-capable | wcag | 2.4.4 (A), 4.1.2 (A) | 1.0.0 |
| `content-link-purpose` | Propósito de links (revisão) | assertion | human-review-required | wcag | 2.4.4 (A), 4.1.2 (A) | 1.0.0 |
| `content-new-window` | Links que abrem nova janela sem aviso | informational | — | best-practice | — | 1.0.0 |
| `content-page-language` | Idioma primário da página declarado | assertion | conclusive-capable | wcag | 3.1.1 (A) | 1.2.0 |
| `content-page-title` | Título da página presente | assertion | conclusive-capable | wcag | 2.4.2 (A) | 1.0.0 |
| `content-zoom` | Ampliação e redimensionamento de texto (revisão) | assertion | human-review-required | wcag | 1.4.4 (AA) | 1.0.0 |
| `media-autoplay-audio` | Áudio que inicia automaticamente (revisão) | assertion | human-review-required | wcag | 1.4.2 (A) | 1.0.0 |
| `media-captions` | Legendas em mídia pré-gravada (revisão) | assertion | human-review-required | wcag | 1.2.2 (A) | 1.0.0 |

## `axe-best-practice` — Regras axe-core de boa prática

Executa as 27 regras de boa prática do axe-core 4.14.1 (sem deprecated/experimental). Fora da cobertura WCAG e de qualquer nota.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Moderada
- **Classificação normativa:** Boa prática (sem critério WCAG; fora da cobertura WCAG)
- **Critérios WCAG 2.2 (nível oficial):** —
- **Família:** axe
- **Confiança:** Alta
- **ABNT NBR 17225:** não mapeada (pendente de conferência no texto oficial)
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
- **ABNT NBR 17225:** não mapeada (pendente de conferência no texto oficial)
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

## `content-heading-structure` — Cabeçalhos e hierarquia (revisão)

Extrai o esboço de cabeçalhos calculado pelo navegador e aponta indícios (sem h1, mais de um h1, saltos de nível, cabeçalho sem nome) para revisão humana. Nenhuma contagem vira reprovação.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Moderada
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.3.1 (A), 2.4.6 (AA)
- **Família:** content
- **Confiança:** Média
- **ABNT NBR 17225:** não mapeada (pendente de conferência no texto oficial)
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Árvore de acessibilidade do Chromium no estado loaded: nós com papel heading e o nível efetivo (h1–h6 e role="heading" com aria-level).

- **needs-review:** sempre, com o esboço (até 60 cabeçalhos) como evidência e cada indício como ocorrência: nenhum cabeçalho; nenhum nível 1; mais de um nível 1; salto de nível ao descer (ex.: 2 → 4); cabeçalho sem nome.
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
- **ABNT NBR 17225:** não mapeada (pendente de conferência no texto oficial)
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Para cada img, input type="image" e [role="img"] (exceto svg e canvas) no estado loaded, cruza o DOM com a árvore de acessibilidade do Chromium (papel efetivo e nome calculado):

1. Não renderizada ou com aria-hidden no caminho → excluída (não exposta).
2. Exposta como imagem, nome calculado vazio e sem alt, aria-label ou aria-labelledby → **failed**.
3. Nome não vazio, não genérico e que não parece nome de arquivo → aprovada.
4. Nome genérico (imagem, foto, fotografia, figura, banner, logo, logotipo, ícone, icone, image, img, picture, photo, icon, graphic), nome de arquivo ou mais de 125 caracteres → **needs-review**.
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
- **ABNT NBR 17225:** não mapeada (pendente de conferência no texto oficial)
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Árvore de acessibilidade do Chromium no estado loaded: nós com papéis de região (main, navigation, banner, contentinfo, complementary, region, search, form).

- **needs-review:** sempre, com o mapa de regiões (papel e nome) como evidência e cada indício como ocorrência: nenhum main; mais de uma navigation e alguma sem nome; duas regiões com o mesmo papel e o mesmo nome (inclusive vazio).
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
- **ABNT NBR 17225:** não mapeada (pendente de conferência no texto oficial)
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Lê a árvore de acessibilidade calculada pelo Chromium (CDP Accessibility.getFullAXTree) no estado loaded: nós com papel link não ignorados, com o nome calculado pelo próprio navegador.

- **failed:** algum link exposto com nome calculado vazio.
- **passed:** todos os links expostos têm nome não vazio (o propósito não é avaliado).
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
- **ABNT NBR 17225:** não mapeada (pendente de conferência no texto oficial)
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Árvore de acessibilidade do Chromium no estado loaded: links expostos com nome não vazio cujo nome normalizado (minúsculas, sem pontuação final) está na lista de textos genéricos.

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
- **ABNT NBR 17225:** não mapeada (pendente de conferência no texto oficial)
- **Versão da regra:** 1.0.0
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
- **ABNT NBR 17225:** não mapeada (pendente de conferência no texto oficial)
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
- **ABNT NBR 17225:** não mapeada (pendente de conferência no texto oficial)
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Após o evento load, lê document.title e a presença de <title>. Depois de todas as páginas, compara os títulos da mesma execução (mesmo viewport e estado).

- **failed:** sem elemento title ou título vazio/só espaços.
- **needs-review:** título idêntico (após normalizar espaços) ao de outra página da execução; pode ser intencional.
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
- **ABNT NBR 17225:** não mapeada (pendente de conferência no texto oficial)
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

## `media-autoplay-audio` — Áudio que inicia automaticamente (revisão)

Observa por 5 segundos, sem interação, elementos audio e video e registra indícios de reprodução potencialmente audível e os controles encontrados, para revisão humana.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.4.2 (A)
- **Família:** media
- **Confiança:** Baixa
- **ABNT NBR 17225:** não mapeada (pendente de conferência no texto oficial)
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
- **ABNT NBR 17225:** não mapeada (pendente de conferência no texto oficial)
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
