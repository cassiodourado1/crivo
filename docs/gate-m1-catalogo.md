> **SUBSTITUÍDA — NÃO USAR PARA IMPLEMENTAÇÃO.** Esta proposta antiga contém decisões revogadas, incluindo desativação de regras axe. A proposta atual está em `docs/planejamento/catalogo-m1.md` e no anexo `catalogo-m1-axe-conjunto.md`, no worktree `.claude/worktrees/step-0-implementation-analysis-a9e39c`. Consolidar esses documentos na branch de implementação antes de codificar. O catálogo atual ainda exige aprovação explícita.

# Gate M1 — catálogo de regras proposto

> **Situação: PROPOSTA, aguardando aprovação do supervisor.** Nenhuma regra deste
> documento foi codificada. Base: catálogo candidato de `docs/planejamento/prompts-do-agente.md`
> (linhas M1) e prompt do M1. Mapas WCAG conferidos contra os critérios da WCAG 2.2;
> IDs e tags do axe conferidos no pacote `axe-core@4.14.1`.

## 1. Resumo

| ID                             | Título                                      | kind          | automationLevel       | WCAG                 | Nível         |
| ------------------------------ | ------------------------------------------- | ------------- | --------------------- | -------------------- | ------------- |
| `axe-wcag`                     | Regras axe-core WCAG A/AA                   | assertion     | conclusive-capable    | conforme tags do axe | AA (inclui A) |
| `axe-best-practice` **(novo)** | Regras axe-core de boa prática              | assertion     | conclusive-capable    | —                    | best-practice |
| `content-page-title`           | Título da página presente                   | assertion     | conclusive-capable    | 2.4.2                | A             |
| `content-page-language`        | Idioma primário da página (já no M0, 1.1.0) | assertion     | conclusive-capable    | 3.1.1                | A             |
| `content-heading-structure`    | Cabeçalhos e hierarquia                     | assertion     | human-review-required | 1.3.1, 2.4.6         | A / AA        |
| `content-landmarks`            | Regiões (landmarks) e seus nomes            | assertion     | human-review-required | 1.3.1, 2.4.1         | A             |
| `content-image-alternative`    | Alternativa textual de imagens              | assertion     | conclusive-capable    | 1.1.1                | A             |
| `content-link-purpose`         | Nome acessível e propósito de links         | assertion     | conclusive-capable    | 2.4.4, 4.1.2         | A             |
| `content-new-window`           | Links que abrem nova janela sem aviso       | informational | —                     | — (contrato proíbe)  | —             |
| `content-zoom`                 | Bloqueio de ampliação no celular            | assertion     | conclusive-capable    | 1.4.4                | AA            |
| `media-captions`               | Legendas em vídeo pré-gravado               | assertion     | human-review-required | 1.2.2                | A             |
| `media-autoplay-audio`         | Áudio que inicia automaticamente            | assertion     | conclusive-capable    | 1.4.2                | A             |
| `content-image-of-text`        | Imagem de texto                             | assertion     | human-review-required | 1.4.5                | AA            |

Regras `human-review-required` nunca produzem `passed`: no máximo `needs-review`,
`not-applicable` ou `not-verified`, e ficam fora do denominador da cobertura
automatizável.

## 2. Detalhamento por regra

Em todas as regras: `not-verified` = falha técnica, de carregamento ou de estado
(atribuída pelo motor, com motivo). Nome acessível e papel são lidos da árvore de
acessibilidade **computada pelo Chromium** (CDP `Accessibility.getFullAXTree`), não
reimplementados. Elementos ocultos da árvore de acessibilidade são ignorados.

### `axe-wcag`

- **Método:** `@axe-core/playwright` com tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`,
  `wcag22aa`, por unidade (página × estado × viewport). **Uma unidade por página/estado/viewport**,
  não uma por regra do axe, para que as ~100 regras do axe não multipliquem a cobertura.
  Cada nó violado vira ocorrência (regra axe, impacto, tags, seletor, HTML truncado).
- **Status:** `failed` se houver violação; `needs-review` se houver só resultados
  `incomplete`; `passed` se não houver violação nem incompleto (= "o axe não encontrou
  violação nas regras que se aplicaram", nada além); `not-applicable` se nenhuma regra se aplicou.
- **Exceções:** regras sobrepostas às regras próprias são desligadas (seção 3).
- **Evidência mínima:** ID e versão da regra axe, tags, impacto, seletor, HTML truncado, mensagem do axe.

### `axe-best-practice` (ID novo — exige aprovação explícita)

- **Por que existe:** o prompt do M1 pede as tags `best-practice`, mas o catálogo só tem `axe-wcag`.
  Misturar boas práticas em `axe-wcag` faria violações não normativas parecerem falhas WCAG.
- **Método/status/evidência:** iguais a `axe-wcag`, só com a tag `best-practice`; `level: best-practice`, `wcag: []`.

### `content-page-title` — 2.4.2 (A)

- **Método:** lê `document.title` e a existência de `<title>` no `<head>` após o estado.
- **Status:** `failed` se não houver `<title>` ou se ele estiver vazio/só espaços;
  `needs-review` se o título for idêntico ao de outra página **amostrada** (comparação após
  todas as páginas carregarem); `passed` se presente, não vazio e único na amostra.
- **Exceções/limites:** se o título descreve o tema da página é revisão manual; `passed`
  não comprova título descritivo.
- **Evidência mínima:** valor do título (truncado), seletor `head > title`, páginas com título repetido.

### `content-page-language` — 3.1.1 (A)

Sem mudanças (versão 1.1.0, aprovada no M0).

### `content-heading-structure` — 1.3.1 (A), 2.4.6 (AA)

- **Método:** extrai o esboço de cabeçalhos (`h1`–`h6` e `role="heading"` com `aria-level`) da árvore de acessibilidade.
- **Indícios (`needs-review`):** nenhum cabeçalho; nenhum ou mais de um nível 1; salto de nível (ex.: h2 → h4);
  cabeçalho sem nome acessível.
- **Status:** `needs-review` com o esboço como evidência, inclusive sem indícios (a adequação é sempre humana);
  `not-verified`. Nunca `failed` nem `passed`.
- **Exceções:** múltiplos h1 e saltos podem ser legítimos; o catálogo proíbe reprovar pela contagem.
- **Evidência mínima:** esboço (nível, texto truncado, seletor) e lista de indícios.

### `content-landmarks` — 1.3.1, 2.4.1 (A)

- **Método:** lista as regiões da árvore de acessibilidade (main, navigation, banner, contentinfo, complementary, region, search, form nomeado).
- **Indícios (`needs-review`):** nenhum `main`; mais de um `main`; regiões do mesmo tipo repetidas sem nomes distintos;
  conteúdo relevante fora de qualquer região.
- **Status:** `needs-review` (com o mapa de regiões como evidência) ou `not-verified`. Nunca `failed`:
  a WCAG não exige landmarks — 2.4.1 pode ser atendido por cabeçalhos ou link de salto.
- **Evidência mínima:** mapa de regiões (papel, nome, seletor) e indícios.

### `content-image-alternative` — 1.1.1 (A)

- **Método:** na árvore de acessibilidade, `img`, `role="img"`, `input type=image`, `area` e `svg` com `role="img"`.
- **Status:**
  - `failed`: imagem exposta sem nome acessível e sem marcação de decorativa (`alt=""`, `role="presentation"/"none"`, `aria-hidden`);
  - `needs-review`: nome igual ao nome do arquivo, genérico ("imagem", "foto", "image", "logo"…), muito longo, ou
    `svg` sem papel com conteúdo gráfico;
  - `passed`: todas as imagens expostas têm nome ou estão marcadas como decorativas — **qualidade e
    adequação do texto não verificadas**;
  - `not-applicable`: nenhuma imagem.
- **Exceções:** decorativas com `alt=""`; imagens CSS de fundo e imagens dentro de iframes ficam fora (revisão manual).
- **Evidência mínima:** seletor, HTML truncado, nome computado, `src` truncado, motivo do indício.

### `content-link-purpose` — 2.4.4, 4.1.2 (A)

- **Método:** nós com papel `link` na árvore de acessibilidade.
- **Status:** `failed`: link sem nome acessível; `needs-review`: texto genérico isolado ("clique aqui",
  "saiba mais", "leia mais", "aqui", "mais", "link", "click here", "read more"…, lista documentada),
  pois o contexto pode atender a 2.4.4; `passed`: todos os links com nome não genérico (adequação do
  propósito não verificada); `not-applicable`: nenhum link.
- **Exceções:** 2.4.4 aceita o propósito determinado pelo contexto (parágrafo, item de lista, célula, cabeçalho).
- **Evidência mínima:** seletor, HTML truncado, nome computado, `href` truncado.

### `content-new-window` — informativa (boa prática)

- **Método:** links com `target="_blank"` (ou nome de janela diferente de `_self/_parent/_top`).
- **Status:** `observed`: há link que abre nova janela **sem** aviso no nome ou descrição acessível
  (ex.: "abre em nova aba"); `not-observed`: nenhum; `not-verified`.
- **Exceções:** não é violação WCAG; `observed` é informação, não reprovação. Fora de cobertura e nota.
- **Evidência mínima:** seletor, nome/descrição computados, `target`.

### `content-zoom` — 1.4.4 (AA)

- **Método:** só no viewport celular (modo móvel). Lê `<meta name="viewport">` e **mede o comportamento**:
  gesto de pinça sintético via CDP (`Input.synthesizePinchGesture`, fator 2) e leitura de `visualViewport.scale`.
- **Status:** `failed`: a escala não passa de ~1 após o gesto **e** o meta restringe (`user-scalable=no` ou
  `maximum-scale` < 2); `needs-review`: meta restringe, mas a medição não foi conclusiva; `passed`: a escala
  aumentou; `not-applicable`: viewport desktop (o meta não bloqueia o zoom do navegador desktop).
- **Exceções/limites:** iOS Safari ignora `user-scalable=no` e o Chrome Android tem opção de forçar zoom; o
  resultado vale para o Chromium emulado. A confiabilidade do gesto será validada na implementação; se não
  for confiável, a regra cai para `needs-review` baseado no meta (sem `failed`).
- **Evidência mínima:** conteúdo do meta viewport, escala medida antes/depois, limiar (2×).

### `media-captions` — 1.2.2 (A)

- **Método:** elementos `<video>` nativos; registra `<track kind="captions|subtitles">` presentes.
- **Status:** `needs-review` (há vídeo; a existência e a qualidade de legendas, inclusive abertas ou em outra
  solução, exigem revisão); `not-applicable` (nenhum `<video>`); `not-verified`.
- **Exceções:** vídeo sem áudio, mídia alternativa a texto (rotulada como tal), legendas abertas. Players embutidos
  por iframe (YouTube, Vimeo…) **não** são inspecionados — o núcleo não se acopla a plataformas.
- **Evidência mínima:** seletor, `src` truncado, tracks encontradas (kind, srclang, label).

### `media-autoplay-audio` — 1.4.2 (A)

- **Método:** após o estado, verifica `<audio>`/`<video>` com `paused=false`, `muted=false`, `volume>0`;
  lê `duration`. A política de autoplay do Chromium usada é registrada no ambiente.
- **Status:** `needs-review`: mídia tocando com som e duração > 3 s ou desconhecida (o mecanismo de
  pausa/volume exige verificação); `passed`: há mídia, mas nenhuma tocando com som na janela observada;
  `not-applicable`: nenhuma mídia; `not-verified`.
- **Exceções:** áudio de até 3 s; som gerado por Web Audio API não é detectado (limitação).
- **Evidência mínima:** seletor, `src` truncado, `muted`, `volume`, `duration`, `currentTime`.

### `content-image-of-text` — 1.4.5 (AA)

- **Problema:** não há método determinístico confiável sem OCR, e OCR/IA estão fora do escopo do núcleo.
- **Recomendação: adiar** (não implementar no M1). Alternativa, se o supervisor preferir: `human-review-required`
  que só lista imagens grandes com texto alternativo extenso como candidatas, sempre `needs-review`.

## 3. Deduplicação axe × regras próprias

A regra própria é a fonte. As regras axe abaixo são **desligadas** na execução de `axe-wcag`/`axe-best-practice`
(lista gravada no `findings.json` junto da versão do axe):

| Regra própria               | Regras axe desligadas (tags em axe-core 4.14.1)                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `content-page-language`     | `html-has-lang`, `html-lang-valid` (3.1.1) — `html-xml-lang-mismatch` continua ativa                          |
| `content-page-title`        | `document-title` (2.4.2)                                                                                      |
| `content-image-alternative` | `image-alt`, `role-img-alt`, `svg-img-alt`, `input-image-alt`, `area-alt` (1.1.1), `image-redundant-alt` (bp) |
| `content-link-purpose`      | `link-name` (2.4.4, 4.1.2)                                                                                    |
| `content-zoom`              | `meta-viewport` (1.4.4), `meta-viewport-large` (bp)                                                           |
| `media-captions`            | `video-caption` (1.2.2)                                                                                       |
| `media-autoplay-audio`      | `no-autoplay-audio` (1.4.2)                                                                                   |
| `content-heading-structure` | `heading-order`, `empty-heading`, `page-has-heading-one` (bp)                                                 |
| `content-landmarks`         | `landmark-one-main`, `region` e demais `landmark-*` (bp)                                                      |

## 4. Escopo do M1 que não é regra (para conhecimento)

- **Descoberta:** sitemap (`/sitemap.xml` e `robots.txt`) + links do menu principal; home + 4 a 7 páginas de
  modelos distintos, mesma origem; registro do método e das páginas omitidas. Volta a opção `--paginas n`.
- **Estados:** `loaded`, `menu-open`, `modal-open` e `form-validation`. Cada estado parte de um carregamento
  novo, em contexto novo (restauração garantida).
- **Isolamento após timeout (risco do M0):** se uma regra estourar o tempo, o contexto é descartado e recriado
  para as regras seguintes do mesmo estado.
- **Sites públicos de validação:** o aceite pede dois sites reais; preciso que você os indique.

## 5. Decisões pedidas ao supervisor

1. Aprovar `axe-best-practice` como ID novo (ou manter boas práticas fora do M1).
2. Aprovar a deduplicação da seção 3 (desligar regras axe sobrepostas).
3. `content-image-of-text`: adiar (recomendado) ou implementar como lista de candidatas.
4. Nível de regras com critérios A e AA (`content-heading-structure`): manter um único `level` (o mais alto, AA) ou
   mudar o contrato para nível por critério — isso exige `schemaVersion` 0.2.0.
5. Estado `form-validation`: somente `form.reportValidity()` (validação nativa, **sem submissão**), e `not-verified`
   quando a validação depender de JavaScript da página. Aprovar ou excluir o estado.
6. Licença: `axe-core` e `@axe-core/playwright` são **MPL-2.0** (copyleft por arquivo). São compatíveis com o
   projeto MIT quando usados sem modificação, mas viram dependência de produção. Aprovar.
7. Indicar os dois sites públicos para a validação do aceite.
