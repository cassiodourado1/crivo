# M0 — Instrução para a IA implementadora

Leia e siga o `AGENTS.md` na raiz do repositório. Consulte `docs/planejamento/relatorio-da-conversa.md` e `docs/planejamento/prompts-do-agente.md` como fonte de requisitos. Implemente apenas o M0, sem avançar para o M1.

Se este arquivo divergir do bloco "M0" de `prompts-do-agente.md`, **este arquivo prevalece**. Os prompts de M1 a M7 daquele documento são apenas contexto: não os execute.

**Objetivo:** executar ponta a ponta, com uma única regra real e sem interface de relatório.

## Prompt

```text
Implemente somente M0 do Validador de Acessibilidade seguindo o AGENTS.md.

Entregas:
1. Criar monorepo pnpm com packages/core, checks, packs e cli, fixtures/site, docs e configurações TS/Vitest/ESLint/Prettier.
   Incluir LICENSE (MIT), .gitignore, .env.example sem valores e a versão do Node fixada (engines e .nvmrc).
2. Definir contrato versionado para findings.json em Zod, com união discriminada assertion/informational e seus status válidos, além de evidências.
   Testes obrigatórios: informational+failed deve ser inválido; assertion+observed deve ser inválido; informational+observed válido; informational+not-observed válido.
   Definir modelo para executionPlan: unidades por checkId, pageId, stateId e viewportId; resultado por unidade. Diferenciar ocorrência e achado agregado, mesmo que agregação fique vazia no M0. Inclua unidades não executadas com not-verified e motivo.
   Incluir automationLevel = conclusive-capable | human-review-required para assertions, sem pontuação no M0.
   Campos de evidência que não se aplicam a uma regra (por exemplo, screenshot) são opcionais no esquema.
3. Criar motor que recebe URL, usa Playwright Chromium em viewport mobile 390x844 e desktop 1366x768, executa check(s) e gera pasta de saída com findings.json.
   No M0 existe um único estado: stateId = "loaded" (página carregada). Outros estados entram no M1.
   Aceitar somente URLs http e https; qualquer outro esquema é recusado com mensagem clara.
4. CLI: auditar <url...> [--saida pasta]. No M0 a CLI audita exatamente as URLs informadas (uma ou mais), sem descobrir páginas.
   A opção --paginas e a descoberta por sitemap ficam para o M1; não implementar agora.
5. Site fixture local com home, página de conteúdo, formulário e modal. Casos bom/ruim de idioma html lang.
   Os testes sobem o fixture num servidor estático local, em porta livre, e o encerram ao final.
6. Primeira regra: idioma primário da página (WCAG 3.1.1), kind=assertion, automationLevel=conclusive-capable.
   failed: atributo lang ausente, vazio ou com valor inválido. passed: valor válido.
   A regra não verifica se o idioma declarado corresponde ao conteúdo; documentar isso como revisão manual.
7. Capturar falhas de execução como not-verified sem derrubar a auditoria.
   Para testar, usar uma regra que lança exceção registrada apenas dentro do teste; ela não entra no catálogo de produção.
8. Gerar docs/catalogo.md com metadados das regras e README de instalação/execução
   (incluindo o passo de instalar o Chromium do Playwright).

Fora: sitemap, descoberta de páginas, pontuação, coleta avançada, outros estados, Nuxt, PDF, API web e outras regras.

Aceite: pnpm lint/test/build OK; CLI produz JSON validado; fixture dá passed e failed; regra que lança exceção vira not-verified; tipos informativos aceitam somente seus três status e não podem contaminar métricas; teste de unicidade da unidade (checkId/pageId/stateId/viewportId); testes de serialização e schemaVersion. Mostrar comandos e dados reais. Não implementar ainda as regras informativas: apenas contrato + testes.
```

## Formato da entrega

Devolva um resumo objetivo e verificável:

1. `git diff --stat`, branch e commit.
2. Comandos executados e saída completa de lint, test e build.
3. Caminho e amostra legível do `findings.json` gerado contra o fixture.
4. Lista de fixtures e quais casos cada um cobre (aprovado, reprovado).
5. Limitações, dúvidas e qualquer desvio em relação a este prompt, com justificativa.
6. Declaração de que nenhuma etapa futura foi implementada.

Se algo estiver ambíguo, pare e pergunte antes de decidir sozinho.
