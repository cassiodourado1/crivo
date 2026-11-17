# Catálogo do M3 — versão 1 (gate)

> **Status: aprovado pelo supervisor e implementado** (17/11/2026). Decisões na seção 5.
> A proposta original abaixo está preservada.
> Base: seção M3 de `prompts-do-agente.md` e AGENTS.md. Níveis WCAG conferidos na tabela gerada
> do texto oficial da WCAG 2.2 (`packages/core/src/contracts/wcag22-table.ts`).
> Pendências do M2 e dívida do M1 continuam abertas (`docs/entrega-m2-e3.md`,
> `docs/validacao-externa-m2.md`, `estado-final-m1.md`).

## 1. Decisões gerais propostas

| # | Tema | Proposta |
|---|---|---|
| G1 | Classificação | As quatro regras dinâmicas são `human-review-required` nesta versão, seguindo a decisão do M2 para regras que não conseguem reprovar e aprovar com evidência confiável. Nunca `passed`/`failed`; fora da cobertura conclusiva. |
| G2 | Ausência de sinal | Ausência de candidato não prova inaplicabilidade: `not-verified` com o limite explícito (mesma regra de `form-captcha` e `pointer-drag-alternative`). |
| G3 | Interação | Só `dynamic-status-messages` interage (digitação em campo de busca/filtro, sem envio, sem Enter), em contexto descartável com a trava de navegação e bloqueio de métodos diferentes de GET/HEAD. Nenhuma outra regra clica, envia ou navega. |
| G4 | Observação temporal | Movimento e temporizadores observados numa janela fixa de 6 s após `load`. Conteúdo que começa depois não é observado. |
| G5 | Informativas brasileiras | `kind: informational`, `normative: best-practice`, `wcag: []`, status `observed`/`not-observed`/`not-verified`; nunca nota, cobertura ou aprovação. Assinaturas documentadas como dados, verificáveis no catálogo gerado. |
| G6 | Hover/foco | Nenhuma regra do M3 reexecuta hover/foco; quando relevante, a análise consome os achados de `pointer-hover-focus`. |
| G7 | SPA | Antes de codificar, avaliar se as regras dinâmicas devem ficar `not-verified` quando a página ainda exibe só uma tela de carregamento (risco confirmado na validação do M2). Proposta: sem mudança no motor neste marco; registrar como limitação. |

## 2. Regras propostas

| ID | Título | kind | automationLevel | WCAG (nível) | Método | Exceções | Status possíveis | Evidência mínima |
|---|---|---|---|---|---|---|---|---|
| `dynamic-status-messages` | Mensagens de status após ação | assertion | human-review-required | 4.1.3 (AA) | Inventaria regiões vivas (`role=status/alert/log/progressbar`, `aria-live`). Em contexto descartável: até 3 campos `type=search`, `role=searchbox` ou `combobox`, digita "a" sem Enter, espera 1 s e registra mudanças de texto no DOM, dentro ou fora de região viva. | Mudança que move o foco ou abre novo contexto não é mensagem de status; conteúdo que não é status (resultado em si). | needs-review (mudança observada, com ou sem região viva); not-verified (nenhum campo candidato, ou a digitação tentou navegar ou enviar). | Campo usado, texto digitado, região alterada (seletor, HTML truncado), presença de `aria-live`/papel, captura antes/depois. |
| `dynamic-moving-content` | Movimento automático sem pausa | assertion | human-review-required | 2.2.2 (A) | Janela de 6 s: carrosséis (`aria-roledescription=carousel` e transformações que mudam sozinhas), animações CSS/Web Animations infinitas ou com mais de 5 s, `marquee`, vídeo com `autoplay` e `loop`. Procura controle de pausa/parar próximo (nome contendo pausar/parar/pause/stop). | Movimento essencial; movimento que termina em até 5 s; animação de carregamento de curta duração. | needs-review (movimento observado, com ou sem controle encontrado); not-verified (nada observado na janela). | Elemento, tipo e duração do movimento, controle encontrado ou ausente, capturas no início e no fim da janela. |
| `dynamic-time-limits` | Limite de tempo sem controle | assertion | human-review-required | 2.2.1 (A) | `meta http-equiv=refresh` com atraso maior que 0 (falhas documentadas F40/F41) e texto de contagem regressiva visível que muda na janela de 6 s. | Tempo real (leilão), essencial, mais de 20 horas; refresh com atraso 0 (redirecionamento imediato). | needs-review (sinal encontrado; refresh com atraso é indício forte); not-verified (nenhum sinal, porque timeouts de sessão por script não são observáveis sem esperar). | Valor do `meta refresh`, texto da contagem (truncado) com duas leituras e o intervalo entre elas. |
| `dynamic-color-only` | Informação só por cor | assertion | human-review-required | 1.4.1 (A) | Candidatos: trechos dentro de blocos de texto que diferem do texto vizinho só pela cor (sem sublinhado, peso, estilo, borda, fundo nem ícone), e mensagens com classe ou papel de erro/sucesso sem texto ou ícone. Links em texto continuam com o axe (`link-in-text-block`), sem duplicar. | Cor que não transmite informação; informação repetida em texto. | needs-review (candidatos); not-verified (nenhum candidato: o método não cobre gráficos, legendas nem imagens). | Trecho, cores do trecho e do vizinho, estilos comparados. |
| `brasil-overlay-detection` | Overlay de acessibilidade | informational | — | — (boa prática) | Assinaturas de scripts e DOM de overlays conhecidos (lista versionada no código e publicada no catálogo gerado): `src` de script e elementos raiz do widget. | — | observed (assinatura encontrada); not-observed (DOM principal inspecionado, nenhuma assinatura); not-verified (página não carregada, ou só iframes). | Assinatura, `src` ou seletor, nome do fornecedor como dado da lista. |
| `brasil-libras-presence` | Recurso de Libras | informational | — | — (boa prática) | Assinaturas de widgets de Libras (ex.: VLibras pelo script de `vlibras.gov.br` e pelo elemento `[vw]`) na mesma lista versionada. Vídeo com intérprete não é detectável. | — | observed / not-observed / not-verified (como acima). `not-observed` não significa ausência de Libras nem violação. | Assinatura, `src` ou seletor. |

Fixtures previstas: para cada regra humana, caso com sinal (needs-review), caso sem sinal
(not-verified) e caso ambíguo; para as informativas, caso observed, caso not-observed e caso
com iframe (not-verified quando só houver iframe). Nenhuma fixture reprovada ou aprovada nas
regras humanas, por definição (G1).

## 3. Análise (implementada, sem regra nova)

- `findings.json` 0.3.0: novo campo derivado `analysis` com:
  - **problemas agregados** (mesma regra, causa e seletor, somados entre páginas, estados e viewports);
  - IDs estáveis (`i-` + hash da regra, causa e seletor);
  - **trilha de origem** (unidades e ocorrências de cada problema);
  - status de origem e prioridade heurística (alta/média/baixa, documentada, não é nota);
  - resumo por família (unidades por status), por prioridade e por status de origem.
- O contrato rejeita `analysis` diferente da derivada. Há migração explícita 0.2.0 → 0.3.0, e
  a migração 0.1.0 já produz 0.3.0.
- Cobertura e pendências humanas mantidas como estavam, em painéis separados; ocorrências
  nunca são denominador.
- `docs/mapeamento-wcag.md`: todos os critérios WCAG 2.2 com link para a âncora oficial e as
  regras que os verificam; NBR 17225 marcada como pendente (texto oficial não conferido).
- **Sem nota numérica** neste marco: não há validação empírica com sites reais que a sustente
  (as validações externas estão bloqueadas ou parciais).

## 4. Decisões pedidas ao supervisor

1. Aprovar ou ajustar a tabela da seção 2, inclusive G1: todas as dinâmicas como revisão
   humana. Alternativa para `dynamic-time-limits`: `conclusive-capable` com `failed` só para
   `meta refresh` com atraso entre 0 e 20 h (F40/F41), sem `passed`.
2. Confirmar G3: digitação sem envio em campos de busca como única interação do M3.
3. Confirmar que o M3 fica sem nota numérica.

## 5. Decisões do supervisor (aprovação)

1. As quatro regras dinâmicas são de revisão humana, sem `passed` nem `failed`.
   `dynamic-time-limits` fica nessa classificação: a alternativa de reprovar por
   `meta refresh` **não** foi implementada.
2. Overlay e Libras são informativas. Registram só sinais observados: presença não comprova
   acessibilidade, e ausência de sinal não comprova ausência do recurso.
3. Interação autorizada: digitar "a" em até três campos de busca, em contexto descartável e com
   as proteções existentes, sem Enter nem envio. Efeitos bloqueados pelas proteções resultam em
   `not-verified`, com a limitação registrada.
4. M3 sem nota numérica; prioridade continua heurística documentada.
5. Mapeamento NBR pendente até conferir uma fonte oficial.
6. A agregação entre páginas não pode misturar elementos diferentes só porque compartilham
   seletor. Implementado com o trecho de HTML na identidade do problema.

Diferenças em relação à proposta, decididas na implementação:

- **Leitura no meio da janela de 6 s:** detecta carrosséis cíclicos que voltam ao estado
  inicial no fim da janela.
- **Indicadores de carregamento** (animação pequena ou em `aria-busy`/`progressbar`/`status`):
  registrados com causa própria, em vez de serem descartados.
- **Libras:** além do VLibras, assinatura do Hand Talk (domínio de script). A lista é versionada
  em `packages/checks/src/brasil/signatures.ts`.
- **G7 (SPA):** sem mudança no motor; registrado como limitação.
