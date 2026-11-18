# Mapeamento WCAG 2.2 → regras

> Gerado por `pnpm docs:gerar` a partir dos metadados das regras. Não edite à mão.

Fonte: https://www.w3.org/TR/WCAG22/ (Recomendação de 12 December 2024), tabela extraída em 2026-11-16, SHA-256 do documento `6e3c5fe397257cae509a2fb4752b73062cf8cbeb92c2cec618989b17e4cf7057`. Os links apontam para a âncora do critério na Recomendação, derivada do título oficial.

Critérios com ao menos uma regra: 36 de 86. **Isso não é cobertura de conformidade**: uma regra pode verificar só parte do critério, e regras de revisão humana nunca aprovam. Regras de boa prática e informativas não aparecem aqui (wcag vazio).

**NBR 17225:** a coluna lista os itens da ABNT NBR 17225:2025 que o Anexo C da norma liga ao critério (informativo). As regras relacionadas a cada item estão em `docs/mapeamento-nbr.md`.

| Critério | Nível | Título oficial (fonte) | Regras | NBR 17225 |
| --- | --- | --- | --- | --- |
| 1.1.1 | A | [Non-text Content](https://www.w3.org/TR/WCAG22/#non-text-content) | `axe-wcag` (conclusiva), `content-image-alternative` (conclusiva) | 5.2.1, 5.2.2, 5.2.3, 5.2.4, 5.2.5, 5.2.6, 5.9.16 |
| 1.2.1 | A | [Audio-only and Video-only (Prerecorded)](https://www.w3.org/TR/WCAG22/#audio-only-and-video-only-prerecorded) | sem regra no catálogo | 5.14.1, 5.14.3, 5.14.4 |
| 1.2.2 | A | [Captions (Prerecorded)](https://www.w3.org/TR/WCAG22/#captions-prerecorded) | `axe-wcag` (conclusiva), `media-captions` (revisão humana) | 5.14.2 |
| 1.2.3 | A | [Audio Description or Media Alternative (Prerecorded)](https://www.w3.org/TR/WCAG22/#audio-description-or-media-alternative-prerecorded) | sem regra no catálogo | 5.14.3, 5.14.4, 5.14.5 |
| 1.2.4 | AA | [Captions (Live)](https://www.w3.org/TR/WCAG22/#captions-live) | sem regra no catálogo | 5.14.9 |
| 1.2.5 | AA | [Audio Description (Prerecorded)](https://www.w3.org/TR/WCAG22/#audio-description-prerecorded) | sem regra no catálogo | 5.14.4, 5.14.5 |
| 1.2.6 | AAA | [Sign Language (Prerecorded)](https://www.w3.org/TR/WCAG22/#sign-language-prerecorded) | sem regra no catálogo | 5.14.6 |
| 1.2.7 | AAA | [Extended Audio Description (Prerecorded)](https://www.w3.org/TR/WCAG22/#extended-audio-description-prerecorded) | sem regra no catálogo | 5.14.5 |
| 1.2.8 | AAA | [Media Alternative (Prerecorded)](https://www.w3.org/TR/WCAG22/#media-alternative-prerecorded) | sem regra no catálogo | 5.14.3 |
| 1.2.9 | AAA | [Audio-only (Live)](https://www.w3.org/TR/WCAG22/#audio-only-live) | sem regra no catálogo | 5.14.10 |
| 1.3.1 | A | [Info and Relationships](https://www.w3.org/TR/WCAG22/#info-and-relationships) | `axe-wcag` (conclusiva), `content-heading-structure` (revisão humana), `content-landmarks` (revisão humana) | 5.3.1, 5.3.2, 5.3.5, 5.4.1, 5.4.2, 5.4.4, 5.4.5, 5.5.1, 5.5.2, 5.6.1, 5.6.2, 5.6.3, 5.6.5, 5.7.1, 5.7.2, 5.8.1, 5.8.2, 5.9.2, 5.9.3, 5.9.6, 5.12.8, 5.12.9, 5.13.4, 5.13.11, 5.13.12 |
| 1.3.2 | A | [Meaningful Sequence](https://www.w3.org/TR/WCAG22/#meaningful-sequence) | sem regra no catálogo | 5.10.2, 5.13.6 |
| 1.3.3 | A | [Sensory Characteristics](https://www.w3.org/TR/WCAG22/#sensory-characteristics) | sem regra no catálogo | 5.8.15, 5.10.1 |
| 1.3.4 | AA | [Orientation](https://www.w3.org/TR/WCAG22/#orientation) | `layout-orientation` (revisão humana) | 5.10.3 |
| 1.3.5 | AA | [Identify Input Purpose](https://www.w3.org/TR/WCAG22/#identify-input-purpose) | `axe-wcag` (conclusiva), `form-autocomplete` (revisão humana) | 5.9.8 |
| 1.3.6 | AAA | [Identify Purpose](https://www.w3.org/TR/WCAG22/#identify-purpose) | sem regra no catálogo | 5.4.1, 5.4.2, 5.4.3, 5.4.4, 5.13.9 |
| 1.4.1 | A | [Use of Color](https://www.w3.org/TR/WCAG22/#use-of-color) | `axe-wcag` (conclusiva), `dynamic-color-only` (revisão humana), `form-required` (revisão humana) | 5.11.1 |
| 1.4.2 | A | [Audio Control](https://www.w3.org/TR/WCAG22/#audio-control) | `axe-wcag` (conclusiva), `media-autoplay-audio` (revisão humana) | 5.14.7 |
| 1.4.3 | AA | [Contrast (Minimum)](https://www.w3.org/TR/WCAG22/#contrast-minimum) | `axe-wcag` (conclusiva) | 5.11.2, 5.11.3 |
| 1.4.4 | AA | [Resize Text](https://www.w3.org/TR/WCAG22/#resize-text) | `axe-wcag` (conclusiva), `content-zoom` (revisão humana), `layout-text-resize` (revisão humana) | 5.12.7, 5.13.5 |
| 1.4.5 | AA | [Images of Text](https://www.w3.org/TR/WCAG22/#images-of-text) | sem regra no catálogo | 5.2.5 |
| 1.4.6 | AAA | [Contrast (Enhanced)](https://www.w3.org/TR/WCAG22/#contrast-enhanced) | sem regra no catálogo | 5.11.2 |
| 1.4.7 | AAA | [Low or No Background Audio](https://www.w3.org/TR/WCAG22/#low-or-no-background-audio) | sem regra no catálogo | 5.14.8 |
| 1.4.8 | AAA | [Visual Presentation](https://www.w3.org/TR/WCAG22/#visual-presentation) | sem regra no catálogo | 5.12.1, 5.12.2, 5.12.5, 5.12.6, 5.12.7 |
| 1.4.9 | AAA | [Images of Text (No Exception)](https://www.w3.org/TR/WCAG22/#images-of-text-no-exception) | sem regra no catálogo | 5.2.5 |
| 1.4.10 | AA | [Reflow](https://www.w3.org/TR/WCAG22/#reflow) | `layout-reflow` (conclusiva) | 5.10.4, 5.12.6, 5.13.5 |
| 1.4.11 | AA | [Non-text Contrast](https://www.w3.org/TR/WCAG22/#non-text-contrast) | `layout-nontext-contrast` (revisão humana) | 5.11.4, 5.11.5, 5.11.6 |
| 1.4.12 | AA | [Text Spacing](https://www.w3.org/TR/WCAG22/#text-spacing) | `axe-wcag` (conclusiva), `layout-text-spacing` (conclusiva) | 5.12.1, 5.12.2, 5.12.3, 5.12.4 |
| 1.4.13 | AA | [Content on Hover or Focus](https://www.w3.org/TR/WCAG22/#content-on-hover-or-focus) | `pointer-hover-focus` (revisão humana) | 5.1.7, 5.1.8, 5.1.9 |
| 2.1.1 | A | [Keyboard](https://www.w3.org/TR/WCAG22/#keyboard) | `axe-wcag` (conclusiva), `keyboard-menu` (conclusiva), `keyboard-traversal` (conclusiva) | 5.1.5, 5.1.12, 5.1.13, 5.1.15 |
| 2.1.2 | A | [No Keyboard Trap](https://www.w3.org/TR/WCAG22/#no-keyboard-trap) | `keyboard-modal` (conclusiva), `keyboard-traversal` (conclusiva) | 5.1.6 |
| 2.1.3 | AAA | [Keyboard (No Exception)](https://www.w3.org/TR/WCAG22/#keyboard-no-exception) | sem regra no catálogo | 5.1.5, 5.1.12, 5.1.15 |
| 2.1.4 | A | [Character Key Shortcuts](https://www.w3.org/TR/WCAG22/#character-key-shortcuts) | sem regra no catálogo | 5.1.10, 5.1.11 |
| 2.2.1 | A | [Timing Adjustable](https://www.w3.org/TR/WCAG22/#timing-adjustable) | `axe-wcag` (conclusiva), `dynamic-time-limits` (revisão humana) | 5.16.1, 5.16.2, 5.16.5, 5.16.6 |
| 2.2.2 | A | [Pause, Stop, Hide](https://www.w3.org/TR/WCAG22/#pause-stop-hide) | `axe-wcag` (conclusiva), `dynamic-moving-content` (revisão humana) | 5.15.1, 5.16.3 |
| 2.2.3 | AAA | [No Timing](https://www.w3.org/TR/WCAG22/#no-timing) | sem regra no catálogo | 5.16.1 |
| 2.2.4 | AAA | [Interruptions](https://www.w3.org/TR/WCAG22/#interruptions) | sem regra no catálogo | 5.16.4 |
| 2.2.5 | AAA | [Re-authenticating](https://www.w3.org/TR/WCAG22/#re-authenticating) | sem regra no catálogo | 5.16.5 |
| 2.2.6 | AAA | [Timeouts](https://www.w3.org/TR/WCAG22/#timeouts) | sem regra no catálogo | 5.16.6 |
| 2.3.1 | A | [Three Flashes or Below Threshold](https://www.w3.org/TR/WCAG22/#three-flashes-or-below-threshold) | sem regra no catálogo | 5.15.3, 5.15.4 |
| 2.3.2 | AAA | [Three Flashes](https://www.w3.org/TR/WCAG22/#three-flashes) | sem regra no catálogo | 5.15.3 |
| 2.3.3 | AAA | [Animation from Interactions](https://www.w3.org/TR/WCAG22/#animation-from-interactions) | `layout-reduced-motion` (revisão humana) | 5.15.2 |
| 2.4.1 | A | [Bypass Blocks](https://www.w3.org/TR/WCAG22/#bypass-blocks) | `axe-wcag` (conclusiva), `content-landmarks` (revisão humana), `keyboard-skip-link` (conclusiva) | 5.7.11, 5.7.12 |
| 2.4.2 | A | [Page Titled](https://www.w3.org/TR/WCAG22/#page-titled) | `axe-wcag` (conclusiva), `content-page-title` (conclusiva) | 5.13.1 |
| 2.4.3 | A | [Focus Order](https://www.w3.org/TR/WCAG22/#focus-order) | `keyboard-focus-order` (revisão humana), `keyboard-modal` (conclusiva) | 5.1.4 |
| 2.4.4 | A | [Link Purpose (In Context)](https://www.w3.org/TR/WCAG22/#link-purpose-in-context) | `axe-wcag` (conclusiva), `content-link-accessible-name` (conclusiva), `content-link-purpose` (revisão humana) | 5.7.3, 5.7.4, 5.7.6, 5.7.7, 5.7.8, 5.7.9, 5.7.10 |
| 2.4.5 | AA | [Multiple Ways](https://www.w3.org/TR/WCAG22/#multiple-ways) | sem regra no catálogo | 5.7.13 |
| 2.4.6 | AA | [Headings and Labels](https://www.w3.org/TR/WCAG22/#headings-and-labels) | `content-heading-structure` (revisão humana) | 5.3.2, 5.3.3, 5.3.5, 5.6.4, 5.8.3, 5.9.4 |
| 2.4.7 | AA | [Focus Visible](https://www.w3.org/TR/WCAG22/#focus-visible) | `keyboard-focus-visible` (conclusiva) | 5.1.1 |
| 2.4.8 | AAA | [Location](https://www.w3.org/TR/WCAG22/#location) | sem regra no catálogo | 5.7.14 |
| 2.4.9 | AAA | [Link Purpose (Link Only)](https://www.w3.org/TR/WCAG22/#link-purpose-link-only) | sem regra no catálogo | 5.2.2, 5.7.3, 5.7.5, 5.7.6, 5.7.7, 5.7.8 |
| 2.4.10 | AAA | [Section Headings](https://www.w3.org/TR/WCAG22/#section-headings) | sem regra no catálogo | 5.3.3, 5.3.4, 5.3.5, 5.6.4 |
| 2.4.11 | AA | [Focus Not Obscured (Minimum)](https://www.w3.org/TR/WCAG22/#focus-not-obscured-minimum) | `keyboard-focus-not-obscured` (conclusiva) | 5.1.2, 5.1.3 |
| 2.4.12 | AAA | [Focus Not Obscured (Enhanced)](https://www.w3.org/TR/WCAG22/#focus-not-obscured-enhanced) | sem regra no catálogo | 5.1.2 |
| 2.4.13 | AAA | [Focus Appearance](https://www.w3.org/TR/WCAG22/#focus-appearance) | sem regra no catálogo | 5.10.5, 5.11.6 |
| 2.5.1 | A | [Pointer Gestures](https://www.w3.org/TR/WCAG22/#pointer-gestures) | sem regra no catálogo | 5.8.12 |
| 2.5.2 | A | [Pointer Cancellation](https://www.w3.org/TR/WCAG22/#pointer-cancellation) | sem regra no catálogo | 5.8.11 |
| 2.5.3 | A | [Label in Name](https://www.w3.org/TR/WCAG22/#label-in-name) | `axe-wcag` (conclusiva) | 5.13.7 |
| 2.5.4 | A | [Motion Actuation](https://www.w3.org/TR/WCAG22/#motion-actuation) | sem regra no catálogo | 5.8.14, 5.9.16 |
| 2.5.5 | AAA | [Target Size (Enhanced)](https://www.w3.org/TR/WCAG22/#target-size-enhanced) | sem regra no catálogo | 5.8.6 |
| 2.5.6 | AAA | [Concurrent Input Mechanisms](https://www.w3.org/TR/WCAG22/#concurrent-input-mechanisms) | sem regra no catálogo | 5.1.14, 5.9.16 |
| 2.5.7 | AA | [Dragging Movements](https://www.w3.org/TR/WCAG22/#dragging-movements) | `pointer-drag-alternative` (revisão humana) | 5.8.13 |
| 2.5.8 | AA | [Target Size (Minimum)](https://www.w3.org/TR/WCAG22/#target-size-minimum) | `axe-wcag` (conclusiva), `pointer-target-size` (revisão humana) | 5.8.6, 5.8.7 |
| 3.1.1 | A | [Language of Page](https://www.w3.org/TR/WCAG22/#language-of-page) | `axe-wcag` (conclusiva), `content-page-language` (conclusiva) | 5.13.2 |
| 3.1.2 | AA | [Language of Parts](https://www.w3.org/TR/WCAG22/#language-of-parts) | `axe-wcag` (conclusiva) | 5.13.3 |
| 3.1.3 | AAA | [Unusual Words](https://www.w3.org/TR/WCAG22/#unusual-words) | sem regra no catálogo | 5.12.10 |
| 3.1.4 | AAA | [Abbreviations](https://www.w3.org/TR/WCAG22/#abbreviations) | sem regra no catálogo | 5.12.11 |
| 3.1.5 | AAA | [Reading Level](https://www.w3.org/TR/WCAG22/#reading-level) | sem regra no catálogo | 5.6.6, 5.12.12 |
| 3.1.6 | AAA | [Pronunciation](https://www.w3.org/TR/WCAG22/#pronunciation) | sem regra no catálogo | 5.12.13 |
| 3.2.1 | A | [On Focus](https://www.w3.org/TR/WCAG22/#on-focus) | sem regra no catálogo | 5.8.8, 5.8.9 |
| 3.2.2 | A | [On Input](https://www.w3.org/TR/WCAG22/#on-input) | sem regra no catálogo | 5.8.8, 5.8.10, 5.9.1, 5.9.14 |
| 3.2.3 | AA | [Consistent Navigation](https://www.w3.org/TR/WCAG22/#consistent-navigation) | sem regra no catálogo | 5.7.15 |
| 3.2.4 | AA | [Consistent Identification](https://www.w3.org/TR/WCAG22/#consistent-identification) | sem regra no catálogo | 5.7.5, 5.8.4, 5.8.5 |
| 3.2.5 | AAA | [Change on Request](https://www.w3.org/TR/WCAG22/#change-on-request) | sem regra no catálogo | 5.7.6, 5.8.8 |
| 3.2.6 | A | [Consistent Help](https://www.w3.org/TR/WCAG22/#consistent-help) | sem regra no catálogo | 5.7.16 |
| 3.3.1 | A | [Error Identification](https://www.w3.org/TR/WCAG22/#error-identification) | `form-errors` (revisão humana) | 5.9.9 |
| 3.3.2 | A | [Labels or Instructions](https://www.w3.org/TR/WCAG22/#labels-or-instructions) | `axe-wcag` (conclusiva), `form-accessible-name` (conclusiva), `form-required` (revisão humana) | 5.1.16, 5.9.2, 5.9.5, 5.9.7 |
| 3.3.3 | AA | [Error Suggestion](https://www.w3.org/TR/WCAG22/#error-suggestion) | `form-errors` (revisão humana) | 5.9.10 |
| 3.3.4 | AA | [Error Prevention (Legal, Financial, Data)](https://www.w3.org/TR/WCAG22/#error-prevention-legal-financial-data) | sem regra no catálogo | 5.9.11, 5.9.12 |
| 3.3.5 | AAA | [Help](https://www.w3.org/TR/WCAG22/#help) | sem regra no catálogo | 5.9.13 |
| 3.3.6 | AAA | [Error Prevention (All)](https://www.w3.org/TR/WCAG22/#error-prevention-all) | sem regra no catálogo | 5.9.11 |
| 3.3.7 | A | [Redundant Entry](https://www.w3.org/TR/WCAG22/#redundant-entry) | sem regra no catálogo | 5.9.15 |
| 3.3.8 | AA | [Accessible Authentication (Minimum)](https://www.w3.org/TR/WCAG22/#accessible-authentication-minimum) | `form-captcha` (revisão humana), `form-paste-password` (revisão humana) | 5.9.17, 5.9.18 |
| 3.3.9 | AAA | [Accessible Authentication (Enhanced)](https://www.w3.org/TR/WCAG22/#accessible-authentication-enhanced) | sem regra no catálogo | 5.9.17 |
| 4.1.2 | A | [Name, Role, Value](https://www.w3.org/TR/WCAG22/#name-role-value) | `axe-wcag` (conclusiva), `content-link-accessible-name` (conclusiva), `content-link-purpose` (revisão humana), `form-accessible-name` (conclusiva), `keyboard-modal` (conclusiva) | 5.4.5, 5.8.3, 5.9.1, 5.13.4, 5.13.10, 5.13.12, 5.13.13 |
| 4.1.3 | AA | [Status Messages](https://www.w3.org/TR/WCAG22/#status-messages) | `dynamic-status-messages` (revisão humana), `form-errors` (revisão humana) | 5.8.15, 5.13.8 |
