# Mapeamento ABNT NBR 17225:2025 → regras

> Gerado por `pnpm docs:gerar` a partir da tabela da norma e dos metadados das regras. Não edite à mão.

Fonte: ABNT NBR 17225:2025 — Acessibilidade em conteúdo e aplicações web — Requisitos, Primeira edição, 11.03.2025 (edição de lançamento). Texto oficial (© ABNT) em https://www2.camara.leg.br/a-camara/estruturaadm/gestao-na-camara-dos-deputados/responsabilidade-social-e-ambiental/acessibilidade/pdfs/ABNTNBR17225AcessibilidadeDigitalparaWeb.pdf, SHA-256 do PDF `ffe13e6b278ca172454ddb6da337332b4b7e6c0594497b0a70981b5a564bd69d`, extraído em 2026-11-18 por `scripts/gerar-tabela-nbr.mjs`. Da norma vêm só o número, o título curto, a classificação e os critérios WCAG 2.2 do Anexo C (checklist, informativo); o texto dos requisitos não é reproduzido. Consulte a norma para o conteúdo de cada item.

**Isto não é cobertura nem conformidade com a NBR 17225.** Uma regra relacionada a um item pode verificar só parte dele; regras de revisão humana nunca aprovam. Critério de atribuição: o Anexo C liga o item a um critério WCAG que a regra cita, e o item trata do que a regra efetivamente verifica. A classificação é sujeita a revisão técnica.

- Itens: 146.
- Requisitos com ao menos uma regra relacionada: 47 de 96.
- Recomendações com ao menos uma regra relacionada: 5 de 50.

## 5.1 Interação por teclado

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.1.1 | Indicador de foco visível | Requisito | 2.4.7 (AA) | `keyboard-focus-visible` (conclusiva) |
| 5.1.2 | Elemento em foco totalmente visível | Recomendação | 2.4.11 (AA), 2.4.12 (AAA) | sem regra |
| 5.1.3 | Elemento em foco parcialmente visível | Requisito | 2.4.11 (AA) | `keyboard-focus-not-obscured` (conclusiva) |
| 5.1.4 | Ordem de foco previsível | Requisito | 2.4.3 (A) | `keyboard-focus-order` (revisão humana), `keyboard-modal` (conclusiva) |
| 5.1.5 | Uso de foco | Recomendação | 2.1.1 (A), 2.1.3 (AAA) | sem regra |
| 5.1.6 | Armadilha de foco | Requisito | 2.1.2 (A) | `keyboard-modal` (conclusiva), `keyboard-traversal` (conclusiva) |
| 5.1.7 | Conteúdo adicional | Recomendação | 1.4.13 (AA) | sem regra |
| 5.1.8 | Conteúdo adicional persistente | Requisito | 1.4.13 (AA) | `pointer-hover-focus` (revisão humana) |
| 5.1.9 | Conteúdo adicional dispensável | Requisito | 1.4.13 (AA) | `pointer-hover-focus` (revisão humana) |
| 5.1.10 | Atalhos de teclado | Recomendação | 2.1.4 (A) | sem regra |
| 5.1.11 | Atalhos de teclado sem tecla modificadora | Requisito | 2.1.4 (A) | sem regra |
| 5.1.12 | Acessibilidade por teclado total | Recomendação | 2.1.1 (A), 2.1.3 (AAA) | sem regra |
| 5.1.13 | Acessibilidade por teclado parcial | Requisito | 2.1.1 (A) | `keyboard-menu` (conclusiva), `keyboard-traversal` (conclusiva) |
| 5.1.14 | Mecanismos de entrada simultâneos | Recomendação | 2.5.6 (AAA) | sem regra |
| 5.1.15 | Comportamento de componentes customizados | Recomendação | 2.1.1 (A), 2.1.3 (AAA) | sem regra |
| 5.1.16 | Instruções para componentes customizados | Requisito | 3.3.2 (A) | sem regra |

## 5.2 Imagens

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.2.1 | Texto alternativo para imagens de conteúdo | Requisito | 1.1.1 (A) | `content-image-alternative` (conclusiva) |
| 5.2.2 | Texto alternativo para imagens funcionais | Requisito | 1.1.1 (A), 2.4.9 (AAA) | `content-image-alternative` (conclusiva) |
| 5.2.3 | Texto alternativo para imagens decorativas | Requisito | 1.1.1 (A) | `content-image-alternative` (conclusiva) |
| 5.2.4 | Descrição para imagens complexas | Requisito | 1.1.1 (A) | sem regra |
| 5.2.5 | Imagens de texto | Requisito | 1.1.1 (A), 1.4.5 (AA), 1.4.9 (AAA) | sem regra |
| 5.2.6 | Texto alternativo para mapas de imagens | Requisito | 1.1.1 (A) | sem regra |

## 5.3 Cabeçalhos

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.3.1 | Semântica de cabeçalho | Requisito | 1.3.1 (A) | `content-heading-structure` (revisão humana) |
| 5.3.2 | Uso de cabeçalhos | Requisito | 1.3.1 (A), 2.4.6 (AA) | `content-heading-structure` (revisão humana) |
| 5.3.3 | Cabeçalho principal | Recomendação | 2.4.6 (AA), 2.4.10 (AAA) | `content-heading-structure` (revisão humana) |
| 5.3.4 | Seções com cabeçalhos | Recomendação | 2.4.10 (AAA) | sem regra |
| 5.3.5 | Estrutura de cabeçalhos | Requisito | 1.3.1 (A), 2.4.6 (AA), 2.4.10 (AAA) | `content-heading-structure` (revisão humana) |

## 5.4 Regiões

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.4.1 | Semântica de região | Requisito | 1.3.1 (A), 1.3.6 (AAA) | `content-landmarks` (revisão humana) |
| 5.4.2 | Uso de regiões | Requisito | 1.3.1 (A), 1.3.6 (AAA) | `content-landmarks` (revisão humana) |
| 5.4.3 | Conteúdo em regiões | Recomendação | 1.3.6 (AAA) | sem regra |
| 5.4.4 | Regiões únicas | Recomendação | 1.3.1 (A), 1.3.6 (AAA) | `content-landmarks` (revisão humana) |
| 5.4.5 | Regiões identificadas unicamente | Requisito | 1.3.1 (A), 4.1.2 (A) | `content-landmarks` (revisão humana) |

## 5.5 Listas

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.5.1 | Semântica de lista | Requisito | 1.3.1 (A) | sem regra |
| 5.5.2 | Uso de listas | Requisito | 1.3.1 (A) | sem regra |

## 5.6 Tabelas

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.6.1 | Semântica de tabela | Requisito | 1.3.1 (A) | sem regra |
| 5.6.2 | Uso de Tabelas | Requisito | 1.3.1 (A) | sem regra |
| 5.6.3 | Cabeçalhos de tabela | Requisito | 1.3.1 (A) | `edu-tabela-cabecalhos` (conclusiva) |
| 5.6.4 | Título de tabela | Recomendação | 2.4.6 (AA), 2.4.10 (AAA) | sem regra |
| 5.6.5 | Título de tabela associado | Requisito | 1.3.1 (A) | sem regra |
| 5.6.6 | Descrição para tabelas complexas | Recomendação | 3.1.5 (AAA) | sem regra |

## 5.7 Links e navegação

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.7.1 | Semântica de link | Requisito | 1.3.1 (A) | sem regra |
| 5.7.2 | Uso de links | Requisito | 1.3.1 (A) | sem regra |
| 5.7.3 | Propósito do link sem contexto | Recomendação | 2.4.4 (A), 2.4.9 (AAA) | `content-link-purpose` (revisão humana) |
| 5.7.4 | Propósito do link no contexto | Requisito | 2.4.4 (A) | `content-link-accessible-name` (conclusiva), `content-link-purpose` (revisão humana) |
| 5.7.5 | Links com identificação consistente | Recomendação | 3.2.4 (AA), 2.4.9 (AAA) | sem regra |
| 5.7.6 | Links que abrem em uma nova guia ou janela | Recomendação | 2.4.4 (A), 2.4.9 (AAA), 3.2.5 (AAA) | sem regra |
| 5.7.7 | Links para arquivos (não HTML) | Recomendação | 2.4.4 (A), 2.4.9 (AAA) | sem regra |
| 5.7.8 | Links para sites externos | Recomendação | 2.4.4 (A), 2.4.9 (AAA) | sem regra |
| 5.7.9 | Texto complementar do link | Recomendação | 2.4.4 (A) | sem regra |
| 5.7.10 | Links adjacentes | Recomendação | 2.4.4 (A) | sem regra |
| 5.7.11 | Links para contornar blocos de conteúdo | Recomendação | 2.4.1 (A) | `keyboard-skip-link` (conclusiva) |
| 5.7.12 | Links para contornar blocos de conteúdo em conjunto de páginas | Requisito | 2.4.1 (A) | `keyboard-skip-link` (conclusiva) |
| 5.7.13 | Alternativas para localização | Requisito | 2.4.5 (AA) | sem regra |
| 5.7.14 | Localização em conjunto de páginas | Recomendação | 2.4.8 (AAA) | sem regra |
| 5.7.15 | Navegação consistente | Requisito | 3.2.3 (AA) | sem regra |
| 5.7.16 | Ajuda consistente | Requisito | 3.2.6 (A) | sem regra |

## 5.8 Botões e controles

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.8.1 | Semântica de botão | Requisito | 1.3.1 (A) | sem regra |
| 5.8.2 | Uso de botões | Requisito | 1.3.1 (A) | sem regra |
| 5.8.3 | Propósito do botão | Requisito | 4.1.2 (A), 2.4.6 (AA) | sem regra |
| 5.8.4 | Identificação consistente na página | Recomendação | 3.2.4 (AA) | sem regra |
| 5.8.5 | Identificação consistente em conjunto de páginas | Requisito | 3.2.4 (AA) | sem regra |
| 5.8.6 | Área de acionamento (aprimorada) | Recomendação | 2.5.8 (AA), 2.5.5 (AAA) | sem regra |
| 5.8.7 | Área de acionamento (mínima) | Requisito | 2.5.8 (AA) | `pointer-target-size` (revisão humana) |
| 5.8.8 | Mudança de contexto previsível | Recomendação | 3.2.1 (A), 3.2.2 (A), 3.2.5 (AAA) | sem regra |
| 5.8.9 | Mudança de contexto previsível no foco | Requisito | 3.2.1 (A) | sem regra |
| 5.8.10 | Mudança de contexto previsível na entrada | Requisito | 3.2.2 (A) | sem regra |
| 5.8.11 | Acionamento por ponteiro único | Requisito | 2.5.2 (A) | sem regra |
| 5.8.12 | Operação por gestos de ponteiro | Requisito | 2.5.1 (A) | sem regra |
| 5.8.13 | Operação por movimento de arrastar | Requisito | 2.5.7 (AA) | `pointer-drag-alternative` (revisão humana) |
| 5.8.14 | Operação por movimento | Requisito | 2.5.4 (A) | sem regra |
| 5.8.15 | Controles com retorno | Recomendação | 1.3.3 (A), 4.1.3 (AA) | sem regra |

## 5.9 Formulários e entrada de dados

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.9.1 | Rótulo de campo | Requisito | 3.2.2 (A), 4.1.2 (A) | `form-accessible-name` (conclusiva) |
| 5.9.2 | Rótulo de campo previsível | Requisito | 1.3.1 (A), 3.3.2 (A) | sem regra |
| 5.9.3 | Rótulo de campo associado | Requisito | 1.3.1 (A) | sem regra |
| 5.9.4 | Rótulo de campo descritivo | Requisito | 2.4.6 (A) | sem regra |
| 5.9.5 | Textos de ajuda previsíveis | Requisito | 3.3.2 (A) | sem regra |
| 5.9.6 | Campos relacionados | Requisito | 1.3.1 (A) | `edu-inscricao-formulario` (revisão humana) |
| 5.9.7 | Campos obrigatórios | Requisito | 3.3.2 (A) | `form-required` (revisão humana) |
| 5.9.8 | Tipo de dado determinado | Requisito | 1.3.5 (AA) | `form-autocomplete` (revisão humana) |
| 5.9.9 | Mensagem de erro descritiva | Requisito | 3.3.1 (A) | `form-errors` (revisão humana) |
| 5.9.10 | Sugestão de correção | Requisito | 3.3.3 (AA) | `form-errors` (revisão humana) |
| 5.9.11 | Prevenção de erro | Recomendação | 3.3.4 (AA), 3.3.6 (AAA) | sem regra |
| 5.9.12 | Prevenção de erro para formulários críticos | Requisito | 3.3.4 (AA) | sem regra |
| 5.9.13 | Ajuda contextual | Recomendação | 3.3.5 (AAA) | sem regra |
| 5.9.14 | Botão de submissão | Recomendação | 3.2.2 (A) | sem regra |
| 5.9.15 | Reentrada de dados | Requisito | 3.3.7 (A) | sem regra |
| 5.9.16 | Validação sensorial ou por movimento | Requisito | 1.1.1 (A), 2.5.4 (A), 2.5.6 (AAA) | sem regra |
| 5.9.17 | Autenticação acessível (aprimorado) | Recomendação | 3.3.8 (AA), 3.3.9 (AAA) | sem regra |
| 5.9.18 | Autenticação acessível (mínima) | Requisito | 3.3.8 (AA) | `form-captcha` (revisão humana), `form-paste-password` (revisão humana) |

## 5.10 Apresentação

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.10.1 | Características sensoriais | Requisito | 1.3.3 (A) | sem regra |
| 5.10.2 | Ordem de apresentação | Requisito | 1.3.2 (A) | sem regra |
| 5.10.3 | Orientação de exibição | Requisito | 1.3.4 (AA) | `layout-orientation` (revisão humana) |
| 5.10.4 | Design responsivo | Requisito | 1.4.10 (AA) | `layout-reflow` (conclusiva) |
| 5.10.5 | Área do indicador de foco visível | Recomendação | 2.4.13 (AAA) | sem regra |

## 5.11 Uso de cores

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.11.1 | Uso de cores | Requisito | 1.4.1 (A) | `dynamic-color-only` (revisão humana) |
| 5.11.2 | Contraste para texto (aprimorado) | Recomendação | 1.4.3 (AA), 1.4.6 (AAA) | sem regra |
| 5.11.3 | Contraste para texto (mínimo) | Requisito | 1.4.3 (AA) | sem regra |
| 5.11.4 | Contraste para componentes | Requisito | 1.4.11 (AA) | `layout-nontext-contrast` (revisão humana) |
| 5.11.5 | Contraste para objetos gráficos | Requisito | 1.4.11 (AA) | sem regra |
| 5.11.6 | Contraste para indicador de foco visível | Requisito | 1.4.11 (AA), 2.4.13 (AAA) | sem regra |

## 5.12 Conteúdo textual

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.12.1 | Espaçamento entre as linhas | Requisito | 1.4.12 (AA), 1.4.8 (AAA) | `layout-text-spacing` (conclusiva) |
| 5.12.2 | Espaçamento entre os parágrafos | Requisito | 1.4.12 (AA), 1.4.8 (AAA) | `layout-text-spacing` (conclusiva) |
| 5.12.3 | Espaçamento entre as letras | Requisito | 1.4.12 (AA) | `layout-text-spacing` (conclusiva) |
| 5.12.4 | Espaçamento entre as palavras | Requisito | 1.4.12 (AA) | `layout-text-spacing` (conclusiva) |
| 5.12.5 | Alinhamento de blocos de texto | Recomendação | 1.4.8 (AAA) | sem regra |
| 5.12.6 | Largura de blocos de texto | Requisito | 1.4.10 (AA), 1.4.8 (AAA) | sem regra |
| 5.12.7 | Texto redimensionado | Requisito | 1.4.4 (AA), 1.4.8 (AAA) | `layout-text-resize` (revisão humana) |
| 5.12.8 | Semântica de texto especial | Requisito | 1.3.1 (A) | sem regra |
| 5.12.9 | Uso de texto especial | Requisito | 1.3.1 (A) | sem regra |
| 5.12.10 | Definições de significado | Recomendação | 3.1.3 (AAA) | sem regra |
| 5.12.11 | Siglas e abreviaturas | Recomendação | 3.1.4 (AAA) | sem regra |
| 5.12.12 | Nível de linguagem | Recomendação | 3.1.5 (AAA) | sem regra |
| 5.12.13 | Pronúncia identificada | Recomendação | 3.1.6 (AAA) | sem regra |

## 5.13 Codificação e marcação semântica

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.13.1 | Título da página | Requisito | 2.4.2 (A) | `content-page-title` (conclusiva) |
| 5.13.2 | Idioma da página | Requisito | 3.1.1 (A) | `content-page-language` (conclusiva) |
| 5.13.3 | Idioma das partes da página | Requisito | 3.1.2 (AA) | sem regra |
| 5.13.4 | Título do frame | Requisito | 1.3.1 (A), 4.1.2 (A) | sem regra |
| 5.13.5 | Zoom não bloqueado | Requisito | 1.4.4 (AA), 1.4.10 (AA) | `content-zoom` (revisão humana) |
| 5.13.6 | Ordem de leitura | Requisito | 1.3.2 (A) | sem regra |
| 5.13.7 | Texto visível no nome acessível | Requisito | 2.5.3 (A) | sem regra |
| 5.13.8 | Mensagens de status | Requisito | 4.1.3 (AA) | `dynamic-status-messages` (revisão humana) |
| 5.13.9 | Propósito identificável | Recomendação | 1.3.6 (AAA) | sem regra |
| 5.13.10 | Componentes com nome acessível | Requisito | 4.1.2 (A) | `content-link-accessible-name` (conclusiva), `form-accessible-name` (conclusiva) |
| 5.13.11 | Elementos nativos | Recomendação | 1.3.1 (A) | sem regra |
| 5.13.12 | Semântica de componentes customizados | Requisito | 1.3.1 (A), 4.1.2 (A) | sem regra |
| 5.13.13 | Estados, propriedades e valores de componentes customizados | Requisito | 4.1.2 (A) | sem regra |

## 5.14 Áudio e vídeo

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.14.1 | Alternativa em texto para áudio | Requisito | 1.2.1 (A) | sem regra |
| 5.14.2 | Legendas descritivas para vídeo | Requisito | 1.2.2 (A) | `edu-video-incorporado` (revisão humana), `media-captions` (revisão humana) |
| 5.14.3 | Transcrição para vídeo | Recomendação | 1.2.1 (A), 1.2.3 (A), 1.2.8 (AAA) | sem regra |
| 5.14.4 | Audiodescrição para vídeo | Requisito | 1.2.1 (A), 1.2.3 (A), 1.2.5 (AA) | `edu-video-incorporado` (revisão humana) |
| 5.14.5 | Audiodescrição estendida para vídeo | Recomendação | 1.2.3 (A), 1.2.5 (AA), 1.2.7 (AAA) | sem regra |
| 5.14.6 | Janela de Libras para conteúdo em áudio | Recomendação | 1.2.6 (AAA) | sem regra |
| 5.14.7 | Controle de áudio | Requisito | 1.4.2 (A) | `media-autoplay-audio` (revisão humana) |
| 5.14.8 | Áudio sem ruído | Recomendação | 1.4.7 (AAA) | sem regra |
| 5.14.9 | Legendas para áudio e vídeo ao vivo | Requisito | 1.2.4 (AA) | sem regra |
| 5.14.10 | Transcrição para áudio ao vivo | Recomendação | 1.2.9 (AAA) | sem regra |

## 5.15 Animação

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.15.1 | Controle de animação | Requisito | 2.2.2 (A) | `dynamic-moving-content` (revisão humana) |
| 5.15.2 | Animações acionadas por interação | Recomendação | 2.3.3 (AAA) | `layout-reduced-motion` (revisão humana) |
| 5.15.3 | Flash intermitente | Recomendação | 2.3.1 (A), 2.3.2 (AAA) | sem regra |
| 5.15.4 | Flash intermitente limitado | Requisito | 2.3.1 (A) | sem regra |

## 5.16 Tempo

| Item | Título | Classificação | WCAG 2.2 (Anexo C) | Regras |
| --- | --- | --- | --- | --- |
| 5.16.1 | Limite de tempo | Recomendação | 2.2.1 (A), 2.2.3 (AAA) | sem regra |
| 5.16.2 | Limite de tempo ajustável | Requisito | 2.2.1 (A) | `dynamic-time-limits` (revisão humana) |
| 5.16.3 | Controle de atualização | Requisito | 2.2.2 (A) | sem regra |
| 5.16.4 | Interrupções | Recomendação | 2.2.4 (AAA) | sem regra |
| 5.16.5 | Reautenticação | Recomendação | 2.2.1 (A), 2.2.5 (AAA) | sem regra |
| 5.16.6 | Tempo de inatividade | Recomendação | 2.2.1 (A), 2.2.6 (AAA) | sem regra |

## Revisão técnica das relações (18/11/2026)

Cada par regra → item foi conferido contra o método real da regra e o texto do item na norma. Os pares abaixo têm limite conhecido: a regra verifica só parte do que o item pede. Os pares não listados têm correspondência direta, como a declaração programática do idioma em 5.13.2. Mesmo assim, nenhum par declara o item atendido.

- `content-image-alternative → 5.2.1`: verifica presença de alternativa e nomes genéricos; se a alternativa descreve a imagem é revisão humana.
- `content-image-alternative → 5.2.2`: verifica presença de nome em imagens funcionais; se descreve a função é revisão humana.
- `content-image-alternative → 5.2.3`: verifica a marcação de decorativa; se a imagem é de fato decorativa é revisão humana.
- `content-link-accessible-name → 5.13.10`: só links.
- `content-link-accessible-name → 5.7.4`: verifica só que o link tem nome; o propósito no contexto é avaliado por content-link-purpose (revisão humana).
- `content-page-title → 5.13.1`: verifica presença e repetição do título entre as páginas da amostra; se o título identifica a página é revisão humana.
- `edu-inscricao-formulario → 5.9.6`: só páginas de inscrição detectadas; revisão humana.
- `edu-tabela-cabecalhos → 5.6.3`: conclusiva só em tabelas claramente de dados; as demais vão para revisão humana.
- `edu-video-incorporado → 5.14.2`: detecta vídeos e sinais próximos de legenda; as legendas dentro do player não são inspecionadas.
- `edu-video-incorporado → 5.14.4`: detecta vídeos e sinais próximos de audiodescrição; não verifica a audiodescrição.
- `form-accessible-name → 5.13.10`: só campos de formulário.
- `form-accessible-name → 5.9.1`: verifica nome acessível do campo; o item aceita rótulo ou propósito visualmente evidente, o que é revisão humana.
- `keyboard-focus-not-obscured → 5.1.3`: paradas de Tab medidas na amostra, sobreposição por elementos fixos.
- `keyboard-focus-visible → 5.1.1`: até 40 paradas de Tab por página; mudança de pixel não comprova que o indicador é percebido.
- `keyboard-menu → 5.1.13`: só menus detectados.
- `keyboard-modal → 5.1.4`: só ordem de foco ao abrir e fechar diálogos detectados.
- `keyboard-modal → 5.1.6`: só diálogos detectados.
- `keyboard-skip-link → 5.7.11`: verifica o mecanismo na página carregada.
- `keyboard-skip-link → 5.7.12`: verifica cada página da amostra; o conjunto de páginas do site só é coberto pela amostra.
- `keyboard-traversal → 5.1.13`: paradas de Tab na amostra, sem acionar os elementos.
- `keyboard-traversal → 5.1.6`: indício de armadilha nas paradas da amostra; confirmação humana.
- `layout-nontext-contrast → 5.11.4`: mede só bordas e fundos de campos com cores sólidas; botões e demais componentes ficam fora.
- `layout-reflow → 5.10.4`: viewport de 320 px de largura; não é emulação de zoom.
- `layout-text-spacing → 5.12.1`: aplica os quatro espaçamentos juntos e procura texto cortado.
- `layout-text-spacing → 5.12.2`: aplica os quatro espaçamentos juntos e procura texto cortado.
- `layout-text-spacing → 5.12.3`: aplica os quatro espaçamentos juntos e procura texto cortado.
- `layout-text-spacing → 5.12.4`: aplica os quatro espaçamentos juntos e procura texto cortado.

## Situação da edição

- **Lançamento:** a página de lançamento da ABNT (https://abnt.org.br/lancamento-da-abnt-nbr-17225/) confirma o evento de 11/03/2025, mas não informa a situação da norma.
- **Catálogo:** o catálogo da ABNT (https://www.abntcolecao.com.br/mpf/grid.aspx) não abriu (laço de redirecionamento, em 18/11/2026). A situação "Em Vigor" aparece só num trecho indexado por mecanismo de busca e **não foi confirmada diretamente**.
- **Sem compra:** nenhuma norma foi comprada e nenhum acesso foi criado.

## Correções e divergências do Anexo C

Erros de impressão corrigidos pelo sumário e pelo corpo da norma:

- 5.12.1: Anexo C imprime 5.1.12; sumário e corpo: 5.12.1.
- 5.14.2: Anexo C imprime "1.2 2"; lido como 1.2.2.

Nível divergente da WCAG 2.2 (registrado como está na norma; a cobertura WCAG do validador usa o nível oficial da WCAG):

- 5.9.4: o Anexo C indica 2.4.6 (A); na WCAG 2.2, 2.4.6 é AA.
