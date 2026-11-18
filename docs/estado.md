# Estado do projeto

Documento único de estado, atualizado na revisão consolidada de novembro de 2026. Os detalhes de
cada marco ficam nos documentos de entrega, e aqui ficam só o resumo e os links. Legenda:

- **Implementado:** o código existe.
- **Testado:** há teste automatizado ou validação reproduzível.
- **Pendente:** depende de aceite, de validação externa ou de trabalho futuro.

Nenhum resultado do validador equivale a declarar conformidade com a WCAG, o eMAG ou a LBI. A
ferramenta não emite selo.

## Integração (PRs)

Ordem de integração ao `main`: um merge commit por PR (históricos preservados), com a base
ajustada para `main` antes de cada merge. No fechamento desta revisão, os cinco PRs estavam
**abertos e prontos**. O merge automático pelo agente foi bloqueado pela política de permissões
local e fica com o responsável.

| PR  | Conteúdo                                                                                                                                             |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| #16 | Dockerfile testado e medição do isolamento de rede                                                                                                   |
| #17 | Limites reais da inspeção de PDF                                                                                                                     |
| #18 | Seção independente de desempenho no relatório (HTML e PDF)                                                                                           |
| #19 | Servidor: pacote educacional, PDF e desempenho opcionais pelo proxy                                                                                  |
| #20 | Validação do fluxo em contêiner, trava da geração do relatório, sincronização determinística do teste de estouro de tempo, este documento e o README |

Não houve publicação do servidor nem mudança de permissões.

## Resultado final das verificações

Árvore final do #20 (a mesma que o `main` terá depois dos merges, sem conflitos):

- **`pnpm build`:** ok.
- **`pnpm lint`:** ok.
- **`pnpm test`:** **33 de 33 arquivos e 546 de 546 testes aprovados**, sem nenhum ignorado nem
  falho.

Correções desta revisão:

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

## Por marco

| Marco                                        | Implementado                                                                                                                                                   | Testado                                                                                                                                                                                                                                                                                                  | Pendente                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0 e M1: núcleo, contrato e primeiras regras | Execução no Chromium, contratos Zod, unidade `checkId + pageId + stateId + viewportId`, axe-core 4.14.1                                                        | Fixtures com caso aprovado, reprovado e ambíguo para cada regra                                                                                                                                                                                                                                          | Aceite do M1 e dívida de [estado-final-m1.md](planejamento/estado-final-m1.md)                                                                                                                                                                                                                                |
| M2: descoberta, estados e regras visuais     | Descoberta por robots e sitemap, estados `menu-open`, `modal-open` e `form-empty-validated`                                                                    | Fixtures e validação externa parcial ([validacao-externa-m2.md](validacao-externa-m2.md))                                                                                                                                                                                                                | Validação externa ampla e aceite. As suspeitas do M2 foram revisadas em [validacao-externa-m6.md](validacao-externa-m6.md): verdadeiros positivos confirmados e um falso positivo de foco, por rolagem suave, corrigido. A falsa aprovação em tela de carregamento de SPA foi corrigida: ver Prontidão de SPA |
| M3: catálogo ampliado e prontidão            | 42 regras de produção, contrato 0.4.0, prontidão da página                                                                                                     | Fixtures                                                                                                                                                                                                                                                                                                 | Validação em sites reais além da amostra                                                                                                                                                                                                                                                                      |
| M4: relatório                                | Nuxt estático, sem script do site, CSP estrita, PDF executivo e técnico opcional                                                                               | Testes do relatório e inspeção visual aprovada                                                                                                                                                                                                                                                           | Nenhuma pendência técnica conhecida. O visual está aprovado e não foi refeito                                                                                                                                                                                                                                 |
| M5: desempenho                               | `@validador/desempenho`, laboratório com mediana, PageSpeed só por opção explícita. Seção separada no relatório, que não altera cobertura, barreiras nem plano | Testes do módulo e do relatório (igualdade com e sem a seção)                                                                                                                                                                                                                                            | Desempenho atrás do proxy inclui a latência do proxy                                                                                                                                                                                                                                                          |
| M6: pacote educacional                       | Seis regras opcionais com referências eMAG 3.1 em `references`. Contrato continua 0.4.0. PDF limitado ([entrega-m6.md](entrega-m6.md), seção 3.1)              | Download sem Content-Length, corte durante a transferência, redirecionamento externo não requisitado, compressão expansiva, deduplicação e orçamento; primeira validação externa em site real (faifaculdade.com.br), com duas limitações corrigidas ([validacao-externa-m6.md](validacao-externa-m6.md)) | Decisões D1 a D7 e classificação do eMAG (D5) sujeitas a revisão técnica                                                                                                                                                                                                                                      |
| M7: servidor                                 | Login, fila, relatórios privados versionados, links revogáveis, proxy de saída com SSRF, opções por auditoria e Dockerfile                                     | Testes do servidor (CSRF, SSRF, CSP, revogação, logs, proxy que recusa tudo); fluxo completo no contêiner, descrito abaixo                                                                                                                                                                               | Deploy público (não autorizado), HTTPS e firewall do host, troca de senha                                                                                                                                                                                                                                     |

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
- **Produção:** HTTPS, rede própria e firewall do host são responsabilidade da operação, não
  testadas aqui. O deploy público não foi autorizado.

## Pendências gerais

- **NBR 17225:** a tabela dos 146 itens vem do texto oficial (Anexo C) e as regras citam os itens
  relacionados ([mapeamento-nbr.md](mapeamento-nbr.md)). É relação, não conformidade, e a
  atribuição está sujeita a revisão técnica. Sobre o vínculo entre o mapeamento e a fonte: o PDF
  usado é a edição de lançamento hospedada no site da Câmara dos Deputados (© ABNT), e convém
  confirmar a versão vigente no portal da ABNT.
- **Aceites:** M1 a M6 pendentes. A validação externa do M2 e do M3 é parcial.
- **Fora do escopo até o marco correspondente:** e-commerce, SEO, orçamento comercial, e-mail e
  CRM.
