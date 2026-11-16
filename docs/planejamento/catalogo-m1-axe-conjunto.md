# Anexo — conjunto de regras do axe-core 4.14.1 no M1

> Gerado a partir do pacote `axe-core@4.14.1` publicado no npm (licença MPL-2.0), em 16/11/2026, via `axe.getRules()`. Critérios a partir das tags `wcagNNN`. Níveis do WCAG 2.2 conforme o texto oficial (86 critérios).
> Regra de seleção: ver `catalogo-m1.md`, seção 4.2.

## Resumo

| Grupo | Quantidade |
|---|---|
| Regras do pacote | 105 |
| Selecionadas: WCAG A/AA | 64 |
| Selecionadas: boa prática | 27 |
| Excluídas | 14 (ver abaixo) |

**Excluídas:**
- AAA-only: `color-contrast-enhanced`, `identical-links-same-purpose`, `meta-refresh-no-exceptions`.
- Obsoletas (`wcag2a-obsolete`): `duplicate-id`, `duplicate-id-active`.
- `deprecated`: `aria-roledescription`, `audio-caption`, `focus-order-semantics`, `hidden-content`, `landmark-complementary-is-top-level`.
- `experimental`: `css-orientation-lock`, `p-as-heading`, `table-fake-caption`, `td-has-header`.

## WCAG A/AA — 64 regras

| Regra | Critério(s) |
|---|---|
| `area-alt` | 2.4.4, 4.1.2 |
| `aria-allowed-attr` | 4.1.2 |
| `aria-braille-equivalent` | 4.1.2 |
| `aria-command-name` | 4.1.2 |
| `aria-conditional-attr` | 4.1.2 |
| `aria-deprecated-role` | 4.1.2 |
| `aria-hidden-body` | 1.3.1, 4.1.2 |
| `aria-hidden-focus` | 4.1.2 |
| `aria-input-field-name` | 4.1.2 |
| `aria-meter-name` | 1.1.1 |
| `aria-progressbar-name` | 1.1.1 |
| `aria-prohibited-attr` | 4.1.2 |
| `aria-required-attr` | 4.1.2 |
| `aria-required-children` | 1.3.1 |
| `aria-required-parent` | 1.3.1 |
| `aria-roles` | 4.1.2 |
| `aria-tab-name` | 4.1.2 |
| `aria-toggle-field-name` | 4.1.2 |
| `aria-tooltip-name` | 4.1.2 |
| `aria-valid-attr-value` | 4.1.2 |
| `aria-valid-attr` | 4.1.2 |
| `autocomplete-valid` | 1.3.5 |
| `avoid-inline-spacing` | 1.4.12 |
| `blink` | 2.2.2 |
| `button-name` | 4.1.2 |
| `bypass` | 2.4.1 |
| `color-contrast` | 1.4.3 |
| `definition-list` | 1.3.1 |
| `dlitem` | 1.3.1 |
| `document-title` | 2.4.2 |
| `duplicate-id-aria` | 4.1.2 |
| `form-field-multiple-labels` | 3.3.2 |
| `frame-focusable-content` | 2.1.1 |
| `frame-title-unique` | 4.1.2 |
| `frame-title` | 4.1.2 |
| `html-has-lang` | 3.1.1 |
| `html-lang-valid` | 3.1.1 |
| `html-xml-lang-mismatch` | 3.1.1 |
| `image-alt` | 1.1.1 |
| `input-button-name` | 4.1.2 |
| `input-image-alt` | 1.1.1, 4.1.2 |
| `label-content-name-mismatch` | 2.5.3 |
| `label` | 4.1.2 |
| `link-in-text-block` | 1.4.1 |
| `link-name` | 2.4.4, 4.1.2 |
| `list` | 1.3.1 |
| `listitem` | 1.3.1 |
| `marquee` | 2.2.2 |
| `meta-refresh` | 2.2.1 |
| `meta-viewport` | 1.4.4 |
| `nested-interactive` | 4.1.2 |
| `no-autoplay-audio` | 1.4.2 |
| `object-alt` | 1.1.1 |
| `role-img-alt` | 1.1.1 |
| `scrollable-region-focusable` | 2.1.1 (2.1.3 AAA excluído no M1) |
| `select-name` | 4.1.2 |
| `server-side-image-map` | 2.1.1 |
| `summary-name` | 4.1.2 |
| `svg-img-alt` | 1.1.1 |
| `target-size` | 2.5.8 |
| `td-headers-attr` | 1.3.1 |
| `th-has-data-cells` | 1.3.1 |
| `valid-lang` | 3.1.2 |
| `video-caption` | 1.2.2 |

## Boa prática — 27 regras

Sem critério WCAG (nenhuma delas tem tag de critério). Fora da cobertura WCAG.

`accesskeys`, `aria-allowed-role`, `aria-dialog-name`, `aria-text`, `aria-treeitem-name`, `empty-heading`, `empty-table-header`, `frame-tested`, `heading-order`, `image-redundant-alt`, `label-title-only`, `landmark-banner-is-top-level`, `landmark-contentinfo-is-top-level`, `landmark-main-is-top-level`, `landmark-no-duplicate-banner`, `landmark-no-duplicate-contentinfo`, `landmark-no-duplicate-main`, `landmark-one-main`, `landmark-unique`, `meta-viewport-large`, `page-has-heading-one`, `presentation-role-conflict`, `region`, `scope-attr-valid`, `skip-link`, `tabindex`, `table-duplicate-name`

## Observações

- `scrollable-region-focusable` aparece com 2.1.1 (A) e 2.1.3 (AAA). No M1 só o 2.1.1 é reportado.
- `html-has-lang` e `html-lang-valid` podem se sobrepor a `content-page-language` (3.1.1). `valid-lang` avalia idioma das partes (3.1.2) e não deve ser agrupada automaticamente com a regra de idioma principal. Todos os resultados são preservados.
- `video-caption` se sobrepõe a `media-captions`; `no-autoplay-audio` a `media-autoplay-audio`; `link-name` a `content-link-accessible-name`; `image-alt` e correlatas a `content-image-alternative`; `meta-viewport` a `content-zoom`.

Deduplicação exige mesma página, estado, viewport, elemento (incluindo frame/shadow root) e causa demonstrada; checkId pode diferir. Sobreposição temática não basta. A lista e a contagem acima são a extração registrada pelo autor da v2; esta revisão documental não reexecutou axe.getRules() nem verificou novamente o pacote. Tags e critérios originais, inclusive AAA, permanecem nos dados brutos, mesmo quando fora do escopo normativo reportado no M1.
