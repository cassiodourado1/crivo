# Validação externa limitada — M2 (após o PR #6)

Data: 17/11/2026. Catálogo de 36 regras, com as quatro regras reclassificadas como revisão
humana. Amostra limitada (`--paginas 3`), estados detectados automaticamente, proteções
existentes (GET/HEAD apenas, trava de navegação, sem login, sem envio de formulário). Os
`findings.json` ficam fora do repositório (`auditoria-m2-externa-*`, ignoradas pelo git).

**Nenhum resultado abaixo serve para aceite de site nem declara conformidade.**

> Atualização (18/11/2026): as suspeitas da caixa "Não", do contraste e do foco visível foram
> revisadas em `docs/validacao-externa-m6.md`. A caixa "Não" e o contraste são verdadeiros
> positivos. No foco visível, 2 ocorrências eram falsos positivos, por rolagem suave, já
> corrigidos; outras 2 são verdadeiros positivos.

> Atualização (etapa de confiabilidade pré-M4): nova validação com a política de prontidão em
> `docs/confiabilidade-prontidao.md`, seção 5. Este documento fica preservado como registro
> histórico do M2.

## Execuções

| Site                  | Tentativa                                      | Situação                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| joaodourado.ba.gov.br | 1 (`https://www.joaodourado.ba.gov.br/`, 84 s) | **Bloqueada.** 1 página (sem links em nav/header; sitemap sem candidatos). Celular: 32 unidades `not-verified` por tempo de navegação acima de 30 s. Desktop: as regras avaliaram a **tela de carregamento da SPA** ("Portal da Entidade / Preparando o portal…"), não o conteúdo. Os `passed` dessa execução (título, idioma, reflow, espaçamento) valem só para essa tela: **falsa aprovação confirmada**. |
| joaodourado.ba.gov.br | 2                                              | Interrompida manualmente; sem resultado. Não será repetida.                                                                                                                                                                                                                                                                                                                                                  |
| faifaculdade.com.br   | 1 (`https://www.faifaculdade.com.br/`, 84 s)   | **Bloqueada.** `www.` responde 301 para `https://faifaculdade.com.br/`; no navegador, as 66 unidades ficaram `not-verified` por tempo de navegação acima de 30 s.                                                                                                                                                                                                                                            |
| faifaculdade.com.br   | 2 (`https://faifaculdade.com.br/`)             | **Parcial.** 3 páginas (home, `/cursos-administracao/`, `/cursos-administracao-ead/`), 210 unidades planejadas, 167 executadas. p1 e p2 completas. p3: 41 unidades `not-verified` ("Falha no contexto do navegador") causadas pela interrupção manual da execução seguinte, que encerrou o navegador; não é defeito do site nem das regras.                                                                  |

Limite de orçamento: não houve novas tentativas; a decisão do supervisor é não repetir
auditorias indefinidamente.

## Revisão manual (amostra, faifaculdade.com.br tentativa 2)

Método: HTML obtido por GET e verificação pontual no Chromium (mesmas proteções), comparando
o seletor da evidência com o DOM.

| Achado                                                                   | Regra / causa                                         | Classificação                           | Evidência da revisão                                                                                                                                                        |
| ------------------------------------------------------------------------ | ----------------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Link do logotipo no cabeçalho (`<a href="https://faifaculdade.com.br">`) | `content-link-accessible-name` / `link-empty-name`    | **Verdadeiro positivo confirmado**      | O único conteúdo é `<img … alt="">`; o link fica sem nome.                                                                                                                  |
| Ícone do WhatsApp (`a.elementor-icon[href^="https://wa.me/"]`)           | `content-link-accessible-name` / `link-empty-name`    | **Verdadeiro positivo confirmado**      | Só contém `<svg aria-hidden="true">`, sem texto nem `aria-label`.                                                                                                           |
| Campo "Nome" do formulário da home                                       | `form-accessible-name` / `form-name-placeholder-only` | **Verdadeiro positivo confirmado**      | Há duas cópias com `id="form-field-Nome"`; o seletor aponta a segunda, com `labels.length = 0` no navegador. O `label for` associa só a primeira. Causa real: id duplicado. |
| Caixa "Não" (`#form-field-ensinomedio-0`)                                | `form-accessible-name` / `form-missing-name`          | Suspeita (provável verdadeiro positivo) | Mesmo padrão de id duplicado no HTML; não verificado individualmente no navegador.                                                                                          |
| Rótulos do formulário e textos de curso                                  | `axe-wcag` / `axe:color-contrast`                     | Suspeita, não revisada                  | Cores não medidas manualmente.                                                                                                                                              |
| Paradas sem mudança visível de foco                                      | `keyboard-focus-visible` / `focus-visible-none`       | Suspeita, não revisada                  | Indicador não conferido manualmente; a regra já reconhece limites de captura.                                                                                               |

Falsos positivos confirmados na amostra: **nenhum**. Isso não demonstra ausência de falsos
positivos: a amostra é pequena e as suspeitas acima não foram revisadas.

Falsa aprovação confirmada: joaodourado.ba.gov.br, desktop (tela de carregamento de SPA).

## Limitações e riscos registrados

- O motor espera o evento `load`; SPAs que mostram uma tela de carregamento depois dele são
  avaliadas nesse estado. Regras conclusivas podem aprovar a tela de carregamento. Não
  corrigido nesta etapa (mudança de escopo do motor); impede usar resultados de SPAs.
- Tempo limite de navegação de 30 s: sites lentos no Chromium ficam integralmente
  `not-verified`, mesmo quando respondem rápido a `curl`.
- A descoberta não seguiu o redirecionamento `www.` → domínio sem `www` (outra origem); a URL
  final precisa ser informada.
- A dívida de validação externa do M1 (quatro sites, com tabela de falsos positivos) continua
  aberta: esta validação do M2 não a quita.
