# Catálogo de regras

<!-- Arquivo gerado por `pnpm docs:gerar`. Não editar manualmente. -->

Contrato do findings.json: versão `0.4.0` (esquema em [findings.schema.json](findings.schema.json)).

Total de regras no catálogo de produção: **6**.

Resultados de regras informativas são descritivos: `observed` não é aprovação e
`not-observed` não é violação. Eles não entram em cobertura nem em nota.
Nenhum resultado automático equivale a declarar conformidade com a WCAG.
Em regras avaliativas, `passed` significa que a verificação automatizada descrita
no método foi aprovada; não significa atendimento integral do critério WCAG citado.

| ID | Título | Tipo | Automação | Normativa | WCAG (nível) | Versão |
|---|---|---|---|---|---|---|
| `edu-documento-pdf` | Documentos PDF da amostra (revisão) | assertion | human-review-required | wcag | 1.1.1 (A), 1.3.1 (A), 2.4.2 (A), 3.1.1 (A) | 1.1.0 |
| `edu-informacao-acessibilidade` | Informação de acessibilidade do sítio | informational | — | best-practice | — | 1.0.0 |
| `edu-inscricao-entrada` | Entradas de matrícula e inscrição | informational | — | best-practice | — | 1.0.0 |
| `edu-inscricao-formulario` | Formulário público de inscrição (revisão) | assertion | human-review-required | wcag | 1.3.1 (A), 3.3.2 (A) | 1.0.0 |
| `edu-tabela-cabecalhos` | Tabelas de dados com cabeçalhos | assertion | conclusive-capable | wcag | 1.3.1 (A) | 1.0.0 |
| `edu-video-incorporado` | Videoaulas e vídeos incorporados (revisão) | assertion | human-review-required | wcag | 1.2.2 (A), 1.2.5 (AA) | 1.1.0 |

## `edu-documento-pdf` — Documentos PDF da amostra (revisão)

Registra sinais estruturais dos PDFs da mesma origem linkados na página (marcação, idioma, título, texto extraível), para revisão humana. Só com autorização explícita de download.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.1.1 (A), 1.3.1 (A), 2.4.2 (A), 3.1.1 (A)
- **Família:** content
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** nenhum item (ver docs/mapeamento-nbr.md)
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Links para PDF (caminho .pdf ou type="application/pdf"). Sem a opção --inspecionar-pdf, nenhum arquivo é baixado e a unidade fica not-verified. Com ela (exceção restrita ao AGENTS.md, catálogo M6 D1): GET só de PDFs da mesma origem, até 10 PDFs únicos por execução (download deduplicado entre as unidades) e 10 MB cada, com limite imposto durante a transferência, redirecionamentos validados antes de seguir (mesma origem), proxy de saída quando configurado e descompressão limitada; processados em memória; só sinais estruturais são registrados, nunca o texto do documento.

- Sinais: marcação (MarkInfo/Marked e StructTreeRoot), idioma (/Lang), título nos metadados e DisplayDocTitle, fontes (texto extraível) ou só imagens (indício de digitalização), criptografia.
- **needs-review:** PDFs analisados, com os sinais. **not-verified:** inspeção não autorizada, nenhum PDF da mesma origem, acima do limite ou erro. **not-applicable:** nenhum link para PDF.
Pacote educacional (opcional, ativado por --pacote educacao). Somente páginas públicas: sem login, sem cadastro e sem envio de formulários.

### Aplicabilidade

Páginas com links para documentos PDF, no estado loaded (desktop).

### Exceções consideradas

- PDFs de outra origem não são baixados. Exceção única: link http do mesmo host numa página https é lido pelo endereço https (mesma origem auditada), nunca pelo http.

### Exige revisão manual

- Ordem de leitura, alternativas de imagens, tabelas e formulários dentro do PDF exigem verificação com leitor de tela.
- A leitura estrutural é heurística: PDFs com estrutura incomum podem não ser lidos.

### Referências

- [eMAG 3.1 — Recomendação 3.8: Disponibilizar documentos em formatos acessíveis](https://emag.governoeletronico.gov.br/)
- [Técnicas PDF para WCAG 2.2 (W3C)](https://www.w3.org/WAI/WCAG22/Techniques/#pdf)

## `edu-informacao-acessibilidade` — Informação de acessibilidade do sítio

Informa sinais de página de acessibilidade e de símbolo de acessibilidade; com --instituicao-federal, também sinais do padrão federal (barra e atalhos). Não verifica cumprimento de lei.

- **Tipo:** Informativa (informational)
- **Classificação normativa:** Boa prática (sem critério WCAG; fora da cobertura WCAG)
- **Critérios WCAG 2.2 (nível oficial):** —
- **Família:** brasil
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** nenhum item (ver docs/mapeamento-nbr.md)
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** observed, not-observed, not-verified

### Método

Links cujo texto ou aria-label contém "acessibilidade"; imagens com alt ou title de acessibilidade (símbolo). Com --instituicao-federal: elemento #barra-brasil e links com accesskey 1 a 4 (atalhos do padrão federal do eMAG).

- **observed:** sinais encontrados. **not-observed:** nenhum sinal. A LBI (art. 63, § 1º) aparece só como contexto: presença de sinal não comprova cumprimento da lei nem acessibilidade, e ausência de sinal não comprova descumprimento.
Pacote educacional (opcional, ativado por --pacote educacao). Somente páginas públicas: sem login, sem cadastro e sem envio de formulários.

### Aplicabilidade

Qualquer página, no estado loaded (desktop).

### Exceções consideradas

- observed não é violação nem aprovação; é informação descritiva.

### Exige revisão manual

- Se a página de acessibilidade descreve recursos reais e canais de contato.

### Referências

- [Lei 13.146/2015 (LBI), art. 63 — contexto legal (planalto.gov.br)](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm)

## `edu-inscricao-entrada` — Entradas de matrícula e inscrição

Informa links de matrícula, inscrição, vestibular ou processo seletivo e para onde levam (mesma origem, outra origem ou área com login). Não clica nem envia.

- **Tipo:** Informativa (informational)
- **Classificação normativa:** Boa prática (sem critério WCAG; fora da cobertura WCAG)
- **Critérios WCAG 2.2 (nível oficial):** —
- **Família:** form
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** nenhum item (ver docs/mapeamento-nbr.md)
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** observed, not-observed, not-verified

### Método

Links cujo texto, aria-label ou endereço corresponde a matr[íi]cula|inscri[çc][ãa]o|inscri[çc][õo]es|inscreva|vestibular|processo seletivo|seletivo. O destino é classificado como mesma origem, outra origem (ex.: sistema terceirizado) ou área com login (login|entrar|sign[ -]?in|\bsso\b|\/auth|acesso restrito|portal do aluno|[áa]rea do aluno).

- **observed:** entradas encontradas (incluir as páginas públicas na amostra). **not-observed:** nenhuma. Destinos com login ou de outra origem não são auditados (sem automação de login).
Pacote educacional (opcional, ativado por --pacote educacao). Somente páginas públicas: sem login, sem cadastro e sem envio de formulários.

### Aplicabilidade

Qualquer página, no estado loaded (desktop).

### Exceções consideradas

- observed não é violação nem aprovação; é informação descritiva.

### Exige revisão manual

- Percorrer o fluxo público de inscrição com tecnologia assistiva até onde não exige login nem envio.

### Referências

- [eMAG 3.1 — Recomendação 6.2: Associar etiquetas aos seus campos](https://emag.governoeletronico.gov.br/)

## `edu-inscricao-formulario` — Formulário público de inscrição (revisão)

Em páginas de inscrição, registra grupos de opções sem fieldset/legend e campos de formato (CPF, data, telefone, CEP) sem instrução, para revisão humana. Sem envio.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.3.1 (A), 3.3.2 (A)
- **Família:** form
- **Confiança:** Média
- **ABNT NBR 17225 (itens relacionados):** 5.9.6
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Aplicável quando a página tem campos de formulário e contexto de inscrição (matr[íi]cula|inscri[çc][ãa]o|inscri[çc][õo]es|inscreva|vestibular|processo seletivo|seletivo no título, h1, formulário ou endereço).

- Grupos de radio/checkbox com o mesmo name (2 ou mais) fora de fieldset com legend e de role group/radiogroup com nome.
- Campos de CPF, data, nascimento, telefone, celular, CEP ou RG (pelo name, id ou rótulo) sem instrução de formato no rótulo, em aria-describedby ou em title.
- Nomes acessíveis ausentes ficam com form-accessible-name (sem duplicar unidades).
- **needs-review:** sinais encontrados. **not-verified:** formulário de inscrição sem sinais (ausência de sinal não é aprovação). **not-applicable:** sem formulário de inscrição.
Pacote educacional (opcional, ativado por --pacote educacao). Somente páginas públicas: sem login, sem cadastro e sem envio de formulários.

### Aplicabilidade

Páginas públicas de inscrição com formulário, no estado loaded (desktop).

### Exceções consideradas

- Grupos com nome acessível por outro meio podem ser adequados; exige revisão.

### Exige revisão manual

- Se as instruções aparecem antes do campo e se o fluxo completo é acessível.

### Referências

- [eMAG 3.1 — Recomendação 6.5: Fornecer instruções para entrada de dados](https://emag.governoeletronico.gov.br/)
- [eMAG 3.1 — Recomendação 6.7: Agrupar campos de formulário](https://emag.governoeletronico.gov.br/)
- [WCAG 2.2 — Compreendendo o critério 3.3.2 Rótulos ou instruções](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html)

## `edu-tabela-cabecalhos` — Tabelas de dados com cabeçalhos

Verifica se tabelas de dados (calendários, horários, notas, editais) têm células de cabeçalho; reprova só tabelas claramente de dados sem nenhum cabeçalho.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Pode concluir sozinha (conclusive-capable)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.3.1 (A)
- **Família:** content
- **Confiança:** Alta
- **ABNT NBR 17225 (itens relacionados):** 5.6.3
- **Versão da regra:** 1.0.0
- **Status aceitos pelo contrato:** passed, failed, needs-review, not-verified, not-applicable

### Método

Tabelas visíveis, fora de role presentation/none e sem tabela aninhada. Tabela claramente de dados: ao menos 3 linhas e 2 colunas, 70% ou mais das células com texto e nenhum controle de formulário.

- **failed:** tabela claramente de dados sem nenhuma célula de cabeçalho (th, scope ou role columnheader/rowheader).
- **needs-review:** tabela ambígua (pode ser de layout, eMAG 1.6) sem cabeçalho.
- **passed:** todas as tabelas de dados têm cabeçalhos. A ausência de caption (título, eMAG 3.9) é registrada no motivo, sem reprovar.
- **not-applicable:** sem tabelas.
Pacote educacional (opcional, ativado por --pacote educacao). Somente páginas públicas: sem login, sem cadastro e sem envio de formulários.

### Aplicabilidade

Páginas com tabelas, no estado loaded.

### Exceções consideradas

- Tabelas de layout (eMAG 1.6 desaconselha) não são reprovadas: ficam em revisão.

### Exige revisão manual

- Se os cabeçalhos estão associados corretamente em tabelas complexas.

### Referências

- [eMAG 3.1 — Recomendação 3.9: Em tabelas, utilizar títulos e resumos de forma apropriada](https://emag.governoeletronico.gov.br/)
- [eMAG 3.1 — Recomendação 3.10: Associar células de dados às células de cabeçalho](https://emag.governoeletronico.gov.br/)
- [WCAG 2.2 — Compreendendo o critério 1.3.1 Informações e relações](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html)

## `edu-video-incorporado` — Videoaulas e vídeos incorporados (revisão)

Registra vídeos incorporados (players conhecidos e <video>) e sinais próximos de transcrição, legenda, audiodescrição ou Libras, para revisão humana.

- **Tipo:** Avaliativa (assertion)
- **Nível de automação:** Exige julgamento humano (human-review-required)
- **Severidade:** Grave
- **Classificação normativa:** WCAG (entra na cobertura se conclusive-capable)
- **Critérios WCAG 2.2 (nível oficial):** 1.2.2 (A), 1.2.5 (AA)
- **Família:** media
- **Confiança:** Baixa
- **ABNT NBR 17225 (itens relacionados):** 5.14.2, 5.14.4
- **Versão da regra:** 1.1.0
- **Status aceitos pelo contrato:** needs-review, not-applicable, not-verified (nunca passed nem failed)

### Método

Iframes cujo src ou data-src é de player conhecido (lista 1.0.0: youtube.com, youtube-nocookie.com, youtu.be, vimeo.com, dailymotion.com, pandavideo.com.br) e elementos <video>. Legendas dentro de iframe de outra origem não são inspecionáveis.

- Fachada (player carregado só depois do clique, como widgets com imagem de capa): elemento `lite-youtube`/`lite-vimeo`, ou elemento cuja classe ou nome de atributo contém "video" e cujos atributos trazem endereço de player conhecido. Sem clicar. Links comuns para o player (ex.: redes sociais) não contam.
- Procura, no bloco ao redor, textos de transcrição, legenda, audiodescrição ou Libras.
- **needs-review:** vídeo encontrado. **not-verified:** nenhum vídeo reconhecido (players fora da lista não são detectados).
Pacote educacional (opcional, ativado por --pacote educacao). Somente páginas públicas: sem login, sem cadastro e sem envio de formulários.

### Aplicabilidade

Páginas com vídeo incorporado, no estado loaded (desktop).

### Exceções consideradas

- Vídeo sem áudio ou que é alternativa a texto pode não exigir legenda.

### Exige revisão manual

- Se há legendas sincronizadas, audiodescrição e, quando pertinente, janela de Libras.

### Referências

- [eMAG 3.1 — Recomendação 5.1: Fornecer alternativa para vídeo](https://emag.governoeletronico.gov.br/)
- [eMAG 3.1 — Recomendação 5.3: Oferecer audiodescrição para vídeo pré-gravado](https://emag.governoeletronico.gov.br/)
- [WCAG 2.2 — Compreendendo o critério 1.2.2 Legendas (pré-gravadas)](https://www.w3.org/WAI/WCAG22/Understanding/captions-prerecorded.html)
