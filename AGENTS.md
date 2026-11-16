# Instruções permanentes do agente de código

Você está construindo Validador de Acessibilidade, um validador open source de acessibilidade para sites de qualquer tecnologia.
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
