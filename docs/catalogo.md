# Catálogo de regras

<!-- Arquivo gerado por `pnpm docs:gerar`. Não editar manualmente. -->

Contrato do findings.json: versão `0.2.0` (esquema em [findings.schema.json](findings.schema.json)).

Total de regras no catálogo de produção: **3**.

Resultados de regras informativas são descritivos: `observed` não é aprovação e
`not-observed` não é violação. Eles não entram em cobertura nem em nota.
Nenhum resultado automático equivale a declarar conformidade com a WCAG.
Em regras avaliativas, `passed` significa que a verificação automatizada descrita
no método foi aprovada; não significa atendimento integral do critério WCAG citado.

| ID | Título | Tipo | Automação | Normativa | WCAG (nível) | Versão |
|---|---|---|---|---|---|---|
| `axe-best-practice` | Regras axe-core de boa prática | assertion | conclusive-capable | best-practice | — | 1.0.0 |
| `axe-wcag` | Regras axe-core WCAG A/AA | assertion | conclusive-capable | wcag | 21 critérios (ver seção) | 1.0.0 |
| `content-page-language` | Idioma primário da página declarado | assertion | conclusive-capable | wcag | 3.1.1 (A) | 1.2.0 |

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
