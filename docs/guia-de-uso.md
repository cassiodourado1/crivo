# Guia de uso

Passo a passo para rodar o validador no Mac, gerar a apresentação para o cliente e preparar a
conversa. Os comandos foram conferidos em 18/11/2026 em sites reais (gov.br, handtalk.me,
tramontina.com.br).

**Resumo para o dia a dia** (depois da preparação da seção 2):

```sh
cd ~/projects/crivo
echo "https://www.exemplo.com.br/" > sites/exemplo.txt
pnpm lote sites/exemplo.txt --paginas 3
open relatorios/
```

> **O validador faz uma auditoria automatizada parcial.** Ele não dá nota, não declara
> conformidade com a WCAG, o eMAG, a NBR 17225 ou a LBI, e não calcula horas nem custo. As
> estimativas são suas, depois da análise técnica (seção 9).

## 1. Abrir o projeto e conferir o Node

Abra o Terminal e entre na pasta do projeto:

```sh
cd ~/projects/crivo
nvm use
node -v
```

O `node -v` precisa mostrar `v22.` alguma coisa. O `nvm use` lê o arquivo `.nvmrc`, que pede o
Node 22. Se aparecer outra versão, rode `nvm install 22` e depois `nvm use` de novo.

## 2. Preparar (primeira vez e depois de atualizar o código)

Primeiro, confira em que branch você está e se há alterações suas:

```sh
git branch --show-current
git status --short
```

Só atualize se a primeira linha mostrar `main` e a segunda não mostrar nada (exceto o arquivo
`docs/gate-m1-catalogo.md`, que fica fora do Git de propósito):

```sh
git pull --ff-only origin main
```

O `git pull` não troca de branch. Se você estiver em outro branch ou tiver alterações, não
atualize: anote a situação e resolva antes.

Depois, prepare:

```sh
corepack enable
pnpm install
pnpm --filter @validador/core exec playwright install chromium   # Linux: use --with-deps (ver seção 8)
pnpm build
pnpm smoke:chromium  # opcional: valida o Chromium usando uma fixture local
```

- **`git pull --ff-only origin main`:** traz a versão mais nova do `main` sem criar merge. Se não
  der para avançar direto, ele para e não mexe em nada.
- **`corepack enable`:** deixa o comando `pnpm` disponível. Basta uma vez.
- **`pnpm --filter @validador/core exec playwright install chromium`:** baixa o navegador que o
  validador usa.
- **`pnpm build`:** compila. Repita sempre que atualizar o código.
- **`pnpm smoke:chromium`:** inicia a fixture e confirma que o Chromium consegue executar
  verificações sem depender de um site externo.

## 3. Rodar (jeito recomendado: um comando faz tudo)

O `pnpm lote` faz auditoria de acessibilidade, diagnóstico ampliado e relatório (com a
apresentação para o cliente) de um ou de vários sites. Crie, na pasta `sites/` do projeto (fora
do Git), um arquivo de texto com um site por linha, por exemplo `sites/clientes-novembro.txt`:

```text
https://www.exemplo.com.br/
https://www.loja.com.br/ https://www.loja.com.br/produto/panela-123.html
```

- **Primeira URL da linha:** a home. A auditoria parte dela e escolhe as outras páginas.
- **Demais URLs da linha (opcional):** entram só no diagnóstico. Numa loja, coloque uma página de
  produto para avaliar preço, frete, parcelamento e Pix.

```sh
pnpm lote sites/exemplo.txt --paginas 3
```

- **`--paginas 3`:** páginas por site (1 a 8; padrão 3).
- **`--paralelo 2`:** quantos sites ao mesmo tempo. O padrão depende da máquina (cerca de 3 GB de memória por site; 2 num Mac de 8 GB). Mais que isso faz os sites pesados estourarem o tempo.
- **`--saida pasta`:** onde gravar. Padrão: `relatorios/AAAA-MM-DD_HHhMM/`, uma pasta por rodada, com uma subpasta por site.
- **`--sem-diagnostico`** e **`--sem-pdf`:** pulam o diagnóstico ou os PDFs.
- **Tempo:** de 2 a 15 minutos por site, conforme o peso do site. O Terminal mostra cada etapa.
- **Resultado:** uma pasta por site (veja a seção 6) e um `resumo.csv` com todos.
- **Site que bloqueia robôs** (HTTP 403 no firewall) aparece como "sem acesso" e não gera
  relatório. Peça ao cliente para liberar a ferramenta; ela não se disfarça de navegador comum.

## 3.1 Rodar cada etapa separada (opcional)

Use quando quiser controlar cada passo. Uma pasta nova para cada execução, com o nome do site e
a data, por exemplo:

```sh
pnpm auditar https://www.exemplo.com.br/ --paginas 3 --saida auditoria-exemplo-2026-11-20
```

- **`--paginas 3`:** a partir da home, escolhe até 3 páginas de modelos diferentes, pelo menu e
  pelo sitemap. Vai de 1 a 8. Sem essa opção, audita exatamente as URLs informadas (até 10, todas
  do mesmo site).
- **`--saida`:** pasta do resultado. **Usar uma pasta que já existe sobrescreve o `findings.json`
  dela, sem aviso.** Sem `--saida`, o validador cria `auditoria-<data-hora>` e nunca sobrescreve.
- **Tempo:** um site rápido leva poucos minutos. Um site lento pode chegar ao limite interno de
  20 min, e o que não couber fica como "não verificado", com o motivo.
- **Ao terminar:** o Terminal mostra um resumo (páginas, unidades, cobertura conclusiva). O código
  de saída é `0` mesmo quando há reprovações; `2` indica uso incorreto ou URL recusada.

### Opcional: pacote educacional e PDFs

Para sites de instituições de ensino:

```sh
pnpm auditar https://www.exemplo.edu.br/ --paginas 3 --pacote educacao --inspecionar-pdf --saida auditoria-exemplo-edu-2026-11-20
```

Use essa variante **no lugar** da básica, ou numa pasta diferente, como no exemplo. A mesma
pasta sobrescreveria o `findings.json` da outra execução.

- **`--pacote educacao`:** acrescenta seis verificações (PDFs, inscrição, vídeos, informação de
  acessibilidade e tabelas), com referência ao eMAG 3.1.
- **`--inspecionar-pdf`:** autoriza baixar em memória até 10 PDFs do próprio site, de até 10 MB
  cada. Só a estrutura do arquivo é registrada, nunca o texto. Use em projeto próprio ou com
  autorização do responsável pelo site.
- **`--instituicao-federal`:** use só se a instituição for pública federal. Inclui os sinais do
  padrão federal do eMAG.

### Opcional: desempenho

O desempenho é medido à parte e não muda a avaliação de acessibilidade. Use as URLs que
aparecem no resumo da auditoria (linhas `p1`, `p2`, `p3`):

```sh
pnpm desempenho https://www.exemplo.com.br/ https://www.exemplo.com.br/contato/ --saida auditoria-exemplo-2026-11-20/desempenho --findings auditoria-exemplo-2026-11-20/findings.json
```

- **Medições:** 3 por perfil (celular e desktop), com mediana. `--execucoes 1` é mais rápido e
  menos estável.
- **`--pagespeed`:** **não use sem combinar com o cliente.** A opção envia as URLs ao Google.

### Opcional: diagnóstico ampliado (segurança, e-mail, privacidade, SEO, tracking, e-commerce)

Informe a home e, se for loja, uma página de produto (até 5 URLs do mesmo site):

```sh
pnpm diagnostico https://www.exemplo.com.br/ https://www.exemplo.com.br/produto/sofa --saida auditoria-exemplo-2026-11-20/diagnostico
```

- **O que verifica:** cabeçalhos de segurança, https e certificado; SPF, DMARC e MTA-STS do
  e-mail; cookies e rastreadores antes do consentimento; título, canonical, sitemap e dados
  estruturados; ferramentas de medição (GTM, com leitura do contêiner publicado, GA4 e pixels) e duplicidades; preço, botão de
  comprar, frete, parcelamento e Pix.
- **Critérios brasileiros** (CEP, Pix, parcelamento, CNPJ, LGPD) só são cobrados de sites
  brasileiros. O resumo do Terminal mostra como o site foi classificado.
- **Sem nota e sem horas.** Itens de LGPD e do Decreto 7.962/2013 são indícios para conferir com
  o jurídico.
- **"Revisar (provável: conferir)"** quer dizer que a ferramenta viu um indício, mas você precisa
  confirmar (por exemplo, no Tag Assistant ou no próprio site).
- Lista completa das verificações: [catalogo-diagnostico.md](catalogo-diagnostico.md).

## 4. Gerar o relatório (só nas etapas separadas; o lote já faz)

```sh
pnpm relatorio --findings auditoria-exemplo-2026-11-20/findings.json --saida auditoria-exemplo-2026-11-20/relatorio
```

O gerador não acessa o site; ele só lê o `findings.json`. Acrescente opções conforme o caso:

- `--desempenho auditoria-exemplo-2026-11-20/desempenho/desempenho.json` inclui a seção
  "Desempenho (módulo separado)".
- `--diagnostico auditoria-exemplo-2026-11-20/diagnostico/diagnostico.json` inclui a seção
  "Diagnóstico ampliado (módulos separados)".
- `--pdf-tecnico` gera também o anexo completo por elemento (`relatorio-tecnico.pdf`).
- `--sem-pdf` gera só o HTML.
- `--marca marca.json` aplica nome e cores do cliente. Veja o README.

Se você rodar de novo com a mesma pasta de saída, o relatório anterior é substituído. Para
manter os dois, troque a pasta.

**O que mandar para o cliente:** `apresentacao.pdf` (slides 16:9). A apresentação é contada
pelas pessoas: quem encontra barreiras hoje, uma barreira por slide (tarefa afetada, quem é
afetado, o que muda ao corrigir, como resolver e evidência), o que um especialista precisa
conferir, o que já funciona, um slide de outros riscos (segurança, e-mail, SEO etc.), contexto
legal no Brasil, plano, método e próximos passos. Sem nota, sem horas e sem painel por categoria.
O `index.html` e os PDFs de relatório são o anexo técnico.

## 5. Abrir

```sh
open relatorios/2026-11-20_14h30/exemplo.com.br/relatorio/apresentacao.pdf
open relatorios/2026-11-20_14h30/exemplo.com.br/relatorio/index.html
```

(Com as etapas separadas, troque `relatorios/2026-11-20_14h30/exemplo.com.br` pela pasta que você usou.)

- **`apresentacao.pdf`:** é o que vai para o cliente.
- **PDF executivo** (`relatorio-executivo.pdf`): resumo em formato de relatório.
- **`index.html`:** é o relatório completo. Aberto direto do disco, o conteúdo aparece inteiro,
  mas os filtros podem não funcionar.
- **Para usar os filtros:** sirva a pasta só para o seu computador e acesse
  `http://127.0.0.1:8080/` (pare com Ctrl+C). O `--bind 127.0.0.1` impede que outros aparelhos
  da rede vejam o relatório.

  ```sh
  python3 -m http.server 8080 --bind 127.0.0.1 --directory auditoria-exemplo-2026-11-20/relatorio
  ```

- **Preparar correção com IA:** o botão do `index.html` monta, a partir dos achados que você
  escolher, um texto para colar num agente de programação. O texto fica embutido no próprio
  `index.html` e passa pelas redações automáticas, que não garantem a ausência de dados pessoais.
  Revise antes de compartilhar o arquivo. Passo a passo e limitações em
  [correcao-com-ia.md](correcao-com-ia.md).

## 6. O que fica em cada pasta

```text
relatorios/2026-11-20_14h30/      uma pasta por rodada (data e hora)
  resumo.csv                   uma linha por site (tempo, falhas, revisão, bloqueio, caminho)
  exemplo.com.br/
    execucao.log               tudo o que o Terminal mostrou para este site
    findings.json              dados completos da auditoria (fonte de tudo)
    capturas/                  imagens das evidências
    diagnostico/diagnostico.json   diagnóstico ampliado
    desempenho/desempenho.json     (opcional, etapa separada) medições de desempenho
    relatorio/
      apresentacao.pdf         slides para o cliente
      index.html               relatório completo
      relatorio-executivo.pdf
      relatorio-tecnico.pdf    (com --pdf-tecnico)
      capturas/, *.css, filtros.js
```

A pasta `relatorios/` e as pastas `lote-*`, `auditoria-*` e `relatorio-*` ficam fora do Git. Guarde-as onde o cliente autorizar e
não circule evidências que mostrem dado pessoal.

## 7. Como ler o resultado

- **"Confirmado no teste automatizado":** uma regra conclusiva encontrou a barreira. Mesmo
  assim, confira no navegador antes de apresentar.
- **"Indício: precisa de revisão humana":** a ferramenta mediu algo suspeito, mas não conclui. Só
  vira problema depois que alguém conferir.
- **Não verificado:** a unidade não pôde ser avaliada (tempo, página que não carregou, estado não
  alcançado). Não é aprovação. O motivo aparece nos detalhes técnicos.
- **Não aplicável:** não havia o que verificar, por exemplo uma página sem formulário.
- **Cobertura automatizável conclusiva:** mostra quanto das verificações automáticas chegou a uma
  conclusão. **Não é nota nem percentual de acessibilidade.**
- **Prioridade (alta, média ou baixa):** heurística para ordenar o trabalho. Não é gravidade
  jurídica.
- **eMAG e NBR 17225:** o relatório cita os itens relacionados às regras. Relação não é
  conformidade. Veja [mapeamento-emag.md](mapeamento-emag.md) e
  [mapeamento-nbr.md](mapeamento-nbr.md).
- **Desempenho:** seção separada. Core Web Vitals não são requisito da WCAG.

## 8. Problemas comuns

| Sintoma                                                       | O que fazer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `command not found: pnpm`                                     | `corepack enable`, depois feche e reabra o Terminal.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Erro de versão do Node                                        | `nvm use`. Se faltar, `nvm install 22`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| "O navegador não pôde ser iniciado" (erro, código 1)          | A mensagem traz **Motivo** e **Como resolver**. Chromium ausente: `pnpm --filter @validador/core exec playwright install chromium`. Em Linux, faltando bibliotecas: `pnpm --filter @validador/core exec playwright install --with-deps chromium`. Sistema de arquivos somente leitura: monte `tmpfs` em `/tmp`. Em `auditar`, o `findings.json` parcial é gravado como não verificado; em `desempenho` e `diagnostico`, nenhum arquivo de resultado é publicado. Detalhes no README, seção Solução de problemas. |
| "URLs inválidas para auditoria"                               | Todas as URLs precisam ser do mesmo site (mesmo `https`, domínio e porta), no máximo 10. Com `--paginas`, informe uma URL só.                                                                                                                                                                                                                                                                                                                                                                                    |
| Muitas unidades "não verificadas" por tempo de navegação      | A página levou mais de 30 s para carregar. Tente uma vez fora do horário de pico ou com menos páginas. Se persistir, registre a causa observada (site lento, rede, computador carregado, limite do método) ou "causa indeterminada". Não conclua que a culpa é do site sem evidência, e não insista em repetir.                                                                                                                                                                                                  |
| Página registrada como "não pronta" (site em JavaScript, SPA) | A página não mostrou conteúdo estável a tempo; as unidades dela ficam "não verificadas", com uma captura `prontidao-…-nao-pronta.png` em `capturas/`. Abra a captura: se mostra tela de carregamento, o resultado está certo.                                                                                                                                                                                                                                                                                    |
| Orçamento de 20 min esgotado                                  | As unidades restantes ficam "não verificadas". Reduza para `--paginas 2` ou audite URLs específicas.                                                                                                                                                                                                                                                                                                                                                                                                             |
| Aviso "desempenho.json de outra origem"                       | O desempenho foi medido em outro site. A seção é omitida; meça as URLs do mesmo site.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Site "sem acesso (HTTP 403)" no lote ou tudo "não verificado" | O firewall do site bloqueou a ferramenta (ela se identifica como robô). Peça ao cliente para liberar o User-Agent da ferramenta ou o IP da máquina. Não tente contornar.                                                                                                                                                                                                                                                                                                                                         |
| `findings.json` antigo não abre no relatório                  | `pnpm migrar caminho/findings.json` converte para o contrato atual sem alterar o original.                                                                                                                                                                                                                                                                                                                                                                                                                       |

## 9. Do relatório à proposta de melhorias

O relatório serve de base para vender melhorias, desde que cada item siga esta cadeia:

1. **Barreira:** o que foi encontrado, confirmado no teste ou conferido por você.
2. **Tarefa prejudicada:** o que uma pessoa deixa de conseguir fazer. Exemplo: "quem usa leitor de
   tela não sabe o que marcar no campo 'Você concluiu o ensino médio?'".
3. **Evidência:** página, elemento, captura ou medida, como estão no relatório.
4. **Correção proposta:** o que mudar. O relatório traz uma sugestão quando cabe; ajuste ao site.
5. **Estimativa humana:** horas e custo definidos **por você**, depois de olhar o código ou o
   painel do site.

O relatório **não calcula** horas nem custo. Não deduza horas automaticamente da quantidade de
achados ou da prioridade.

## 10. Checklist para a reunião com o cliente

- [ ] Conferi no navegador as barreiras "Confirmado" que vou mostrar.
- [ ] Separei o que é confirmado do que é indício para revisão.
- [ ] Vou dizer que a análise é **automatizada e parcial**, com as páginas da amostra listadas no
      relatório.
- [ ] **Não** vou apresentar nota, percentual de conformidade nem selo.
- [ ] **Não** vou dizer que o site "atende" ou "não atende" a WCAG, o eMAG, a NBR ou a LBI. A
      ferramenta não permite essa conclusão.
- [ ] Se eu apresentar horas ou valores, são **minha estimativa** após a análise técnica, não um
      número tirado do relatório.
- [ ] Cada melhoria proposta segue a cadeia barreira → tarefa prejudicada → evidência →
      correção → estimativa humana.
- [ ] Vou explicar que os itens "não verificados" não foram avaliados e não estão aprovados.
- [ ] Se mostrar desempenho, vou deixar claro que é assunto separado da acessibilidade.
- [ ] Vou propor revisão humana e, se possível, teste com pessoas com deficiência como próximo
      passo.

## 11. Servidor local (opcional, normalmente desnecessário)

O projeto tem um servidor com login, fila e links de compartilhamento (`apps/servidor`). Ele
**não** é necessário para o uso local descrito acima. A preparação do lançamento público foi
solicitada em 30/11/2026, mas o serviço ainda não foi publicado e depende das verificações
operacionais listadas em [estado.md](estado.md). Para execução local do servidor, consulte
[operacao-m7.md](operacao-m7.md).

## 12. Para ir além

- **Pilotos com sites reais:** [protocolo-pilotos.md](protocolo-pilotos.md).
- **Estado do projeto e pendências:** [estado.md](estado.md).
- **Catálogo de regras:** [catalogo.md](catalogo.md).

## Comparar duas auditorias locais

Use o comando `comparar` depois de compilar o projeto. Informe a auditoria anterior como base
e a posterior como atual. Os dois arquivos devem ser da mesma origem auditada.

```sh
node packages/cli/dist/index.js comparar --base anterior/findings.json --atual atual/findings.json --saida comparacao
```

A CLI grava `comparacao/comparison.json` e imprime as contagens e lacunas. Escolha uma pasta
sem esse arquivo. Uma comparação inteiramente inconclusiva também produz o artefato e retorna
`0`. O código `1` indica erro operacional e `2` indica erro de uso ou entrada.

O `comparison.json` já sai redigido: as URLs de página não têm query, fragmento nem credenciais.
Páginas que só diferem pela query (por exemplo, `/lista?pagina=1` e `/lista?pagina=2`) continuam
distintas: recebem um identificador público de variante, o caminho redigido com o sufixo
`/~variante-N` (por exemplo, `/lista/~variante-1` e `/lista/~variante-2`). A numeração segue a ordem
das execuções (a anterior primeiro, depois as páginas exclusivas da posterior) e vale só para o par
comparado. No relatório, esse identificador aparece como texto e com o rótulo "variante N"; não é um
link. Na tela, o identificador de cada página é o mesmo do `comparison.json`: a tabela, o filtro, a
URL solicitada da evidência e os blocos de correção usam esse valor, sem nova redação. Por isso
`/catalogo-premium-2026` e `/catalogo-premium-2027` continuam distintos na tela, mesmo que um
sanitizador de texto trocasse esses segmentos por `redigido-segredo`. Nesta versão não há sufixo
`/~apresentacao-N`: como os identificadores já são distintos entre si, ele não é gerado. Colisões que
não são só de query (fragmento diferente, caminho com dado sensível redigido ou mistas) continuam
recusadas com código `2`, sem gravar nada.
Consulte o [contrato, os tetos e a política de prova](arquitetura-comparacao-auditorias.md#comparação-local-pela-cli-m102).

## Relatório comparativo (M10.3)

Depois de gerar o `comparison.json`, o relatório estático mostra as visões executiva e técnica
das duas execuções. Ele recalcula a comparação pelo mesmo núcleo, a partir dos dois
`findings.json` recebidos, e recusa a entrada se o `comparison.json` não for exatamente esse
resultado (itens, status, resumo, escopo, lacunas, ambiente e versões). Assim, uma conclusão só
aparece se os resultados dos dois arquivos a sustentam. Essa conferência não prova que os
`findings.json` vieram do site certo nem que a auditoria foi bem feita: prova que o relatório
não mostra conclusões diferentes das que os insumos fornecidos produzem.

```sh
pnpm build
pnpm --filter @validador/report comparar --comparacao comparacao/comparison.json --base anterior/findings.json --atual atual/findings.json --saida relatorio-comparativo
```

- A pasta de saída tem `index.html`, `comparacao.css`, `comparacao.js`, a cópia do
  `comparison.json` e `evidencias/<anterior|atual>/capturas/` com as capturas referenciadas e
  existentes. Caminhos de captura fora de `capturas/` não são copiados.
- **Dados sensíveis.** O `index.html` aplica as mesmas redações da correção com IA (e-mail, CPF,
  telefone, números longos, segredos, query e fragmento de URL, valores de campos e atributos
  `value`, `on*`, `data-*`) em todo texto exibido, inclusive na seção técnica (seletores, trechos
  HTML, mensagens, medidas e instruções de reprodução). Isso reduz a exposição; não garante a
  ausência de dados pessoais ou credenciais.
  - **O `comparison.json` é redigido.** O copiado é o mesmo que a CLI grava (política 1.5.0): sem
    query, fragmento nem credenciais nas URLs de página, e com dados sensíveis do caminho trocados
    por marcador (`redigido-email`, `redigido-cpf`, `redigido-segredo` etc.). Segredo com hífen
    (`secret-1234567890-abcd`) vira `redigido-segredo`; telefone com hífen e prefixo
    (`telefone-1191234-5678`) vira `telefone-redigido-telefone`; o mesmo vale com hífen codificado
    (`telefone%2D1191234%2D5678` vira `telefone%2Dredigido-telefone`). CPF formatado dentro de um trecho
    com extensão sai como `redigido-cpf`: `catalogo-2026-123.456.789-00.foo` vira
    `catalogo-2026-redigido-cpf.foo`, e as formas percent-encoded (`123%2E456%2E789%2D00`, e com dígitos
    codificados, totais ou parciais, como `%31%32%33.456.789-00`, e em qualquer mistura de até três níveis
    de codificação, como `%25%33%31%32%33.456.789-00`) também; acima de três níveis o CPF não é reconhecido. Um caractere UTF-8
    colado ao CPF (`%C3%A9`, emoji, e U+FEFF codificado como `%EF%BB%BF`) não conta como dígito: `%C3%A9123.456.789-00.foo`
    vira `%C3%A9redigido-cpf.foo`, e um dígito realmente adjacente (cru ou codificado) impede a troca, porque não é CPF. A
    política 1.4.0 publicava esse CPF no `comparison.json`; por isso artefatos 1.4.0 são recusados. No
    ambiente, aparecem só os campos
    divergentes; o valor sai apenas quando tem formato estrito (versões, hashes), e valores livres,
    como o userAgent, saem como `[omitido]`. Status, motivos, referências e resumo não mudam. Um
    `comparison.json` de política anterior (1.0.0 a 1.4.0) é recusado pelo relatório, com a mensagem
    para gerar de novo pela CLI.
  - **Tela e `comparison.json` mostram a mesma página.** Os identificadores de página (tabela, filtro,
    `data-pagina`, URL solicitada da evidência e blocos de correção) são os do núcleo (política 1.5.0),
    os mesmos do `comparison.json`. Origem, URL final e texto livre continuam passando pelo sanitizador
    de URL como rede de segurança. Limite conhecido: um segmento com hífen de mais de 20 caracteres, com
    bloco de 8 ou mais dígitos e letras, sai como `redigido-segredo` mesmo quando é slug legível com
    código longo (ex.: `produto-codigo-12345678-azul`). Se duas páginas distintas ficarem com a mesma
    forma redigida e a colisão não puder receber alias (fragmento diferente, caminho com dado sensível
    redigido ou mistura dessas causas), a CLI recusa a comparação com código `2`, sem gravar nada.
    Páginas que só diferem pela query não são recusadas: recebem alias `/~variante-N`.
  - **A redação do `comparison.json` é heurística.** Ela cobre formas reconhecíveis (e-mail, CPF,
    telefone nacional ou internacional, corrido, com separadores ou percent-encoded, número longo e
    segredo). Não garante a ausência de dado pessoal. Um número de 10 ou 11 dígitos sozinho no
    caminho também pode sair como telefone ou CPF, mesmo sendo um código de pedido. Revise o
    `comparison.json` antes de compartilhá-lo, como revisa o `index.html`.
  - **Os `findings.json` e as capturas não são redigidos.** Os `findings.json` guardam as URLs
    completas, o HTML capturado e valores digitados. As capturas em `evidencias/` são cópias das
    imagens da execução e podem mostrar dados pessoais que aparecem na tela do site. Não envie esses
    arquivos com o relatório sem revisar.
  - Antes de compartilhar a pasta, revise as capturas. Se o público só precisa da leitura, envie o
    `index.html` junto com `evidencias/` (sem o `comparison.json`), sabendo que as capturas continuam
    visíveis.
- Os filtros (status, página, regra, gravidade e presença de ocorrência) funcionam com
  JavaScript. Sem ele, todos os itens aparecem. O filtro por período **não está disponível**: o
  comparativo tem um instante por execução e o intervalo depende de série longitudinal, ainda
  não implementada (adiamento registrado na arquitetura, item 3 do M10).
- "Escopo e cobertura por execução" mostra, para cada execução, o total do catálogo, a cobertura
  automatizável conclusiva com o próprio denominador e as unidades não verificadas com o motivo.
  Esses números não são somados entre execuções.
- "Pendências de revisão humana" é um painel separado, com as regras que exigem julgamento
  humano. Indício não é aprovação nem violação; ele fica fora da cobertura e das transições.
- Cada item tem links para a evidência da execução anterior e da posterior.
- "Preparar correção com IA" só monta as instruções depois de escolher a execução de referência
  (anterior) e a corrigida (posterior). Nada é pré-selecionado. Só entram itens novos ou
  persistentes com ocorrência na execução posterior.
- Código `2`: entrada incoerente ou inválida (execuções trocadas, `comparison.json` adulterado,
  `findings.json` inválido). Código `1`: erro operacional.

Limites: o comparativo não declara conformidade WCAG nem gera nota. A acessibilidade do próprio
relatório tem teste automatizado com axe-core (sem violações nas tags WCAG 2.0 a 2.2 A e AA e em
boas práticas), além de estrutura e teclado no Chromium. Não houve teste com leitor de tela real.
O piloto sobre a fixture própria está em [piloto-comparacao-m10-4.md](piloto-comparacao-m10-4.md),
com as limitações conhecidas, inclusive falhas persistentes que aparecem como não comparáveis.
