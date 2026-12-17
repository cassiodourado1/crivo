# Como a auditoria funciona

Detalhes da execução que o README não repete: escolha de páginas, estados interativos, viewports,
saída e códigos de saída. A política de rede está em [seguranca-e-rede.md](seguranca-e-rede.md).

## Escolha das páginas

- Sem `--paginas`, a auditoria usa **exatamente** as URLs informadas, uma ou mais.
- `--paginas <n>` (1 a 8) descobre páginas a partir de **uma única** URL inicial: a home e páginas de
  modelos de URL distintos. As candidatas vêm primeiro dos links de `nav` e `header` da home e depois
  do sitemap (linhas `Sitemap` do `robots.txt` e `/sitemap.xml`, um nível de índice).
- Só mesma origem. Ficam de fora arquivos não HTML, fluxos de login, cadastro e compra, e caminhos
  com `Disallow` para `User-agent: *`.
- Páginas selecionadas e omitidas (com motivo) ficam em `target.discovery`. Se houver menos
  candidatos que o pedido, a execução registra a limitação em vez de completar a amostra.

## Estados

- `loaded` sempre.
- `menu-open` e `modal-open` quando a página tem um gatilho genérico: botão com
  `aria-expanded="false"` que controla navegação, ou com `aria-haspopup="dialog"` (ou que controla um
  diálogo).
- Cada unidade parte de um carregamento novo e de um clique. Navegações (inclusive a primeira
  requisição de janelas novas), requisições diferentes de GET e HEAD e downloads são bloqueados.
- Estado que não é alcançado gera unidades `not-verified`, com motivo.
- O axe roda em todos os estados; as regras próprias, só em `loaded`.
- Cada unidade de estado interativo roda em **contexto descartável próprio**. `axe-wcag` e
  `axe-best-practice` compartilham a mesma observação (uma execução do axe).

### `form-empty-validated`

No primeiro formulário visível com campos sujeitos à validação nativa, a auditoria chama somente
`form.reportValidity()`. Nunca chama `submit()`, `requestSubmit()` nem clica em envio. Se a validação
não produzir campo inválido, ou se o JavaScript da página tentar navegar, as unidades ficam
`not-verified` com motivo.

## Viewports

Cada página é aberta em dois viewports:

- celular 390×844 (modo móvel, toque);
- desktop 1366×768.

## Limites

- No máximo **10 URLs** por execução. Repetições e fragmentos (`#...`) são unificados.
- Todas as URLs precisam ter a **mesma origem** (esquema, domínio e porta). Caso contrário, a
  execução é recusada com mensagem explicando o motivo.
- Carregamento de página acima de 30 s gera unidades `not-verified` por tempo.
- Orçamento de 20 min por execução: as unidades restantes ficam `not-verified`.
- Falhas de uma regra viram `not-verified` com motivo e não abortam a execução.

## Saída

- `--saida` define a pasta onde `findings.json` é gravado. Padrão: `./auditoria-<data-hora>`.
- **Reutilizar uma pasta sobrescreve o `findings.json` existente nela**, sem aviso.

## Códigos de saída

| Código | Significado                                                     |
| ------ | --------------------------------------------------------------- |
| `0`    | Auditoria concluída (mesmo com reprovações)                     |
| `1`    | Erro inesperado (inclui navegador que não inicia; ver o README) |
| `2`    | Uso incorreto ou URLs recusadas                                 |
