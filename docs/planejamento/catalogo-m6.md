# Catálogo do M6 — versão 1 (gate): pacote educacional e eixo brasileiro

> **Status: implementado com decisões provisórias** (17/11/2026), por orientação de Cassio de
> seguir sem aguardar as decisões D1 a D7. As opções conservadoras adotadas e o que continua
> pendente de aprovação do supervisor estão em `docs/entrega-m6.md`, seção 2.
>
> **Base:**
> - seção M6 de `prompts-do-agente.md`;
> - AGENTS.md;
> - `decisao-eixo-brasileiro.md`.
>
> **Pendências que continuam abertas:** M1 a M3 e NBR 17225.

## 1. Fontes oficiais conferidas

| Fonte | Endereço | Conferido em | O que foi verificado |
| --- | --- | --- | --- |
| eMAG 3.1 (Modelo de Acessibilidade em Governo Eletrônico) | https://emag.governoeletronico.gov.br/ | 17/11/2026 | Versão 3.1 (abril de 2014); 45 recomendações em 6 seções; número, título e correspondência com a WCAG 2.0 citada no texto oficial de cada recomendação ("Ver WCAG 2.0 Critério de Sucesso …") |
| LBI (Lei 13.146/2015), art. 63 | https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm | 17/11/2026 | Texto do art. 63 (caput e §§ 1º a 3º), transcrito abaixo |

**LBI, art. 63 (texto oficial):**

> Art. 63. É obrigatória a acessibilidade nos sítios da internet mantidos por empresas com sede ou
> representação comercial no País ou por órgãos de governo, para uso da pessoa com deficiência,
> garantindo-lhe acesso às informações disponíveis, conforme as melhores práticas e diretrizes de
> acessibilidade adotadas internacionalmente.
> § 1º Os sítios devem conter símbolo de acessibilidade em destaque.
> § 2º Telecentros comunitários que receberem recursos públicos federais para seu custeio ou sua
> instalação e lan houses devem possuir equipamentos e instalações acessíveis.
> § 3º Os telecentros e as lan houses de que trata o § 2º deste artigo devem garantir, no mínimo,
> 10% (dez por cento) de seus computadores com recursos de acessibilidade para pessoa com
> deficiência visual, sendo assegurado pelo menos 1 (um) equipamento, quando o resultado
> percentual for inferior a 1 (um).

**Uso proposto no produto:** a LBI aparece só como contexto legal no relatório (seção de
metodologia), citando o caput e o § 1º.

- Nunca há verificação "lei cumprida", selo ou declaração de conformidade integral.
- O § 1º (símbolo em destaque) pode gerar **observação informativa** de presença de sinal
  (regra E5). A ausência de sinal não prova descumprimento, e a presença não prova cumprimento.

**Observações sobre as fontes:**

- O eMAG 3.1 cita a WCAG 2.0. O critério 4.1.1 (citado na recomendação 1.1) foi removido na
  WCAG 2.2, e o catálogo usa a WCAG 2.2 como base técnica.
- A recomendação 3.8 (documentos acessíveis) não tem critério WCAG 2.0 correspondente no texto
  oficial.
- Recomendações de nível AAA (3.11 e 3.12) ficam fora do escopo atual.

## 2. Decisões gerais pedidas ao supervisor

| # | Tema | Proposta |
| --- | --- | --- |
| D1 | **PDF × AGENTS.md** | O AGENTS.md proíbe downloads, e o M6 pede inspeção de PDF. Proposta de exceção restrita: GET só de PDFs **da mesma origem** linkados nas páginas da amostra; no máximo 10 por execução e 10 MB cada; processamento **em memória**; só **metadados estruturais** (marcação, idioma, título, texto extraível, permissões); **nenhum texto do documento gravado** (editais podem conter CPF e nomes). Sem aprovação, a regra E1 fica `not-verified` ("inspeção de PDF não autorizada"). |
| D2 | **Estrutura do pacote** | Regras em `packages/packs/educacao`, ligadas por opção (`--pacote educacao`). Sem a opção, nada muda nas auditorias. Na cobertura, valem para as unidades do pacote as mesmas regras de contagem. |
| D3 | **Contrato** | Acrescentar aos metadados de regra o campo `emag: [{ recomendacao, versao: '3.1' }]` (como `nbr`) e a família `educacao`. É mudança de contrato, então o `findings.json` vai a 0.5.0, com migração (`emag` vazio nas versões antigas). |
| D4 | **Sem duplicação** | Referências eMAG são só referências: uma unidade de verificação pode citar WCAG e eMAG, e a cobertura e os achados são contados uma vez. A tabela da seção 3 é um painel derivado, não um segundo denominador. |
| D5 | **Cobertura eMAG** | Aprovar a classificação da seção 3. **Real:** regra conclusiva verifica o núcleo da recomendação. **Parcial:** regra cobre só parte, ou é conclusiva só em casos específicos. **Manual:** só há regra de revisão humana ou observação informativa. **Ausente:** sem regra. |
| D6 | **Sem login** | Fluxos de matrícula e inscrição são inspecionados só até onde são públicos. Página que exige login, outra origem ou envio fica `not-verified` com o motivo. Nenhum formulário é enviado. |
| D7 | **eMAG só onde pertinente** | O padrão federal (barra de acessibilidade, atalhos de teclado, página "Acessibilidade") só é sinalizado como pertinente em instituição pública federal, e isso é informado pelo usuário (`--instituicao-federal`), não inferido. |

## 3. Cobertura do eMAG 3.1 pelo catálogo atual (42 regras; proposta D5)

Correspondência WCAG conforme o texto oficial do eMAG. "C" = regra conclusiva; "H" = revisão
humana; "axe" = regra do axe-core no conjunto WCAG.

| Rec. | Título (eMAG 3.1) | WCAG citada | Regras atuais | Cobertura proposta |
| --- | --- | --- | --- | --- |
| 1.1 | Respeitar os Padrões Web | 4.1.1, 4.1.2 | axe (ARIA, nomes), form-accessible-name (C) | Parcial (sem validação de HTML; 4.1.1 removido na 2.2) |
| 1.2 | Organizar o código HTML de forma lógica e semântica | 1.3.1 | axe (listas, tabelas), content-heading-structure (H), content-landmarks (H) | Parcial |
| 1.3 | Utilizar corretamente os níveis de cabeçalho | 1.3.1, 2.4.10 | content-heading-structure (H) | Manual |
| 1.4 | Ordenar de forma lógica e intuitiva a leitura e tabulação | 1.3.2, 2.4.3 | keyboard-focus-order (H) | Manual |
| 1.5 | Fornecer âncoras para ir direto a um bloco de conteúdo | 2.4.1 | keyboard-skip-link (C), axe bypass | Real |
| 1.6 | Não utilizar tabelas para diagramação | 1.3.1 | — | Ausente |
| 1.7 | Separar links adjacentes | 1.3.1 | — | Ausente |
| 1.8 | Dividir as áreas de informação | 3.2.3 | content-landmarks (H) | Manual |
| 1.9 | Não abrir novas instâncias sem a solicitação do usuário | 3.2.5 | content-new-window (informativa) | Manual |
| 2.1 | Disponibilizar todas as funções da página via teclado | 2.1.1, 2.1.2 | keyboard-traversal (C), keyboard-menu (C), keyboard-modal (C) | Parcial (amostra de paradas e estados) |
| 2.2 | Garantir que os objetos programáveis sejam acessíveis | 2.1.1, 2.1.2 | keyboard-traversal (C) | Manual |
| 2.3 | Não criar páginas com atualização automática periódica | 3.2.5 | dynamic-time-limits (H), axe meta-refresh | Parcial (só `meta refresh`) |
| 2.4 | Não utilizar redirecionamento automático de páginas | 3.2.5 | axe meta-refresh | Parcial (só `meta refresh` com atraso) |
| 2.5 | Fornecer alternativa para modificar limite de tempo | 2.2.1 | dynamic-time-limits (H) | Manual |
| 2.6 | Não incluir situações com intermitência de tela | 2.3.1 | — | Ausente |
| 2.7 | Assegurar o controle do usuário sobre as alterações temporais do conteúdo | 2.2.2 | dynamic-moving-content (H), axe marquee/blink | Parcial |
| 3.1 | Identificar o idioma principal da página | 3.1.1 | content-page-language (C), axe html-has-lang | Real |
| 3.2 | Informar mudança de idioma no conteúdo | 3.1.2 | axe valid-lang | Parcial (valida a marcação existente; não detecta trecho sem marcação) |
| 3.3 | Oferecer um título descritivo e informativo à página | 2.4.2 | content-page-title (C) | Parcial (presença e repetição; "descritivo" é humano) |
| 3.4 | Informar o usuário sobre sua localização na página | 2.4.8 | — | Ausente |
| 3.5 | Descrever links clara e sucintamente | 2.4.4, 2.4.9 | content-link-accessible-name (C), content-link-purpose (H) | Parcial |
| 3.6 | Fornecer alternativa em texto para as imagens do sítio | 1.1.1 | content-image-alternative (C), axe image-alt | Parcial (presença e nomes genéricos; adequação é humana) |
| 3.7 | Utilizar mapas de imagem de forma acessível | 1.1.1 | axe area-alt | Parcial |
| 3.8 | Disponibilizar documentos em formatos acessíveis | — | — | Ausente (regra E1 proposta) |
| 3.9 | Em tabelas, utilizar títulos e resumos de forma apropriada | 1.3.1 | — | Ausente |
| 3.10 | Associar células de dados às células de cabeçalho | 1.3.1 | axe td-headers-attr, th-has-data-cells | Parcial |
| 3.11 | Garantir a leitura e compreensão das informações | 3.1.5 (AAA) | — | Ausente (AAA, fora do escopo) |
| 3.12 | Disponibilizar explicação para siglas, abreviaturas e palavras incomuns | 3.1.3, 3.1.4 (AAA) | — | Ausente (AAA, fora do escopo) |
| 4.1 | Oferecer contraste mínimo entre plano de fundo e primeiro plano | 1.4.3 | axe color-contrast | Real (casos inconclusivos do axe vão para revisão) |
| 4.2 | Não utilizar apenas cor ou outras características sensoriais para diferenciar elementos | 1.3.3, 1.4.1 | dynamic-color-only (H), axe link-in-text-block | Parcial |
| 4.3 | Permitir redimensionamento sem perda de funcionalidade | 1.4.4 | content-zoom (H), layout-text-resize (H), axe meta-viewport | Parcial (bloqueio de zoom é conclusivo; perda de conteúdo é humana) |
| 4.4 | Possibilitar que o elemento com foco seja visualmente evidente | 2.4.7 | keyboard-focus-visible (C) | Parcial (até 40 paradas) |
| 5.1 | Fornecer alternativa para vídeo | 1.2.1, 1.2.2, 1.2.6, 1.2.8 | media-captions (H), axe video-caption | Manual |
| 5.2 | Fornecer alternativa para áudio | 1.2.1, 1.2.2, 1.2.6 | — | Ausente |
| 5.3 | Oferecer audiodescrição para vídeo pré-gravado | 1.2.3, 1.2.5, 1.2.7 | — | Ausente |
| 5.4 | Fornecer controle de áudio para som | 1.4.2 | media-autoplay-audio (H), axe no-autoplay-audio | Manual |
| 5.5 | Fornecer controle de animação | 2.2.2 | dynamic-moving-content (H), layout-reduced-motion (H), axe marquee/blink | Parcial |
| 6.1 | Fornecer alternativa em texto para os botões de imagem de formulários | 1.1.1 | axe input-image-alt | Real |
| 6.2 | Associar etiquetas aos seus campos | 1.3.1 | form-accessible-name (C), axe label | Real |
| 6.3 | Estabelecer uma ordem lógica de navegação | 2.4.3 | keyboard-focus-order (H) | Manual |
| 6.4 | Não provocar automaticamente alteração no contexto | 3.2.2 | — | Ausente |
| 6.5 | Fornecer instruções para entrada de dados | 3.3.2 | form-accessible-name (C), form-required (H) | Parcial |
| 6.6 | Identificar e descrever erros de entrada de dados e confirmar o envio das informações | 3.3.1 | form-errors (H) | Manual |
| 6.7 | Agrupar campos de formulário | 1.3.1 | — | Ausente |
| 6.8 | Fornecer estratégias de segurança específicas ao invés de CAPTCHA | 1.1.1 | form-captcha (H) | Manual |

**Contagem proposta:** 5 real, 17 parcial, 11 manual e 12 ausente, num total de 45.

- O painel não é nota nem percentual de conformidade com o eMAG.
- "Real" vale só para o procedimento da regra na amostra observada.

## 4. Regras propostas do pacote educacional

Todas no pacote opcional; nenhuma altera as regras existentes.

| ID | Título | kind / automationLevel | WCAG 2.2 (nível) | eMAG 3.1 | Método | Status possíveis | Evidência mínima |
| --- | --- | --- | --- | --- | --- | --- | --- |
| E1 `edu-documento-pdf` | Documentos PDF da amostra | assertion / human-review-required | 1.1.1 (A), 1.3.1 (A), 2.4.2 (A), 3.1.1 (A) aplicados ao documento | 3.8 | Depende de D1. Para cada PDF da mesma origem linkado: marcado (StructTreeRoot e MarkInfo), idioma (/Lang), título nos metadados com DisplayDocTitle, texto extraível (indício de documento digitalizado só com imagens) e permissões que bloqueiam tecnologia assistiva. | needs-review (sinais registrados); not-verified (não autorizado, acima do limite, outra origem, erro ou protegido) | URL, tamanho, presença ou ausência de cada sinal (sem texto do documento) |
| E2 `edu-inscricao-entrada` | Entradas de matrícula e inscrição | informational | — | — | Links com texto ou destino de matrícula, inscrição, vestibular ou processo seletivo nas páginas da amostra; indica se o destino é da mesma origem, outra origem (ex.: sistema terceirizado) ou exige login (D6). Sugere incluir essas páginas na amostra. Não clica nem envia. | observed / not-observed / not-verified | Texto do link, destino e classificação do destino |
| E3 `edu-inscricao-formulario` | Formulário público de inscrição | assertion / human-review-required | 1.3.1, 3.3.2, 4.1.2 (A) | 6.2, 6.5, 6.7 | Na página pública de inscrição (via E2 ou URL informada), resumo para revisão: campos sem nome acessível (reaproveitando form-accessible-name, sem duplicar unidades: E3 só **agrega** os achados existentes daquela página), grupos de opções sem `fieldset`/`legend` (nova verificação de 6.7) e instruções de formato ausentes. Sem envio. | needs-review; not-verified (sem formulário público ou atrás de login) | Seletor, rótulo, grupo e trecho de HTML |
| E4 `edu-video-incorporado` | Videoaulas e vídeos incorporados | assertion / human-review-required | 1.2.2 (A), 1.2.5 (AA) | 5.1, 5.3 | Iframes de players conhecidos (por domínio, lista versionada como dado) e `<video>`. Legendas em iframe de outra origem não são inspecionáveis. Registra a presença de transcrição ou link de legenda próximo e de recurso de Libras (reaproveita brasil-libras-presence). | needs-review (vídeo encontrado); not-verified (nenhum vídeo) | Provedor, URL do player, seletor e textos próximos |
| E5 `edu-informacao-acessibilidade` | Informação de acessibilidade do sítio | informational | — | (padrão federal, só com D7) | Sinais de página "Acessibilidade", de símbolo de acessibilidade em destaque (LBI art. 63, § 1º, como contexto) e, com `--instituicao-federal`, de barra e atalhos do padrão federal. Só registra presença de sinal. | observed / not-observed / not-verified | Texto, seletor e destino |
| E6 `edu-tabela-cabecalhos` | Tabelas de dados com título e cabeçalhos | assertion / conclusive-capable | 1.3.1 (A) | 3.9, 3.10 | Tabelas com dados (mais de 1 linha e 1 coluna, sem `role=presentation`): `failed` quando não há nenhuma célula de cabeçalho (`th` ou `scope`) em tabela claramente de dados; `needs-review` quando falta `caption` ou o caso é ambíguo (tabela de layout possível, 1.6). Calendários e quadros de horários são o caso típico. | passed / failed / needs-review / not-applicable | Seletor, dimensões, presença de th, scope e caption |

**Fixtures previstas:**

- para cada regra, caso com sinal ou reprovado, caso aprovado ou sem sinal e caso ambíguo;
- E1 com PDFs sintéticos gerados no teste (marcado, sem marcação e só imagem), sem documentos
  reais;
- E2 com link de inscrição para outra origem e para página de login.

**Fora deste marco**, registradas para catálogo futuro:

- lacunas do eMAG sem regra: 1.6, 1.7, 2.6, 3.4, 5.2, 5.3 e 6.4;
- pacotes de e-commerce e SEO;
- LGPD, ISO, ADA e 508 (fora da prioridade atual);
- NBR 17225 (pendente de fonte oficial).

## 5. Decisões pedidas

1. Aprovar ou ajustar D1 a D7, em especial a exceção de download de PDF (D1) e a mudança de
   contrato para 0.5.0 (D3).
2. Aprovar a classificação de cobertura do eMAG da seção 3.
3. Aprovar a tabela de regras E1 a E6, inclusive E6 como conclusiva (`failed` só sem nenhum
   cabeçalho em tabela de dados).
