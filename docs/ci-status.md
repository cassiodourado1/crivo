# Status: CI no GitHub Actions

Branch: `ci/acoes-github` (a partir de `main` em `a9bd7d5`).
Tarefa: `docs/claude-ci-task.md`.

## Passos

1. `git pull` na main e branch `ci/acoes-github` criada: concluído.
2. Revisão de `.github/workflows/ci.yml` contra a tarefa: concluído. Nenhuma correção de conteúdo foi necessária. Triggers (push na main, pull_request, workflow_dispatch), `ubuntu-24.04`, `timeout-minutes: 30`, `concurrency` por ref com cancelamento, `permissions: contents: read`, ordem dos passos e o comando de Chromium conferem.
   - `pnpm --filter @validador/report exec playwright --version` → `Version 1.65.1`. O servidor usa a mesma versão.
   - Badge do workflow adicionado ao `README.md`.
3. Execução local em um checkout limpo do commit (só arquivos versionados), na ordem da tarefa:
   - `pnpm install --frozen-lockfile`: ok.
   - `playwright install chromium`: ok.
   - `pnpm lint`: ok (rc=0).
   - `pnpm typecheck`: ok (rc=0).
   - `pnpm build`: ok (rc=0).
   - `pnpm test`: **38 arquivos, 665 testes, verdes**.

## Por que 665 e não 674

A tarefa cita 674 testes, que é o número da branch `feat/resultado-redesenho` (PR #44). Esta branch parte da `main`, que ainda não tem os testes do redesenho. O CI deste PR roda 665 testes. Depois que o CI estiver na `main`, o rebase do PR #44 deve dar 674.

## Pendências

- Execução do CI no GitHub: verde (job `Verificar`, ubuntu-24.04), https://github.com/cassiodourado1/crivo/actions/runs/48188674246
- Aprovação: esperar `docs/aprovacao-sol.md` com "APROVADO" antes do merge deste PR. O PR #44 **não** será mergeado nesta tarefa.
- Rebase do `feat/resultado-redesenho` sobre a `main` só depois do merge deste PR.
- Ambiente: a verificação local foi no macOS. O CI roda em `ubuntu-24.04`; a execução do GitHub é a verificação real para Linux.
