# Estado do projeto

Documento único de estado, atualizado na revisão consolidada de novembro de 2026. Os detalhes de
cada marco ficam nos documentos de entrega, e aqui ficam só o resumo e os links. Legenda:

- **Implementado:** o código existe.
- **Testado:** há teste automatizado ou validação reproduzível.
- **Pendente:** depende de aceite, de validação externa ou de trabalho futuro.

Nenhum resultado do validador equivale a declarar conformidade com a WCAG, o eMAG ou a LBI. A
ferramenta não emite selo.

## Integração (PRs)

| PR  | Conteúdo                                                                                     | Estado                     |
| --- | -------------------------------------------------------------------------------------------- | -------------------------- |
| #16 | Dockerfile testado e medição do isolamento de rede                                           | aberto, aguardando revisão |
| #17 | Limites reais da inspeção de PDF                                                             | aberto                     |
| #18 | Seção independente de desempenho no relatório (HTML e PDF)                                   | aberto, base #17           |
| #19 | Servidor: pacote educacional, PDF e desempenho opcionais pelo proxy                          | aberto, base #18           |
| #20 | Validação do fluxo completo em contêiner, este documento e o README (inclui o #16 por merge) | aberto, base #19           |

## Por marco

| Marco                                        | Implementado                                                                                                                                                   | Testado                                                                                                                                              | Pendente                                                                             |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| M0 e M1: núcleo, contrato e primeiras regras | Execução no Chromium, contratos Zod, unidade `checkId + pageId + stateId + viewportId`, axe-core 4.14.1                                                        | Fixtures com caso aprovado, reprovado e ambíguo para cada regra                                                                                      | Aceite do M1 e dívida de [estado-final-m1.md](planejamento/estado-final-m1.md)       |
| M2: descoberta, estados e regras visuais     | Descoberta por robots e sitemap, estados `menu-open`, `modal-open` e `form-empty-validated`                                                                    | Fixtures e validação externa parcial ([validacao-externa-m2.md](validacao-externa-m2.md))                                                            | Validação externa completa, aprovações falsas em tela de carregamento de SPA, aceite |
| M3: catálogo ampliado e prontidão            | 42 regras de produção, contrato 0.4.0, prontidão da página                                                                                                     | Fixtures                                                                                                                                             | Validação em sites reais além da amostra                                             |
| M4: relatório                                | Nuxt estático, sem script do site, CSP estrita, PDF executivo e técnico opcional                                                                               | Testes do relatório e inspeção visual aprovada                                                                                                       | Nenhuma pendência técnica conhecida. O visual está aprovado e não foi refeito        |
| M5: desempenho                               | `@validador/desempenho`, laboratório com mediana, PageSpeed só por opção explícita. Seção separada no relatório, que não altera cobertura, barreiras nem plano | Testes do módulo e do relatório (igualdade com e sem a seção)                                                                                        | Desempenho atrás do proxy inclui a latência do proxy                                 |
| M6: pacote educacional                       | Seis regras opcionais com referências eMAG 3.1 em `references`. Contrato continua 0.4.0. PDF limitado ([entrega-m6.md](entrega-m6.md), seção 3.1)              | Download sem Content-Length, corte durante a transferência, redirecionamento externo não requisitado, compressão expansiva, deduplicação e orçamento | Decisões D1 a D7 e classificação do eMAG (D5) sujeitas a revisão técnica             |
| M7: servidor                                 | Login, fila, relatórios privados versionados, links revogáveis, proxy de saída com SSRF, opções por auditoria e Dockerfile                                     | Testes do servidor (CSRF, SSRF, CSP, revogação, logs, proxy que recusa tudo); fluxo completo no contêiner, descrito abaixo                           | Deploy público (não autorizado), HTTPS e firewall do host, troca de senha            |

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

## Pendências gerais

- **NBR 17225:** mapeamento pendente.
- **Aceites:** M1 a M6 pendentes. A validação externa do M2 e do M3 é parcial.
- **Fora do escopo até o marco correspondente:** e-commerce, SEO, orçamento comercial, e-mail e
  CRM.
