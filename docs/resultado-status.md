# Status: redesenho da tela de resultados

Branch: `feat/resultado-redesenho` (a partir de `main` em `a9bd7d5`).
Plano: `docs/claude-plano-tela-resultados.md`. Spec visual: `docs/resultado-spec-visual.md`.

## Lote 0: pré-requisitos (concluído)

- `git pull`: main já estava atualizada com o remoto (`a9bd7d5`).
- Protótipo de referência `docs/exemplos/prototipo-tela-resultados.html`: **não estava no repositório**.
  Seguido apenas o plano, as decisões travadas e os tokens existentes. Ver a spec, seção 0.
- Ambiente: `pnpm` não estava no PATH e o Node padrão é 25; a suíte roda com Node 22.22.0 e
  `pnpm@10.34.9` (via npx).
- Baseline de testes (antes de qualquer mudança): 38 arquivos, 665 testes, todos verdes.
- Baseline do relatório da Tramontina (código atual, sem alteração):
  - `index.html`: 3.244.368 bytes; 20 `<section>`; 8 `<h2>`.
  - Capa: 6 barreiras confirmadas, 237 elementos reprovados, 23 revisões humanas, 675 indícios,
    929 problemas no total, 1584 ocorrências, 252 resultados.
  - Cobertura exibida: "32 de 75" testes conclusivos na capa, com percentual solto na metodologia.
  - Autoauditoria do relatório (catálogo de produção): aprovadas 14 · reprovadas **0** · revisão 35 ·
    não verificadas 19 · não aplicáveis 10.
- O relatório de referência fica em `relatorios/2026-11-18_tramontina/`, que é ignorado pelo git.
  Cópia "antes" e relatório da linha de base fora do repositório.

## Lote R: spec visual (concluído, sujeito à aprovação do PR)

- `docs/resultado-spec-visual.md`: tokens existentes, quatro camadas, componentes, navegação,
  acessibilidade e desvios do plano declarados.
- Pendência: a aprovação visual se faz sobre o relatório renderizado no PR, não sobre um protótipo
  separado (o do Sol não existe no repositório).

## Lote 1: P0, capa e barreiras (concluído)

- Capa: "Próximo passo sugerido" genérico substituído por `summary.primeiraAcao`, derivada da barreira nº 1
  com escala. Sem barreira confirmada: "Confirme o indício nº 1". Sem nada: texto que não promete aprovação.
- Indicadores da capa: barreiras confirmadas · elementos reprovados · pontos em revisão humana.
  Impactos e método saíram da capa (o método segue na metodologia).
- Cobertura: só "X de Y" (campo `percent` removido do modelo e dos limites).
- Barreiras: numeração única (`numero`, `key = b-N`), ordenadas por alcance (ocorrências × páginas),
  escala com texto e barra decorativa, link "Ver os N itens" para a âncora da barreira nos detalhes.
- Detalhes agrupados por barreira (`section#b-N`), com link de volta à lista.
- CSP: a barra de escala usa classes `data-faixa` (a CSP bloqueia `style` inline).
- Testes: `unidade.test.ts` atualizado; 3 testes novos (primeira ação, numeração, X de Y).
- Verificação: `pnpm test` 38 arquivos / 668 testes verdes; typecheck ok; prettier ok nos arquivos alterados.
  A autoauditoria do relatório roda dentro do teste de relatório: 0 reprovações.

## Lote 2: resumo no detalhe do servidor (concluído)

- O gerador grava `resumo.json` ao lado do `index.html` (barreiras confirmadas, pontos de revisão e até três títulos).
- O servidor lê esse arquivo com validação estrita (`lerResumo`); ausente ou malformado vira null.
- A página de detalhe mostra o bloco "Resumo do resultado" antes dos três formatos; o contato comercial fica depois (D4).
- Relatórios gerados antes deste lote não têm `resumo.json` e mostram só os formatos.
- `apps/servidor/lib/painel.css` regenerado: o commitado não tinha `list-decimal` nem `pl-5` (usados aqui); também continha três classes sem uso (`tabular-nums`, `visible`, `sm:grid-cols-3`), que saíram.
- Testes: `apps/servidor/test/resumo.test.ts` (5 testes). Suíte completa: 39 arquivos / 673 testes verdes; eslint dos apps limpo.

## Lote 3: evidências, plano e detalhes (concluído)

- 3.1 Evidências: a seção própria saiu. A miniatura do recorte fica no cartão da barreira; sem captura, o cartão diz o motivo. Revisões com recorte mantêm a miniatura (5 evidências, como na linha de base).
- 3.2 Plano: a fila de barreiras é o plano (primeiro passo + escopo + link). Seção "Plano" removida; a fase "Completar a verificação" foi para o apêndice (metodologia).
- 3.3 Detalhes: um cartão por ocorrência (`article.ocorrencia`), com seletor e trecho de HTML visíveis. Dados das regras uma vez por barreira. Filtros: prioridade, tipo, página, família, critério WCAG e busca no texto. Expandir/recolher tudo. Sem JS, tudo visível. Ordem grupo → prioridade → ocorrências mantida.
- Totais e indicadores continuam por achado (929 problemas); filtros contam cartões (1347 ocorrências nos grupos).
- Tamanho do `index.html` da Tramontina: 3.244.368 → 2.219.114 bytes (−32%).
- `IssueCard.vue` substituído por `OcorrenciaCard.vue`; `view.plan` removido (`verificacaoManual` no lugar).
- Suíte completa: 39 arquivos / 673 testes verdes. Autoauditoria do relatório (dentro do teste de relatório): 0 reprovações.

## Lote 4: acabamento (concluído, com um risco aberto)

- 4.1 Filtros no hash: `#detalhes?prioridade=alta&tipo=falha` recria o filtro ao abrir e é atualizado ao mudar. Sem JS, nada muda.
- 4.2 Celular (até 640 px): 4 âncoras (Resumo, Barreiras e plano, Detalhes técnicos, Metodologia) e "Mais seções" com Desempenho e Diagnóstico. Testado em 320 px sem rolagem horizontal.
- 4.3 Flat na landing e no painel: **não feito**. Depende de decisão do Cassio sobre a demo (ver spec, seção 6).
- 4.4 Exemplos regenerados em `relatorios/2026-12-08_redesenho/` (16 relatórios, pasta ignorada pelo git). Originais preservados.
- **Risco aberto (medido):** a autoauditoria do relatório da Tramontina regenerado tem 0 reprovações, mas duas unidades de `axe-wcag` (desktop e mobile) estouraram o tempo de 30 s e passaram de "aprovadas" para "não verificadas". Causa provável: DOM maior (1347 cartões, cada um com `<details>` focável). Também `keyboard-traversal` (desktop) estourou o tempo. Nenhuma regra ganhou aprovação nova. Caminhos para decidir: tirar o `<details>` de "Como reproduzir" de cada cartão, ou carregar o texto por regra. Não alterei o auditor nem o tempo limite.
- Auditoria da Tramontina regenerada (catálogo de produção): reprovadas 0; aprovadas 12 (antes 14); revisão 34 (antes 35); não verificadas 22 (antes 19); não aplicáveis 10.
- Suíte completa: 39 arquivos / 674 testes verdes.

## Pendências e decisões em aberto

- `pnpm lint` falha no `prettier --check` por causa de `docs/claude-plano-tela-resultados.md`, um
  arquivo não versionado do usuário. Não foi reformatado.
- Não há `.github/workflows` no repositório: não existem checks de CI para o PR. "Checks verdes"
  será tratado como a suíte local verde, declarado no PR.
- `apps/servidor/lib/painel.css` é regenerado pelo `pnpm build`; a versão regenerada foi commitada no Lote 2.
- Item 4.3 (flat na landing e no painel) depende de decisão do Cassio. Não será feito neste PR.
- Relatórios gerados antes deste PR não terão `resumo.json` (Lote 2) até serem regenerados.

## Lote 5: higiene de docs (concluído)

- `docs/entrega-m4.md`: descrição de cores corrigida (fundo claro do relatório; capa dos slides verde-azulada, não azul-noite; foco em roxo).
- `docs/estado.md`: "o visual está aprovado e não foi refeito" substituído pelo estado atual; seção do redesenho com sincronização com o remoto.
- Não tocado: `docs/planejamento/` (documentos de origem) e o CV (fora do repositório).

## Próximos lotes

- Nenhum lote pendente de código. Falta: aprovação visual, PR e decisão sobre o risco do axe e o item 4.3.
