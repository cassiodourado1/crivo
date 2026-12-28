# Estado do projeto

Documento único de estado, atualizado em 10/12/2026 e com a seção de M9 a M11 em 24/12/2026. Os detalhes de
cada marco ficam nos documentos de entrega, e aqui ficam só o resumo e os links. Legenda:

- **Implementado:** o código existe.
- **Testado:** há teste automatizado ou validação reproduzível.
- **Pendente:** depende de aceite, de validação externa ou de trabalho futuro.

Nenhum resultado do validador equivale a declarar conformidade com a WCAG, o eMAG ou a LBI. A
ferramenta não emite selo.

## Integração (PRs)

Estado do `main` no GitHub em 10/12/2026: `52a2696`, com o merge da PR #47 (Lote 4.3, em 09/12/2026
19:44 -03:00). Os PRs #27 a #34 estavam mergeados em 01/12/2026, e os PRs #44 a #47 também estão
mergeados. O repositório é público desde 10/12/2026 19:33 (-03:00). A cópia local do `main` está
sincronizada em `52a2696` (verificado em 10/12/2026, 19:38). A branch `lote4-3-flat` já foi
mergeada; a deleção dela é opcional e não foi feita.

| PR  | Conteúdo                                                                                                 | Merge (UTC)         |
| --- | -------------------------------------------------------------------------------------------------------- | ------------------- |
| #27 | M8: diagnóstico ampliado (segurança, e-mail, privacidade, SEO técnico, tracking, e-commerce)             | 2026-11-18 13:26:19 |
| #28 | Apresentação para o cliente, `pnpm lote`, cache de recursos e correções de coleta em sites reais         | 2026-11-18 14:57:08 |
| #29 | Relatório com identidade própria e plano de melhoria orientado a evidências                              | 2026-11-18 16:37:25 |
| #30 | Foco em elemento escondido com evidência clara; prontidão ignora `role=main` vazio de embed              | 2026-11-18 17:20:40 |
| #31 | Resultados em `relatorios/`, listas em `sites/`, limpeza de `docs/m4` e correção do recorte              | 2026-11-18 17:49:03 |
| #32 | Calibração de "revisar" (contagem por ponto, inventário como checklist, menos ruído)                     | 2026-11-18 22:38:49 |
| #33 | `pnpm auditar:painel` (autoauditoria da interface) e proteção do cookie da sessão de auditoria           | 2026-12-01 03:35:04 |
| #34 | MVP público de auditoria: landing, análise anônima de uma página, resultado e limite de sessões anônimas | 2026-12-01 03:35:44 |
| #44 | Redesenho da tela de resultados: capa com primeira ação, barreiras numeradas, um cartão por ocorrência   | 2026-12-09 02:35:28 |
| #45 | CI: workflow do GitHub Actions (lint, typecheck, build e testes)                                         | 2026-12-09 02:33:07 |
| #46 | Status do Lote 2 e auditoria dos Lotes 3 a 5 (resumo no detalhe do servidor)                             | 2026-12-09 04:03:38 |
| #47 | Lote 4.3: alinhamento visual flat na landing e no detalhe                                                | 2026-12-09 22:44:04 |

Não houve publicação do servidor nem mudança de permissões. O merge do #34 coloca o código do MVP no
`main`; não significa que o serviço esteja publicado (ver Pendências).

Histórico anterior: os PRs #16 a #24 foram integrados em `b2ea768` (merge do #24) e estão descritos
nas entregas de cada marco.

README: revisado em 24/12/2026 para os marcos M0 a M11, a comparação entre auditorias, a suíte
(números desta revisão) e as pendências. Os números de 10/12/2026 foram substituídos.

## Integridade do resultado (M9.1)

Branch `fix/m9-1-integridade-resultados` (commits locais, sem push). Problema: execução sem nenhuma
verificação concluída (por exemplo, HTTP 404 na única página) saía como "Auditoria concluída", com
código 0, e o worker do servidor gerava relatório. Correção: `avaliarIntegridade` (derivada, sem
mudança de contrato 0.4.0) passa a classificar execução (`auditada`, `parcial`, `nao-auditada`) e
página (`auditada`, `parcial`, `nao-auditada`, `inacessivel`, `falha-tecnica`), e a CLI, o worker, o
relatório HTML e a apresentação usam essa classificação. Detalhes em
[contrato-findings.md](contrato-findings.md), seção "Situação da execução e das páginas".

Testes novos: 19 no núcleo (`integridade.test.ts`: 404, 403, 500, conexão recusada, timeout,
navegador indisponível, página não pronta, orçamento de tempo, zero verificações e casos puros),
3 na CLI, 1 no relatório e 1 no e2e do worker (404 não gera relatório). Mutação que desliga o portão
de "não auditada" derruba 13 desses testes. Pendências: ver o relatório de entrega em
`.crivo-coordenacao/tarefas/M9.1-resultado.md`.

## Resultado das verificações

Verificação de 10/12/2026 em `main` (`52a2696`), com Node 22.22.0 e `pnpm test`: **39 de 39 arquivos
e 674 de 674 testes aprovados**, sem falhas. Nesta execução, o Chromium iniciou normalmente.

Registro anterior, mantido como histórico. Resultados para a árvore de trabalho local (`fix/calibrar-revisao`, commit `ea5791a`, já
contido no `main` remoto, mais alterações não commitadas desta revisão), com Node 22.22.0 e pnpm 10.34.9.
Nesta revisão, build e lint foram repetidos; a suíte completa não pôde ser validada porque o ambiente
bloqueou a inicialização do Chromium:

- **`pnpm build`:** ok.
- **`pnpm lint`:** ok (ESLint, Prettier e checagem de tipos dos testes).
- **`pnpm test` (execução reportada na árvore local):** **36 de 36 arquivos e 642 de 642 testes
  aprovados**, sem ignorados nem falhos. Tentativa de reprodução nesta revisão terminou com falhas
  de inicialização do Chromium (`MachPortRendezvousServer: Permission denied`); portanto, o resultado
  não foi confirmado neste ambiente.
  Verificação anterior, em `b2ea768`: 34 arquivos e 557 testes aprovados.

Correções da revisão de 30/11/2026:

- **Trava da geração do relatório** (`apps/report/lib/trava.ts`):
  - aquisição atômica por `rename` de uma pasta que já contém o dono;
  - uma trava ativa nunca é roubada, qualquer que seja a idade;
  - a recuperação só acontece com o dono morto, e a eleição é feita por marcador e token;
  - a liberação é feita só pelo dono;
  - uma espera longa falha fechada.

  Testes: dono vivo com trava de 1 hora (não é roubada), recuperador atrasado diante de trava
  nova (não a apaga), dois recuperadores do mesmo token (só um vence), liberação por não dono
  (recusada) e disputa entre 6 processos sobre trava órfã (exclusão mútua e todos concluem). Uma
  mutação que remove a reconferência do dono é detectada.

- **Teste "regra que estoura o tempo…"** (`packages/core/test/engine.test.ts`):
  - **Causa medida:** sob carga, a regra leitora estourava o próprio limite de 300 ms (dormia
    250 ms), e o resultado era `not-verified`. Não houve vazamento: `vazou` nunca foi lido.
    Reproduzido em 4 de 8 execuções com a CPU saturada.
  - **Agora:** a sincronização é explícita, por portão. A regra atrasada só tenta escrever depois
    que a seguinte começou, e a leitura só ocorre depois dessa tentativa. As regras compartilham a
    página (`readOnly`), de modo que só o fechamento no estouro do tempo as protege. O teste exige
    que a tentativa tardia tenha falhado.
  - **Garantia reforçada:** uma mutação que remove esse fechamento é detectada. Com a mesma carga,
    foram 8 de 8 execuções aprovadas.

## Integridade, experiência do relatório e comparação (M9 a M11)

Estado em 24/12/2026. Cada marco tem PR mergeado no `main`; os detalhes ficam nos documentos
citados, e aqui fica só o resumo.

- **M9.1 (PR #57):** integridade da execução e das páginas (`auditada`, `parcial`, `nao-auditada`,
  `inacessivel`, `falha-tecnica`), usada pela CLI, pelo relatório e pelo servidor. Ver
  [contrato-findings.md](contrato-findings.md).
- **M9.2 (PR #58):** evidências da ocorrência recolhidas sob demanda; abertas ao imprimir.
- **M9.3 (PRs #56 e #63):** arquitetura da comparação, em [arquitetura-comparacao-auditorias.md](arquitetura-comparacao-auditorias.md).
- **M10.1 (PR #59):** comparador determinístico de auditorias 0.4.0.
- **M10.2 (PRs #60 e #64):** comando `comparar` na CLI, com escopo e recusa de entradas incoerentes.
- **M10.3 (PR #61):** relatório comparativo estático (visões executiva e técnica).
- **M10.4 (PR #62):** piloto controlado sobre a fixture do repositório, em
  [piloto-comparacao-m10-4.md](piloto-comparacao-m10-4.md), e redação heurística do `comparison.json`.
- **M11.1 (PR #65):** telefone brasileiro em texto livre omitido do prompt de correção nos formatos
  cobertos (com `+55`, DDD com parênteses, espaço ou hífen, e 10 ou 11 dígitos corridos). Telefone fora
  desses formatos não é garantido.
- **M11.2 (PR #66):** páginas que diferem só pela query recebem alias `/~variante-N`, em vez de
  recusa.
- **M11.3 (PR #67):** leitura do relatório comparativo por leitor de tela, testada com axe e
  Chromium.

**Pendente nesta área:**

- Homologação com JAWS e VoiceOver. A do NVDA real foi concluída em 27/12/2026 no
  Windows, incluindo o anúncio "Resumo copiado." e a lista de elementos.
- Piloto da comparação em site real. O protocolo está em [protocolo-pilotos.md](protocolo-pilotos.md)
  e não foi executado para a comparação.
- A comparação só prova "resolvido" para regras documentais (hoje, idioma da página). As demais
  falhas que continuam aparecem como não comparáveis.
- Privacidade: a redação do `comparison.json` (URLs) e a do prompt de correção são heurísticas. Telefone
  fora dos formatos cobertos, dado sensível em outros lugares e capturas de tela (não redigidas nos
  pixels) não têm garantia. Revisar antes de compartilhar.

## Resultado da suíte em 24/12/2026

`pnpm test` rodado sobre o código de `ae8dd5f` (base do PR), Node 22.24.0, WSL2, com `pnpm build` antes.
A suíte foi executada antes dos commits de documentação. O commit `dbfddf1` altera só `README.md` e
`docs/estado.md`, então o código testado é o mesmo do commit atual.

- **Execução completa:** 65 arquivos e 1.495 testes; 1.466 aprovados, 9 ignorados e **20 falharam
  em 8 arquivos**. As falhas são de navegador, e a análise de causa não foi feita. O que se observou:
  tempo limite de clique e de captura, e regras que não chegaram ao estado esperado. Não dá para
  atribuir todas elas a tempo limite de interação. Arquivos afetados: `apps/report`
  (`relatorio.test.ts`, com falha de captura, e `correcao-interface.test.ts`), `packages/checks`,
  `packages/core` e `packages/desempenho`.
- **Reexecução dos arquivos de navegador à parte:** o resultado mudou (23 falhas em 127 testes, em
  7 arquivos), o que indica instabilidade. A causa não foi investigada.
- **Comparação e CLI, rodadas à parte** (`apps/report` e `packages/cli`): 20 de 21 arquivos e 530
  testes aprovados. Só `relatorio.test.ts` falhou, por tempo limite de captura. Os 9 testes ignorados
  são contados à parte e não são falhas.

Não é possível dizer que a suíte passa inteira nesta máquina. Esta etapa, de documentação, não
alterou código.

## Por marco

| Marco                                        | Implementado                                                                                                                                                                                                                                                                                                                                                | Testado                                                                                                                                                                                                                                                                                                  | Pendente                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0 e M1: núcleo, contrato e primeiras regras | Execução no Chromium, contratos Zod, unidade `checkId + pageId + stateId + viewportId`, axe-core 4.14.1                                                                                                                                                                                                                                                     | Fixtures com caso aprovado, reprovado e ambíguo para cada regra                                                                                                                                                                                                                                          | Aceite do M1 e dívida de [estado-final-m1.md](planejamento/estado-final-m1.md)                                                                                                                                                                                                                                |
| M2: descoberta, estados e regras visuais     | Descoberta por robots e sitemap, estados `menu-open`, `modal-open` e `form-empty-validated`                                                                                                                                                                                                                                                                 | Fixtures e validação externa parcial ([validacao-externa-m2.md](validacao-externa-m2.md))                                                                                                                                                                                                                | Validação externa ampla e aceite. As suspeitas do M2 foram revisadas em [validacao-externa-m6.md](validacao-externa-m6.md): verdadeiros positivos confirmados e um falso positivo de foco, por rolagem suave, corrigido. A falsa aprovação em tela de carregamento de SPA foi corrigida: ver Prontidão de SPA |
| M3: catálogo ampliado e prontidão            | 42 regras de produção, contrato 0.4.0, prontidão da página                                                                                                                                                                                                                                                                                                  | Fixtures                                                                                                                                                                                                                                                                                                 | Validação em sites reais além da amostra                                                                                                                                                                                                                                                                      |
| M4: relatório                                | Nuxt estático, sem script do site, CSP estrita, PDF executivo e técnico opcional                                                                                                                                                                                                                                                                            | Testes do relatório e inspeção visual aprovada                                                                                                                                                                                                                                                           | Nenhuma pendência técnica conhecida. O relatório foi redesenhado na tela de resultados (PR #44, mergeado em 08/12/2026). Ver [resultado-spec-visual.md](resultado-spec-visual.md)                                                                                                                             |
| M5: desempenho                               | `@validador/desempenho`, laboratório com mediana, PageSpeed só por opção explícita. Seção separada no relatório, que não altera cobertura, barreiras nem plano                                                                                                                                                                                              | Testes do módulo e do relatório (igualdade com e sem a seção)                                                                                                                                                                                                                                            | Desempenho atrás do proxy inclui a latência do proxy                                                                                                                                                                                                                                                          |
| M6: pacote educacional                       | Seis regras opcionais com referências eMAG 3.1 em `references`. Contrato continua 0.4.0. PDF limitado ([entrega-m6.md](entrega-m6.md), seção 3.1)                                                                                                                                                                                                           | Download sem Content-Length, corte durante a transferência, redirecionamento externo não requisitado, compressão expansiva, deduplicação e orçamento; primeira validação externa em site real (faifaculdade.com.br), com duas limitações corrigidas ([validacao-externa-m6.md](validacao-externa-m6.md)) | Classificação do eMAG revisada tecnicamente em 18/11/2026 (nenhuma recomendação "real"); continua sujeita a revisão humana. Ver Pendências atuais                                                                                                                                                             |
| M7: servidor (inclui o MVP público, #34)     | Login, fila, relatórios privados versionados, links revogáveis, proxy de saída com SSRF, opções por auditoria, Dockerfile, Compose e análise pública de uma página                                                                                                                                                                                          | Testes anteriores do servidor; casos do fluxo anônimo adicionados, aguardam execução em ambiente com loopback                                                                                                                                                                                            | Publicação do Crivo hospedado em um domínio, prevista para uma segunda versão (decisão do responsável em 10/12/2026, anunciada no post do LinkedIn). Antes dela, VPS, HTTPS, firewall de entrada e saída, backup e conta administrativa precisam ser configurados e validados                                 |
| M8: diagnóstico ampliado                     | Segurança, e-mail, privacidade, SEO técnico, tracking e e-commerce em módulo separado (`diagnostico.json`), com seção no relatório; sem nota e sem horas; critérios brasileiros só para sites brasileiros. A integração do servidor está no `main`; e-mail depende de DNS e não é oferecido no fluxo público enquanto essa consulta não estiver disponível. | Fixtures bom, ruim e ambíguo; DNS e site com dados simulados ([entrega-m8.md](entrega-m8.md)); testes de integração do servidor adicionados, aguardando execução em ambiente com loopback.                                                                                                               | Validação em sites reais; execução integral dos testes de integração                                                                                                                                                                                                                                          |

## Prontidão de SPA

Correção já implementada; não é dívida aberta.

- **Situação:** a falsa aprovação do M2 (regras avaliando a tela "Preparando o portal…" de uma
  SPA) foi tratada pela política de prontidão 1.0.0 (`packages/core/src/engine/readiness.ts`),
  integrada no PR #9.
- **Como a página é considerada pronta:** sem sinal de carregamento dominante, com conteúdo
  visível e com duas leituras estáveis.
- **Página que não fica pronta:** as unidades ficam `not-verified`, com evidência e captura.
- **Testado:** fixtures em `fixtures/site/pages/prontidao/` e
  `packages/core/test/readiness.test.ts`.
- **Revalidação externa:** a falsa aprovação não se repetiu no site onde ocorreu (1 página,
  prontidão `ready` em cerca de 4,6 s). Ver
  [confiabilidade-prontidao.md](confiabilidade-prontidao.md).
- **Dívida histórica, ainda aberta:** a política é heurística. Conteúdo provisório estável e sem
  sinal de carregamento pode passar como pronto. A validação externa cobre 1 página de um site e
  é parcial no outro. Não existe detector universal de página pronta.

## Validação do fluxo completo (item 4)

Comando, sem deploy e sem acesso externo:

```sh
docker build -f apps/servidor/Dockerfile -t validador-servidor:teste .
docker run --rm --network none --cap-drop ALL --security-opt no-new-privileges \
  --memory 3g --pids-limit 512 --shm-size 512m \
  validador-servidor:teste node apps/servidor/scripts/validar-fluxo.ts
```

Resultado em novembro de 2026, com uid 1001 e sem nenhuma rede além do loopback do contêiner:
**16 de 16 passos aprovados**.

1. Usuário criado pelo administrador.
2. Sem sessão, o painel redireciona ao login.
3. Login cria sessão com cookie HttpOnly.
4. O painel traz token CSRF.
5. Auditoria solicitada com pacote, PDF e desempenho de `m6/documentos.html`, concluída em cerca
   de 50 s.
6. As opções aparecem no detalhe.
7. O relatório privado é servido com CSP.
8. O relatório traz a seção de desempenho.
9. Três PDFs foram inspecionados pelo proxy, com resultado `needs-review`.
10. O PDF executivo é gerado.
11. O link de compartilhamento é exibido uma vez.
12. O link abre sem conta e não dispara auditoria.
13. O link é revogado e passa a responder 404.

O script sobe a fixture na porta 80 do loopback do contêiner, a porta permitida pela política de
SSRF. Usa `VALIDADOR_PERMITIR_REDE_PRIVADA=1`, que é exclusivo de teste local e nunca deve ser
usado em produção. No macOS fora do contêiner, a porta 80 exige privilégio. No host, o mesmo
caminho é coberto por `apps/servidor/test/e2e.test.ts`.

**Mudanças posteriores ao fluxo no contêiner:** o roteiro acima rodou antes do #24. O #24
mexeu no pacote (PDF e vídeo), na espera de rolagem das regras de teclado, no contrato (`nbr[]`
restrito aos itens da norma) e no texto da NBR no relatório. Não mexeu no servidor, no worker, no
proxy nem no Dockerfile. Esses caminhos (worker com pacote, PDF e desempenho pelo proxy,
`findings.json` validado e relatório gerado) são cobertos por `apps/servidor/test/e2e.test.ts`,
aprovado na suíte acima. Por isso o roteiro no contêiner não foi repetido.

## Garantias de rede no servidor

- **Auditoria:** o navegador, robots.txt e o sitemap passam pelo proxy de saída.
- **Download de PDF:** usa `downloadLimited` com `egressProxy` (HTTP em forma absoluta ou túnel
  CONNECT).
- **Desempenho:** o Chromium é lançado com `egressLaunchOptions(proxy)`.
- **PageSpeed Insights:** nunca é chamado pelo servidor. Não há chave nem custo. Na CLI, só com
  `--pagespeed`.
- **Teste com um proxy que recusa tudo:** o site não recebe nenhum pedido, seja da auditoria, do
  PDF ou do desempenho.
- **Isolamento no Docker (medido no #16):** a rede padrão do Docker alcança o host. O proxy
  bloqueou `host.docker.internal`, `169.254.169.254`, `172.17.0.1` e `localhost`. Em produção, a
  rede própria e o firewall continuam obrigatórios ([operacao-m7.md](operacao-m7.md)).

## Limitações remanescentes

- **Trava do relatório:** a vivacidade do dono vem de `kill(pid, 0)` e vale só no mesmo host e no
  mesmo espaço de PIDs. Um PID reutilizado, ou um recuperador que morra no meio, faz a espera
  falhar fechada com erro após 30 minutos, sem tomar a trava; nesse caso, a remoção é manual.
- **Desempenho no servidor:** o valor medido inclui a latência do proxy de saída.
- **Script de validação do fluxo:** roda no contêiner, porque no macOS a porta 80 exige
  privilégio.
- **Produção:** HTTPS, rede própria e firewall do host são responsabilidade da operação e ainda
  não foram testados. A publicação está planejada para uma segunda versão, hospedada em um domínio
  (decisão do responsável em 10/12/2026); o serviço não está publicado hoje.

## Pendências atuais (revisadas em 10/12/2026)

Esta seção substitui as listas de pendências espalhadas nos documentos de entrega, que ficam
como registro histórico. Nenhum aceite foi dado pelo responsável: os aceites abaixo continuam
abertos e não são presumidos.

### Abertas

| Pendência                                 | Situação                                                                                                                                                                                                                                                                                                                                                      | Quem resolve                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Aceites formais dos marcos                | Não registrados. Os documentos de entrega descrevem o que foi feito; nenhum aceite é presumido.                                                                                                                                                                                                                                                               | Responsável pelo projeto                                                |
| Validação externa ampla                   | **Parcial.** O faifaculdade.com.br foi validado em parte (M2, prontidão e M6, com orçamento esgotado na p3). O joaodourado.ba.gov.br foi validado em 1 página. O irece.ba.gov.br teve resultado inválido no M1, e o distribuidorafocco.com.br não foi executado. A amostra não quita a validação.                                                             | Pilotos reais ([protocolo-pilotos.md](protocolo-pilotos.md))            |
| Tempo em sites lentos                     | Sites com carregamento acima de 30 s geram unidades `not-verified` por tempo, e um site lento pode esgotar o orçamento de 20 min. A otimização de recargas já existe (ver abaixo); o gargalo restante é o carregamento do site.                                                                                                                               | Limite documentado; avaliar nos pilotos                                 |
| Revisão humana do eMAG e da NBR           | A revisão técnica foi feita em 18/11/2026: o eMAG ficou com 0 "real", e a NBR ficou com os limites de cada relação registrados. Falta parecer de revisão humana em acessibilidade, se desejado.                                                                                                                                                               | Revisão humana, opcional                                                |
| Situação da NBR 17225                     | O lançamento em 11/03/2025 foi confirmado pela ABNT. A situação "Em Vigor" vem só de trecho indexado por busca; o catálogo da ABNT não abriu, por laço de redirecionamento. Ver [mapeamento-nbr.md](mapeamento-nbr.md#situação-da-edição).                                                                                                                    | Confirmar no catálogo quando acessível                                  |
| Riscos técnicos do M1 ainda válidos       | `findings.json` grande (cerca de 2 MB por site). Requisições GET e WebSocket não são bloqueadas durante interações. `content-image-of-text` continua adiada pelo catálogo.                                                                                                                                                                                    | Limites documentados ([limitacoes-e-riscos.md](limitacoes-e-riscos.md)) |
| Produção do servidor                      | Código do MVP público no `main` desde 01/12/2026 (#34). A publicação foi replanejada pelo responsável em 10/12/2026: o Crivo hospedado em um domínio entra numa segunda versão. HTTPS, firewall de entrada e saída, backup/restauração e conta administrativa precisam ser configurados e validados na VPS. A porta 8080 deve continuar restrita ao loopback. | Operação na VPS; ver [operacao-m7.md](operacao-m7.md)                   |
| Leitor de tela no relatório comparativo   | NVDA testado em 27/12/2026 no Windows, nenhuma barreira identificada nos cenários testados. JAWS e VoiceOver pendentes.                                                                                                                                                                                                                                                          | Pessoa ou equipe com leitor de tela real                                |
| Piloto da comparação em site real         | Pendente. O piloto M10.4 usa a fixture do repositório; o protocolo de pilotos não foi executado para a comparação.                                                                                                                                                                                                                                            | Pilotos reais ([protocolo-pilotos.md](protocolo-pilotos.md))            |
| Fora do escopo até o marco correspondente | E-commerce, SEO, orçamento comercial e CRM. E-mail só como aviso de contato da landing.                                                                                                                                                                                                                                                                                                           | —                                                                       |

### Decisões do M6

As decisões D1, D2, D3, D4, D6 e D7 foram adotadas na forma conservadora autorizada na
supervisão:

- **D1:** PDF só com opção explícita e com limites.
- **D2:** pacote opcional.
- **D3:** contrato 0.4.0, sem migração para 0.5.0. Não será reaberta.
- **D4:** sem duplicação.
- **D6:** sem login.
- **D7:** padrão federal só quando informado.

A D5, classificação do eMAG, passou pela revisão técnica de 18/11/2026.

### Registros históricos já resolvidos

Itens que aparecem como pendentes em documentos antigos, mas já foram tratados:

| Registro antigo                                              | Onde aparece                                                            | Situação atual                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------ | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Cada regra recarrega a página" (tempo do M1)                | [estado-final-m1.md](planejamento/estado-final-m1.md), pendência 2      | **Otimizado.** Regras somente leitura compartilham uma página carregada, e as recargas são feitas uma por grupo de regras. A recarga dispensa a segunda leitura de prontidão quando o DOM é idêntico ao aceito. Sites lentos continuam limitados pelo próprio carregamento. |
| Falsa aprovação em tela de carregamento de SPA               | [validacao-externa-m2.md](validacao-externa-m2.md)                      | **Corrigida** pela política de prontidão 1.0.0 (PR #9). Ver Prontidão de SPA, acima.                                                                                                                                                                                        |
| Mensagens do axe em inglês                                   | [estado-final-m1.md](planejamento/estado-final-m1.md), pendência 4      | **Tratada no relatório:** o relatório usa textos próprios em português, e a mensagem original do axe fica só nos dados técnicos.                                                                                                                                            |
| "NBR 17225: mapeamento pendente"                             | entregas do M3 ao M6 e [limitacoes-e-riscos.md](limitacoes-e-riscos.md) | **Mapeada** a partir do texto oficial, com revisão técnica das relações ([mapeamento-nbr.md](mapeamento-nbr.md)).                                                                                                                                                           |
| Suspeitas do M2 não revisadas (caixa "Não", contraste, foco) | [validacao-externa-m2.md](validacao-externa-m2.md)                      | **Revisadas** ([validacao-externa-m6.md](validacao-externa-m6.md)). A caixa "Não" e o contraste são verdadeiros positivos. No foco, dois falsos positivos foram corrigidos (rolagem suave) e dois são verdadeiros positivos.                                                |
| eMAG com 5 recomendações "real"                              | [entrega-m6.md](entrega-m6.md)                                          | **Revisado:** 0 "real". O limite de cada caso está registrado em [mapeamento-emag.md](mapeamento-emag.md).                                                                                                                                                                  |

## Preparar correção com IA (17/12/2026)

- **Implementado:** montagem determinística do texto (`apps/report/lib/prompt-correcao.ts`, PR #52,
  merge `493ec1d`) e botão com diálogo no relatório HTML (PR #53, merge `5e61c94`). Não há chamada a
  IA nem acesso ao repositório.
- **Testado:** testes do módulo de texto e da interface em `apps/report/test/`. O CI estava verde nos
  dois merges.
- **Validado de ponta a ponta (17/12/2026):** numa cópia temporária de `fixtures/site/pages`, fora do
  repositório, sem alterar fixtures, código ou `main`. Auditoria real, botão com 11 achados, texto
  copiado igual à prévia. Três correções foram aplicadas na cópia e a auditoria foi refeita: 6 unidades
  passaram de reprovadas para aprovadas, nenhuma falha nova, cobertura 86,1% (87 de 101) nas duas
  execuções. Detalhes em [correcao-com-ia.md](correcao-com-ia.md).
- **Pendente:**
  - texto: achados repetidos do mesmo elemento, redação de `name` e `style` que são inofensivos,
    recurso 404 não informado, texto visível vizinho ausente e motivo das verificações não executadas
    não explicado;
  - revisar a redação automática com mais sites reais;
  - o Crivo não tem ação de IA; incluir uma exigiria decisão nova.

## Redesenho da tela de resultados (08/12/2026, PR #44)

- **Sincronização:** a cópia local estava igual ao remoto em `a9bd7d5` (PR #43) antes do trabalho.
- **O que mudou:** capa com primeira ação derivada da barreira nº 1; cobertura só como "X de Y";
  barreiras numeradas e ordenadas por alcance, com escala e evidência no cartão; plano unificado
  com a fila de barreiras; um cartão por ocorrência com código visível; filtros por critério e busca,
  refletidos no hash da URL; navegação reduzida no celular; resumo no detalhe do servidor.
- **Especificação:** [resultado-spec-visual.md](resultado-spec-visual.md). Andamento e pendências:
  [resultado-status.md](resultado-status.md).
- **Situação:** concluído e mergeado. O item 4.3 (estilo flat na landing e no detalhe) foi feito no PR #47, em 09/12/2026. Não há pendência técnica registrada para esta tela.
