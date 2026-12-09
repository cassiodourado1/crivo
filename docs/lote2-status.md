# Status: Lote 2 (resumo no detalhe do servidor) e auditoria dos Lotes 3–5

Escrito para: quem revisa o PR e precisa saber o que já estava no código e o que mudou nesta entrega.

## Resultado da auditoria do Lote 2

O Lote 2 **já estava na `main`** antes desta tarefa. A premissa de que ele não tinha entrado não se confirmou no código mergeado:

- Commit `6554058` (`feat(servidor): resumo do resultado no detalhe da auditoria`) está na `main` pela PR #44.
- `apps/servidor/lib/ui/paginas/detalhe.ts`: `ResumoDoResultado()` é renderizado dentro de `ResultadoConcluido()`, antes dos três cartões de formato. Mostra o nº de barreiras confirmadas, até 3 títulos principais e o nº de pontos de revisão humana.
- `ProximosPassos()` (contato comercial) é chamado em `DetalhePagina()` depois da seção de resultado, portanto depois do resumo.
- Dados: `apps/report/lib/generate.ts` grava `resumo.json` ao lado do `index.html`; `apps/servidor/lib/servico.ts` (`lerResumo`) lê esse arquivo com validação estrita; `apps/servidor/lib/http.ts` passa o resumo só para auditorias concluídas. Sem o arquivo (relatório antigo), a seção não aparece e nenhum número é inventado.
- Testes: `apps/servidor/test/resumo.test.ts` cobre o resumo presente, o ausente e a ordem entre resumo e CTA comercial.

Não houve mudança de código nesta entrega, porque reimplementar um trecho já mergeado criaria duplicação.

Possível causa da divergência: a verificação de 08/12 23:54 pode ter sido feita numa cópia desatualizada ou numa auditoria antiga, sem `resumo.json`. Não consegui confirmar isso; fica registrado como incerteza.

## Itens 3.1–3.3, 4.1, 4.2, 4.4 e Lote 5 (conferidos no código da `main`)

| Item                                  | Situação                                                                                                 | Onde está                                                                     |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 3.1 Evidências fundidas nas barreiras | Feito. Não há seção própria de Evidências em `app.vue`.                                                  | `apps/report/app/app.vue`                                                     |
| 3.2 Plano sem repetição literal       | Feito. Fase 3 aparece em Metodologia.                                                                    | `apps/report/app/app.vue` (`#metodologia`)                                    |
| 3.3 Detalhes usáveis                  | Feito: contagem, busca por texto, filtro por critério WCAG, expandir/recolher tudo.                      | `apps/report/app/app.vue` (`#f-busca`, `#f-criterio`, `data-acao="expandir"`) |
| 4.1 Filtros refletidos na URL         | Feito (hash `#detalhes?…`).                                                                              | `apps/report/estatico/filtros.js`                                             |
| 4.2 Navegação mobile com 4–5 âncoras  | Feito (`nav-extra` / `nav-mais`).                                                                        | `apps/report/app/app.vue`, `apps/report/estatico/relatorio.css`               |
| 4.3 Flat na landing e no painel       | **Não feito.** Depende de decisão do Cassio sobre a demo (ver `docs/resultado-spec-visual.md`, seção 6). | —                                                                             |
| 4.4 Exemplos regenerados              | Feito: 16 `index.html` em `relatorios/2026-12-08_redesenho/` (pasta ignorada pelo git).                  | local                                                                         |
| Lote 5: `docs/entrega-m4.md`          | Feito: descrição corrigida para tema claro.                                                              | `docs/entrega-m4.md`                                                          |
| Lote 5: `docs/estado.md`              | Feito: seção do redesenho.                                                                               | `docs/estado.md`                                                              |

O status detalhado de cada lote continua em `docs/resultado-status.md`.

## Verificação local (branch `lote2-resumo-servidor`, a partir da `main` em `aacf785`)

Node 22.22.0, pnpm 10.34.9.

- `pnpm run lint`: na primeira execução do CI da PR, falhou por `prettier --check` no próprio `docs/lote2-status.md`, que eu tinha criado sem formatar. Corrigido no commit `522ff86`. O aviso do `docs/claude-plano-tela-resultados.md` (arquivo sem rastreamento do usuário, não versionado nem reformatado) só aparece no checkout local, onde esse arquivo existe; no CI ele não existe.
- `pnpm run typecheck`: passou (rc=0).
- `pnpm run build`: passou (rc=0), incluindo `build:css` do servidor.
- `pnpm run test`: **674 testes passaram** (rc=0).

## Pendências

- 4.3 (flat na landing e no painel): aguarda decisão do Cassio.
- Lint: o aviso do Prettier vem do arquivo sem rastreamento do usuário. Em CI limpo, deve passar.
- Risco já conhecido do PR #44 (timeout da autoauditoria com 3 unidades "não verificadas"): fora do escopo desta entrega; decisão do Cassio.

## Aprovação

Este PR só pode ser mergeado com `docs/aprovacao-sol.md` contendo "APROVADO" **e o número deste PR**. A aprovação da PR #45 não vale aqui.
