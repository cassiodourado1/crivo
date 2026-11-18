# Entrega do M6 (primeira parte): pacote educacional e eixo eMAG/LBI

Data: 17/11/2026. Branch `feat/m6-educacao`, a partir de `feat/m6-catalogo` (catálogo em
`docs/planejamento/catalogo-m6.md`, PR #12).

**Implementado com decisões provisórias.** Por orientação de Cassio, sigo sem aguardar as
decisões D1 a D7 do catálogo. Onde a decisão estava aberta, usei a opção mais conservadora e
reversível, listada na seção 2. O supervisor ainda precisa aprová-las ou ajustá-las. Não há
aceite retroativo do M1 ao M5. Não implementei o M7, o e-commerce nem o SEO.

## 1. O que foi feito

- **Pacote `@validador/packs`**, módulo `educacao`: seis regras do catálogo, ativadas só por
  `--pacote educacao`. Sem a opção, nenhuma auditoria muda; o catálogo de produção continua com
  42 regras.

  | Regra                                | Tipo           | WCAG 2.2                   | eMAG 3.1         | O que faz                                                                                                                                                                        |
  | ------------------------------------ | -------------- | -------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `edu-documento-pdf` (E1)             | revisão humana | 1.1.1, 1.3.1, 2.4.2, 3.1.1 | 3.8              | Sinais estruturais de PDFs da mesma origem: marcação, idioma, título, texto extraível e criptografia. Só com `--inspecionar-pdf`; sem a opção, `not-verified` e nenhum download. |
  | `edu-inscricao-entrada` (E2)         | informativa    | —                          | 6.2              | Entradas de matrícula e inscrição e seu destino: mesma origem, outra origem ou login. Não clica nem envia.                                                                       |
  | `edu-inscricao-formulario` (E3)      | revisão humana | 1.3.1, 3.3.2               | 6.5, 6.7         | Em formulário público de inscrição: grupos de opções sem fieldset e legend, e campos de formato (CPF, data, telefone, CEP, RG) sem instrução.                                    |
  | `edu-video-incorporado` (E4)         | revisão humana | 1.2.2, 1.2.5               | 5.1, 5.3         | Players conhecidos (`src` ou `data-src`, sem carregar) e `<video>`, com sinais próximos de transcrição, legenda, audiodescrição e Libras.                                        |
  | `edu-informacao-acessibilidade` (E5) | informativa    | —                          | (padrão federal) | Sinais de página e de símbolo de acessibilidade. Com `--instituicao-federal`, também a barra e os atalhos do padrão federal. A LBI entra só como contexto.                       |
  | `edu-tabela-cabecalhos` (E6)         | conclusiva     | 1.3.1                      | 3.9, 3.10        | Tabela claramente de dados sem nenhum cabeçalho dá `failed`; tabela ambígua (possível layout) dá `needs-review`; ausência de caption fica só registrada.                         |

- **eMAG 3.1:** os dados vêm da fonte oficial (https://emag.governoeletronico.gov.br/), conferida
  em 17/11/2026. Ficaram registrados as 45 recomendações e os critérios WCAG 2.0 citados no texto
  oficial de cada uma (`packages/packs/src/educacao/emag.ts`).
  - O painel gerado está em `docs/mapeamento-emag.md`.

    | Catálogo     | Real | Parcial | Manual | Ausente |
    | ------------ | ---- | ------- | ------ | ------- |
    | Produção     | 5    | 17      | 11     | 12      |
    | Com o pacote | 5    | 18      | 14     | 8       |

  - Registro histórico da entrega. Na revisão técnica de 18/11/2026, as cinco "real" (1.5, 3.1,
    4.1, 6.1 e 6.2) passaram a "parcial": hoje são 0 real, 22 parcial, 11 manual e 12 ausente na
    produção, e 0, 23, 14 e 8 com o pacote. Ver `docs/mapeamento-emag.md`.
  - É painel derivado, sem duplicar unidades, e não é nota.
  - As regras citam o eMAG no campo `references`, já existente.
- **LBI, art. 63:** o texto foi conferido em planalto.gov.br.
  - O relatório tem um parágrafo de contexto legal na metodologia, com link oficial e a frase
    "Este relatório não verifica o cumprimento da lei".
  - Nenhuma regra conclui "lei cumprida", e não há selo.
- **CLI:** `validador auditar … --pacote educacao [--inspecionar-pdf] [--instituicao-federal]`. As
  duas opções exigem o pacote.
- **Documentos gerados:** `docs/catalogo-educacao.md` e `docs/mapeamento-emag.md`, com teste de
  atualização.

## 2. Decisões provisórias (aguardam o supervisor)

| #   | Proposta do catálogo                                 | Implementado agora                                                                                                                                                                                                                                                                                                                   |
| --- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | Exceção restrita para baixar PDF                     | Só com `--inspecionar-pdf` (desligado por padrão, o que preserva o AGENTS.md). GET da mesma origem, até 10 PDFs únicos por execução e 10 MB cada (seção 3.1), em memória, só sinais estruturais. O teste confirma que nenhum texto do documento entra nas evidências e que, sem a opção, o servidor não recebe nenhum pedido de PDF. |
| D2  | Pacote opcional                                      | Implementado como proposto.                                                                                                                                                                                                                                                                                                          |
| D3  | Contrato 0.5.0 com campo `emag` e família `educacao` | **Não implementado:** o contrato continua 0.4.0. As referências ao eMAG vão em `references`, e as regras usam as famílias existentes. A migração para 0.5.0 fica para quando o supervisor decidir.                                                                                                                                   |
| D4  | Sem duplicação                                       | Implementado: referências não criam unidades. E3 não refaz a verificação de nome acessível (fica com `form-accessible-name`).                                                                                                                                                                                                        |
| D5  | Classificação de cobertura                           | A da seção 3 do catálogo, aplicada em `emag.ts`.                                                                                                                                                                                                                                                                                     |
| D6  | Sem login                                            | Implementado: destinos com login ou de outra origem só são informados. Nenhum formulário é enviado; o teste confirma que só houve pedidos GET e HEAD.                                                                                                                                                                                |
| D7  | Padrão federal só quando informado                   | Implementado com `--instituicao-federal`.                                                                                                                                                                                                                                                                                            |

## 3. Verificação

- `pnpm build` e `pnpm lint`: sem erros.
- **`packages/packs/test`** (27 testes, todos passando):
  - leitor de PDF com fixtures sintéticas (marcado e sem marcação gerados pelo Chromium;
    digitalizado escrito à mão);
  - dados do eMAG e metadados;
  - documentos gerados atualizados;
  - casos de cada regra nas fixtures `m6/`: sinal ou reprovado, aprovado ou sem sinal, e ambíguo;
  - sem download sem autorização;
  - sem texto do PDF nas evidências;
  - classificação dos destinos de inscrição;
  - padrão federal só quando informado;
  - tabela reprovada numa página com CSP `script-src 'self'`, provando que as regras não usam
    `eval`.
- **Relatório:** o teste do contexto legal da LBI passa (17/17).
- **CLI:** teste do `--pacote` e dos erros de uso.
- **CLI local**, com 5 páginas `m6/`, `--pacote educacao` e `--inspecionar-pdf`:
  - 431 unidades em 89 s, com 48 regras;
  - resultados: `documentos` → PDF `needs-review`; `inscricao` → entradas e informação de
    acessibilidade `observed`; `inscricao-formulario` → `needs-review`; `videos` →
    `needs-review`; `tabelas` → `failed`;
  - as 6 unidades não executadas são do estado de validação vazia do motor existente, porque o
    formulário não tem campos obrigatórios.
- **Suíte completa:** `pnpm test` com 506/506 testes em 2 min 20 s.

## 3.1 Limites reais do download de PDF (revisão consolidada)

- **Limite de bytes:** imposto **durante** a transferência, que é abortada ao passar de 10 MB. Um
  `Content-Length` declarado acima do limite é recusado sem ler o corpo.
- **Redirecionamentos:** seguidos manualmente, com cada `Location` validado **antes** de nova
  requisição (mesma origem, http/https). O destino externo nunca é requisitado.
- **Proxy de saída:** quando configurado (servidor do M7), o download passa por ele, por HTTP em
  forma absoluta ou túnel CONNECT para HTTPS, e herda os bloqueios de SSRF.
- **Descompressão:** limitada na própria operação (`maxOutputLength` do zlib), com orçamento
  total de 30 MB por documento, até 2.000 fluxos e 3 s. Ao atingir um limite, o resultado é
  marcado como "leitura incompleta".
- **Orçamento:** até 10 PDFs únicos **por execução**, com download deduplicado entre as unidades.
  A evidência e a contagem de cada unidade não mudam.
- **Testes** (`packages/packs/test/pdf-limites.test.ts`): resposta sem `Content-Length`,
  excedente interrompido no meio, `Content-Length` excessivo, redirecionamento externo sem
  requisitar o destino, redirecionamento interno, compressão expansiva, deduplicação e
  orçamento.

## 4. Limitações e riscos

- **PDF:** a leitura estrutural é heurística, feita sobre os bytes e os fluxos comprimidos.
  - PDFs incomuns, criptografados ou com marcação em estruturas não previstas podem dar sinal
    errado ou indeterminado.
  - Ordem de leitura, alternativas de imagem e tabelas dentro do PDF exigem revisão com leitor
    de tela.
- **Inscrição (E2 e E3):** depende de palavras em português no texto, no `aria-label` ou na URL.
  - Fluxos com outra nomenclatura não são reconhecidos.
  - A regra não segue o fluxo, não preenche e não envia.
- **Vídeo (E4):** detecta players por uma lista versionada de domínios; outros players não são
  reconhecidos. As legendas dentro de iframes de outra origem não são inspecionáveis.
- **Informação de acessibilidade (E5):** registra só a presença de sinal, sem dizer nada sobre o
  cumprimento da LBI. O padrão federal depende do que o usuário informa.
- **Tabelas (E6):** a heurística de "claramente de dados" (3 linhas, 2 colunas, 70% das células
  com texto, sem aninhamento nem controles) pode deixar tabelas reais em revisão. Por desenho,
  ela não reprova tabelas de layout.
- **eMAG:** a classificação de cobertura é julgamento técnico documentado e depende de aprovação
  (D5). Recomendações AAA (3.11 e 3.12) ficam fora do escopo.
- **NBR 17225:** continua pendente.

## 5. Fora deste marco

- M7 (publicação), pacotes de e-commerce e SEO, módulo de orçamento;
- lacunas do eMAG sem regra: 1.6, 1.7, 2.6, 3.4, 5.2 e 6.4 (catálogo futuro);
- LGPD, ISO, ADA e 508.
