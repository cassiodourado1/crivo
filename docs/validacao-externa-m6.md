# Validação externa do pacote educacional (M6)

Data: 18/11/2026. Primeira execução do pacote educacional num site real.

**Hipótese nova:** o pacote nunca tinha sido exercitado fora das fixtures. Não é repetição das
validações do M2 e da prontidão.

**Site:** faifaculdade.com.br, instituição de ensino já usada nas validações anteriores.

**Proteções:** só GET e HEAD, sem login, sem envio e sem clique. Os PDFs são lidos em memória, e
só os sinais estruturais são registrados. Os `findings.json` ficam fora do repositório.

**Nenhum resultado serve para aceite do site nem declara conformidade com a WCAG, o eMAG ou a
LBI.**

## Execuções

| Execução | O que rodou                                                                                                         | Resultado                                                                                                                                                                                                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1        | CLI, catálogo completo e pacote com `--inspecionar-pdf`, `--paginas 3`                                              | 3 páginas (home e duas de cursos de administração), 269 unidades e 206 executadas. Prontidão `ready` em todas as sondagens. A p3 no desktop ficou `not-verified` porque o orçamento de 20 min esgotou: é o gargalo conhecido de carregamento do site, sem relação com o pacote. |
| 2        | Só o pacote, depois das correções abaixo, em home, `/cursos-administracao/` e `/inscreva-se`, com navegação de 60 s | `/inscreva-se` carregou. Home e cursos estouraram os 60 s de navegação (carregamento lento do site).                                                                                                                                                                            |
| 3        | Só o pacote, em home e `/cursos-administracao/`, com navegação de 120 s. Tentativa única, sem novas repetições      | As duas páginas carregaram. Correções confirmadas (ver abaixo).                                                                                                                                                                                                                 |

## Achados e conferência manual

A conferência manual foi feita sobre o HTML obtido por GET e com `pdfinfo` no PDF.

| Achado                                                                                                          | Regra                           | Classificação                                                        | Evidência                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PDF "Clique aqui" (fluxo do curso) linkado como `http://faifaculdade.com.br/…pdf` numa página `https`           | `edu-documento-pdf`             | **Limitação confirmada e corrigida**                                 | Na execução 1, a regra não baixou o PDF e o declarou "de outra origem": o esquema `http` difere da origem `https` auditada, embora o host seja o mesmo. Agora o link `http` do mesmo host, na porta padrão, é lido pelo endereço `https`, que é a origem auditada. O endereço `http` nunca é requisitado, e o rebaixamento para `http` não existe (`pdfTarget`). |
| O mesmo PDF: sem marcação (tags), sem idioma e com título que não é exibido                                     | `edu-documento-pdf`             | **Verdadeiro positivo confirmado** (sinais para revisão)             | `pdfinfo`: `Tagged: no`. Sem `/MarkInfo`, `/StructTreeRoot`, `/Lang` e `/DisplayDocTitle`. Tem `Title` nos metadados. Gerado pelo Adobe Illustrator.                                                                                                                                                                                                             |
| Vídeos da home e da página de cursos não detectados                                                             | `edu-video-incorporado`         | **Limitação confirmada e corrigida**                                 | Na execução 1, a regra disse "nenhum vídeo reconhecido" (`not-verified`, sem falsa aprovação). Os vídeos são widgets de construtor de página com imagem de capa: o iframe do YouTube só nasce com o clique, e a URL do player fica num atributo JSON. A regra 1.1.0 detecta essas fachadas sem clicar.                                                           |
| 3 vídeos na home e 2 na página de cursos                                                                        | `edu-video-incorporado`         | **Verdadeiro positivo confirmado** (presença de vídeo, para revisão) | O HTML tem 3 e 2 widgets de vídeo, com URLs `youtube.com/watch` e `youtu.be`. Nenhum texto próximo cita transcrição, legenda, audiodescrição ou Libras. As legendas dentro do player não foram inspecionadas, o que já é limite do método.                                                                                                                       |
| Entradas de inscrição: mesma origem na home e nos cursos; outra origem (CRM externo) a partir de `/inscreva-se` | `edu-inscricao-entrada`         | Coerente                                                             | A página `/inscreva-se` leva a um sistema de outra origem. Por desenho, o formulário de inscrição em si não foi auditado: sem automação fora da origem. `edu-inscricao-formulario` ficou `not-applicable` nas páginas da amostra.                                                                                                                                |
| Sem informação de acessibilidade                                                                                | `edu-informacao-acessibilidade` | Coerente                                                             | O HTML das três páginas não tem a palavra "acessibilidade" nem VLibras. É uma observação, não violação; a ausência de sinal não comprova descumprimento da LBI.                                                                                                                                                                                                  |
| Sem tabelas                                                                                                     | `edu-tabela-cabecalhos`         | Coerente                                                             | `not-applicable` em todas as páginas carregadas.                                                                                                                                                                                                                                                                                                                 |

Falsas aprovações confirmadas nesta amostra: nenhuma. As duas limitações produziam
`not-verified`, não `passed`.

## Revisão das suspeitas pendentes do M2

As três suspeitas que o M2 deixou sem revisão (`docs/validacao-externa-m2.md`) foram conferidas
com a execução 1 e com um navegador. A conferência só carregou a página, pressionou Tab e
capturou a tela: sem clique e sem envio, com pedidos que não fossem GET ou HEAD bloqueados.

| Suspeita do M2                            | Regra                                           | Classificação                                                        | Evidência                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Caixa "Não" (`#form-field-ensinomedio-0`) | `form-accessible-name` / `form-missing-name`    | **Verdadeiro positivo confirmado**                                   | A home tem dois formulários com os mesmos `id`: `ensinomedio-0` e `-1`, `Nome`, `email` e `curso`. Como `label for=` só se associa ao primeiro elemento com o `id`, no navegador as caixas "Não" e "Sim" e o seletor de curso do segundo formulário têm `labels.length = 0`. São exatamente os três campos apontados. |
| Rótulos do formulário com contraste baixo | `axe-wcag` / `axe:color-contrast`               | **Verdadeiro positivo confirmado**                                   | Cor computada do rótulo (ex.: `label[for=form-field-Celular]`): `rgb(122, 122, 122)` (#7a7a7a), 16 px, peso 400, sobre fundo branco. Razão de contraste de 4,29:1, abaixo de 4,5:1 (1.4.3).                                                                                                                           |
| Paradas de Tab sem mudança visível        | `keyboard-focus-visible` / `focus-visible-none` | **Misto: 2 falsos positivos (corrigidos) e 2 verdadeiros positivos** | Ver abaixo.                                                                                                                                                                                                                                                                                                           |

### Foco visível: falso positivo por rolagem suave

Na execução 1, a regra reprovou o botão "Reproduzir vídeo" e mais um elemento: a tela inteira
não mudou entre antes e depois do Tab.

- **Causa:** o site usa `scroll-behavior: smooth`, e o navegador só começa a rolar no quadro
  seguinte ao Tab. A regra capturava na hora: via o elemento fora da tela (y = 862 numa tela de 768) e a página sem mudança.
- **Medição manual:** 1,5 s depois, a página tinha rolado 531 px e o botão aparecia com o anel de
  foco padrão do navegador.
- **Gravidade:** era um `failed` indevido numa regra conclusiva.
- **Correção:** `settleScroll` em `activeStop`, usado por todas as regras de teclado. A medição
  espera as posições de rolagem (da janela e dos contêineres ancestrais) ficarem estáveis por 3
  quadros, com limite de 1,5 s. O CSS do site não é alterado. As regras de teclado passam para a
  versão 1.0.1.
- **Fixtures:** `foco-visivel-rolagem-suave.html` passa e `foco-visivel-rolagem-suave-nenhum.html`
  continua reprovado. Sem a correção, o teste falha.
- **Depois da correção, no site:** o botão de vídeo e o outro elemento deixaram de ser
  reprovados, e as paradas inconclusivas caíram de 21 para 18.

Os 2 `none` restantes são **verdadeiros positivos confirmados**: os links dos slides 18 e 19 do
carrossel de cursos.

- **Sem indicador visível:** o link recebe foco e tem o anel padrão no CSS (`outline: auto`),
  mas na captura nada aparece em volta do cartão, porque o anel fica recortado pelo contêiner
  do carrossel.
- **Sem nome acessível:** o link também não tem nome, o mesmo problema dos slides já confirmado
  no M2.

## Correções derivadas

- **`edu-documento-pdf` 1.1.0:** alinhamento `http` → `https` do mesmo host. Teste em
  `packages/packs/test/educacao.test.ts`: casos de upgrade, mesma origem, outro host, porta
  explícita, credenciais, rebaixamento e outro esquema.
- **Regras de teclado 1.0.1:** espera da rolagem após cada mudança de foco (ver acima).
- **`edu-video-incorporado` 1.1.0:** detecção de fachadas. Fixture
  `fixtures/site/pages/m6/videos-fachada.html`: um widget com URL em JSON escapado e um
  `lite-youtube` contam como vídeo; um link de canal e um `data-href` fora de contêiner de vídeo
  não contam. A fixture nunca acessa o player.

## Limites

- **Amostra:** um site, 3 páginas e só o desktop nas regras do pacote, que rodam no desktop por
  desenho.
- **Carregamento do site:** com 60 s de navegação, as páginas falharam; precisaram de 120 s na
  execução isolada. Não há hipótese nova para insistir.
- **Fachadas:** só são reconhecidas quando a URL do player está nos atributos e o elemento
  sinaliza vídeo (classe ou nome de atributo com "video", ou `lite-youtube`/`lite-vimeo`).
  Players montados só por script, sem esse sinal, continuam fora.
- **Formulário de inscrição:** a regra continua sem exercício em formulário real da mesma origem
  nesta amostra.
