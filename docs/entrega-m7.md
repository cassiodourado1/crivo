# Entrega do M7: publicação segura de relatórios

Data: 17/11/2026. Branch `feat/m7-publicacao`, a partir da `main` em `1d4abd2`.

- **Autorização:** dada por Cassio ("então segue"). O supervisor ainda não revisou a
  arquitetura (`docs/planejamento/arquitetura-m7.md`).
- **Sem aceite retroativo:** não há aceite do M1 ao M6. As decisões D1 a D7 do M6 continuam
  pendentes.

## 1. O que foi feito

`apps/servidor`: Node 22 sem dependências novas (`node:http`, `node:sqlite`, `scrypt`), HTML no
servidor sem JavaScript.

| Requisito do M7                    | Implementação                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Solicitação autenticada            | Contas só pelo administrador (`admin.ts`), sem cadastro público. Login com `scrypt`, mensagem genérica e mesmo custo para conta inexistente. Sessão em cookie `HttpOnly`, `SameSite=Strict` e `Secure`, com 8 h. CSRF em todo formulário.                                                                                                                |
| Fila                               | Concorrência 1. Execução em processo filho com memória limitada, tempo máximo (mata o grupo, inclusive o Chromium) e ambiente mínimo. Execuções interrompidas por reinício viram falha explícita.                                                                                                                                                        |
| Limites por usuário e domínio      | 10 por usuário e 3 por domínio a cada 24 h, até 3 páginas e fila máxima de 50 (configuráveis). Login com limite de tentativas por conta e global.                                                                                                                                                                                                        |
| Armazenamento versionado           | Cada auditoria tem pasta própria (findings, capturas, relatório HTML e PDF executivo). A versão cresce por usuário e URL.                                                                                                                                                                                                                                |
| Links compartilháveis              | Token aleatório de 32 bytes, guardado só como hash SHA-256 e exibido uma vez. Revogável, com expiração de 7, 30 ou 90 dias ou nenhuma. O domínio não compõe o link.                                                                                                                                                                                      |
| Remoção e painel                   | Painel com situação, versão e erro; detalhe da auditoria com links ativos, revogados e expirados; remoção de auditoria, arquivos e links.                                                                                                                                                                                                                |
| SSRF                               | Validação na solicitação (esquema, credenciais, portas 80 e 443, nomes internos, todos os registros DNS públicos). **Proxy de saída** obrigatório para todo o tráfego do Chromium e da descoberta, com verificação a cada conexão e conexão ao IP verificado; inclui loopback (`<-loopback>`) e WebRTC restrito. Faixas IPv4 e IPv6 com mapeado e NAT64. |
| Rede isolada                       | Contêiner testado; medição mostra que a rede padrão do Docker não isola o host e que o proxy recusa os destinos internos. Regras de firewall de produção documentadas, não testadas (`docs/operacao-m7.md`).                                                                                                                                             |
| Chromium sem root                  | Servidor e worker recusam root. Exemplo com `pwuser`, `cap_drop`, `no-new-privileges` e limites (sem `read_only`, porque o relatório faz build do Nuxt em disco).                                                                                                                                                                                        |
| Logs mínimos                       | Só evento e IDs internos, com lista de campos permitidos. Teste confirma que URL, e-mail, senha e token não aparecem.                                                                                                                                                                                                                                    |
| CSP e XSS                          | Painel com `default-src 'none'`, sem script, com `frame-ancestors 'none'`. Relatório com CSP própria no cabeçalho, além da meta do M4. Todo dado escapado. Mensagens por código fixo. `nosniff`, `no-referrer` (o token não vaza por Referer), `X-Frame-Options`, `no-store`.                                                                            |
| Retenção                           | 90 dias, configurável; remove auditorias, arquivos, sessões e links expirados.                                                                                                                                                                                                                                                                           |
| Nunca auditar ao abrir o relatório | As rotas de relatório só leem arquivos e aceitam só GET e HEAD. Teste confirma que abrir o link não enfileira nada.                                                                                                                                                                                                                                      |
| Privados por padrão; terceiros     | Só o dono vê. O compartilhamento é ato explícito. A declaração de autorização para auditar o domínio é obrigatória e registrada.                                                                                                                                                                                                                         |

**Mudança no core:** opção `egressProxy` em `runAudit` (Chromium e descoberta pelo proxy) e a
função `egressLaunchOptions`. Sem a opção, nada muda na CLI.

## 2. Testes de segurança

- **`apps/servidor/test/ssrf.test.ts`:**
  - faixas recusadas, IPv6 e formas alternativas (`2130706433`, `[::1]`, `::ffff:7f00:1`,
    NAT64, `169.254.169.254`);
  - DNS com registro misto;
  - nomes internos;
  - proxy HTTP e CONNECT recusando destino interno;
  - **Chromium real:** loopback passa pelo proxy, e redirecionamento e subrecurso para destino
    interno não chegam ao servidor interno (contador de acessos zero).
- **`servidor.test.ts`:**
  - sem cadastro público;
  - sem sessão: 404 ou 403;
  - mensagem genérica, flags de cookie e limite de tentativas;
  - cabeçalhos de segurança;
  - CSRF;
  - declaração obrigatória;
  - SSRF na solicitação;
  - versionamento e limite por domínio;
  - XSS escapado no painel;
  - CSP do relatório;
  - travessia de caminho (`..%2F`, `%00`);
  - acesso de outro usuário;
  - link: token só como hash, sem o domínio, `no-referrer`, `noindex`, 405 para POST, sem
    auditoria ao abrir, revogação, expiração e token malformado;
  - remoção, retenção e logs mínimos;
  - worker recusando rodar sem proxy.
- **`e2e.test.ts`:** worker real em processo filho, tráfego pelo proxy, auditoria da fixture,
  `findings.json` válido, relatório e PDF executivo.
- **`node-strip.test.ts`:** cada módulo carrega no Node sem transpilação. Esse teste foi criado
  porque o teste manual do servidor real achou dois defeitos que o Vitest não pegava, ambos
  corrigidos: um construtor com _parameter properties_ e a pasta de dados inexistente no script
  de administração.
- **Servidor real:** usuário criado pelo administrador, login, painel com CSP e log mínimo.

**Autorrevisão (após o merge):** teste novo mostra que, com o proxy recusando tudo, uma
auditoria com descoberta de 3 páginas não faz **nenhum** pedido ao site (navegador,
`robots.txt` e sitemap passam todos pelo proxy). O exemplo de contêiner foi corrigido: tinha
`read_only`, incompatível com o build do relatório. Acrescentei a verificação de `Origin` em todo POST (403 quando
outra origem), que fecha o _login CSRF_, o único formulário sem token CSRF; há teste.

## 3. Limitações e riscos

- **`node:sqlite`:** experimental no Node 22. A alternativa é uma dependência nativa.
- **Proxy de saída:**
  - escuta só no loopback e não exige autenticação; outro processo local poderia usá-lo como
    proxy (mitigado pelo isolamento do contêiner);
  - não inspeciona o conteúdo HTTPS (túnel), só o destino.
- **Contêiner:** testado (`apps/servidor/Dockerfile`).
  - Roda como usuário sem root, com Node 22 verificado por SHA-256.
  - Os testes de segurança e o ponta a ponta passam dentro do contêiner, também com
    `cap_drop ALL`, `no-new-privileges` e limites de memória e de processos.
- **Rede (medido):** a rede padrão do Docker **não isola o host**, porque um acesso direto
  chegou à máquina hospedeira. O proxy de saída recusou o host, os metadados, o gateway e o
  `localhost`. As regras de firewall de produção continuam sem teste, porque dependem do
  ambiente.
- **HTTPS:** responsabilidade do proxy reverso; o servidor fala HTTP local.
- **Concorrência 1:** o gerador de relatório usa pasta compartilhada. A fila serializa as
  auditorias.
- **Auditorias no servidor:** usam o catálogo de produção por padrão. Pacote educacional,
  inspeção de PDF, padrão federal e desempenho são opções explícitas por auditoria (ver
  [operacao-m7.md](operacao-m7.md#3-uso)). Todo acesso de rede dessas opções passa pelo proxy de
  saída, o que é testado com um proxy que recusa tudo: nenhum pedido chega ao site. O desempenho
  medido atrás do proxy inclui a latência dele.
- **Senha:** não há troca de senha nem recuperação por e-mail. O administrador recria o
  usuário. Também não há e-mail transacional (fora do escopo).
- **Exportação:** o relatório compartilhado é o HTML e o PDF executivo do M4. O PDF técnico não
  é gerado no servidor.

## 4. Pendências preservadas

- **Aceites:** M1 a M6 (dívida do M1, validação externa parcial do M2 e M3, decisões D1 a D7 do
  M6).
- **NBR 17225:** pendente.
- **Fora do escopo:** e-commerce e SEO, módulo de orçamento.
