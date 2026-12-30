# Crivo

[![CI](https://github.com/cassiodourado1/crivo/actions/workflows/ci.yml/badge.svg)](https://github.com/cassiodourado1/crivo/actions/workflows/ci.yml)

O Crivo é uma ferramenta de código aberto para auditar a acessibilidade de sites de qualquer tecnologia. Ele roda verificações
determinísticas no Chromium (Playwright) e grava cada achado com evidência reproduzível em
`findings.json`. Um relatório HTML e PDF mostra o que corrigir, por onde começar e onde está cada
problema.

- **Para quem corrige:** desenvolvedores, agências e equipes de produto.
- **Sem nota e sem selo.** O resultado é uma lista de barreiras com evidências. Uma auditoria
  automatizada parcial **não comprova** conformidade com WCAG, eMAG ou ABNT NBR 17225.

> **Estado:** marcos M0 a M11 implementados, com comparativo entre auditorias e reauditoria de uma
> página (revisão de 28/12/2026).
>
> - 42 regras de produção: 15 conclusivas, 24 de revisão humana e 3 informativas.
> - Contrato `findings.json` 0.4.0, axe-core 4.14.1.
> - Comparativo de antes e depois com denominador declarado, investigação guiada das lacunas,
>   resumo copiável da visão executiva e reauditoria de uma página em um comando.
> - 55 correções de gargalos e robustez mergeadas em 27/12/2026 (PRs #90, #93 e #95),
>   formulário de contato e consultoria na landing com aviso por e-mail (PR #98).
> - Checks de integração contínua verdes na `main`. Em 27/12/2026, o relatório
>   comparativo foi testado com NVDA no Windows: navegação por teclado, anúncio
>   "Resumo copiado." e lista de elementos verificados, nenhuma barreira identificada
>   nos cenários testados. JAWS e VoiceOver seguem pendentes.
>
> Pendências e aceites: [docs/estado.md](docs/estado.md).

## Demonstração

https://github.com/user-attachments/assets/484721c0-9028-44f6-b0ed-616449841d8d

Vídeo de 38 s: a landing do Crivo e o relatório de uma auditoria real, com o site anonimizado.

## Instalação

**Requisitos:** Node.js 22 (`.nvmrc`; `engines` `>=22.12.0 <23`), pnpm 10 (`packageManager`, ative com
`corepack enable`) e macOS, Linux ou Windows com suporte ao Chromium do Playwright.

```sh
nvm use                      # ou outra forma de usar Node 22
corepack enable              # disponibiliza o pnpm na versão fixada
pnpm install
pnpm --filter @validador/core exec playwright install chromium   # macOS: baixa o Chromium
pnpm build
pnpm smoke:chromium          # confere a instalação com uma fixture local
```

- **Linux, CI e contêineres:** use `playwright install --with-deps chromium`. Isso instala as
  bibliotecas do sistema e pode pedir privilégios de administrador.
- **Windows:** a auditoria roda, mas a geração do relatório HTML/PDF exige Linux/POSIX ou WSL.
  Sem grupo de processos POSIX, não há como provar que toda a árvore do subprocesso de geração
  (Nuxt) cessou de escrever nas pastas compartilhadas; no Windows nativo ela falha com erro
  explícito antes de iniciar, em vez de liberar a trava com um descendente possivelmente ativo.
- O smoke test inicia uma fixture local, audita com Chromium e confirma que ao menos uma unidade foi
  executada. Não acessa sites externos.
- Nenhuma variável de ambiente é obrigatória (veja `.env.example`). O `.npmrc` aponta para o registro
  público do npm.

## Solução de problemas

Quando o Chromium não inicia, nenhuma verificação roda. A CLI informa `Erro: o navegador não pôde ser
iniciado` e sai com código 1. O `findings.json` ainda é gravado, com todas as unidades como **não
verificadas** e o motivo em `limitations`. Esse arquivo não é uma auditoria concluída.

Os módulos `desempenho` e `diagnostico` também limitam a 60 s a inicialização do Chromium e informam a
causa provável. Nenhum deles anuncia sucesso depois dessa falha.

| Mensagem (Motivo)                                  | Causa provável                                                                                       | O que fazer                                                                                                   |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| o Chromium do Playwright não está instalado        | `playwright install` nunca foi rodado, ou o cache está em outro caminho (`PLAYWRIGHT_BROWSERS_PATH`) | Rode a instalação da seção acima.                                                                             |
| faltam bibliotecas do sistema para o Chromium      | Linux sem as bibliotecas de sistema                                                                  | Rode `playwright install --with-deps chromium` (pode pedir administrador).                                    |
| o ambiente não permite gravar arquivos temporários | Sistema de arquivos somente leitura (ex.: contêiner com `--read-only`)                               | Monte um `tmpfs` em `/tmp` e deixe o cache do Playwright acessível.                                           |
| o sistema ou o ambiente bloqueou o Chromium        | Sandbox ou política de segurança do sistema impede o navegador de iniciar                            | Use um ambiente que permita o navegador. A ferramenta não desativa proteções do Chromium para contornar isso. |
| o navegador não respondeu em N s                   | Máquina sobrecarregada, ou um bloqueio que trava o navegador sem erro                                | Tente de novo; se persistir, teste em outra máquina ou ambiente.                                              |
| a causa não foi reconhecida                        | Erro fora dos casos acima                                                                            | Leia a mensagem completa em `limitations` no `findings.json`.                                                 |

Se a auditoria terminar com código 0 e "Auditoria concluída", o navegador iniciou e as verificações
rodaram.

## Uso

```sh
pnpm auditar <url...> [--saida <pasta>] [--paginas <n>] [--prazo-minutos <n>]
# equivalente: node packages/cli/dist/index.js auditar <url...> [--saida <pasta>] [--paginas <n>] [--prazo-minutos <n>]
```

- Sem `--paginas`, audita **exatamente** as URLs informadas. Com `--paginas <n>` (1 a 8), descobre as
  páginas a partir de uma única URL.
- `--prazo-minutos <n>` (1 a 240, padrão 20) é o prazo total da auditoria. Vencido o prazo, nenhuma
  verificação nova começa e o restante consta como não verificado (resultado parcial, nunca aprovação).
  Site grande ou lento: aumente o prazo ou reduza `--paginas`. A CLI avisa antes de começar quando
  páginas × viewports deixam pouca folga por página/viewport dentro do prazo.
- Todas as URLs precisam ter a **mesma origem**. Só `http` e `https`; no máximo 10 URLs por execução.
- Cada página é aberta em celular 390×844 (toque) e em desktop 1366×768.
- A auditoria não envia formulários, não baixa arquivos e não completa ações. Detalhes em
  [docs/como-a-auditoria-funciona.md](docs/como-a-auditoria-funciona.md) e
  [docs/seguranca-e-rede.md](docs/seguranca-e-rede.md).
- `--saida` define a pasta do `findings.json`. **Reutilizar a pasta sobrescreve o arquivo existente,
  sem aviso.**

Códigos de saída: `0` concluída (mesmo com reprovações), `1` erro inesperado, `2` uso incorreto ou
URLs recusadas.

**Exemplo com o site de teste:**

```sh
pnpm fixture:servir          # sobe o site fixture em http://127.0.0.1:4173/
# em outro terminal:
pnpm auditar http://127.0.0.1:4173/ http://127.0.0.1:4173/idioma/sem-lang.html --saida auditoria-fixture
```

## Lote de sites

```sh
pnpm lote sites/exemplo.txt [--saida <pasta>] [--paralelo <n>] [--paginas <n>] [--sem-diagnostico] [--sem-pdf]
```

Lê um site por linha (linhas com `#` são ignoradas). A primeira URL de cada linha é a home. Sem
`--saida`, o resultado vai para `relatorios/AAAA-MM-DD_HHhMM/`, com uma pasta por site e um
`resumo.csv`. Passo a passo em [docs/guia-de-uso.md](docs/guia-de-uso.md).

## Relatório

Gera um relatório estático e um PDF a partir de um `findings.json`, sem acessar o site:

```sh
pnpm relatorio --findings auditoria-fixture/findings.json --saida relatorio-fixture
```

Opções principais:

- `--marca marca.json`: nome e cores `#rrggbb` (contraste mínimo de 4,5:1 com o fundo `#0b1026`);
- `--sem-pdf`: não gera o PDF executivo;
- `--pdf-tecnico`: gera também `relatorio-tecnico.pdf`, com o anexo completo por elemento;
- `--desempenho desempenho.json` e `--diagnostico diagnostico.json`: incluem as seções dos módulos
  opcionais.

**O que o relatório mostra:**

- **Primeira ação na capa** e **barreiras numeradas** por alcance, cada uma com escala, evidência e
  critérios afetados.
- **Um cartão por ocorrência**, com o elemento e o trecho de código para localizar a correção.
- **Filtros por critério e busca,** refletidos na URL, para compartilhar a visão já filtrada.
- **Preparar correção com IA:** monta um texto com os achados escolhidos para colar num agente de
  programação. O Crivo não chama IA nem acessa o código. Veja
  [docs/correcao-com-ia.md](docs/correcao-com-ia.md), inclusive o que é redigido e o que não é.
- **Integridade:** execução ou página sem verificação concluída (404, falha técnica, página que não
  ficou pronta) não é apresentada como auditada. A CLI, o relatório e o servidor usam a mesma
  classificação.
- **Evidências recolhidas:** cada ocorrência abre suas evidências sob demanda, e ao imprimir elas
  aparecem abertas.

O `index.html` é o relatório completo. O `relatorio-executivo.pdf` é o resumo para o cliente. Se os
filtros ou o botão não responderem, sirva a pasta por HTTP local. Detalhes e limitações dos PDFs em
[docs/entrega-m4.md](docs/entrega-m4.md).

### Preparar correção com IA

O botão no topo dos detalhes técnicos monta, a partir dos achados que você escolher, um texto para
colar num agente de programação (Claude Code, Cursor ou outro). Cada achado traz a página, o seletor
e o trecho HTML do problema. O Crivo não chama nenhuma IA e não acessa o código do site.

![Parte do relatório HTML do Crivo: um botão com borda roxa e o texto Preparar correção com IA, logo acima do bloco de filtros de ocorrências.](docs/assets/correcao-botao-relatorio.png)

_O botão “Preparar correção com IA” fica acima dos filtros de ocorrências. Captura do site de teste._

1. Abra o `index.html` e clique em **Preparar correção com IA**.
2. Marque os achados que quer corrigir. **Selecionar todos** e **Limpar seleção** ajudam.
3. Confira a prévia em **Instruções para o agente** e clique em **Copiar instruções**.
4. Cole o texto no agente, revise as alterações propostas e rode a auditoria de novo para conferir.

O Crivo troca automaticamente dados pessoais e segredos reconhecíveis por marcadores, mas isso
**não garante** que nenhum dado sensível sobrou. Revise o texto antes de colá-lo em qualquer serviço e
antes de compartilhar o `index.html`, que contém esses textos. Passo a passo, o que é redigido e as
limitações estão em [docs/correcao-com-ia.md](docs/correcao-com-ia.md).

## Comparação entre auditorias

Compara uma auditoria anterior com uma posterior do **mesmo site** e mostra o que continua, o que
surgiu e o que foi resolvido. Não calcula nota nem declara conformidade.

```sh
pnpm build
node packages/cli/dist/index.js comparar --base anterior/findings.json --atual atual/findings.json --saida comparacao
pnpm --filter @validador/report comparar --comparacao comparacao/comparison.json --base anterior/findings.json --atual atual/findings.json --saida relatorio-comparativo
```

Para reauditar uma página depois de corrigi-la, em um comando só:

```sh
node packages/cli/dist/index.js reauditar --base anterior/findings.json --url https://exemplo.com.br/pagina --saida reauditoria
```

Ele confere que a URL, exatamente como consta na base, está nela; audita só essa URL (celular e
desktop) e grava `reauditoria/findings.json`, `reauditoria/comparacao/comparison.json` e
`reauditoria/relatorio-comparativo/index.html`. A base não é alterada, e a reauditoria recusa uma
pasta que já tenha `comparacao/comparison.json`. Se a reauditoria não concluir todas as verificações,
o relatório sai mesmo assim e declara que a execução é parcial: o que vale como correção é só o que o
comparativo lista como resolvido. Não é conformidade com a WCAG.

- **Prova, não relato.** Um item só vira **resolvido** com uma reauditoria comparável que mostra a
  ausência da falha. Hoje isso vale para regras que comprovam ausência por documento, como a de
  idioma da página. Nas demais, a falha que continua aparece como não comparável, não como
  persistente. Prompt de correção, relato da equipe ou cartão que sumiu não bastam.
- **`comparison.json` com redação heurística, não garantida.** Nas URLs de página, o artefato retira
  query, fragmento e credenciais, e troca no caminho segmentos com forma de e-mail, CPF, telefone,
  número longo, JWT ou segredo por marcadores. O telefone é reconhecido pela quantidade de dígitos, com
  espaço, hífen, ponto ou parênteses: 10 ou 11 dígitos; 12 ou 13 começando por `55` ou `0`; com `+`,
  de 8 a 15 dígitos; com `00`, de 10 a 17. Um número
  de 10 ou 11 dígitos sozinho no segmento também sai, como falso positivo aceito. Telefone escrito de
  outra forma (por extenso, com letras, em outro formato) pode passar. **Revise o arquivo antes de
  compartilhar.** Os `findings.json` e as capturas de tela **não** são redigidos, e as capturas não têm
  dados mascarados nos pixels.
- **Páginas que diferem só pela query** (ex.: `/lista?pagina=1` e `/lista?pagina=2`) continuam
  distintas, com o identificador `/~variante-N`. Colisões que não são só de query continuam
  recusadas, com código `2` e sem gravar nada.
- **Prompt de correção:** telefone brasileiro em texto livre é omitido nos formatos cobertos: com
  `+55` ou `0055` (com ou sem separador depois), DDD entre parênteses, DDD seguido de espaço ou hífen,
  e 10 ou 11 dígitos corridos com DDD. Ficam de fora telefone sem DDD, por extenso, de outros países e
  com separadores diferentes dos listados, como ponto ou barra. Essa redação é heurística e não garante
  que nenhum telefone sobrou.
- **Leitura por leitor de tela:** o relatório comparativo segue a ordem do documento, associa cada
  tabela aos seus cabeçalhos, dá nome acessível aos links de evidência e avisa o resultado dos
  filtros só quando ele muda. Testes automatizados com axe e Chromium cobrem isso, e a
  teste com NVDA no Windows em 27/12/2026 verificou a navegação por teclado, o anúncio
  "Resumo copiado." e a lista de elementos, sem barreira identificada nos cenários
  testados. **JAWS e VoiceOver seguem pendentes.**
- **Não é piloto em site real.** O piloto registrado (M10.4) usa a fixture do repositório.
  Detalhes em [docs/piloto-comparacao-m10-4.md](docs/piloto-comparacao-m10-4.md).

Guia de uso em [docs/guia-de-uso.md](docs/guia-de-uso.md#comparar-duas-auditorias-locais) e
arquitetura em [docs/arquitetura-comparacao-auditorias.md](docs/arquitetura-comparacao-auditorias.md).

## Módulos opcionais

Cada módulo tem a própria documentação. Desempenho e diagnóstico ficam em seções separadas do
relatório. O pacote educacional adiciona regras de acessibilidade, só para sites de ensino.

| Módulo                 | Comando                                                                     | Para quê                                                                                                         | Detalhes                                                                               |
| ---------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Pacote educacional     | `auditar ... --pacote educacao [--inspecionar-pdf] [--instituicao-federal]` | Seis regras para instituições de ensino, com referências ao eMAG 3.1                                             | [docs/mapeamento-emag.md](docs/mapeamento-emag.md), [entrega-m6](docs/entrega-m6.md)   |
| Desempenho             | `pnpm desempenho <url...> [--execucoes 3] [--pagespeed]`                    | LCP, CLS, FCP, TTFB e bytes em laboratório. Core Web Vitals não são requisitos WCAG                              | [entrega-m5](docs/entrega-m5.md)                                                       |
| Diagnóstico ampliado   | `pnpm diagnostico <url...>`                                                 | Segurança, e-mail, privacidade, SEO técnico, tracking e e-commerce. Sem nota e sem horas                         | [catalogo-diagnostico](docs/catalogo-diagnostico.md), [entrega-m8](docs/entrega-m8.md) |
| Servidor de relatórios | `apps/servidor`                                                             | Landing com análise pública de uma página, formulário de contato, painel por convite, fila e relatórios privados | [operacao-m7](docs/operacao-m7.md)                                                     |

- O pacote educacional só audita páginas públicas, sem login e sem envio. `--inspecionar-pdf` autoriza
  baixar, em memória, PDFs da mesma origem; só sinais estruturais são gravados.
- `--pagespeed` envia as URLs ao PageSpeed Insights (Google) para obter dados de campo. É opcional e
  desligado por padrão.
- O servidor não é necessário para o uso local.

## Desenvolvimento

| Comando               | O que faz                                                                     |
| --------------------- | ----------------------------------------------------------------------------- |
| `pnpm build`          | Compila todos os pacotes (TypeScript estrito, project references)             |
| `pnpm test`           | Executa os testes (Vitest); os de navegador sobem o fixture em porta livre    |
| `pnpm lint`           | ESLint + Prettier + checagem de tipos incluindo testes                        |
| `pnpm format`         | Aplica o Prettier                                                             |
| `pnpm docs:gerar`     | Regenera catálogos, mapeamentos normativos e o JSON Schema a partir do código |
| `pnpm fixture:servir` | Sobe o site fixture localmente                                                |
| `pnpm lote <arquivo>` | Audita vários sites em paralelo (auditoria, diagnóstico e relatório por site) |

**Autoauditoria da interface do servidor:** depois do build, `pnpm auditar:painel` audita as respostas
do handler real do painel e usa o catálogo de produção. Grava `findings.json` em
`auditoria-painel/<data-hora>/` e retorna erro se houver reprovações ou unidades não verificadas. Não
produz nota.

## Estrutura

```text
packages/core         motor de execução, navegador, contratos (Zod) e indicadores
packages/checks       regras, uma por arquivo, por família (content/, form/, keyboard/, …)
packages/packs        módulo opcional de pacote educacional (--pacote educacao)
packages/desempenho   módulo opcional de desempenho (Core Web Vitals em laboratório)
packages/diagnostico  módulo opcional de diagnóstico ampliado (M8)
packages/cli          linha de comando, sem lógica de verificação
apps/servidor         landing, painel, fila, relatórios privados e worker (M7)
apps/report           relatório estático, PDF e botão de correção a partir do findings.json
fixtures/site         site controlado com casos bons, ruins e ambíguos + servidor estático
scripts/              utilitários (lote, autoauditoria do painel, geração de docs)
docs/                 documentação; catálogo e JSON Schema gerados pelo código
```

O core não depende da CLI nem do relatório. A CLI só lê argumentos, chama o motor com o catálogo de
produção e imprime um resumo.

## Resultado: o que ele diz e o que não diz

- **Confirmado no teste automatizado:** regra conclusiva encontrou a barreira. Ainda assim, confira no
  navegador antes de apresentar.
- **Indício de revisão humana:** algo suspeito que a ferramenta não conclui sozinha.
- **Não verificado:** a unidade não foi avaliada. **Não é aprovação.**
- **`passed`** significa que a verificação automatizada descrita no método da regra foi aprovada.
  **Não significa atendimento integral do critério WCAG citado.**
- **Cobertura automatizável conclusiva** mostra quanto das verificações automáticas chegou a uma
  conclusão. **Não é nota nem percentual de acessibilidade.**
- Itens da ABNT NBR 17225:2025 e do eMAG 3.1 relacionados às regras estão em
  [docs/mapeamento-nbr.md](docs/mapeamento-nbr.md) e [docs/mapeamento-emag.md](docs/mapeamento-emag.md).
  Isso é relação, **não conformidade**.

O contrato completo do `findings.json` (versão 0.4.0, cobertura, migração de versões antigas) está em
[docs/contrato-findings.md](docs/contrato-findings.md).

## Documentação

| Para quê                                | Documento                                                                              |
| --------------------------------------- | -------------------------------------------------------------------------------------- |
| Usar no dia a dia (Mac, lote, reunião)  | [docs/guia-de-uso.md](docs/guia-de-uso.md)                                             |
| Preparar a correção com um agente de IA | [docs/correcao-com-ia.md](docs/correcao-com-ia.md)                                     |
| Estado, pendências e aceites            | [docs/estado.md](docs/estado.md)                                                       |
| Comparação entre auditorias             | [docs/guia-de-uso.md](docs/guia-de-uso.md)                                             |
| Arquitetura da comparação               | [docs/arquitetura-comparacao-auditorias.md](docs/arquitetura-comparacao-auditorias.md) |
| Como a auditoria executa e navega       | [docs/como-a-auditoria-funciona.md](docs/como-a-auditoria-funciona.md)                 |
| Contrato do `findings.json`             | [docs/contrato-findings.md](docs/contrato-findings.md)                                 |
| Rede, segurança e o que o Crivo não faz | [docs/seguranca-e-rede.md](docs/seguranca-e-rede.md)                                   |
| Limitações e decisões de classificação  | [docs/limitacoes-e-riscos.md](docs/limitacoes-e-riscos.md)                             |
| Catálogo de regras                      | [docs/catalogo.md](docs/catalogo.md)                                                   |
| Operação do servidor                    | [docs/operacao-m7.md](docs/operacao-m7.md)                                             |
| Índice completo da pasta `docs/`        | [docs/README.md](docs/README.md)                                                       |

## Licença

Código sob [MIT](LICENSE). Dependências e licenças conferidas com `pnpm licenses list` estão em
[docs/licencas.md](docs/licencas.md). O axe-core e o `@axe-core/playwright` são **MPL-2.0**.
