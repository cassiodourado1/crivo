# Etapa de confiabilidade pré-M4: prontidão de conteúdo

> Registro histórico de 17/11/2026. O estado atual está em [estado.md](estado.md).

Data: 17/11/2026. Branch `fix/prontidao-conteudo` (a partir da `main` em `9b065d5`). PR aberto
para revisão, **sem merge**. O M4 não foi iniciado.

## 1. Problema

A validação externa do M2 confirmou uma falsa aprovação em joaodourado.ba.gov.br: o motor
esperava só o evento `load`, e as regras avaliaram a tela de carregamento da SPA ("Portal da
Entidade / Preparando o portal…").

## 2. Política de prontidão 1.0.0

Implementação em `packages/core/src/engine/readiness.ts`; o texto da política entra em
`limitations` de toda execução.

- **Quando age:** depois do `load`, na sondagem de cada página × viewport, em cada recarga para
  um grupo de regras e na leitura do menu da descoberta.
- **Pronta:** as três condições juntas, dentro do prazo (padrão 10 s, `limits.readinessTimeoutMs`):
  1. nenhum sinal de carregamento dominante;
  2. conteúdo visível (texto ou elemento semântico);
  3. duas leituras com 500 ms de intervalo estruturalmente estáveis.
- **`not-ready`:** as unidades planejadas da página × viewport ficam `not-verified`. O motivo e a
  evidência registram sinais, trecho de texto e captura (`capturas/prontidao-…-nao-pronta.png`).
- **`continuous-updates`:** sem sinal, com conteúdo, mas instável até o prazo. A auditoria segue
  e a limitação fica registrada. As recargas não exigem estabilidade, mas continuam exigindo
  ausência de sinal e presença de conteúdo.
- **Recargas:** só dispensam a segunda leitura quando a impressão digital (hash do texto visível
  renderizado e do `innerHTML`) é idêntica à do estado aceito na sondagem. Isso não comprova
  prontidão; só indica que é o mesmo DOM já aceito. Qualquer diferença usa o caminho conservador.
- **Contrato 0.4.0:** `sampledPages.loads[].readiness`. Migração de 0.1.0, 0.2.0 e 0.3.0 com
  `readiness = null` e a limitação "não avaliada".

Limites: ver `docs/limitacoes-e-riscos.md`, seção "Etapa de confiabilidade pré-M4". Não existe
detector universal de página pronta.

## 3. Fixtures e testes (`fixtures/site/pages/prontidao/`, `packages/core/test/readiness.test.ts`)

| Fixture                                                                          | Situação                                                                                                 | Resultado esperado e testado                                                                                                                                                  |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `estatica.html`                                                                  | página servida completa                                                                                  | `ready` em menos de 2 s; regras veem o conteúdo                                                                                                                               |
| `tardia.html`                                                                    | `aria-busy` + "Carregando…", conteúdo 1,5 s após o load                                                  | `ready` após ≥ 1 s; as 5 unidades veem o conteúdo real                                                                                                                        |
| `tardia-sem-indicador.html`                                                      | casca vazia, conteúdo 1,5 s após o load                                                                  | idem                                                                                                                                                                          |
| `infinita.html`                                                                  | carregamento que nunca termina                                                                           | `not-ready`; todas as unidades `not-verified`, com motivo, sinais, trecho e captura; plano marca não executadas                                                               |
| `continua.html`                                                                  | feed que cresce sem parar, sem indicador                                                                 | `continuous-updates` dentro do prazo; regras executam; limitação registrada; execução limitada (< 60 s)                                                                       |
| `provisoria.html` (adversarial)                                                  | provisório com mesma estrutura e tamanho, em revisita e em viewport 320×256, trocado aos 350 ms          | as recargas e o contexto 320×256 veem o conteúdo definitivo. Com o atalho antigo por contagem, o teste **falhou** (a regra viu "Conteudo provisorio"); verificado e revertido |
| `provisoria-tardia.html`                                                         | igual, trocado aos 2,5 s                                                                                 | **limite conhecido**: o caminho conservador aceita o provisório estável; o teste fixa e documenta o comportamento                                                             |
| `m2/visual/vazio.html`                                                           | página totalmente vazia                                                                                  | antes `not-applicable`; agora `not-ready` → `not-verified` (testado)                                                                                                          |
| `m2/visual/sem-texto.html` (nova)                                                | só uma imagem                                                                                            | recebe os casos `not-applicable` das regras visuais                                                                                                                           |
| `m2/visual/oculto.html` (nova)                                                   | texto só para leitor de tela (1×1 px, `clip: rect(0…)`, `nowrap`) em conteúdo que refaz o fluxo          | `layout-reflow` `passed` (antes da correção: não aprovava)                                                                                                                    |
| `m2/visual/oculto-parcial.html` e `clip-estatico.html` (novas, revisão do PR #9) | `clip-path: inset(50% 0 0 0)` (metade visível) e `clip: rect(0,0,0,0)` em elemento estático (sem efeito) | continuam medidos: `layout-reflow` `failed`; com a regex anterior o teste falhava (verificado e revertido)                                                                    |
| `prontidao/main-oculto.html` (nova, revisão do PR #9)                            | `main` oculto e vazio + `role=main` exibido com conteúdo                                                 | `ready`; regras veem o conteúdo (antes: sinal "main vazio" bloqueava; verificado)                                                                                             |
| `m2/visual/oculto-ruim.html` (nova)                                              | o mesmo texto oculto e uma linha visível sem quebra, página mais alta que o viewport                     | `layout-reflow` continua `failed`; a ocorrência é a linha visível, nunca o span oculto                                                                                        |

Correção adicional, motivada pela validação externa: o inventário visual compartilhado
(`packages/checks/src/layout/shared.ts`) exclui texto visualmente oculto das medições.

Asserção ajustada em `readiness.test.ts`: o `progressbar` vazio da fixture `infinita.html` deixou
de contar como sinal dominante (refinamento que impediu um spinner pequeno de bloquear
`m3/movimento-ambiguo.html`). A fixture continua `not-ready` pelo `aria-busy` no `main` e pelo
texto "Preparando o portal…". Nenhuma fixture existente foi alterada para esconder regressão.

## 4. Tempo (medido)

Medido com `onTiming` e com a CLI, sem encurtar a janela do M3 nem remover isolamento.

| Amostra                                                        | Antes              | Depois                                                                            | Observação                                                                                                |
| -------------------------------------------------------------- | ------------------ | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Teste da CLI (`/` + `idioma/sem-lang.html`, catálogo completo) | —                  | 74 s com prontidão em toda recarga (2ª leitura de 500 ms em 68 navegações: ~32 s) | desperdício demonstrado                                                                                   |
| Mesma amostra, atalho por impressão digital                    | —                  | 40 s (navegação 36,7 s → 3,5 s)                                                   | só elimina a 2ª leitura quando o DOM é idêntico ao aceito na sondagem                                     |
| CLI, amostra da entrega do M3 (`/` + 5 páginas `m3/`)          | 100 s (`main`, M3) | 108 s                                                                             | mesmos resultados (85/4/113/62/168 unidades; 19 problemas)                                                |
| CLI, fixtures de prontidão (4 páginas)                         | —                  | 156 s                                                                             | `infinita` e `continua` esperam o prazo de 10 s na sondagem de cada viewport                              |
| Suíte completa                                                 | 109 s (M3)         | 118 s (445 testes)                                                                |                                                                                                           |
| joaodourado.ba.gov.br (1 página)                               | —                  | 362 s                                                                             | SPA: sondagem pronta em 4,6 s; navegação média de ~8 s por recarga (carga + render da SPA), 37 navegações |
| faifaculdade.com.br (3 páginas)                                | —                  | 1.201 s (orçamento esgotado)                                                      | navegação média de 13 s; 38 unidades com `page.goto` acima de 30 s; prontidão de ~0,5 s não é o gargalo   |

O primeiro atalho por contagem de elementos e tamanho de texto foi **descartado**: o teste
adversarial mostrou que ele aceitava conteúdo provisório (seção 3). Não foi aberto projeto
amplo de otimização. O custo restante nos sites externos vem do carregamento das páginas e do
número de recargas por grupo de regras (isolamento preservado).

## 5. Validação externa

Uma execução por site, catálogo completo (inclui o M3), descoberta com até 3 páginas, sem
login nem envio, proteções existentes. Os `findings.json` ficam fora do repositório.
**Nenhum resultado serve para aceite de site nem declara conformidade.**

| Site                  | Situação                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| joaodourado.ba.gov.br | **Completa para 1 página** (a descoberta não achou outras candidatas da mesma origem). 85 unidades em 362 s. Prontidão `ready` em cerca de 4,6 s nos dois viewports, com o conteúdo real ("PREFEITURA MUNICIPAL JOÃO DOURADO…"), confirmado pelas capturas. A falsa aprovação do M2 (tela "Preparando o portal…") **não se repetiu**.                                       |
| faifaculdade.com.br   | **Parcial.** 3 páginas e 248 unidades, com o orçamento de 20 min esgotado. Prontidão `ready` em cerca de 0,5 s em todas as sondagens. 38 unidades `not-verified` por navegação acima de 30 s (o `load` do site é lento no Chromium), e p3 no desktop ficou toda `not-verified` por orçamento. Sem nova tentativa: não há hipótese nova, o gargalo é o carregamento do site. |

Revisão manual (verificação pontual no Chromium, só leitura, GET/HEAD):

| Achado                                                                    | Regra / causa                                                          | Classificação                                                        | Evidência                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| joaodourado: link `/acessibilidade` no celular                            | `content-link-accessible-name` / `link-empty-name`                     | **Verdadeiro positivo confirmado**                                   | Em 390 px o link só tem `<svg aria-hidden="true">`, sem texto, `aria-label` ou `title`; no desktop tem o texto "Acessibilidade" (por isso só reprova no celular)                                                                                                                                                     |
| joaodourado: spans " (abre em nova aba)"                                  | `layout-reflow` / `reflow-unwrapped-text` (regra conclusiva, `failed`) | **Falso positivo confirmado, corrigido**                             | `position: absolute`, 1×1 px, `clip: rect(0 0 0 0)`, `nowrap`: texto só para leitor de tela medido como texto visual. O inventário visual passou a excluir texto visualmente oculto (fixtures `oculto.html` e `oculto-ruim.html`). O documento de 357 px em 320 px continua sendo motivo de revisão (`needs-review`) |
| joaodourado: cartões "Consulte os diários…"                               | `layout-text-spacing` / `text-spacing-new-clip`                        | Provável verdadeiro positivo                                         | Com o espaçamento aplicado, o texto excede o `line-clamp: 2` (`scrollHeight` 59 > `clientHeight` 39); o estado sem espaçamento no desktop não foi medido de forma independente                                                                                                                                       |
| joaodourado: campo "Buscar no portal"                                     | `dynamic-status-messages` / `not-verified`                             | Limitação do método (não é aprovação nem falso negativo de violação) | `type="text"` sem `role`: fora dos seletores de busca da regra; sem digitação, nada foi concluído                                                                                                                                                                                                                    |
| faifaculdade: logotipo, ícone do WhatsApp e campo "Nome" (`id` duplicado) | `content-link-accessible-name`, `form-accessible-name`                 | **Verdadeiros positivos confirmados** (revisão do M2, mesmo HTML)    | Ver `docs/validacao-externa-m2.md`                                                                                                                                                                                                                                                                                   |
| faifaculdade: links dos slides `a.swiper-slide-inner` → `/inscreva-se`    | `content-link-accessible-name` / `link-empty-name`                     | **Verdadeiro positivo confirmado**                                   | Sem texto, `aria-label` nem `title`; só um `div` filho                                                                                                                                                                                                                                                               |
| faifaculdade: carrossel da home                                           | `dynamic-moving-content` / `not-verified`                              | Coerente, sem conclusão                                              | Em 8 s o `transform` não mudou e não há botão de pausa; ausência de sinal não é aprovação nem falso negativo                                                                                                                                                                                                         |
| faifaculdade: caixa "Não", `axe:color-contrast`, foco visível             | vários                                                                 | Suspeitas não revisadas                                              | Mantidas do M2                                                                                                                                                                                                                                                                                                       |

Falsas aprovações confirmadas nesta amostra: **nenhuma**. Isso não exclui sua existência; ver
os limites da prontidão, por exemplo conteúdo provisório estável sem sinal.

## 6. Pendências de aceite

- **Esta etapa:** o PR aguarda revisão do supervisor. A política é heurística e tem limites
  documentados. A validação externa cobre só 1 página do joaodourado e é parcial no faifaculdade.
- **M3:** as regras novas tiveram um primeiro contato com sites reais (joaodourado: carrossel
  com pausa observado; faifaculdade: sem sinal). Ainda não há validação ampla nem aceite.
- **M2:** suspeitas não revisadas (caixa "Não", contraste, foco visível); tempo de navegação de
  30 s insuficiente para o faifaculdade no Chromium; aceite do supervisor. A falsa aprovação por
  tela de carregamento foi tratada pela política, com os limites registrados.
- **M1:** a dívida em `docs/planejamento/estado-final-m1.md` continua aberta.
- **NBR 17225:** mapeamento pendente até conferir uma fonte oficial.
- O M4 não foi iniciado.
