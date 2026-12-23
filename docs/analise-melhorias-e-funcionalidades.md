# Crivo: reanálise, melhorias e novas funcionalidades

Data: 23/12/2026
Status: análise para discussão. Não autoriza implementação.

## Contexto

O Crivo foi lançado publicamente em 10/12/2026 como ferramenta open source de
auditoria automatizada de sites, com foco em acessibilidade (WCAG 2.2, eMAG e
ABNT NBR 17225), SEO técnico, segurança, performance e diagnóstico de
e-commerce. Em 16/12/2026 entrou a funcionalidade "Preparar correção com IA"
(Etapas 1 e 2, PRs #52 e #53): no relatório HTML, a pessoa seleciona achados
confirmados, o Crivo monta um prompt contextualizado e ela copia para o agente
de código que já usa. O Crivo não chama IA diretamente, não edita código e não
promete conformidade. Quem corrige é o agente do usuário, com acesso ao
repositório dele; quem confirma a correção é uma nova auditoria.

Esta reanálise olha o estado atual do projeto e organiza melhorias e novas
funcionalidades candidatas, com priorização pensada para o momento do autor:
busca de vaga de desenvolvedor front-end/full stack em andamento, tempo
limitado, e o Crivo servindo como portfólio, produto open source e possível
base de consultoria.

## Estado verificado em 23/12/2026

- Repositório público desde 10/12/2026: 1 star, 0 forks, 0 issues abertas.
- Último push em 17/12/2026 (PR #54, documentação do botão no README).
- Catálogo de produção: 42 regras próprias, com o axe expandindo 2 agregadores
  em 91 verificações, total aproximado de 131 verificações.
- Relatório HTML e PDF, com barreiras ordenadas por alcance, primeira ação,
  cartões por ocorrência com evidência e código, e separação clara entre
  achado confirmado e ponto de revisão humana.
- "Preparar correção com IA" completo até a Etapa 2: seleção de achados
  confirmados e boas práticas, prévia do prompt, cópia explícita, diálogo
  acessível por teclado e leitor de tela, higienização de valores vindos do
  site antes de montar o texto. Etapa 3 (revisão do resultado) não começou.
- Lançamento no LinkedIn rendeu comentários qualificados, incluindo validação
  do ângulo de consultoria por profissional CPACC ("um relatório é só o
  começo"). O post da Etapa 2 ficou pronto em 16/12, com publicação a
  confirmar. Houve convite de comunidade de IA (AI Lounge) em 22/12, canal de
  distribuição ainda sem desfecho registrado.
- Pendências de casa: decisão sobre a sombra da barra fixa do relatório,
  atualização do `docs/estado.md`, limpeza dos assets de vídeo em
  `docs/assets/` aguardando confirmação, homepage do repositório vazia (sem
  domínio no ar) e Crivo ainda não pinado no perfil do GitHub.

## Diagnóstico

O gargalo atual não é funcionalidade, é uso e prova. Tecnicamente o Crivo
está acima do padrão comum de projeto open source brasileiro: suíte de testes
ampla, CI, honestidade entre confirmado e revisão humana, e agora o prompt de
correção contextualizado. O que falta é gente rodando a ferramenta, feedback
real de uso e uma história de resultado completa: alguém corrigiu um problema
com ajuda do Crivo e a reauditoria confirmou.

Sem essa prova, cada funcionalidade nova aumenta o tamanho do produto sem
aumentar o valor percebido. Com tempo limitado, a funcionalidade certa é a
que serve a uma de três frentes:

1. Portfólio e emprego: impressionar recrutador e líder técnico que abre o
   repositório.
2. Adoção open source: usuários reais, issues, stars e contribuições.
3. Receita: consultoria de acessibilidade apoiada na ferramenta, diagnóstico
   pago e acompanhamento de correção.

## Melhorias de qualidade

Itens baratos, necessários e que protegem a reputação do produto:

1. **Execução sem nenhuma verificação não pode parecer sucesso.** Se o
   ambiente falha e 0 verificações rodam, a mensagem final precisa dizer isso
   com clareza, em vez de "Auditoria concluída". Ponto levantado na análise
   externa de 12/12 e ainda aberto. Num produto de acessibilidade, honestidade
   de resultado é o próprio produto.
2. **Teste comparativo do prompt de correção.** Pegar 3 a 5 achados reais de
   um projeto próprio, rodar o agente com o prompt do Crivo e com o achado
   cru, e comparar resultado, tempo e qualidade da correção. É a prova de que
   a funcionalidade funciona e rende conteúdo de divulgação.
3. **Fechar as pendências de casa**: sombra da barra fixa, `docs/estado.md`
   atualizado, limpeza de assets, Crivo pinado no perfil do GitHub. Repositório
   arrumado conta para quem avalia o autor por ele.
4. **Cópia do prompt validada em navegador real**, além do Chromium de teste,
   e referência do achado com mais de um exemplo quando isso ajudar a
   identificar a origem comum.

## Novas funcionalidades candidatas

### Fechar o ciclo de correção

É o diferencial do Crivo e onde a história fica completa.

- **Etapa 3: comparação entre auditorias.** Rodar de novo após a correção e
  mostrar o que sumiu, o que continua e o que apareceu de novo. Transforma
  "preparei a correção" em "corrigi e provei". Candidata a funcionalidade
  mais valiosa da lista.
- **Comando exato de reauditoria dentro do prompt**, somente se os dados da
  execução permitirem montar o comando sem inventar opções.
- **Exportar o prompt pela CLI**, para quem não abre o relatório HTML.
- **Achados de revisão humana como investigação guiada**: o prompt pede
  análise e explicação, sem tratar indício como defeito confirmado.

### Distribuição e adoção

- **Versão hospedada (v2 já decidida)**: colar a URL e ver o relatório, sem
  instalar nada. Separa ferramenta de desenvolvedor de produto que cliente e
  recrutador testam em 30 segundos. Custo maior: domínio, hospedagem, limites
  de abuso e privacidade dos sites auditados.
- **GitHub Action**: rodar o Crivo no CI de outros projetos, com resumo dos
  achados no pull request. Desenvolvedor adota o que entra no fluxo dele.
- **Servidor MCP próprio**: o agente de código chama o Crivo diretamente. O
  concorrente direto (Deque, com o Remediate no Axe MCP Server) cobra créditos
  de IA por uso. O ângulo do Crivo seria contexto portátil, referências
  eMAG/NBR e nenhum custo por chamada. Ângulo ainda não provado com usuários.
- **Pacote npm e comando único de instalação**, reduzindo o atrito de quem
  quer testar localmente.

### Profundidade de auditoria

- **Auditoria de várias páginas** do mesmo site, com visão consolidada por
  barreira, em vez de só a página inicial.
- **Viewport mobile** e **navegação real por teclado**: ordem de tabulação,
  foco visível e armadilhas de foco. É acessibilidade além do que o axe
  enxerga parado.
- **Estados interativos**: contraste e nome acessível em hover, foco e
  elementos que só aparecem após interação.
- **Histórico e recorrência** de auditorias, que só faz sentido com a versão
  hospedada e mira a frente de receita.

### Receita e consultoria

- **Relatório executivo para cliente**, curto, com impacto e plano de
  correção priorizado, separado do relatório técnico.
- **Diagnóstico pago com revisão humana**, usando o Crivo como base e a
  experiência do autor como camada de julgamento. A análise externa de 12/12
  recomendou monetizar o serviço antes da assinatura de software.
- **Acompanhamento de correção**: reauditoria programada e comparação de
  evolução para o cliente.

## Priorização sugerida

Curto prazo, custo baixo e retorno rápido, sem tirar tempo da busca de vaga:

1. Publicar o post da Etapa 2, se ainda não saiu, e responder ao convite do
   AI Lounge.
2. Pinar o Crivo no perfil do GitHub e fechar as pendências de casa.
3. Corrigir a mensagem de execução com 0 verificações.
4. Fazer o teste comparativo do prompt e divulgar o resultado.

Médio prazo:

5. Etapa 3, comparação entre auditorias, fechando o ciclo de correção.
6. Exportação do prompt pela CLI.

Depois, com emprego ou cliente na mão:

7. Versão hospedada com domínio próprio.
8. GitHub Action e servidor MCP.
9. Auditoria multipágina e navegação por teclado.

## Decisões pendentes

- O post da Etapa 2 foi publicado? Como foi o engajamento?
- O convite do AI Lounge foi respondido?
- Qual frente o Crivo serve primeiro agora: portfólio e emprego, adoção open
  source ou receita e consultoria? A resposta muda a ordem da lista acima.
- Preço e formato de um piloto de diagnóstico pago, se a frente de receita for
  a escolhida.

## Limites que continuam valendo

- O Crivo não promete conformidade, não emite selo nem laudo formal.
- Passar numa verificação automatizada não é atender ao critério inteiro.
- Achado de revisão humana não vira defeito confirmado por decisão de IA.
- Só uma nova auditoria atualiza o estado observado de um achado.
- Nenhum dado do site auditado é enviado a serviço de IA pelo Crivo; quem
  decide o que copiar e para onde é a pessoa.
