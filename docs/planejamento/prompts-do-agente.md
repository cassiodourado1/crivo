# Prompts de implementação — Validador de acessibilidade

> **Versão 2.2 · 16/11/2026**  
> Acompanhar o `relatorio-da-conversa.md`. Este documento é operacional: usar **um marco por vez**, validar o resultado e só então avançar. Substituir `<NOME>` quando o nome for decidido.

## Como usar

1. Adicionar o **Contexto fixo** abaixo em `AGENTS.md` ou na instrução permanente do agente.
2. Enviar apenas o prompt do marco em execução (M0, M1 etc.).
3. Conferir provas de aceite, testes, JSON e evidências com o roteiro de revisão.
4. Não iniciar marcos posteriores por iniciativa própria.
5. Não produzir promessas de conformidade jurídica ou de acessibilidade integral.

---

## Contexto fixo do agente (`AGENTS.md`)

```text
Você está construindo <NOME>, um validador open source de acessibilidade para sites de qualquer tecnologia.
Objetivo: executar verificações determinísticas em navegador, registrar evidências reproduzíveis em findings.json e produzir relatórios acessíveis em fase posterior. Não copie código de outros projetos. As regras deverão ser justificadas por critérios técnicos, documentação verificável, fixtures e testes.

Stack: Node.js 22, TypeScript strict, pnpm workspaces, Playwright Chromium, @axe-core/playwright, Vitest, ESLint, Prettier. Nuxt entra somente em M4.

Estrutura:
packages/core       execução, navegador, descoberta, contratos, agregação
packages/checks     uma regra por arquivo, por família, registrada por metadados
packages/packs      módulos opcionais (vazio inicialmente)
packages/cli        interface de linha de comando, nenhuma regra de auditoria
apps/report         Nuxt (criar apenas em M4)
fixtures/site       páginas controladas com casos bons e ruins
docs/               catálogo e métodos gerados/documentados

Contrato de regra:
id, title, description, method, family, wcag[], nbr[], level, severity, confidence, automationLevel, references[], applicability e version.
kind: assertion | informational. `automationLevel` distingue conclusive-capable (pode concluir sozinho) de human-review-required (exige necessariamente julgamento humano). Regras informativas não compõem cobertura nem score WCAG.
Contratos de resultado, discriminados por kind:
- assertion: passed | failed | needs-review | not-verified | not-applicable;
- informational: observed | not-observed | not-verified.
Uma observação é informação descritiva, não aprovação nem violação. Validar contratos com união discriminada (Zod), impedindo estados inválidos.
Evidências: url original/final, viewport, estado, seletor/caminho, HTML truncado como texto, screenshot com destaque, medida, limiar, modo de reprodução e sugestão de correção quando cabível.

Contrato da execução:
schemaVersion, runId, createdAt, target, environment, sampledPages, checks, executionPlan, results, groupedFindings, summary, coverage e limitations. Validar por Zod/JSON Schema.
Unidade de execução = checkId + pageId + stateId + viewportId, com IDs estáveis dentro da execução. Incluir unidades planejadas e não executadas (not-verified), aplicabilidade e motivo. Ocorrências são elementos/condições detectados dentro da unidade; achado agrupado reúne ocorrências da mesma causa. Ocorrências, páginas e viewports nunca viram multiplicadores arbitrários de cobertura.

Regras:
- Tudo em português do Brasil para o usuário; identificadores internos consistentes.
- Toda regra nova tem caso reprovado, caso aprovado e teste automatizado; heurísticas têm caso ambíguo, com needs-review.
- Nunca declarar 'WCAG atendida' com base apenas em teste automático; avaliar somente critérios testados.
- Cobertura automatizável conclusiva = (passed + failed) / (passed + failed + needs-review + not-verified), usando apenas unidades aplicáveis de assertion com automationLevel=conclusive-capable. Unidades not-applicable não contam. Regras human-review-required são registradas em painel separado, não entram nesse denominador; não converter indícios em aprovação. Informational fica fora de cobertura e nota. Publicar também total do catálogo, não verificadas e pendências humanas. Evitar inflar cobertura excluindo unidades difíceis ou não executadas.
- Gravar versões de regra, axe e navegador para reprodução.
- URL e todo dado vindo do site são não confiáveis; não executar HTML extraído nem usar v-html com evidências.
- Verificar a licença e compatibilidade das dependências; não copiar código de terceiros.
- Ferramenta identificável; HTTP(S) somente; mesma origem nas páginas; sem login, pagamento, cadastro, submissões de risco, downloads ou PII. Formulário vazio: priorizar inspeção sem submissão. Se testar interação, usar contexto descartável e interceptar/bloquear requisições de mutação e navegações; isso não basta sozinho, pois JavaScript pode provocar efeitos locais. Na dúvida usar not-verified. Nunca completar ações reais.
- Limites de páginas, profundidade, tempo e recursos; falha numa regra vira not-verified, sem abortar a execução.
- A CLI não contém a lógica das verificações; o core não depende da CLI nem do Nuxt.
- Não implementar orçamento comercial, e-mail, CRM, SEO, PageSpeed, backend de publicação ou autenticação antes do marco correspondente.
- Se algo for incerto, declarar explicitamente em vez de inventar.

Em cada entrega apresentar:
1. Arquivos criados/modificados e o motivo.
2. Comandos executados + saída de testes, lint e build.
3. Caminho e amostra legível do findings.json válido.
4. Quais fixtures cobrem sucesso, falha e caso ambíguo.
5. Limitações, falsos positivos conhecidos e próximos riscos.
6. Declaração de que nenhuma etapa futura foi implementada.
```

---

## Definição de qualidade de uma checagem

Uma regra só é considerada pronta quando:

- Traz **justificativa técnica**, referência WCAG correta (quando houver) e **exceções documentadas**.
- Mede o comportamento/estado real sempre que uma heurística de código-fonte for insuficiente.
- For **independente de plataforma** no núcleo, sem acoplar a classes CSS ou marcas.
- Produzir resultado determinístico em fixture local, com evidência clara.
- Distinguir falha objetiva de hipótese e de condição não testada.
- Não induzir correção indevida: o `como resolver` depende do problema real encontrado.

### Exemplos de cuidados obrigatórios

| Regra | Tratamento correto |
|---|---|
| `outline: none` | Apenas indício; testar foco visível computado, inclusive substitutos. |
| Alvo abaixo de 24 CSS px | Considerar espaçamento e exceções de WCAG 2.5.8 antes de falhar. |
| Alvo abaixo de 44 CSS px | Boa prática informativa, não falha automática WCAG 2.2 AA. |
| Mais de um `h1` | Não reprovar automaticamente só pela contagem; analisar contexto e estrutura. |
| Texto alternativo longo | Sinalizar para revisão; não definir limite arbitrário como falha WCAG. |
| Ausência de `prefers-reduced-motion` | Testar movimento e capacidade de controle; ausência isolada não prova violação. |
| Vídeo sem elemento `track` | Revisar se há outra solução de legendas; nem toda ausência equivale a falha. |
| Contraste de ícones | Medir componente/estado relevante, com exceções aplicáveis. |
| Selo 'risco legal' | Não inferir automaticamente; manter separada análise técnica e jurídica. |

---

## Decisões obrigatórias antes do M0

1. **Contrato tipado:** `kind=assertion` e `kind=informational` usam resultados diferentes, com esquemas validados e testes que rejeitam combinações inválidas.
2. **Plano de execução:** registrar unidades identificadas por regra, página, estado e viewport, inclusive `not-verified` com causa. Diferenciar unidade, ocorrência e achado agrupado.
3. **Indicadores separados:** cobertura automatizável somente para regras com potencial conclusivo; revisões humanas e informações apenas nos próprios painéis. No M0 definir o esquema, sem implementar a nota do M3.
4. **Mudanças de schema:** toda mudança incompatível aumenta `schemaVersion` e exige testes/migração declarada.

## Gate de catálogo antes de M1, M2 e M3

Antes de codificar qualquer regra nova desses marcos, apresentar ao supervisor uma tabela completa com **ID, título, kind, automationLevel, critério WCAG, nível, método, exceções, status possíveis e evidência mínima**. Aguardar aprovação explícita desse catálogo. Não substituir itens por "outros indícios" nem criar regras fora do catálogo aprovado. Para regras que não correspondem diretamente a um critério normativo, marcar `boa-pratica` e `wcag: []`, sem inventar referência.

## Catálogo de regras candidatas (M1–M3)

**Este catálogo define o escopo a ser submetido ao gate de aprovação; não declara todas as regras já aprovadas.** Mapas WCAG indicados são candidatos técnicos e devem ser validados na revisão. Uma checagem pode ter resultados diferentes por cenário; `needs-review` quando a medição não comprovar a violação; `not-verified` quando o teste não puder rodar. Cada regra terá fixture que passa e falha; heurística também terá fixture ambígua.

| Marco | ID proposto | Regra | WCAG candidata | Decisão/ressalva |
|---|---|---|---|---|
| M1 | `axe-wcag` | Conjunto axe-core A/AA, vários estados | tags mapeadas da versão instalada | Falhar por violação retornada; guardar regra, nós e versão; deduplicar. |
| M1 | `content-page-title` | Título ausente ou vazio | 2.4.2 | Títulos repetidos: revisar contexto. |
| M1 | `content-page-language` | Idioma primário declarado | 3.1.1 | Idioma válido não prova que corresponde ao conteúdo. |
| M1 | `content-heading-structure` | Cabeçalhos e hierarquia | 1.3.1, 2.4.6 | Ausência, múltiplos H1 e saltos exigem avaliação contextual. |
| M1 | `content-landmarks` | Main, navegação e nomes de regiões | 1.3.1, 2.4.1 | Verificar relevância e quantidade de landmarks. |
| M1 | `content-image-alternative` | Alt ausente/inadequado | 1.1.1 | Alt genérico, nome de arquivo, comprimento e texto em imagem: needs-review, salvo prova objetiva. |
| M1 | `content-link-purpose` | Propósito de links e nomes acessíveis | 2.4.4, 4.1.2 | Texto genérico isolado é indício; considerar contexto e nome acessível. |
| M1 | `content-new-window` | Nova aba sem aviso | boa prática | Informativo, sem alegar violação WCAG automática. |
| M1 | `content-zoom` | Bloqueio de ampliação | 1.4.4 | Medir comportamento, não apenas meta viewport. |
| M1 | `media-captions` | Legenda de mídia pré-gravada | 1.2.2 | Ausência de track não é prova; needs-review. |
| M1 | `media-autoplay-audio` | Áudio que inicia automaticamente | 1.4.2 | Avaliar duração e mecanismos de pausa/volume. |
| M1 | `content-image-of-text` | Informação essencial só em imagem | 1.4.5 | Heurística, needs-review. |
| M2 | `keyboard-traversal` | Navegação por Tab/Shift+Tab e armadilhas | 2.1.1, 2.1.2 | Limite de exploração não prova conformidade. |
| M2 | `keyboard-focus-visible` | Indicador de foco perceptível | 2.4.7 | `outline:none` sozinho não reprova. |
| M2 | `keyboard-focus-not-obscured` | Foco coberto por conteúdo fixo | 2.4.11 | Avaliar foco no estado real. |
| M2 | `keyboard-skip-link` | Pular para conteúdo | 2.4.1 | Operação e deslocamento/foco, não somente presença. |
| M2 | `keyboard-focus-order` | Ordem de foco | 2.4.3 | Sem prova objetiva, needs-review. |
| M2 | `keyboard-menu` | Menu operável pelo teclado | 2.1.1 | Checar estados aberto/fechado, acesso às opções. |
| M2 | `keyboard-modal` | Modal: entrada, contenção, Escape, retorno e nome | 2.1.2, 2.4.3, 4.1.2 | Aplicar padrão conforme modalidade; inspecionar uso real. |
| M2 | `form-accessible-name` | Campo sem nome/rótulo | 3.3.2, 4.1.2 | Placeholder isolado requer análise do nome e instruções. |
| M2 | `form-autocomplete` | Finalidade de dados pessoais | 1.3.5 | Só campos abrangidos pelo critério e escopo adequado. |
| M2 | `form-errors` | Identificação, descrição e anúncio de erros | 3.3.1, 3.3.3, 4.1.3 | Envio vazio apenas sob política segura; anúncio pode exigir revisão manual. |
| M2 | `form-required` | Obrigatoriedade apenas visual | 3.3.2, 1.4.1 | Exigir evidência da informação não transmitida. |
| M2 | `form-paste-password` | Colar senha e autenticação acessível | 3.3.8 | Respeitar exceções; geralmente needs-review. |
| M2 | `form-captcha` | Alternativas de autenticação/desafio | 3.3.8 | Não tentar superar CAPTCHA; needs-review. |
| M2 | `layout-reflow` | Reflow a 320 CSS px | 1.4.10 | Considerar exceções para conteúdo bidimensional. |
| M2 | `layout-text-resize` | Texto a 200% | 1.4.4 | Verificar corte, perda e sobreposição reais. |
| M2 | `layout-text-spacing` | Espaçamento definido pelo usuário | 1.4.12 | Aplicar valores normativos e observar perda de conteúdo. |
| M2 | `layout-orientation` | Restrição de orientação | 1.3.4 | Considerar exceção essencial. |
| M2 | `layout-nontext-contrast` | Contraste de controles/ícones | 1.4.11 | Medição por estado; considerar exceções. |
| M2 | `layout-forced-colors` | Visibilidade em alto contraste | boa prática / critérios específicos a validar | Não reprovar apenas pelo modo. |
| M2 | `layout-reduced-motion` | Movimento desnecessário com redução solicitada | 2.3.3 (AAA) | Não classificar como falha AA; observação/boa prática. |
| M2 | `pointer-target-size` | Área mínima e espaçamento | 2.5.8 | Aplicar todas as exceções de 24 px; 44 px é recomendação. |
| M2 | `pointer-drag-alternative` | Alternativa a arrastar | 2.5.7 | Reproduzir interação antes de falhar. |
| M2 | `pointer-hover-focus` | Conteúdo em hover/foco operável | 1.4.13 | Testar dispensável, persistente e alcançável. |
| M3 | `dynamic-status-messages` | Mensagens de status após ação | 4.1.3 | Detectar anúncio programático; revisão quando não conclusivo. |
| M3 | `dynamic-moving-content` | Movimento automático sem pausa | 2.2.2 | Verificar tempo, contexto e exceções. |
| M3 | `dynamic-time-limits` | Tempo limite sem controle | 2.2.1 | Geralmente needs-review, considerar exceções. |
| M3 | `dynamic-color-only` | Informação transmitida só por cor | 1.4.1 | Precisa verificar alternativa não visual. |
| M3 | `brasil-overlay-detection` | Identificação de overlays | informativo | Não atribuir aprovação nem reprovação WCAG. |
| M3 | `brasil-libras-presence` | Presença de recurso Libras | informativo | Ausência não significa automaticamente violação. |

**Tipo de regra:** `content-new-window`, `brasil-overlay-detection` e `brasil-libras-presence` são `informational` na v2.2; o resultado é `observed`, `not-observed` ou `not-verified`, sem nota nem reprovação. `layout-reduced-motion` pode ser regra avaliativa AAA/boa prática, mas deve ter classificação e escopo explícitos no gate.

**Status por regra avaliativa (`assertion`):** `passed` quando a condição pertinente foi verificada e atendida; `failed` quando a falha foi objetivamente demonstrada; `needs-review` para indício não conclusivo; `not-verified` para impossibilidade técnica/segurança; `not-applicable` para cenário não existente. O gate de cada marco deve especificar e testar quais desses status se aplicam a cada regra, além de marcar `automationLevel` e fundamentar regras necessariamente humanas.

---

## M0 — Fundação, contratos e execução mínima

**Objetivo:** executar ponta a ponta, com uma única regra real e sem interface de relatório.

### Prompt

```text
Implemente somente M0 do <NOME> seguindo o AGENTS.md.

Entregas:
1. Criar monorepo pnpm com packages/core, checks, packs e cli, fixtures/site, docs e configurações TS/Vitest/ESLint/Prettier.
2. Definir contrato versionado para findings.json em Zod, com união discriminada assertion/informational e seus status válidos, além de evidências.
   Testes obrigatórios: informative+failed deve ser inválido; assertion+observed deve ser inválido; informative+observed válido; informative+not-observed válido.
   Definir modelo para executionPlan: unidades por checkId, pageId, stateId e viewportId; resultado por unidade. Diferenciar ocorrência e achado agregado, mesmo que agregação fique vazia no M0. Inclua unidades não executadas com not-verified e motivo.
   Incluir automationLevel = conclusive-capable | human-review-required para assertions, sem pontuação no M0.
3. Criar motor que recebe URL, usa Playwright Chromium em viewport mobile 390x844 e desktop 1366x768, executa check(s) e gera pasta de saída com findings.json.
4. CLI: auditar <url> [--saida pasta] [--paginas n].
5. Site fixture local com home, página de conteúdo, formulário e modal. Casos bom/ruim de idioma html lang.
6. Primeira regra: idioma primário da página (WCAG 3.1.1), cobrindo ausência/idioma inválido e idioma válido; documentar o que exige revisão manual.
7. Capturar falhas de execução como not-verified sem derrubar a auditoria.
8. Gerar docs/catalogo.md com metadados das regras e README de instalação/execução.

Fora: sitemap, pontuação, coleta avançada, Nuxt, PDF, API web e outras regras.

Aceite: pnpm lint/test/build OK; CLI produz JSON validado; fixture dá passed e failed; regra que lança exceção vira not-verified; tipos informativos aceitam somente seus três status e não podem contaminar métricas; teste de unicidade da unidade (checkId/pageId/stateId/viewportId); testes de serialização e schemaVersion. Mostrar comandos e dados reais. Não implementar ainda as regras informativas: apenas contrato + testes.
```

## M1 — Descoberta, axe-core e semântica

**Objetivo:** amostra representativa de páginas e estados; base técnica ampla sem falsos positivos grosseiros.

### Prompt

```text
Implemente somente M1 do <NOME>, assumindo M0 aprovado.

Descoberta:
- Ler sitemap e menu principal; selecionar home + 4 a 7 páginas de modelos distintos (conteúdo, listagem, detalhes, formulário, contato), mesma origem, registrar método de seleção e páginas omitidas.
- Respeitar limite de páginas, redirecionamentos e políticas de segurança. Se não houver páginas suficientes, registrar cobertura real, sem inventar.

Axe:
- Executar @axe-core/playwright nas páginas mobile e desktop com tags WCAG 2.0/2.1/2.2 A/AA e best-practice disponíveis na versão instalada.
- Estados seguros: carregado, menu aberto, primeiro modal controlado e validação de formulário vazio quando sem risco. Registrar unidades planejadas e não executadas como not-verified, com motivo. Regras necessariamente humanas ficam fora do denominador da cobertura automatizável.
- Registrar regras, impactos, nós, seletores, evidências e tags sem prometer cobertura de toda a WCAG.

Checagens próprias:
- Documento: title ausente/vazio/duplicado, html lang ausente/inválido, landmarks, links sem nome acessível e imagens sem alternativa quando exigida.
- Estrutura: títulos ausentes ou com sequência suspeita, links genéricos e qualidade de alt como needs-review, não reprovações categóricas por contagem/limite arbitrário.
- Zoom bloqueado e mídia com autoplay de som, conforme catálogo detalhado abaixo. Não adicionar regras indefinidas.
- Evitar duplicar achados axe e regras próprias sobre o mesmo nó.

Aceite: fixture positivo/negativo por regra; testes de deduplicação; catálogo atualizado; rodar em dois sites públicos com respeito a limites e produzir tabela de falsos positivos/suspeitas, sem afirmar que ausência de achado = conformidade.
```

## M2 — Interação, formulário, adaptação e toque

**Objetivo:** ir além do axe/Lighthouse pelo comportamento real da interface.

### Prompt

```text
Implemente somente M2 do <NOME>, com M0/M1 aprovados.

Teclado:
- Simular Tab e Shift+Tab, detectar ciclos de foco, elementos inacessíveis relevantes, foco coberto e ausência de indicação visível; limitar a exploração a orçamento definido (ex.: 150 passos), sem supor que atingir rodapé prova navegação correta.
- Inspecionar skip link por operação real, menus expansíveis e modais: entrada, contenção de foco quando modal, Escape quando aplicável, retorno ao gatilho, semântica e nome acessível.
- Ordem visual x ordem de foco: marcar needs-review quando somente heurística.

Formulários:
- Labels e accessible names, required, instruções, autocomplete adequado.
- Envio vazio: na fixture, testar envio normalmente; em site real, priorizar atributos/validação sem submissão. Para testar mensagem de erro, criar contexto descartável, bloquear navegação e requisições de mutação antes da ação, controlar efeitos locais e abortar se não houver garantia suficiente; registrar not-verified. Não enviar PII nem inscrições reais.
- Senha que impede colar, autenticação e CAPTCHA: needs-review quando houver incerteza.

Adaptação:
- Reflow em 320 CSS px, zoom de texto a 200%, espaçamento WCAG 1.4.12, orientação, contraste não textual, foco com cabeçalho fixo, forced-colors e redução de movimento.
- Registrar capturas antes/depois e os elementos causadores; não inferir falha por simples presença de media queries ou CSS.

Toque:
- WCAG 2.5.8: calcular área e espaçamento, aplicar exceções antes de reprovar; abaixo de 44 px exibir informação de usabilidade.
- Gestos de arrastar sem alternativa e ações dependentes de hover/foco (`pointer-hover-focus`, exclusivamente M2): testar alternativa e estados de interação; suspeitas para revisão.

Aceite: cada estado restaurado; fixture com controles bons/ruins/ambíguos; execução do fixture dentro de orçamento de 2 min quando viável (reportar hardware/ambiente); evidências verificáveis e falsos positivos listados.
```

## M3 — Dinâmico, contexto brasileiro e análise

**Objetivo:** organizar achados em problemas utilizáveis, com cobertura honesta.

### Prompt

```text
Implemente somente M3 do <NOME> com M0–M2 aprovados.

Dinâmico:
- Validar mensagens de status, alterações após filtro/busca/ação, carrossel que avança sozinho, pausa de movimento e temporizadores. Não reexecutar hover/foco; apenas consumir achados de `pointer-hover-focus` do M2 quando relevante.
- Não executar ações que alterem pedidos, contas, cadastros ou pagamentos.
- Distinguir situação confirmada de teste automatizado insuficiente.

Brasil:
- Detectar recursos de Libras e overlays com kind=informational e status observed/not-observed/not-verified; nunca convertê-los em aprovação/reprovação WCAG nem incluí-los no denominador.
- Criar tabela de mapeamento WCAG 2.2 com fontes verificáveis.
- Incluir referência NBR 17225 SOMENTE quando número/item estiver conferido no texto oficial; caso contrário manter nbr vazio com anotação de pendência.

Análise:
- Deduplicar por check/componente/estado, com número de ocorrências, páginas e viewport.
- Preservar dados brutos e achados agregados; criar IDs estáveis e trilha de origem.
- Produzir resumo por família, status e prioridade, incluindo limitações e cobertura.
- Cobertura automatizável = (passed + failed) / (passed + failed + needs-review + not-verified), nas unidades aplicáveis das assertions conclusive-capable. Excluir not-applicable e informational; human-review-required fica em indicador separado. Unidades não executadas mas planejadas devem aparecer como not-verified, não desaparecer.
- Exibir pendências humanas e cobertura do catálogo em métricas separadas. Não usar quantidade de nós/ocorrências como denominador.
- A nota numérica só entra se houver justificativa e validação empírica com sites reais: documentar fórmula, pesos, versão, sensibilidade à amostragem e interpretação. Os limiares anteriores 60/80% são hipóteses, não critérios definitivos. É aceitável entregar M3 sem nota, desde que cobertura e prioridades estejam corretas. Nota nunca equivale a conformidade WCAG.

Aceite: testes de estados, agregação, cobertura, elegibilidade, unidades não executadas e exceções; testar nota somente se implementada e aprovada; JSON permanece compatível ou migração de esquema explícita.
```

## M4 — Relatório acessível, local e compartilhável depois

**Objetivo:** transformar dados em relatório realmente útil, sem reler o site.

### Prompt

```text
Implemente somente M4 do <NOME>, com M0–M3 aprovados.

- Criar apps/report em Nuxt; ler findings.json validado, gerar HTML estático e PDF para pasta local. Não criar serviço público neste marco.
- Tela executiva: site, data, páginas/estados testados, cobertura, problemas distintos, ocorrências, top 5 barreiras, aspectos aprovados e limitações.
- Por problema: linguagem simples, quem é afetado, prioridade e confiança, WCAG/NBR verificada, páginas, seletor, estado/viewport, screenshot, dados técnicos e correção sugerida.
- Separar recomendações de melhoria de violações normativas; nenhuma frase de certificação ou condenação jurídica automática.
- Navegação por teclado, headings, foco visível, contrastes, labels e semântica corretos. Responsivo.
- Filtros por prioridade, status, página e família com contadores consistentes; sem conteúdo oculto inacessível.
- Branding por configuração local simples para futura versão white label.
- Nunca renderizar HTML não confiável; testar injeção de <script>, onerror e URLs maliciosas. Aplicar CSP apropriada.
- Exportar o PDF com ordem de leitura, títulos e texto selecionável quando possível; documentar limitações de acessibilidade do PDF.

Aceite: relatório da fixture HTML/PDF gerado; testes de escaping e XSS; auditoria automatizada do próprio HTML sem violações detectadas e revisão manual mínima de teclado; prints da interface em mobile e desktop.
```

## M5 — Desempenho, módulo independente

**Objetivo:** criar área opcional de performance sem misturar pontuação WCAG.

```text
Implemente somente M5, depois da aprovação de M4.
Adicionar medições de laboratório (PageSpeed, quando autorizado e configurado), dados de campo CrUX quando disponíveis, LCP/INP/CLS, variabilidade e origem dos dados. Três medições e mediana onde aplicável. Registrar erros e indisponibilidade como not-verified. Relacionar problemas de acessibilidade e desempenho apenas como observação causal sustentada por evidência, sem dizer que Core Web Vitals é requisito WCAG. Documentar custos, chaves, cotas e testes.
```

## M6 — Pacotes especializados (um de cada vez)

**Objetivo:** regras opcionais por segmento sem acoplamento ao núcleo.

```text
Implemente somente a primeira parte de M6 após aprovação de M5: pacote educacional. Incluir fluxos de matrícula, informação pública, mídia e inspeção de PDF com critérios apropriados e limites de automação. Não automatizar login. eMAG somente onde pertinente. Fazer documentação e fixtures específicos. Pacote e-commerce e pacote SEO serão prompts separados, após validação; nenhum deles pode registrar preferências comerciais como violações WCAG.
```

## M7 — Publicação segura de relatórios existentes

**Objetivo:** disponibilizar relatórios já gerados e disparar auditorias somente com autorização.

```text
Implemente somente M7 após a aprovação dos marcos anteriores.
Criar sistema autenticado de solicitação de auditoria, fila, limites por usuário/domínio, armazenamento versionado, links individuais compartilháveis revogáveis, expiração opcional/configurável, remoção e painel de status. Implementar mitigação de SSRF com IP/DNS/redirecionamentos e rede isolada, Chromium sem root com recursos limitados, logs minimizados, CSP, proteção XSS, retenção e controles antiabuso. Nunca executar a auditoria ao abrir a URL do relatório. Relatórios privados por padrão, com opção de compartilhamento controlado; slug de domínio não é segredo e não substitui token aleatório. Não publicar relatórios de terceiros sem política clara de acesso/compartilhamento. Criar testes de segurança e documentação operacional.
```

---

## Futuro — módulo de orçamento contextual (somente registrar)

**Não implementar em M0–M7.** Quando houver demanda comprovada após conversar com clientes, definir separadamente um módulo que:

- Consome achados deduplicados do relatório, mas depende também de **diagnóstico humano**.
- Pergunta/identifica tecnologia da plataforma, tema, componentes compartilhados, ambiente, acessos, dependências, testes, integrações e urgência.
- Permite selecionar quais problemas o cliente deseja corrigir e quais estão fora do escopo.
- Sugere horas/faixas e incertezas com justificativa; separa correção, testes, homologação e contingência.
- Gera orçamento/proposta revisável, sem assumir que `n problemas = n horas` e sem enviar automaticamente.

O assunto está documentado **somente como intenção futura**. Não produzir agora prompts detalhados de orçamento ou estratégia comercial.

---

## Formato de entrega para supervisão

A IA implementadora deve devolver um resumo objetivo, mas verificável: `git diff --stat`, commit/branch, comandos e logs de testes/lint/build, amostra de JSON validada, lista de fixtures e de regras tocadas, riscos e justificativa de qualquer desvio. O desenvolvedor executa os comandos localmente e encaminha os arquivos/diff. O supervisor pode reprovar sem evidências ou quando o código real contradisser o resumo.

Não declarar progresso que não ocorreu, não avançar fases sem aprovação e não editar o catálogo normativo silenciosamente. Para M1–M3, o gate de regras é bloqueante antes do código.

## Roteiro de revisão — aplicar ao final de cada marco

1. O agente entregou os arquivos e cumpriu o aceite? Mostrar comandos e resultados, não só afirmar.
2. Cada regra tem teste que passa e que falha? Se é heurística, existe caso ambíguo?
3. As referências WCAG estão corretas, com nível e exceções? NBR foi verificada ou deixada vazia?
4. A evidência prova a conclusão ou só sugere investigar?
5. A auditoria evita falso positivo de seletor frágil, plataforma específica e componente duplicado?
6. Capturas, estado, viewport e instruções permitem reproduzir o caso?
7. Dados da página são escapados? Há risco de XSS, SSRF, PII ou envio indevido de formulário?
8. Há lógica indevida na CLI ou no relatório? Alguma fase futura entrou sem autorização?
9. Cobertura considera apenas assertions automatizáveis aplicáveis, sem sumir com unidades não executadas? Resultados informativos e revisão humana estão fora de score? Nota, se existir, é técnica e parcial?
10. O projeto e o próprio relatório são utilizáveis por teclado e tecnologias assistivas?
11. O catálogo e as limitações foram atualizados?
12. O que precisa de revisão humana antes de divulgar achados publicamente?

## Critério para iniciar a próxima fase

O supervisor deverá concluir com: **APROVADO**, **APROVADO COM RESSALVAS** ou **REPROVADO**, acompanhado de evidências, pendências e correções necessárias. Só `APROVADO` autoriza começar o próximo marco. **APROVADO COM RESSALVAS** não libera a fase seguinte enquanto pendências bloqueantes não forem verificadas.
