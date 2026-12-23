# Contrato do `findings.json`

Versão `0.4.0` (`schemaVersion`). A 0.3.0 acrescentou a agregação de problemas; a 0.4.0 acrescentou
`sampledPages.loads[].readiness`, que registra cada sondagem de prontidão da página. A situação de
execução e de página (M9.1) é derivada, sem mudança de contrato.

- **Validação completa** em Zod (`packages/core/src/contracts`).
- **Esquema estrutural** em [findings.schema.json](findings.schema.json). As verificações cruzadas
  existem apenas no Zod.
- **Contratos antigos:** 0.1.0 (`packages/core/src/contracts/legacy/v0_1_0`), 0.2.0 e 0.3.0 (em
  `packages/core/src/contracts/findings.ts`). Só são lidos pela migração
  (`packages/core/src/contracts/migrate.ts`).

## Regras

- **Regras** têm `kind` e `normative` (`wcag` | `best-practice`). Os critérios WCAG trazem o nível
  oficial (`{ criterion: "1.1.1", level: "A" }`), conferido contra a tabela extraída do texto da
  WCAG 2.2 (86 critérios, com hash da fonte).
- `assertion` tem `automationLevel`; `human-review-required` nunca produz `passed` nem `failed`.
- `informational` é sempre `best-practice`, sem critério nem automação.

## Resultados

- **Dois eixos por unidade avaliativa:** `status` (passed, failed, needs-review, not-verified,
  not-applicable) e `completeness` (complete, partial, not-executed).
- `passed` e `not-applicable` exigem `complete`. Unidade não executada é `not-verified` +
  `not-executed`.
- Informativas mantêm só observed, not-observed e not-verified, sem completude.
- **Unidade de execução** = `checkId + pageId + stateId + viewportId`, com `unitId` estável. Toda
  unidade planejada tem exatamente um resultado.
- **Unidades agregadoras** (axe) guardam `subResults`: o resultado original de cada regra do axe,
  com nós de `violations` e de `incomplete` preservados (até 25 por regra e unidade; o restante é
  contado). Evidências trazem `ruleRef` (motor, regra, versão).
- **Ocorrência** tem `cause` (código estável da causa).
- **Achado agrupado** reúne só ocorrências de regras diferentes com causa equivalente demonstrada,
  no mesmo elemento, página, estado e viewport (ex.: `html-has-lang` do axe e
  `content-page-language`). Não altera resultados nem cobertura.

## Cobertura

**Cobertura automatizável conclusiva:**

- numerador: unidades `passed` ou `failed` com `completeness: complete`;
- denominador: unidades elegíveis únicas (regras `assertion`, `normative: wcag`,
  `conclusive-capable`), exceto `not-applicable`;
- uma unidade do axe com 64 regras pesa 1;
- reprovação em unidade parcial fica fora do numerador e é contada em `failedInPartialUnits`;
- revisão humana, boa prática e informativas ficam em painéis separados.

Não é nota de acessibilidade, nem cobertura da WCAG, nem percentual de conformidade.

## O que `passed` significa

`passed` significa que a verificação automatizada descrita no método da regra foi aprovada. **Não
significa atendimento integral do critério WCAG citado.**

## Situação da execução e das páginas (M9.1)

Derivada por `avaliarIntegridade` (`packages/core/src/contracts/integridade.ts`) a partir de
`sampledPages`, `executionPlan` e `results`. **Não é um campo novo do `findings.json`**: o contrato
continua 0.4.0, e a mesma função dá o mesmo veredito na CLI, no worker do servidor, no relatório
(HTML e PDF) e em quem lê o JSON depois. Uma execução antiga é classificada da mesma forma.

- Uma unidade está **concluída** quando o status não é `not-verified`. Uma unidade `needs-review`
  de regra conclusiva (completude `partial` por padrão) conta como concluída.
- Uma verificação é **avaliativa** quando é `passed`, `failed` ou `needs-review` (não aplicável não
  conta).
- **Execução**: `auditada` (todas as unidades concluídas, ao menos uma avaliativa e toda página
  `auditada`), `parcial` (alguma unidade não concluída, ou alguma página não auditada, com ao menos
  uma avaliativa) ou `nao-auditada` (nenhuma avaliativa: zero unidades planejadas, tudo `not-verified`
  ou só não aplicáveis).
- **Página**: `auditada`, `parcial`, `nao-auditada` (prontidão, sem conteúdo aplicável, orçamento
  de tempo), `inacessivel` (HTTP 4xx/5xx, erro de navegação/DNS/timeout, redirecionamento para
  outra origem, conteúdo não HTML) ou `falha-tecnica` (navegador indisponível ou falha de contexto).
  Se a página tem as duas causas, vale a falha técnica (ela indica problema da ferramenta).
- **Resultado** só existe para página `auditada`: `com-reprovacoes`, `revisao-humana` ou
  `sem-problemas-nas-verificacoes` (sem problemas **nas verificações executadas**). Página
  `parcial`, `nao-auditada`, `inacessivel` ou `falha-tecnica` nunca recebe resultado positivo.

Efeitos nos consumidores:

- **CLI:** o cabeçalho diz "Auditoria concluída" só para `auditada`; `parcial` diz "Auditoria
  parcial" e sai com código 0; `nao-auditada` diz "Auditoria NÃO realizada", imprime o motivo e sai
  com código 1 (`EXIT.erro`). O `findings.json` é gravado nos três casos.
- **Servidor:** o worker grava o `findings.json` e falha (código 1, com a linha `ERRO:`) quando a
  execução é `nao-auditada`. A fila marca `falhou` com a mensagem "Nenhuma verificação foi concluída:
  <motivo>" e não gera relatório. `parcial` segue como concluída, com relatório que declara a parcialidade.
- **Relatório (HTML e PDF):** `summary.situacao` traz a situação e a de cada página. Na execução
  `nao-auditada`, o HTML não diz "nenhuma barreira foi confirmada", a conclusão diz que a análise não
  foi realizada, e a apresentação em PDF vira uma única lâmina, sem números de barreiras nem tom verde.
- **Lote (`pnpm lote`):** lê só o código de saída, então `nao-auditada` aparece como "falhou (código 1)"
  e `parcial` como "concluída". O texto de `parcial` fica no relatório, não no lote.

Não é nota de acessibilidade, nem cobertura, nem conformidade. A situação diz o que foi verificado.

## Falhas de execução

Exceção na regra, tempo esgotado, resultado incompatível com o tipo, página que não carrega ou
navegador indisponível viram `not-verified` com motivo, sem interromper a auditoria.

## Migrar um findings.json 0.1.0, 0.2.0 ou 0.3.0

```sh
pnpm migrar auditoria-antiga/findings.json [--saida novo.json]
```

Grava o arquivo convertido para o contrato atual (padrão: `<entrada>.v0.4.0.json`) e um relatório de
migração ao lado. O original nunca é alterado e uma saída existente não é sobrescrita. Se algum item
não puder ser convertido com evidência (critério inexistente na WCAG 2.2, nível divergente da tabela
oficial, completude não comprovável), nada é convertido e o relatório lista o motivo (código de saída
`1`).
