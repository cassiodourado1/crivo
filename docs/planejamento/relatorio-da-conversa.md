# Projeto — Validador open source de acessibilidade web

> **Documento de visão e especificação funcional · versão 2.2 · 16/11/2026**  
> Estado: planejamento refinado; implementação ainda não iniciada.  
> Nome e domínio: a definir.

## 1. Resumo executivo

Construir uma ferramenta **open source** que analise sites reais, em navegador automatizado, para identificar **barreiras de acessibilidade com evidências verificáveis**, classificá-las e gerar relatórios claros para desenvolvedores, responsáveis por sites e possíveis clientes. O foco inicial é **acessibilidade**, com suporte a qualquer tipo de site. Pacotes de diagnóstico adicionais (desempenho, SEO, e-commerce, educação) poderão ser acrescentados depois, sem diluir o núcleo.

A iniciativa nasceu da conversa com Caique e de seu projeto `raiox`: um verificador em Python que automatiza checklists, navega em lojas, classifica achados e gera material de apresentação. O PDF `raio_x_slides.pdf`, com 181 páginas, serve como **referência de abordagem**, e não como especificação, teto de funcionalidades ou fonte de código a copiar.

Dois resultados desejados:

- **Comunidade:** CLI e biblioteca reutilizável, catálogo de verificações, documentação pública e testes reproduzíveis.
- **Uso profissional:** relatórios tecnicamente defensáveis, compartilháveis em endereço próprio, capazes de iniciar conversas sobre correções — sem confundir a auditoria automática com certificação de conformidade.

**Fora de foco nesta fase:** montar orçamento, precificar correções, automatizar e-mails comerciais e construir um plano de negócios de longo prazo. Um **módulo de orçamento contextual** está previsto como evolução futura, acionado apenas após conversa com o cliente e entendimento do escopo, tecnologia e restrições.

## 2. O que aprendemos com o relatório do Caique

### O que vale aproveitar como referência de experiência

O PDF examinado mostra decisões úteis:

| Local do PDF | Recurso | Aplicação no nosso produto |
|---|---|---|
| p. 1–2 | Abertura com conclusão e indicadores | Mostrar resumo executivo, limites da análise, cobertura e principais barreiras. |
| p. 4–7 | Visão por área, top problemas e pontos positivos | Priorizar achados e registrar também resultados aprovados. |
| p. 8–9 | Matriz impacto × esforço e planejamento | Reservar organização por prioridade; estimativas só com validação humana. |
| p. 45–46 | Capturas do site no celular | Incluir evidências visuais reais, com contexto de viewport. |
| p. 48–51 | Foco, toque, violações automáticas e leitor de tela | Aprofundar testes de interação, não só procurar CSS/atributos. |
| p. 62–64 | Imagens, modal e anúncio de estado | Incluir jornadas dinâmicas e qualidade semântica dos componentes. |

### O que faremos melhor

1. **Não confundir indício com violação:** `outline: none`, por exemplo, não prova ausência de foco visível; é necessário testar o resultado computado e a apresentação real.
2. **Respeitar exceções normativas:** alvos de 24 × 24 CSS px na WCAG 2.2 têm exceções, inclusive espaçamento; 44 × 44 será recomendação de usabilidade, não reprovação automática AA.
3. **Não afirmar que há problema legal apenas porque uma heurística disparou:** observação técnica e enquadramento jurídico serão separados.
4. **Não usar ausência de recurso comercial como falha de acessibilidade:** falta de frete, Pix, wishlist ou selos de confiança pertence a pacotes de negócio, não ao núcleo WCAG.
5. **Evitar notas zeradas por peso arbitrário e totais inflados:** apresentar cobertura, limitações, número de problemas distintos e ocorrências; nota composta, se houver, terá fórmula pública e interpretação restrita.
6. **Evidência que pode ser reproduzida:** URL, estado da interface, viewport, seletor, regra e resultado observado, print, dados objetivos e procedimento de reprodução.
7. **Relatórios curtos para decisão, profundos para desenvolvimento:** não exigir a leitura de 181 páginas para entender o que corrigir primeiro.

## 3. Princípios do produto

- **Qualquer site:** institucional, portal, SaaS, e-commerce, universidade, governo, blog; regras de núcleo independentes de CMS e framework.
- **Acessibilidade em primeiro lugar:** WCAG 2.2 AA como referência técnica; eMAG e ABNT NBR 17225:2025 como mapeamentos complementares validados.
- **Sem IA no momento da medição:** checagens determinísticas e rastreáveis. Recursos de IA podem ser estudados no futuro para explicações, nunca para transformar suspeita em prova.
- **Transparência:** distinguir `confirmado automaticamente`, `suspeita — revisar manualmente`, `não verificado` e `não se aplica`.
- **Sem alegar certificação:** testes automatizados verificam parte dos requisitos; avaliação humana e tecnologias assistivas seguem necessárias.
- **Privacidade e contenção:** coletar somente o necessário; evitar cadastro, compra, autenticação e dados pessoais.
- **Open source real:** motor utilizável sem servidor proprietário, API paga ou conta obrigatória.

## 4. Público e jornadas

| Público | Necessidade | Entrega prioritária |
|---|---|---|
| Desenvolvedor front-end | Encontrar e reproduzir problemas | CLI + JSON + relatório com HTML/seletor/print e instruções. |
| Líder técnico/QA | Ver risco e regressão | Resumo por componente, regra, página e execução; comparação futura. |
| Dono do site | Entender impacto sem jargão | 5 barreiras prioritárias, quem é afetado e próximos passos. |
| Agência | Mostrar diagnóstico a clientes | Relatório personalizável, com identidade da agência no futuro. |
| Escola ou instituição pública | Priorizar acesso a serviços | Pacotes de formulários, PDFs, navegação e conteúdos educacionais. |

## 5. Escopo de auditoria

### 5.1 O que o núcleo cobre

1. **Regras automatizáveis:** axe-core com critérios WCAG 2.0/2.1/2.2 A e AA e melhores práticas, sem descartar impactos menores.
2. **Semântica e conteúdo:** idioma, título, landmarks, cabeçalhos, nomes acessíveis, imagens e links (com revisão para regras interpretativas).
3. **Teclado e foco:** sequência de foco, alcance, indicadores visuais, cabeçalhos fixos, link de salto, menus e modais.
4. **Formulários:** associação de rótulos, instruções, erros, indicação de campo obrigatório, autocomplete e mensagens anunciadas.
5. **Responsividade e apresentação:** reflow a 320 CSS px, zoom de texto, espaçamento, contraste não textual, orientação e redução de movimento.
6. **Toque e ponteiro:** tamanho de alvo e espaçamento com exceções; gestos de arrastar e alternativas.
7. **Conteúdo dinâmico:** mudanças de estado, mensagens de status, carrosséis, conteúdo sob hover/foco, diálogo e tempo limite.
8. **Contexto brasileiro:** informar presença de recursos de Libras e overlays; não tratá-los como garantia de acessibilidade.

### 5.2 O que exige revisão manual

- Experiência real com NVDA, VoiceOver ou TalkBack; leitura da sequência e qualidade do anúncio.
- Qualidade e suficiência de texto alternativo; interpretação de imagens complexas.
- Coerência de ordem de leitura e de foco, salvo falhas objetivas detectáveis.
- Significado de instruções, clareza dos erros e adequação de rótulos.
- Conformidade normativa integral e análise jurídica.

### 5.3 Pacotes posteriores, sem misturar pontuações

- **Educação:** matrícula, conteúdo audiovisual, documentos PDF e portais; eMAG quando pertinente.
- **E-commerce:** variantes, carrinho, fluxo de compra, filtros, busca, estados acessíveis.
- **Desempenho:** PageSpeed, CrUX e Core Web Vitals, contextualizados separadamente.
- **SEO e qualidade web:** metadados, rastreabilidade e indicadores com regras próprias.

Os pacotes não devem transformar preferências de conversão em supostas violações WCAG.

## 6. Como uma auditoria acontece

```text
URL informada (CLI ou área autenticada no futuro)
    ↓ validação de URL e política de acesso
Descoberta: sitemap + navegação interna + modelos de página
    ↓ amostra inicial de 5–8 páginas, com URLs registradas
Coleta: Chromium desktop e mobile + estados controlados
    ↓ página inicial, menu, modal e formulário em condição segura
Checagens: axe-core + verificações próprias
    ↓ evidências, medições, reprovações e inconclusivos
Análise: normalização, deduplicação, confiança e cobertura
    ↓ findings.json versionado + capturas
Apresentação: HTML e PDF derivados exclusivamente desses dados
```

**Execução segura:** um robô identificado, baixa concorrência, orçamento de recursos, sem login, sem finalizar transações ou enviar formulários com dados reais. Para envio vazio, primeiro usar validação nativa e eventos locais sem submissão. Quando houver teste interativo, executar em contexto descartável, bloquear requisições de mutação e navegações, e permitir a ação apenas sob política conservadora de segurança. Interceptar rede é defesa adicional, não garantia: handlers JavaScript podem produzir efeitos colaterais. Em caso de dúvida, registrar `not-verified` com motivo; nunca executar pagamentos, cadastros ou envio real.

## 7. Contrato dos dados e evidências

Toda verificação possui metadados: `id`, `title`, `description`, `method`, `family`, `wcag`, `nbr`, `level`, `severity`, `confidence`, `automationLevel`, `references`, `version` e `applicability`.

O contrato usa `kind` como discriminador:

- **`assertion` (avaliativa):** `passed`, `failed`, `needs-review`, `not-verified`, `not-applicable`.
- **`informational` (descritiva):** `observed`, `not-observed`, `not-verified`.

`observed` não significa que o site passou em requisito algum. Por exemplo: encontrar overlay ou Libras é informação, não aprovação/reprovação. As regras `content-new-window`, `brasil-overlay-detection` e `brasil-libras-presence` começam como informativas. Ambos os tipos têm `reason` e `evidence[]` quando cabível; o schema deve rejeitar combinações inválidas. `automationLevel` diferencia `conclusive-capable` e `human-review-required` nas regras avaliativas.

Cada evidência deve conter, quando disponível:

- URL original e URL final, página-modelo, estado/ação que a produziu e viewport.
- Seletor estável ou caminho de localização, atributo/regra aplicada e HTML truncado e escapado.
- Screenshot recortado com marcação não destrutiva; captura de contexto quando necessário.
- Valor medido, limiar e método; data/hora e versões do motor/axe/navegador.
- Instruções para reproduzir e recomendação de correção sem afirmar mais que a evidência prova.

`findings.json` deve incluir `schemaVersion`, `runId`, alvo, páginas cobertas, ambiente, catálogo de checks, `executionPlan`, resultados por unidade, ocorrências, achados agregados, indicadores e avisos. **O relatório não acessa novamente o site auditado.**

## 8. Deduplicação, classificação e pontuação

**Três níveis, sem confusão:**

1. **Unidade de execução** = `checkId + pageId + stateId + viewportId` (por exemplo, contraste na página de contato, modal aberto, celular). Toda unidade planejada tem um resultado ou `not-verified` com motivo; IDs são estáveis dentro da execução. Evitar execução repetida do mesmo caso.
2. **Ocorrência** = elemento/condição concreta detectado dentro de uma unidade (pode haver muitas ocorrências por regra).
3. **Problema agrupado** = conjunto de ocorrências que compartilham regra, componente/causa provável e condição. Celular e desktop podem ser duas evidências do mesmo problema.

**Prioridade** considera gravidade técnica, impacto potencial para usuários, alcance, confiança e viabilidade. Estimativas de esforço e enquadramento jurídico exigem análise posterior.

**Cobertura automatizável conclusiva** = (`passed` + `failed`) ÷ (`passed` + `failed` + `needs-review` + `not-verified`) sobre **unidades de execução aplicáveis de regras `assertion` com `automationLevel: conclusive-capable`**. `not-applicable` fica fora. Unidades planejadas não executadas entram como `not-verified` (não somem da conta). Regras sempre dependentes de julgamento humano (`human-review-required`) ficam em indicador separado; não podem gerar aprovação automática. Regras informativas não entram em cobertura de conformidade nem em nota.

Exibir separadamente **cobertura automatizável**, **pendências humanas**, **verificações não executadas** e **cobertura descritiva do catálogo**. Regra fácil não pode ganhar peso por examinar mais elementos, e regras difíceis não podem ser excluídas arbitrariamente para aumentar a cobertura.

**Nota numérica:** adiada à calibração do M3. Não basta escolher pesos arbitrários: devemos medir resultados em sites reais, revisar falsos positivos e documentar a fórmula e sua sensibilidade à amostra. Os patamares de 60%/80% do planejamento anterior ficam como hipóteses para testar, não como obrigação de implementação. É válido entregar relatório sem nota. Jamais expressar score como porcentagem de conformidade WCAG.

**Comparação entre execuções:** guardar IDs estáveis para distinguir problema novo, persistente ou corrigido. Regressão visual e diff de relatórios ficam para evolução após o MVP.

## 9. O relatório que queremos entregar

### Camada executiva — leitura em poucos minutos

1. Identidade do site, data, escopo e mensagem honesta: **auditoria automatizada parcial**.
2. Principais barreiras verificadas e seu efeito para pessoas reais.
3. Resumo: problemas distintos, ocorrências, páginas, checagens aplicáveis e cobertura.
4. O que está funcionando, sem sugerir que o restante foi aprovado.
5. Top 5 por prioridade, com links para evidências e explicações simples.
6. Limitações: áreas não testadas, desafios com autenticação, revisão humana pendente.

### Camada técnica — ação reproduzível

Para cada achado: título claro, gravidade, estado de confiança, critério técnico, quem é afetado, páginas/estados, procedimento de reprodução, screenshot, trecho técnico seguro, como corrigir, referências e ocorrência agrupada. Se a regra for heurística, mostrar o motivo da revisão manual.

### Formatos

- **HTML estático responsivo e acessível**, com navegação por seção e filtros.
- **PDF legível**, mais sintético; anexo técnico completo opcional.
- **JSON documentado**, para agentes, CI e integrações.
- **White label** configurável posteriormente, sem alterar resultados de medição.

O próprio relatório deverá passar por verificações de acessibilidade e revisão por teclado; nenhuma interface auditora deve criar barreiras óbvias.

## 10. Arquitetura planejada

| Pacote | Responsabilidade |
|---|---|
| `packages/core` | Fluxo, descoberta, navegador, contratos, agregação e execução. |
| `packages/checks` | Regras independentes, com casos que passam/falham e metadados. |
| `packages/packs` | Regras especializadas opcionais, habilitadas explicitamente. |
| `packages/cli` | Entrada e opções, sem implementação de regras. |
| `apps/report` | Leitura de `findings.json` e relatório Nuxt HTML/PDF. |
| `fixtures/site` | Site controlado com estados e falhas plantadas. |
| `docs/` | Catálogo, mapeamento normativo, métodos e limitações. |

**Stack:** Node 22, TypeScript estrito, pnpm workspaces, Playwright, `@axe-core/playwright`, Vitest, ESLint, Prettier, Nuxt; licença MIT, após conferir compatibilidade das dependências.

## 11. Proteção e publicação

Desenvolver localmente primeiro. Quando houver serviço online:

- Auditorias somente mediante autenticação e autorização, com rate limiting, fila e cotas.
- SSRF: negar IPs locais, privados, link-local, especiais e metadados, verificando resolução DNS e redirecionamentos; restringir protocolos.
- Chromium em ambiente isolado, sem privilégios, downloads e acesso à rede interna bloqueados, tempo/memória/CPU limitados.
- Evidências de terceiros tratadas como conteúdo não confiável; sanitização/escape, CSP e prevenção de XSS.
- Não armazenar credenciais, cookies de sessão, dados pessoais de formulários ou respostas sensíveis.
- Relatórios são privados por padrão. O proprietário da auditoria pode gerar link individual de compartilhamento, com revogação e expiração opcional/configurável; o link pode ter URL amigável associada ao domínio, por exemplo `/r/loja-exemplo/<token-aleatorio>`, sem depender apenas do slug para proteção. Um relatório deliberadamente público poderá ser estudado depois; `noindex` não é controle de acesso. A abertura do link nunca dispara nova auditoria.
- Política de retenção e exclusão, identificação do robô e canal para solicitações.
- Comunicação comercial posterior sujeita a revisão das obrigações aplicáveis de privacidade e proteção de dados.

## 12. Etapas previstas (sem antecipar funcionalidades)

| Marco | Objetivo | Marco de validação |
|---|---|---|
| **M0** | Base, contratos discriminados, plano de execução, CLI e uma regra com fixture | JSON válido; testes de status informativo e unidades identificáveis, sem UI nem score. |
| **M1** | Descoberta e axe-core + conteúdo | Cobertura em múltiplas páginas e estados; testes de regressão. |
| **M2** | Teclado, formulários, responsividade, toque | Evidências reproduzíveis e falsos positivos revisados. |
| **M3** | Conteúdo dinâmico, Brasil e análise | Deduplicação, confiança, cobertura automatizável e indicadores humanos; score opcional validado. |
| **M4** | Relatório local HTML/PDF | Relatório claro e tecnicamente rastreável. |
| **M5** | Desempenho opcional | Indicadores independentes de WCAG. |
| **M6** | Pacotes especializados | Primeiras regras de educação; depois comércio. |
| **M7** | Publicação segura e compartilhamento | Auditoria sob autenticação, relatório publicado de modo controlado. |

## 13. Módulo de orçamento — ideia registrada, NÃO implementar agora

Ao avançar uma conversa com um possível cliente, poderá existir uma ferramenta de **estimativa de correção** alimentada pelos achados e por informações confirmadas: tecnologia (Drupal, WordPress, Shopify, React, Vue etc.), tema e plugins, acesso ao código, quantidade de componentes compartilhados, ambiente, prioridade, dependências, testes de regressão e necessidade de validação manual. O sistema poderá sugerir **escopo, hipóteses, faixas de esforço e itens em aberto**, mas não gerar preço definitivo só pelo número de alertas. Exigirá revisão humana e poderá exportar proposta comercial em outro momento. **Nenhuma etapa M0–M4 depende desse módulo.**

## 14. Decisões tomadas e questões em aberto

### Decidido

- Foco inicial em acessibilidade; serve para qualquer site.
- Inspiração no `raiox`, sem copiar implementação ou limitar escopo ao PDF.
- TypeScript + Playwright + axe-core; sem LLM na auditoria.
- Open source primeiro; publicação e comercialização depois.
- Relatório com resumo para leigo e evidências reproduzíveis para dev.
- Orçamento contextual somente como evolução após relacionamento com cliente.

### Em aberto

- Nome, marca e domínio.
- Pesos, fórmula e necessidade da nota: decidir após amostra real; limiares de 60%/80% são hipóteses. Cobertura automatizável, unidades e status são contratos fechados.
- Mapeamento **verificado**, item a item, da NBR 17225:2025; não inventar referências sem acesso à norma.
- Critérios de seleção da amostra e limites de tempo por tipo de site.
- Definição de evidência mínima por regra e métricas de falso positivo.
- Visual do relatório HTML/PDF e quais filtros entram na primeira versão.
- Infraestrutura de hospedagem e distribuição quando M7 começar.
- Política final de expiração padrão e de visibilidade para links de relatórios.

## 15. Regras de governança da implementação

O catálogo de 41 regras candidatas será explícito e versionado, com ID, tipo, nível de automação, critério WCAG aplicável, método, exceções, status possíveis e evidência mínima. É escopo inicial, não limite definitivo do produto. O agente não poderá substituir regras específicas por descrições vagas como "outros indícios". Antes de desenvolver M1, M2 ou M3, apresentará a lista de regras do marco para revisão e aprovação; somente após aprovação poderá codificar aquele conjunto. Regras adicionais serão propostas separadamente e não entram silenciosamente no escopo.

A documentação principal do projeto será composta por **apenas dois arquivos de planejamento**: `relatorio-da-conversa.md` (produto e decisões) e `prompts-do-agente.md` (implementação e catálogo). Os três conteúdos relevantes do plano antigo foram migrados para as seções 16–18. O arquivo antigo pode ser arquivado/removido do planejamento ativo após conferência no repositório; não executar exclusões no repositório sem revisão do desenvolvedor.

## 16. Cruzamentos de acessibilidade e Web Vitals (referência para M5)

São **correlações técnicas possíveis**, não equivalência normativa nem garantia de ganho de velocidade. Cada diagnóstico exige evidência própria.

| Situação | Investigação de desempenho | Investigação de acessibilidade |
|---|---|---|
| Carrossel automático | Pode influenciar LCP e CLS, conforme carregamento/layout | Pausa, interrupção e controle de movimento (2.2.2); redução de movimento quando pertinente |
| Pop-up / cookies | Deslocamentos e bloqueio de interação; medir CLS e responsividade | Foco, leitura e operação do diálogo; foco não encoberto |
| Imagem sem dimensões | Possível deslocamento de layout (CLS) | Verificar texto alternativo separadamente: são problemas distintos |
| Scripts de terceiros | Long tasks e impacto potencial no INP | Widgets sem nome/teclado, apenas se reproduzidos |
| DOM muito grande | Pode elevar custo de renderização/interação | Ordem de leitura e navegação só quando evidenciadas |
| Troca de fontes | Pode produzir deslocamento (CLS) | Corte/sobreposição com redimensionamento e espaçamento de texto |

M5 é opcional, e suas métricas são independentes da nota WCAG.

## 17. Agências como canal (fase comercial posterior)

Uma agência pode usar relatórios para demonstrar problemas aos próprios clientes, com marca white label e autorização apropriada. **Abordagem preferencial: conversar com a agência, não prospectar diretamente a carteira de clientes dela.** A relação entre agência e cliente deve ser respeitada. Não implementar CRM, disparo de e-mails nem negociação automática no MVP.

## 18. Pacotes por público (evolução após o núcleo)

| Público | Pacote complementar planejado | Valor que pode ser explicado sem prometer resultado |
|---|---|---|
| Escola / universidade | Matrícula, formulários, PDFs, vídeos, acessibilidade do portal | Reduzir barreiras de acesso a conteúdos e serviços educacionais |
| E-commerce | Busca, filtros, variantes, carrinho e estados de compra, sem concluir pedidos | Encontrar barreiras que atrapalham a navegação e potencialmente a compra |
| Institucional / serviços | Solicitação de orçamento, contato, WhatsApp, mapa e carrosséis | Tornar canais de atendimento e captação mais utilizáveis |
| Agência | Relatório white label e gestão consentida de portfólio | Diagnóstico replicável para propor melhorias aos próprios clientes |

Pacotes podem incluir métricas comerciais em categorias separadas, jamais convertidas automaticamente em falhas WCAG. Módulo de orçamento continua futuro e dependente de conversa técnica com cliente.

## 19. Fontes e materiais de referência

- `raio_x_slides.pdf` — exemplo enviado pelo Caique; **inspiração de apresentação e organização**, não conjunto de regras a aceitar sem revisão.
- `raiox-main.zip` — projeto de referência; não copiar código sem avaliação de licença e adequação.
- `prompts-do-agente.md` — instruções de execução incremental deste planejamento.
- W3C WCAG 2.2 e técnicas; WAI-ARIA Authoring Practices; axe-core; documentação do Playwright.
- ABNT NBR 17225:2025, eMAG e Lei Brasileira de Inclusão: conferir texto oficial e alcance antes de qualquer afirmação normativa/ jurídica no produto.

---

**Regra central:** a confiança do produto depende menos da quantidade de verificações e mais da qualidade, rastreabilidade e honestidade de cada achado.
