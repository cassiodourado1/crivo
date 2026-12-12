# Crivo

[![CI](https://github.com/cassiodourado1/crivo/actions/workflows/ci.yml/badge.svg)](https://github.com/cassiodourado1/crivo/actions/workflows/ci.yml)

Validador open source de sites de qualquer tecnologia. Audita acessibilidade
(WCAG 2.2, eMAG e ABNT NBR 17225), SEO técnico, segurança, desempenho e
e-commerce, com verificações determinísticas em navegador (Chromium, via
Playwright) e evidências reproduzíveis em `findings.json`.

O Crivo é feito para quem precisa corrigir um site — desenvolvedores, agências e
equipes de produto — e para quem precisa cobrar a correção com provas: cada
achado traz o elemento, o trecho de código e o critério. Não há nota nem selo:
o resultado é uma lista de barreiras com evidências, não um veredito.

> **Estado:** marcos M0 a M8 implementados localmente, com 42 regras de produção
> (15 conclusivas, 24 de revisão humana, 3 informativas), contrato
> `findings.json` 0.4.0 e axe-core 4.14.1. As 2 regras agregadoras do axe se
> expandem em 91 checagens (64 WCAG A/AA e 27 de boa prática) — cerca de 131
> verificações por auditoria. Suíte: 674 testes em 39 arquivos. Itens da ABNT
> NBR 17225:2025 relacionados às regras em
> [`docs/mapeamento-nbr.md`](docs/mapeamento-nbr.md) (relação, não conformidade).
> Os aceites e a validação externa ampla continuam pendentes. O resumo do que está
> implementado, testado e pendente fica em
> [`docs/estado.md`](docs/estado.md).

## Demonstração em vídeo

https://github.com/user-attachments/assets/484721c0-9028-44f6-b0ed-616449841d8d

Vídeo de 38 s: a landing do Crivo e o relatório de uma auditoria real, com o site anonimizado.

> **Para usar no dia a dia:** [`docs/guia-de-uso.md`](docs/guia-de-uso.md) (passo a passo no
> Mac, auditoria, relatório e checklist para reunião com cliente).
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
pnpm --filter @validador/core exec playwright install chromium   # macOS: baixa o Chromium do Playwright
pnpm build
```

Em **Linux** (inclusive CI e contêineres), instale também as bibliotecas do sistema que o
Chromium usa. Isso pode exigir privilégios de administrador:

```sh
pnpm --filter @validador/core exec playwright install --with-deps chromium
```

Para conferir a instalação em um único comando, rode o smoke test depois do build:

```sh
pnpm smoke:chromium
```

Ele inicia uma fixture local, executa uma auditoria real com Chromium e confirma que ao menos
uma unidade foi executada. Não acessa sites externos. Em caso de falha, preserva o `findings.json`
temporário e informa o caminho; em caso de sucesso, remove os arquivos temporários.

Se o navegador não puder ser iniciado, a CLI termina com código de saída 1, não mostra
"Auditoria concluída" e grava `findings.json` com o motivo; veja [Solução de problemas](#solução-de-problemas).
Os módulos `desempenho` e `diagnostico` também limitam a 60 s a inicialização do Chromium e
informam a causa provável e a forma de resolver; nenhum deles anuncia sucesso após essa falha.

Nenhuma variável de ambiente é obrigatória (veja `.env.example`).

## Solução de problemas

Quando o Chromium não inicia, nenhuma verificação roda. A CLI então informa `Erro: o navegador
não pôde ser iniciado` e sai com código 1. O `findings.json` ainda é gravado, com todas as unidades
como **não verificadas** e o motivo em `limitations`. Esse arquivo não é uma auditoria concluída.

| Mensagem (Motivo)                                  | Causa provável                                                                                       | O que fazer                                                                                                   |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| o Chromium do Playwright não está instalado        | `playwright install` nunca foi rodado, ou o cache está em outro caminho (`PLAYWRIGHT_BROWSERS_PATH`) | Rode a instalação da seção acima.                                                                             |
| faltam bibliotecas do sistema para o Chromium      | Linux sem as bibliotecas de sistema                                                                  | Rode `playwright install --with-deps chromium` (pode pedir administrador).                                    |
| o ambiente não permite gravar arquivos temporários | Sistema de arquivos somente leitura (ex.: contêiner com `--read-only`)                               | Monte um `tmpfs` em `/tmp` e deixe o cache do Playwright acessível.                                           |
| o sistema ou o ambiente bloqueou o Chromium        | Sandbox ou política de segurança do sistema impede o navegador de iniciar                            | Use um ambiente que permita o navegador. A ferramenta não desativa proteções do Chromium para contornar isso. |
| o navegador não respondeu em N s                   | Máquina sobrecarregada, ou um bloqueio que trava o navegador sem erro                                | Tente de novo; se persistir, teste em outra máquina ou ambiente.                                              |
| a causa não foi reconhecida                        | Erro fora dos casos acima                                                                            | Leia a mensagem completa em `limitations` no `findings.json`.                                                 |

Se a auditoria terminar com código 0 e "Auditoria concluída", o navegador iniciou e as verificações rodaram.

## Uso

```sh
node packages/cli/dist/index.js auditar <url...> [--saida <pasta>] [--paginas <n>]
# atalho equivalente:
pnpm auditar <url...> [--saida <pasta>] [--paginas <n>]
```

- Sem `--paginas`, audita **exatamente** as URLs informadas, uma ou mais.
- `--paginas <n>` (1 a 8) descobre páginas a partir de **uma única** URL inicial: a home
  e páginas de modelos de URL distintos, tiradas primeiro dos links de `nav`/`header` da
  home e depois do sitemap (linhas `Sitemap` do `robots.txt` e `/sitemap.xml`, um nível de
  índice). Só mesma origem; exclui arquivos não HTML, fluxos de login/cadastro/compra e
  caminhos com `Disallow` para `User-agent: *`. Páginas selecionadas e omitidas (com
  motivo) ficam em `target.discovery`. Se houver menos candidatos que o pedido, a
  execução registra a limitação em vez de completar a amostra.
- Estados: `loaded` sempre; `menu-open` e `modal-open` quando a página tem um gatilho
  genérico (botão com `aria-expanded="false"` que controla navegação, ou com
  `aria-haspopup="dialog"`/que controla um diálogo). Cada unidade parte de um
  carregamento novo e um clique, com navegações (inclusive a primeira requisição de
  janelas novas), requisições diferentes de GET/HEAD e downloads bloqueados. Estado que não
  é alcançado gera unidades `not-verified` com motivo. O axe roda em todos os estados;
  as regras próprias, só em `loaded`.
- `form-empty-validated`: no primeiro formulário visível com campos sujeitos à validação
  nativa, chama somente `form.reportValidity()` — nunca `submit()`, `requestSubmit()` nem
  clique em envio. Se a validação não produzir campo inválido, ou se o JavaScript da
  página tentar navegar, as unidades ficam `not-verified` com motivo.
- Cada unidade de estado interativo roda em **contexto descartável próprio**; `axe-wcag` e
  `axe-best-practice` compartilham a mesma observação (uma execução do axe).
- Todas as URLs precisam ter a **mesma origem** (esquema, domínio e porta). Caso
  contrário a execução é recusada com mensagem explicando o motivo.
- Somente `http` e `https` são aceitos. URLs com usuário/senha são recusadas.
- No máximo 10 URLs por execução. Repetições e fragmentos (`#...`) são unificados.
- Cada página é aberta em dois viewports: celular 390×844 (modo móvel, toque) e
  desktop 1366×768.
- `--saida` define a pasta onde `findings.json` é gravado (padrão:
  `./auditoria-<data-hora>`). **Reutilizar uma pasta sobrescreve o `findings.json`
  existente nela**, sem aviso.

Códigos de saída: `0` auditoria concluída (mesmo com reprovações), `1` erro inesperado,
`2` uso incorreto ou URLs recusadas.

### Migrar um findings.json 0.1.0, 0.2.0 ou 0.3.0

```sh
pnpm migrar auditoria-antiga/findings.json [--saida novo.json]
```

Grava o arquivo convertido para o contrato atual (padrão: `<entrada>.v0.4.0.json`) e um relatório de migração
ao lado. O original nunca é alterado e uma saída existente não é sobrescrita. Se algum
item não puder ser convertido com evidência (critério inexistente na WCAG 2.2, nível
divergente da tabela oficial, completude não comprovável), nada é convertido e o
relatório lista o motivo (código de saída `1`).

### Exemplo com o site de teste

```sh
pnpm fixture:servir            # sobe o site fixture em http://127.0.0.1:4173/
# em outro terminal:
pnpm auditar http://127.0.0.1:4173/ http://127.0.0.1:4173/idioma/sem-lang.html --saida auditoria-fixture
```

## Lote de sites (auditoria, diagnóstico e relatório)

```sh
pnpm lote sites/exemplo.txt [--saida <pasta>] [--paralelo <n>] [--paginas <n>] [--sem-diagnostico] [--sem-pdf]
```

Lê um arquivo com um site por linha (linhas com `#` são ignoradas). A primeira URL de cada linha é a
home, e a auditoria escolhe as páginas a partir dela. As demais URLs da linha entram só no diagnóstico
(por exemplo, uma página de produto). Sem `--saida`, o resultado vai para `relatorios/AAAA-MM-DD_HHhMM/`,
com uma pasta por site e um `resumo.csv`. O padrão de `--paralelo` depende da memória da máquina.
Passo a passo para uso no dia a dia em [`docs/guia-de-uso.md`](docs/guia-de-uso.md).

## Relatório local (HTML e PDF)

Gera um relatório estático e um PDF a partir de um `findings.json` (contrato atual), sem acessar
o site auditado:

```sh
pnpm build
pnpm relatorio --findings auditoria-fixture/findings.json --saida relatorio-fixture
```

`pnpm relatorio` é atalho de `pnpm --filter @validador/report gerar`. Caminhos relativos partem
da pasta onde o comando foi chamado.

Opções:

- `--marca marca.json`: `{ "nome", "subtitulo", "corPrimaria", "corDestaque" }`, com cores
  `#rrggbb` e contraste mínimo de 4,5:1 com o fundo azul-noite `#0b1026`;
- `--sem-pdf`: não gera o PDF executivo;
- `--pdf-tecnico`: gera também `relatorio-tecnico.pdf`, o anexo completo por elemento;
- `--desempenho desempenho.json`: inclui a seção de desempenho (módulo separado, ver abaixo);
- `--diagnostico diagnostico.json`: inclui a seção de diagnóstico ampliado (M8, ver abaixo).

### O que o relatório mostra

A tela de resultados é pensada para quem vai corrigir, não para quem audita:

- **Capa com a primeira ação:** a ação concreta derivada da barreira nº 1, sem
  precisar ler o relatório inteiro para saber por onde começar.
- **Barreiras numeradas e ordenadas por alcance:** cada barreira traz escala,
  evidência e os critérios afetados; a cobertura aparece só como "X de Y".
- **Um cartão por ocorrência, com o código visível:** cada ocorrência mostra o
  elemento e o trecho de código, para localizar e corrigir sem adivinhar.
- **Plano unificado com a fila de barreiras:** as ações de correção seguem a
  mesma ordem das barreiras.
- **Filtros por critério e busca,** refletidos no hash da URL — dá para
  compartilhar o relatório já filtrado.

O `index.html` é sempre completo, e o `relatorio-executivo.pdf` é o resumo para o cliente. Para
usar os filtros, sirva a pasta por HTTP local: aberto direto do disco, o conteúdo aparece
completo, mas o navegador pode bloquear o script de filtros. Detalhes e limitações (inclusive
dos PDFs) em `docs/entrega-m4.md`.

## Pacote educacional (opcional)

```sh
node packages/cli/dist/index.js auditar <url...> --pacote educacao [--inspecionar-pdf] [--instituicao-federal]
```

Seis regras para sites de instituições de ensino: PDFs, entradas e formulários de inscrição,
vídeos, informação de acessibilidade e tabelas, com referências ao eMAG 3.1. Só páginas públicas,
sem login e sem envio. `--inspecionar-pdf` autoriza baixar em memória PDFs da mesma origem, e só
os sinais estruturais são gravados. Cobertura do eMAG em `docs/mapeamento-emag.md`; detalhes em
`docs/entrega-m6.md`.

## Desempenho (módulo opcional)

Separado da acessibilidade: não altera o `findings.json` e Core Web Vitals não são requisitos
WCAG.

```sh
pnpm desempenho <url...> [--saida <pasta>] [--execucoes 3] [--pagespeed] [--findings <findings.json>]
```

Mede em laboratório local LCP, CLS, FCP, TTFB e bytes, com mediana de n medições por perfil, e
grava `desempenho.json`. `--pagespeed` autoriza enviar as URLs ao PageSpeed Insights (Google)
para obter dados de campo (CrUX); sem chave, e `PAGESPEED_API_KEY` é opcional. Detalhes em
`docs/entrega-m5.md`.

## Diagnóstico ampliado (M8, módulo opcional)

Separado da acessibilidade: segurança, e-mail, privacidade e consentimento, SEO técnico, tracking
e e-commerce. Sem nota e sem horas; critérios brasileiros só para sites brasileiros.

```sh
pnpm diagnostico <url...> [--saida <pasta>]
pnpm relatorio --findings <findings.json> --diagnostico <diagnostico.json> --saida <pasta>
```

Catálogo em `docs/catalogo-diagnostico.md`; detalhes em `docs/entrega-m8.md`.

## Servidor de relatórios (M7)

`apps/servidor`: landing com uma análise pública de uma página por sessão anônima, painel por
convite, fila, relatórios privados versionados e links de compartilhamento revogáveis com
expiração. As sessões anônimas duram até 24 horas e seus dados são removidos na limpeza automática
após o fim da sessão. Os limites padrão são 10 auditorias por usuário por dia, 3 por domínio por dia,
30 sessões anônimas por hora e até 3 páginas por auditoria (todos ajustáveis por variáveis `VALIDADOR_*`).
As requisições HTTP de auditoria passam por um proxy de saída que recusa endereços
não públicos (SSRF). Consultas DNS diretas não estão disponíveis na execução remota, por isso o
módulo de e-mail não aparece na análise pública. A aplicação e o worker usam Node.js 22,
TypeScript e Playwright/Chromium; não há serviço Python nem front-end hospedado separadamente.
Guia de operação, rede isolada e variáveis em `docs/operacao-m7.md`.

Opções por auditoria, todas desligadas por padrão:

- pacote educacional;
- inspeção de PDF (exige o pacote);
- padrão federal (exige o pacote);
- desempenho em seção separada do relatório.

Todo acesso HTTP dessas opções também passa pelo proxy, e o servidor não chama o PageSpeed. Para
validar o fluxo completo num contêiner isolado (login, auditoria, relatório, link e revogação),
siga [`docs/estado.md`](docs/estado.md#validação-do-fluxo-completo-item-4).

## Desenvolvimento

| Comando               | O que faz                                                                     |
| --------------------- | ----------------------------------------------------------------------------- |
| `pnpm build`          | Compila todos os pacotes (TypeScript estrito, project references)             |
| `pnpm test`           | Executa os testes (Vitest); os de navegador sobem o fixture em porta livre    |
| `pnpm lint`           | ESLint + verificação do Prettier + checagem de tipos incluindo testes         |
| `pnpm format`         | Aplica o Prettier                                                             |
| `pnpm docs:gerar`     | Regenera catálogos, mapeamentos normativos e o JSON Schema a partir do código |
| `pnpm fixture:servir` | Sobe o site fixture localmente                                                |
| `pnpm lote <arquivo>` | Audita vários sites em paralelo (auditoria, diagnóstico e relatório por site) |

### Autoauditoria da interface do servidor

Depois do build, execute:

```sh
pnpm auditar:painel
```

O comando audita as respostas do handler real do painel em Chromium e usa o catálogo de produção
para verificar a landing page, o login e a configuração. A sessão temporária só vale no caminho do
painel. O `findings.json` fica em `auditoria-painel/<data-hora>/`. O comando retorna erro se houver
reprovações ou unidades não verificadas. Não produz nota nem declara conformidade. Itens que exigem
revisão humana aparecem separados e precisam ser avaliados à parte. Em ambientes que permitem
abrir uma porta local, a aplicação também pode ser auditada pela URL diretamente; no sandbox do
Codex, a auditoria intercepta as respostas do handler porque `listen()` em loopback é bloqueado.

## Estrutura

```text
packages/core         motor de execução, navegador, contratos (Zod) e indicadores
packages/checks       regras, uma por arquivo, por família (content/, form/, keyboard/, …)
packages/packs        módulo opcional de pacote educacional (--pacote educacao)
packages/desempenho   módulo opcional de desempenho (Core Web Vitals em laboratório)
packages/diagnostico  módulo opcional de diagnóstico ampliado (M8), separado da acessibilidade
packages/cli          linha de comando, sem lógica de verificação
apps/servidor         landing, painel, fila, relatórios privados e worker (M7)
apps/report           relatório estático e PDF a partir do findings.json
fixtures/site         site controlado com casos bons, ruins e ambíguos + servidor estático
scripts/              utilitários (lote, autoauditoria do painel, geração de docs)
docs/                 catálogo de regras e JSON Schema gerados; planejamento e entregas
```

O core não depende da CLI. A CLI apenas lê argumentos, chama o motor com o
catálogo de produção e imprime um resumo.

## Contrato do `findings.json`

Versão `0.4.0` (`schemaVersion`). A 0.3.0 acrescentou a agregação de problemas; a 0.4.0 acrescentou
`sampledPages.loads[].readiness`, que registra cada sondagem de prontidão da página. Validação completa
em Zod (`packages/core/src/contracts`) e esquema estrutural em
[`docs/findings.schema.json`](docs/findings.schema.json). As verificações cruzadas
existem apenas no Zod. Os contratos 0.1.0 (`packages/core/src/contracts/legacy/v0_1_0`) e 0.2.0 e 0.3.0 (em
`packages/core/src/contracts/findings.ts`) são lidos apenas pela migração (`packages/core/src/contracts/migrate.ts`).

- **Regras** têm `kind` e `normative` (`wcag` | `best-practice`). Os critérios WCAG
  trazem o nível oficial (`{ criterion: "1.1.1", level: "A" }`), conferido contra a
  tabela extraída do texto da WCAG 2.2 (86 critérios, com hash da fonte). `assertion`
  tem `automationLevel`; `human-review-required` nunca produz `passed` nem `failed`.
  `informational` é sempre `best-practice`, sem critério nem automação.
- **Dois eixos por unidade avaliativa:** `status` (passed, failed, needs-review,
  not-verified, not-applicable) e `completeness` (complete, partial, not-executed).
  `passed` e `not-applicable` exigem `complete`; unidade não executada é
  `not-verified` + `not-executed`. Informativas mantêm só observed, not-observed e
  not-verified, sem completude.
- **Unidade de execução** = `checkId + pageId + stateId + viewportId`, com `unitId`
  estável. Toda unidade planejada tem exatamente um resultado.
- **Unidades agregadoras** (axe) guardam `subResults`: o resultado original de cada regra
  do axe, com nós de `violations` e de `incomplete` preservados (até 25 por regra e
  unidade; o restante é contado). Evidências trazem `ruleRef` (motor, regra, versão).
- **Ocorrência** tem `cause` (código estável da causa). **Achado agrupado** reúne só
  ocorrências de regras diferentes com causa equivalente demonstrada, no mesmo elemento,
  página, estado e viewport (ex.: `html-has-lang` do axe e `content-page-language`). Não
  altera resultados nem cobertura.
- **Cobertura automatizável conclusiva:** numerador = unidades `passed` ou `failed` com
  `completeness: complete`; denominador = unidades elegíveis únicas (regras `assertion`,
  `normative: wcag`, `conclusive-capable`), exceto `not-applicable`. Uma unidade do axe
  com 64 regras pesa 1. Reprovação em unidade parcial fica fora do numerador e é contada
  em `failedInPartialUnits`. Revisão humana, boa prática e informativas ficam em painéis
  separados. Não é nota de acessibilidade, nem cobertura da WCAG, nem percentual de
  conformidade.
- **`passed`** significa que a verificação automatizada descrita no método da regra
  foi aprovada. Não significa atendimento integral do critério WCAG citado.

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

Decisões de classificação, limitações conhecidas e riscos dos marcos M0 a M7 estão em
[`docs/limitacoes-e-riscos.md`](docs/limitacoes-e-riscos.md). Exemplos de
`findings.json` gerados contra o fixture (migrados para 0.4.0) estão em [`docs/exemplos/`](docs/exemplos/), com nota em [`docs/exemplos/LEIA-ME.md`](docs/exemplos/LEIA-ME.md).

## Licença

[MIT](LICENSE). Dependências diretas de produção: Playwright (Apache-2.0), Zod (MIT),
axe-core e @axe-core/playwright (**MPL-2.0**, ver [`docs/licencas.md`](docs/licencas.md)).
Do servidor e do relatório: Vue e Nuxt (MIT).
Dependências de desenvolvimento: TypeScript (Apache-2.0), Vitest, ESLint,
typescript-eslint, Prettier, globals e @types/node (MIT).

Conferido com `pnpm licenses list`. A árvore de desenvolvimento, que não é
distribuída, inclui também BSD-2/3, ISC, BlueOak-1.0.0 (minimatch) e MPL-2.0
(lightningcss, trazido pelo Vitest), usadas apenas como ferramentas.
