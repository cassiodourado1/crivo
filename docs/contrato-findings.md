# Contrato do `findings.json`

Versão `0.4.0` (`schemaVersion`). A 0.3.0 acrescentou a agregação de problemas; a 0.4.0 acrescentou
`sampledPages.loads[].readiness`, que registra cada sondagem de prontidão da página.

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
