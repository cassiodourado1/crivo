# Mapeamento eMAG 3.1 → regras

> Gerado por `pnpm docs:gerar` a partir de `packages/packs/src/educacao/emag.ts`. Não edite à mão.

Fonte oficial: eMAG 3.1 (abril de 2014), https://emag.governoeletronico.gov.br/, conferida em 2026-11-17. A coluna WCAG traz os critérios da WCAG 2.0 citados no texto oficial de cada recomendação; a base técnica do produto é a WCAG 2.2.

**Cobertura** (classificação do catálogo M6; painel derivado, sem duplicar unidades de verificação):

- **Real:** regra conclusiva verifica tudo o que o texto oficial da recomendação exige, inclusive a técnica pedida, no procedimento e na amostra observados. Nenhuma recomendação atende a esse critério hoje.
- **Parcial:** cobre parte da recomendação ou só casos específicos.
- **Manual:** só regra de revisão humana ou observação informativa.
- **Ausente:** sem regra.

Catálogo de produção: 0 real, 22 parcial, 11 manual e 12 ausente. Com o pacote educacional (`--pacote educacao`): 0 real, 23 parcial, 14 manual e 8 ausente.

Não é nota nem percentual de conformidade com o eMAG; nenhuma linha declara a recomendação atendida.

**Revisão técnica (2026-11-18):** a classificação proposta no catálogo do M6 (D5) foi confrontada com o texto oficial e com os métodos reais das regras. As cinco recomendações antes classificadas como "real" (1.5, 3.1, 4.1, 6.1 e 6.2) passaram a "parcial", com o limite registrado em cada linha. Relação com regra não é conformidade. A classificação continua sujeita a revisão por especialista.

| Rec. | Título | WCAG 2.0 citada | Regras do catálogo | Cobertura | Com o pacote educacional |
| --- | --- | --- | --- | --- | --- |
| 1.1 | Respeitar os Padrões Web | 4.1.1, 4.1.2 | axe (ARIA, nomes), form-accessible-name (C) | Parcial (sem validação de HTML; 4.1.1 removido na 2.2) | — |
| 1.2 | Organizar o código HTML de forma lógica e semântica | 1.3.1 | axe (listas, tabelas), content-heading-structure (H), content-landmarks (H) | Parcial | — |
| 1.3 | Utilizar corretamente os níveis de cabeçalho | 1.3.1, 2.4.10 | content-heading-structure (H) | Manual | — |
| 1.4 | Ordenar de forma lógica e intuitiva a leitura e tabulação | 1.3.2, 2.4.3 | keyboard-focus-order (H) | Manual | — |
| 1.5 | Fornecer âncoras para ir direto a um bloco de conteúdo | 2.4.1 | keyboard-skip-link (C), axe bypass | Parcial (revisão técnica: verifica se há mecanismo de salto que funciona (2.4.1, aceita alternativas); não verifica se o primeiro link leva ao conteúdo, a barra de acessibilidade nem os atalhos accesskey pedidos no texto oficial) | — |
| 1.6 | Não utilizar tabelas para diagramação | 1.3.1 | — | Ausente | — |
| 1.7 | Separar links adjacentes | 1.3.1 | — | Ausente | — |
| 1.8 | Dividir as áreas de informação | 3.2.3 | content-landmarks (H) | Manual | — |
| 1.9 | Não abrir novas instâncias sem a solicitação do usuário | 3.2.5 | content-new-window (informativa) | Manual | — |
| 2.1 | Disponibilizar todas as funções da página via teclado | 2.1.1, 2.1.2 | keyboard-traversal (C), keyboard-menu (C), keyboard-modal (C) | Parcial (amostra de paradas e estados) | — |
| 2.2 | Garantir que os objetos programáveis sejam acessíveis | 2.1.1, 2.1.2 | keyboard-traversal (C) | Manual | — |
| 2.3 | Não criar páginas com atualização automática periódica | 3.2.5 | dynamic-time-limits (H), axe meta-refresh | Parcial (só `meta refresh`) | — |
| 2.4 | Não utilizar redirecionamento automático de páginas | 3.2.5 | axe meta-refresh | Parcial (só `meta refresh` com atraso) | — |
| 2.5 | Fornecer alternativa para modificar limite de tempo | 2.2.1 | dynamic-time-limits (H) | Manual | — |
| 2.6 | Não incluir situações com intermitência de tela | 2.3.1 | — | Ausente | — |
| 2.7 | Assegurar o controle do usuário sobre as alterações temporais do conteúdo | 2.2.2 | dynamic-moving-content (H), axe marquee/blink | Parcial | — |
| 3.1 | Identificar o idioma principal da página | 3.1.1 | content-page-language (C), axe html-has-lang | Parcial (revisão técnica: verifica presença e sintaxe do lang; se o idioma declarado corresponde ao conteúdo é revisão humana) | — |
| 3.2 | Informar mudança de idioma no conteúdo | 3.1.2 | axe valid-lang | Parcial (valida a marcação existente; não detecta trecho sem marcação) | — |
| 3.3 | Oferecer um título descritivo e informativo à página | 2.4.2 | content-page-title (C) | Parcial (presença e repetição; "descritivo" é humano) | — |
| 3.4 | Informar o usuário sobre sua localização na página | 2.4.8 | — | Ausente | — |
| 3.5 | Descrever links clara e sucintamente | 2.4.4, 2.4.9 | content-link-accessible-name (C), content-link-purpose (H) | Parcial | — |
| 3.6 | Fornecer alternativa em texto para as imagens do sítio | 1.1.1 | content-image-alternative (C), axe image-alt | Parcial (presença e nomes genéricos; adequação é humana) | — |
| 3.7 | Utilizar mapas de imagem de forma acessível | 1.1.1 | axe area-alt | Parcial | — |
| 3.8 | Disponibilizar documentos em formatos acessíveis | sem correspondência | — | Ausente (regra E1 proposta) | Manual: E1 edu-documento-pdf (H, com --inspecionar-pdf) |
| 3.9 | Em tabelas, utilizar títulos e resumos de forma apropriada | 1.3.1 | — | Ausente | Parcial: E6 edu-tabela-cabecalhos (C: cabeçalhos; título por revisão) |
| 3.10 | Associar células de dados às células de cabeçalho | 1.3.1 | axe td-headers-attr, th-has-data-cells | Parcial | Parcial: E6 edu-tabela-cabecalhos (C) e axe |
| 3.11 | Garantir a leitura e compreensão das informações | 3.1.5 | — | Ausente (AAA, fora do escopo) | — |
| 3.12 | Disponibilizar uma explicação para siglas, abreviaturas e palavras incomuns | 3.1.3, 3.1.4 | — | Ausente (AAA, fora do escopo) | — |
| 4.1 | Oferecer contraste mínimo entre plano de fundo e primeiro plano | 1.4.3 | axe color-contrast | Parcial (revisão técnica: o axe mede texto com cores computáveis (limiar 4,5:1 e 3:1 para texto grande); texto sobre imagem, degradê ou transparência vai para revisão, e texto dentro de imagem não é medido) | — |
| 4.2 | Não utilizar apenas cor ou outras características sensoriais para diferenciar elementos | 1.3.3, 1.4.1 | dynamic-color-only (H), axe link-in-text-block | Parcial | — |
| 4.3 | Permitir redimensionamento sem perda de funcionalidade | 1.4.4 | content-zoom (H), layout-text-resize (H), axe meta-viewport | Parcial (bloqueio de zoom é conclusivo; perda de conteúdo é humana) | — |
| 4.4 | Possibilitar que o elemento com foco seja visualmente evidente | 2.4.7 | keyboard-focus-visible (C) | Parcial (até 40 paradas) | — |
| 5.1 | Fornecer alternativa para vídeo | 1.2.1, 1.2.2, 1.2.6, 1.2.8 | media-captions (H), axe video-caption | Manual | Manual: media-captions (H) e E4 edu-video-incorporado (H) |
| 5.2 | Fornecer alternativa para áudio | 1.2.1, 1.2.2, 1.2.6 | — | Ausente | — |
| 5.3 | Oferecer audiodescrição para vídeo pré-gravado | 1.2.3, 1.2.5, 1.2.7 | — | Ausente | Manual: E4 edu-video-incorporado (H) |
| 5.4 | Fornecer controle de áudio para som | 1.4.2 | media-autoplay-audio (H), axe no-autoplay-audio | Manual | — |
| 5.5 | Fornecer controle de animação | 2.2.2 | dynamic-moving-content (H), layout-reduced-motion (H), axe marquee/blink | Parcial | — |
| 6.1 | Fornecer alternativa em texto para os botões de imagem de formulários | 1.1.1 | axe input-image-alt | Parcial (revisão técnica: verifica presença de texto alternativo em botões de imagem; se o texto descreve a função é revisão humana (mesmo critério da 3.6)) | — |
| 6.2 | Associar etiquetas aos seus campos | 1.3.1 | form-accessible-name (C), axe label | Parcial (revisão técnica: verifica nome acessível do campo, que também pode vir de aria-label ou title; o texto oficial pede LABEL associado por for/id, o que as regras não exigem) | — |
| 6.3 | Estabelecer uma ordem lógica de navegação | 2.4.3 | keyboard-focus-order (H) | Manual | — |
| 6.4 | Não provocar automaticamente alteração no contexto | 3.2.2 | — | Ausente | — |
| 6.5 | Fornecer instruções para entrada de dados | 3.3.2 | form-accessible-name (C), form-required (H) | Parcial | — |
| 6.6 | Identificar e descrever erros de entrada de dados e confirmar o envio das informações | 3.3.1 | form-errors (H) | Manual | — |
| 6.7 | Agrupar campos de formulário | 1.3.1 | — | Ausente | Manual: E3 edu-inscricao-formulario (H) |
| 6.8 | Fornecer estratégias de segurança específicas ao invés de CAPTCHA | 1.1.1 | form-captcha (H) | Manual | — |
