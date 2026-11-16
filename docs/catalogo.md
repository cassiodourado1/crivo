# Catálogo de regras

<!-- Arquivo gerado por `pnpm docs:gerar`. Não editar manualmente. -->

Contrato do findings.json: versão `0.1.0` (esquema em [findings.schema.json](findings.schema.json)).

Total de regras no catálogo de produção: **1**.

Resultados de regras informativas são descritivos: `observed` não é aprovação e
`not-observed` não é violação. Eles não entram em cobertura nem em nota.
Nenhum resultado automático equivale a declarar conformidade com a WCAG.

| ID | Título | Tipo | Automação | WCAG | Nível | Versão |
|---|---|---|---|---|---|---|
| `content-page-language` | Idioma primário da página declarado | assertion | conclusive-capable | 3.1.1 | A | 1.0.0 |

## `content-page-language` — Idioma primário da página declarado

Verifica se o elemento html declara, no atributo lang, uma etiqueta de idioma válida para que tecnologias assistivas e navegadores apliquem pronúncia, hifenização e tradução corretas.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Critérios WCAG:** 3.1.1 (nível A)
- **Severidade:** Grave
- **Família:** content
- **Confiança:** Alta
- **ABNT NBR 17225:** não mapeada (pendente de conferência no texto oficial)
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato do tipo:** passed, failed, needs-review, not-verified, not-applicable

### Método

Após o evento load, lê no DOM o atributo lang do elemento html (inclusive valores definidos por JavaScript até esse momento). O valor é analisado em Node: (1) ausente, vazio, "und" ou fora da sintaxe BCP 47 da RFC 5646 → failed; (2) etiqueta bem-formada cuja subtag primária é reconhecida pelos dados CLDR do ambiente (Intl.DisplayNames) → passed; (3) casos que a sintaxe não decide sozinha — espaços nas extremidades, etiquetas legadas, uso privado, códigos mul/mis/zxx e subtag primária não reconhecida pelo CLDR → needs-review. Falhas de leitura viram not-verified pelo motor; a regra não produz not-applicable.

### Aplicabilidade

Toda página HTML carregada com sucesso (Content-Type text/html ou application/xhtml+xml), em todos os viewports e estados.

### Exceções consideradas

- Nenhuma exceção normativa: o critério 3.1.1 se aplica a toda página web.
- O cabeçalho HTTP Content-Language e meta http-equiv="content-language" não são considerados. A especificação HTML os prevê como fallback (o meta é marcado como não conforme), mas a técnica suficiente documentada pelo W3C é o atributo lang (H57) e o suporte desses mecanismos em tecnologias assistivas não foi verificado neste projeto.
- xml:lang é ignorado: em documentos text/html ele não define o idioma sem o atributo lang.

### Exige revisão manual

- Se o idioma declarado corresponde ao idioma real predominante do conteúdo (ex.: lang="en" num site em português passa nesta regra, mas não atende ao critério).
- Partes da página em outro idioma (critério 3.1.2 Idioma das partes), não avaliado aqui.
- Etiquetas bem-formadas cuja subtag primária não é reconhecida pelo CLDR: confirmar no registro IANA.
- Página sem lang que declara o idioma só por Content-Language ou meta http-equiv é reportada como failed; avaliar caso a caso se a tecnologia assistiva usada determina o idioma corretamente.
- Documentos em iframes têm idioma próprio e não são avaliados por esta regra.

### Referências

- [WCAG 2.2 — Compreendendo o critério 3.1.1 Idioma da página (W3C)](https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html)
- [Técnica H57: Usar o atributo lang do elemento html (W3C)](https://www.w3.org/WAI/WCAG22/Techniques/html/H57)
- [RFC 5646 — Tags for Identifying Languages (BCP 47)](https://www.rfc-editor.org/rfc/rfc5646)
- [HTML Living Standard — atributos lang e xml:lang](https://html.spec.whatwg.org/multipage/dom.html#the-lang-and-xml:lang-attributes)
- [Registro IANA de subtags de idioma](https://www.iana.org/assignments/language-subtag-registry/language-subtag-registry)
