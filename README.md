# Validador de Acessibilidade

Validador open source de acessibilidade para sites de qualquer tecnologia. Executa
verificações determinísticas em navegador (Chromium, via Playwright) e registra
evidências reproduzíveis em `findings.json`.

> **Estado: marco M0.** Fundação, contratos e execução mínima. Há uma única regra,
> `content-page-language` (WCAG 3.1.1). Não há descoberta de páginas, axe-core,
> pontuação nem relatório HTML/PDF.
>
> Esta é uma **auditoria automatizada parcial**. Nenhum resultado equivale a declarar
> conformidade com a WCAG.

## Requisitos

- Node.js 22 (versão fixada em `.nvmrc` e em `engines`, `>=22.12.0 <23`)
- pnpm 10 (fixado em `packageManager`; habilite com `corepack enable`)
- macOS, Linux ou Windows com suporte ao Chromium do Playwright

O arquivo `.npmrc` do projeto aponta para o registro público do npm, para que
configurações globais de outros registros não interfiram na instalação.

## Instalação

```sh
nvm use                      # ou outra forma de usar Node 22
corepack enable              # disponibiliza o pnpm na versão fixada
pnpm install
pnpm --filter @validador/core exec playwright install chromium   # baixa o Chromium do Playwright
pnpm build
```

Nenhuma variável de ambiente é obrigatória (veja `.env.example`).

## Uso

```sh
node packages/cli/dist/index.js auditar <url...> [--saida <pasta>]
# atalho equivalente:
pnpm auditar <url...> [--saida <pasta>]
```

- Audita **exatamente** as URLs informadas, uma ou mais. Não há descoberta de páginas.
- Todas as URLs precisam ter a **mesma origem** (esquema, domínio e porta). Caso
  contrário a execução é recusada com mensagem explicando o motivo.
- Somente `http` e `https` são aceitos. URLs com usuário/senha são recusadas.
- No máximo 10 URLs por execução. Repetições e fragmentos (`#...`) são unificados.
- Cada página é aberta em dois viewports: celular 390×844 (modo móvel, toque) e
  desktop 1366×768. Há um único estado, `loaded` (após o evento `load`, sem interação).
- `--saida` define a pasta onde `findings.json` é gravado (padrão:
  `./auditoria-<data-hora>`). **Reutilizar uma pasta sobrescreve o `findings.json`
  existente nela**, sem aviso.

Códigos de saída: `0` auditoria concluída (mesmo com reprovações), `1` erro inesperado,
`2` uso incorreto ou URLs recusadas.

### Exemplo com o site de teste

```sh
pnpm fixture:servir            # sobe o site fixture em http://127.0.0.1:4173/
# em outro terminal:
pnpm auditar http://127.0.0.1:4173/ http://127.0.0.1:4173/idioma/sem-lang.html --saida auditoria-fixture
```

## Desenvolvimento

| Comando               | O que faz                                                                    |
| --------------------- | ---------------------------------------------------------------------------- |
| `pnpm build`          | Compila todos os pacotes (TypeScript estrito, project references)            |
| `pnpm test`           | Executa os testes (Vitest); os de navegador sobem o fixture em porta livre   |
| `pnpm lint`           | ESLint + verificação do Prettier + checagem de tipos incluindo testes        |
| `pnpm format`         | Aplica o Prettier                                                            |
| `pnpm docs:gerar`     | Regenera `docs/catalogo.md` e `docs/findings.schema.json` a partir do código |
| `pnpm fixture:servir` | Sobe o site fixture localmente                                               |

## Estrutura

```text
packages/core     motor de execução, navegador, contratos (Zod) e indicadores
packages/checks   regras, uma por arquivo, por família (content/…)
packages/packs    módulos opcionais (vazio no M0)
packages/cli      linha de comando, sem lógica de verificação
fixtures/site     site controlado com casos bons, ruins e ambíguos + servidor estático
docs/             catálogo de regras e JSON Schema gerados; planejamento
```

O core não depende da CLI. A CLI apenas lê argumentos, chama o motor com o
catálogo de produção e imprime um resumo.

## Contrato do `findings.json`

Versão `0.1.0` (`schemaVersion`). Validação completa em Zod
(`packages/core/src/contracts`) e esquema estrutural em
[`docs/findings.schema.json`](docs/findings.schema.json). As verificações cruzadas,
como unicidade de unidades e coerência dos indicadores, existem apenas no Zod.

- **Regras** têm `kind`. `assertion` (avaliativa) tem `automationLevel`
  (`conclusive-capable` | `human-review-required`). `informational` (descritiva) não
  tem nível WCAG, severidade nem automação.
- **Resultados** são discriminados por `kind`. `assertion` aceita `passed | failed |
needs-review | not-verified | not-applicable`; `informational` aceita `observed |
not-observed | not-verified`. Qualquer outra combinação é rejeitada.
- **Unidade de execução** = `checkId + pageId + stateId + viewportId`, com
  `unitId` estável (`checkId::pageId::stateId::viewportId`). Toda unidade planejada
  tem exatamente um resultado. Unidades não executadas aparecem como `not-verified`,
  com motivo.
- **Ocorrência** é um elemento ou condição detectada numa unidade, com evidência.
  **Achado agrupado** (`groupedFindings`) reúne ocorrências da mesma causa; o formato
  está definido, mas a lista fica vazia no M0.
- **Cobertura automatizável conclusiva** = (passed + failed) / (passed + failed +
  needs-review + not-verified), contando só unidades aplicáveis de regras
  `assertion` + `conclusive-capable`. Mede quantas unidades planejadas chegaram a uma
  conclusão automatizada; não é nota de acessibilidade, nem cobertura da WCAG, nem
  percentual de conformidade. Resultados informativos nunca entram nela. O
  `findings.json` publica numerador, denominador e total de regras do catálogo
  (`coverage.catalog`); no M0 há uma única regra, então 100% significa apenas que
  essa regra concluiu em todas as unidades.
- **`passed`** significa que a verificação automatizada descrita no método da regra
  foi aprovada. Não significa atendimento integral do critério WCAG citado. Por
  exemplo, `lang="en"` num site em português passa em `content-page-language`, mas a
  correspondência entre idioma declarado e conteúdo é revisão manual.

Falhas de execução (exceção na regra, tempo esgotado, resultado incompatível com o
tipo, página que não carrega, navegador indisponível) viram `not-verified` com
motivo, sem interromper a auditoria.

## Segurança e política de rede

- Robô identificável: o User-Agent recebe o sufixo `ValidadorAcessibilidade/<versão>`.
- Nenhuma interação, nenhum envio de formulário, downloads desativados, service
  workers bloqueados.
- Todo dado vindo do site é tratado como texto não confiável e truncado (trechos
  HTML até 300 caracteres).

**Páginas auditadas e sub-recursos são coisas diferentes:**

| O quê                                                                     | Tratamento                                                                                                                                                                                                    |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Páginas auditadas                                                         | Somente as URLs informadas, todas da mesma origem. Só nelas as regras são executadas.                                                                                                                         |
| Sub-recursos por GET/HEAD (scripts, estilos, fontes, imagens, CDNs, etc.) | Carregados normalmente, **de qualquer origem**, inclusive de terceiros. Bloqueá-los alteraria a página avaliada. Nenhuma regra é aplicada a eles.                                                             |
| Requisições com outros métodos (POST, PUT, DELETE…)                       | Abortadas, de qualquer origem.                                                                                                                                                                                |
| Navegação do quadro principal para outra origem (ex.: por JavaScript)     | Abortada.                                                                                                                                                                                                     |
| Redirecionamento HTTP da página para outra origem                         | O navegador segue o redirecionamento, então **a URL de destino chega a ser solicitada**. A auditoria detecta a mudança de origem depois da resposta, recusa a página e marca as unidades como `not-verified`. |
| Resposta HTTP ≥ 400 ou conteúdo não HTML                                  | Página recusada; unidades `not-verified`.                                                                                                                                                                     |

Exemplo: se `https://www.exemplo.com.br/` redireciona para `https://exemplo.com.br/`, auditar o
endereço com `www` resulta em `not-verified` (outra origem). Informe a URL final.

## Catálogo

Veja [`docs/catalogo.md`](docs/catalogo.md), gerado a partir dos metadados das regras.

Decisões de classificação, limitações conhecidas e riscos a decidir antes do M1 estão em
[`docs/limitacoes-e-riscos.md`](docs/limitacoes-e-riscos.md). Exemplos reais de
`findings.json` gerados contra o fixture estão em [`docs/exemplos/`](docs/exemplos/).

## Licença

[MIT](LICENSE). Dependências diretas: Playwright (Apache-2.0), Zod (MIT). Dependências
de desenvolvimento: TypeScript (Apache-2.0), Vitest, ESLint, typescript-eslint,
Prettier, globals e @types/node (MIT).

Conferido com `pnpm licenses list`. A árvore de produção tem só Apache-2.0 e MIT,
compatíveis com MIT. A árvore de desenvolvimento, que não é distribuída, inclui
também BSD-2/3, ISC, BlueOak-1.0.0 (minimatch) e MPL-2.0 (lightningcss, trazido pelo
Vitest), usadas apenas como ferramentas.
