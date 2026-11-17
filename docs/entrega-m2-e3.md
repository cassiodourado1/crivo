# M2 — entrega 3: adaptação visual e ponteiro

> **Estado atual:** integrada à `main` pelo PR #6 (commit `6072a06`, merge `3bedf72`). Depois do
> merge, quatro regras foram reclassificadas como revisão humana, as capturas antes/depois foram
> implementadas e houve validação externa limitada (seção "Pós-merge"). As seções seguintes, até
> "Limitações", descrevem a versão do commit `6072a06` e estão preservadas como registro.

Implementação local em 17/11/2026. O catálogo passa de 26 para 36 checkIds. No momento desta implementação (commit `6072a06`) ainda não havia push, merge nem auditoria externa. O aceite integral do marco continua separado desta implementação: permanecem a validação externa e o aceite pendentes do M1.

## Alterações

- `packages/checks/src/layout/`: sete regras de reflow, tamanho de texto, espaçamento, orientação, contraste não textual, cores forçadas e movimento reduzido; utilitários de medição e captura.
- `packages/checks/src/pointer/`: três regras de tamanho/espaçamento de alvos, candidatos a arrastar e conteúdo por hover/foco.
- `packages/core/src/engine/check-api.ts` e `run-audit.ts`: condições de navegador por regra, contextos isolados e filtro de viewport aplicado tanto ao plano quanto à execução. Aproveita o trabalho já iniciado no branch.
- `packages/checks/src/index.ts`, testes de catálogo e CLI: registro e contagem das 36 regras.
- `packages/checks/test/visual.test.ts` e seis páginas em `fixtures/site/pages/m2/visual/`: 33 testes novos.
- README, catálogo gerado, planejamento e limitações: comportamento real e desvios explícitos.

## Verificação

Ambiente: Node 22.22.0 e Chromium gerenciado pelo Playwright.

- `pnpm build`: aprovado.
- `pnpm lint`: aprovado na verificação final, após os ajustes e a documentação.
- `pnpm test` (registro do commit `6072a06`): 386 de 387 testes aprovados; único teste com falha continha contagens antigas de 26 regras. As duas expectativas foram atualizadas para 36; o arquivo da CLI foi reexecutado separadamente: 9/9 aprovados. Assim, todos os 387 testes foram verificados com sucesso entre a suíte e a reexecução direcionada, sem alterar a implementação para acomodar o teste.
- `pnpm exec vitest run packages/checks/test/visual.test.ts`: 33 aprovados.
- `pnpm docs:gerar`: catálogo atualizado.
- CLI real com todas as 36 regras em seis páginas locais: 32,265 s, 396 unidades planejadas e executadas, JSON validado no contrato 0.2.0, 53 capturas. Essa medição não demonstra o orçamento de dois minutos em sites lentos nem representa toda a fixture do M2.

Relatório local ignorado pelo Git: `auditoria-m2-e3/findings.json`. As capturas ficam em `auditoria-m2-e3/capturas/`. As URLs locais são efêmeras; para reproduzir, iniciar novamente o servidor fixture e executar as seis páginas abaixo.

Amostra do resultado:

```json
{
  "checkId": "layout-reflow",
  "pageId": "p2",
  "stateId": "loaded",
  "viewportId": "desktop",
  "status": "failed",
  "reason": "Documento 6384×937; viewport 320×256. Texto amostrado: 7/7."
}
```

A cobertura de 80/119 unidades conclusivas (67,2%) mede conclusão das verificações, não conformidade nem nota WCAG. Os 17 resultados não verificados têm justificativas de aplicabilidade não demonstrada (CAPTCHA, arrastar e hover); não houve erro de execução nessa auditoria.

## Casos controlados

| Página            | Evidência e resultados esperados                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `bom.html`        | Reflow, espaçamento, orientação e geometria de alvos aprovados no escopo medido; avaliações humanas permanecem em revisão. |
| `ruim.html`       | Texto sem quebra reprova reflow; corte novo reprova espaçamento; controles pequenos, contraste e arrastar geram revisão.   |
| `ambiguo.html`    | Tabela, elipse, controle nativo, slider e animação exercitam exceções e revisão.                                           |
| `orientacao.html` | Conteúdo principal ocultado em paisagem gera revisão.                                                                      |
| `hover.html`      | Conteúdo relacionado por ARIA permite observar hover, foco, Escape e persistência; conclusão permanece humana.             |
| `vazio.html`      | Verifica ausência de aplicabilidade quando demonstrável e evita aprovar arrastar/hover apenas por ausência de sinais.      |

Regras humanas não têm casos `passed`/`failed` artificiais. A bateria cobre condições ambíguas, ausência de sinal, limiares de geometria e contraste e planejamento com falha ao abrir o navegador.

## Limitações e desvios de escopo conclusivo

- Viewport reduzido e DPR 2 são aproximação; **não são zoom real do navegador**. `layout-text-resize` permanece revisão humana.
- Contraste não textual considera um modelo simples de cores opacas. Contraste baixo não reprova automaticamente porque outras pistas visuais e exceções não foram eliminadas.
- Alvos usam geometria de 24 CSS px e espaçamento; tamanho inadequado gera revisão quando exceções não podem ser descartadas. 44 CSS px é só informação, sem reprovação AA.
- Orientação compara retrato/paisagem sem simular sensores; conteúdo ocultado exige revisão. Hover testa relações ARIA, até 20 gatilhos e persistência breve; não cobre todo conteúdo CSS ou tardio.
- Arrastar inventaria candidatos DOM e listeners de eventos de drag via CDP; não executa um arrasto real nem comprova alternativas. Sem candidatos continua não verificado.
- Cores forçadas e movimento reduzido são revisão humana. Movimento reduzido não demonstra o critério AAA 2.3.3 nem entra na cobertura conclusiva.
- Até 300 blocos de texto e 20 capturas por unidade; iframes, shadow DOM, sobreposições complexas e conteúdo dinâmico não são plenamente avaliados. Detecções de corte/reflow exigem confirmação em sites reais antes de presumir ausência de falsos positivos.
- As regras de contraste, orientação, alvo e hover têm alcance conclusivo menor que a proposta original. Isso está explicitado no catálogo e nas limitações; não se declara atendimento completo desses critérios.
- Não foram acrescentadas dependências. Nenhuma etapa futura (M3, relatórios M4 ou publicação) foi implementada.

## Pós-merge: pendências do M2 tratadas (branch `feat/m2-pendencias`)

- **Reclassificação:** `layout-nontext-contrast`, `pointer-target-size`, `layout-orientation` e
  `pointer-hover-focus` passaram a `human-review-required`: nunca `passed`/`failed`, fora da
  cobertura conclusiva, medições preservadas como evidência. Catálogo: 36 regras (14 WCAG
  conclusivas, 19 WCAG de revisão humana, 2 boa prática, 1 informativa).
- **Capturas antes/depois** em reflow, espaçamento, orientação e cores forçadas, vinculadas à
  mesma unidade (`capturas/<unitId>-antes.png` e `-depois.png`), com as condições de cada imagem.
- **Verificação de referência antes destas mudanças (main em `3bedf72`):** `pnpm build` e
  `pnpm lint` aprovados; `pnpm test` em execução única: 20 arquivos, 387/387 aprovados (88 s).
  Perfil com as 36 regras em 16 páginas da fixture: 1.080 unidades em 79,0 s (Apple M1, 8 GB,
  Node 22.22.0, sem latência simulada).
- **Validação externa limitada:** ver [validacao-externa-m2.md](validacao-externa-m2.md).
  joaodourado.ba.gov.br bloqueada (tempo limite no celular; tela de carregamento de SPA no
  desktop); faifaculdade.com.br parcial (2 de 3 páginas completas), sem falso positivo
  confirmado na amostra revisada.

### O que ainda impede o aceite integral do M2

1. Validação externa bloqueada em joaodourado.ba.gov.br e parcial em faifaculdade.com.br;
   suspeitas da amostra não revisadas.
2. SPAs com tela de carregamento após `load` podem ter aprovações falsas (motor não espera o
   conteúdo); sem correção nesta etapa.
3. Tempo da fixture não medido com latência de rede para as 36 regras.
4. Aceite do supervisor. A dívida do M1 (validação externa e aceite) continua aberta.
