# Entrega do M3: conteúdo dinâmico, informativas brasileiras e análise

Data: 17/11/2026. Branch `feat/m3`. Catálogo aprovado: `docs/planejamento/catalogo-m3.md`
(seção 5).

## Estado

- **Implementado:**
  - as seis regras do catálogo M3 v1, com fixtures e testes;
  - análise de problemas agregados (contrato 0.3.0);
  - mapeamento WCAG.
- **Aceite:** **não** há declaração de aceite integral. As pendências do M1 e do M2 continuam
  abertas (seção "Pendências preservadas").
- **Catálogo:** 42 regras.
  - 14 WCAG conclusivas;
  - 23 WCAG de revisão humana (19 + 4 do M3);
  - 2 de boa prática avaliativas;
  - 3 informativas (1 + 2 do M3).

## Regras do M3

| ID                                   | Tipo           | Status possíveis                       | Sinal                                                                                                                  |
| ------------------------------------ | -------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `dynamic-status-messages` (4.1.3 AA) | revisão humana | needs-review / not-verified            | mudança de texto após digitar "a" em campo de busca, dentro ou fora de região viva                                     |
| `dynamic-moving-content` (2.2.2 A)   | revisão humana | needs-review / not-verified            | carrossel que muda sozinho, animação infinita ou acima de 5 s, marquee, vídeo autoplay+loop; controle de pausa próximo |
| `dynamic-time-limits` (2.2.1 A)      | revisão humana | needs-review / not-verified            | `meta refresh` com atraso (F40/F41), exceção acima de 20 h, texto de tempo que muda sozinho                            |
| `dynamic-color-only` (1.4.1 A)       | revisão humana | needs-review / not-verified            | trecho que difere só pela cor; estado de erro, sucesso ou aviso sem texto nem ícone                                    |
| `brasil-overlay-detection`           | informativa    | observed / not-observed / not-verified | assinaturas de script de overlays conhecidos                                                                           |
| `brasil-libras-presence`             | informativa    | observed / not-observed / not-verified | VLibras (script e elementos `[vw]`) e Hand Talk (script)                                                               |

## Fixtures (`fixtures/site/pages/m3/`)

Nas regras humanas, "sucesso" significa ausência de sinal (`not-verified`), nunca aprovação.

| Regra     | Com sinal                                                                 | Ambíguo                                                                    | Sem sinal                      |
| --------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------ |
| status    | `status-bom.html` (região viva), `status-ruim.html` (fora de região viva) | `status-ambiguo.html` (a digitação tenta enviar; bloqueado → not-verified) | `estatico.html`                |
| movimento | `movimento-ruim.html`                                                     | `movimento-ambiguo.html` (com botão de pausa e indicador de carregamento)  | `estatico.html`                |
| tempo     | `tempo-ruim.html` (refresh de 600 s e contagem)                           | `tempo-ambiguo.html` (refresh acima de 20 h; horário estático ignorado)    | `estatico.html`                |
| cor       | `cor-ruim.html`                                                           | `cor-ambiguo.html` (marca colorida)                                        | `cor-bom.html`                 |
| overlay   | `overlay.html` (observed)                                                 | `so-iframe.html` (not-verified)                                            | `estatico.html` (not-observed) |
| Libras    | `libras.html` (observed)                                                  | `so-iframe.html` (not-verified)                                            | `overlay.html` (not-observed)  |

Os scripts de fornecedores nas fixtures usam `type="text/x-fixture"`: o navegador não baixa o
`src`, então os testes não fazem requisição externa.

## Verificação

Comandos:

- `pnpm build`: sem erros.
- `pnpm lint` (ESLint, Prettier e tsc dos testes): sem erros.
- `pnpm test`: 22 arquivos, **432/432 testes** em 1 min 49 s. O arquivo
  `packages/checks/test/dynamic.test.ts` tem 26 testes.
- CLI na fixture, com `/` e `m3/{movimento-ruim, tempo-ruim, status-ruim, cor-ruim, libras}.html`:
  - 468 unidades, todas executadas, em 100 s;
  - schema 0.3.0 validado;
  - 19 problemas agregados (alta 2, baixa 17);
  - 28 capturas do M3.

Amostra do `findings.json`: o problema agregado de `dynamic-time-limits`.

```json
{
  "issueId": "i-2f3978093289",
  "checkId": "dynamic-time-limits",
  "cause": "meta-refresh-delay",
  "selector": "meta[http-equiv=\"refresh\"]",
  "html": "<meta http-equiv=\"refresh\" content=\"600\">",
  "sourceStatus": "needs-review",
  "priority": "baixa",
  "occurrenceCount": 2,
  "pages": ["p3"],
  "viewports": ["desktop", "mobile"],
  "units": ["dynamic-time-limits::p3::loaded::desktop", "dynamic-time-limits::p3::loaded::mobile"]
}
```

## Agregação entre páginas

A identidade do problema agora inclui o trecho de HTML da evidência, além de regra, causa e
seletor.

- Mesmo seletor com marcação diferente vira problemas separados.
- Mesmo seletor com a mesma marcação vira um único problema, como num cabeçalho comum.
- Cada problema lista as unidades e ocorrências de origem.
- Teste: `packages/core/test/analysis.test.ts`, "mesmo seletor com marcação diferente não é
  reunido".

## Limitações e riscos

Ver `docs/limitacoes-e-riscos.md`, seção M3. Em resumo:

- janela de 6 s, com conteúdo posterior não observado;
- falsos positivos de relógio, placar e identidade visual;
- a lista de assinaturas não é exaustiva;
- custo de cerca de 6 s por página × viewport;
- SPA: conteúdo ainda não carregado sem tratamento;
- NBR pendente.

## Pendências preservadas (impedem aceite)

- **M2:**
  - a validação externa está bloqueada (joaodourado.ba.gov.br) ou parcial
    (faifaculdade.com.br), com suspeitas não revisadas;
  - aprovações falsas em tela de carregamento de SPA;
  - tempo medido sem latência real para todas as regras;
  - aceite do supervisor.

  Detalhes em `docs/validacao-externa-m2.md`.

- **M1:** a dívida registrada em `docs/planejamento/estado-final-m1.md` continua aberta.
- **M3:** não houve validação em sites reais. As regras novas só foram exercitadas nas fixtures.

## Escopo

Nenhuma etapa futura foi implementada: sem M4 (relatório Nuxt), sem nota numérica e sem
mapeamento NBR inventado.
