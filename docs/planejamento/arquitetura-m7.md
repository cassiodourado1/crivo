# Arquitetura do M7: publicação segura de relatórios

> **Status:** em implementação (17/11/2026), por autorização de Cassio ("então segue"). O
> supervisor ainda não revisou este documento. As decisões de risco estão na seção 6.

## 1. Componentes (`apps/servidor`, Node 22 sem dependências novas)

| Componente | Responsabilidade |
| --- | --- |
| Servidor HTTP (`node:http`) | Login, painel, solicitação de auditoria, relatórios do dono e links compartilhados. HTML renderizado no servidor, sem JavaScript, com CSP estrita. |
| Banco (`node:sqlite`, arquivo local) | Usuários, sessões, auditorias, versões de relatório, compartilhamentos e contadores de limite. Experimental no Node 22 (risco registrado). |
| Fila | Uma auditoria por vez (configurável). Cada execução roda num processo filho com tempo máximo e memória limitada (`--max-old-space-size`). |
| Worker | `runAudit` (catálogo de produção) e `generateReport` (HTML e PDF executivo) para uma pasta versionada. Recusa rodar como root. |
| Proxy de saída | Todo o tráfego do Chromium e da descoberta passa por ele: resolve o DNS, recusa endereço não público e conecta ao IP verificado. |
| Administração (CLI) | Criar e desativar usuários; não há cadastro público. |
| Retenção | Remove versões de relatório além do prazo e compartilhamentos expirados. |

## 2. SSRF

- **Validação da URL na solicitação:**
  - só `http`/`https`, sem credenciais;
  - portas 80 e 443 (configurável);
  - hostnames internos recusados (`localhost`, `*.local`, `*.internal`, IP literal não público);
  - **todos** os endereços DNS do host precisam ser públicos.
- **Na execução:** o Chromium usa o proxy de saída (`--proxy-server`), com
  `--proxy-bypass-list=<-loopback>`, sem o qual o loopback não passaria pelo proxy, e WebRTC
  restrito a tráfego via proxy.
  - O proxy resolve e verifica **cada conexão**, inclusive redirecionamentos e subrecursos, e
    conecta ao IP verificado. Isso impede DNS rebinding entre a verificação e a conexão.
  - Faixas recusadas:
    - IPv4: 0/8, 10/8, 100.64/10, 127/8, 169.254/16 (inclui os metadados de nuvem), 172.16/12,
      192.0.0/24, 192.0.2/24, 192.168/16, 198.18/15, 198.51.100/24, 203.0.113/24, 224/4, 240/4;
    - IPv6: `::`, `::1`, fc00::/7, fe80::/10, ff00::/8, 2001:db8::/32 e 100::/64;
    - IPv4 mapeado (`::ffff:…`) e NAT64 (`64:ff9b::/96`), verificados pelo IPv4 embutido.
- As requisições da descoberta (`robots.txt` e sitemap) usam o mesmo proxy.
- **Rede isolada** (implantação): o contêiner do worker fica numa rede sem rota para faixas
  internas e sem acesso ao serviço de metadados. O proxy é a defesa da aplicação; o isolamento
  de rede é a defesa da infraestrutura. Ver `docs/operacao-m7.md`.

## 3. Acesso e compartilhamento

- **Relatórios privados por padrão:** só o dono os vê, com sessão.
- **Compartilhamento:** link individual com **token aleatório de 32 bytes**; o banco guarda
  apenas o hash SHA-256. Pode ser revogado e ter expiração opcional (prazo configurável).
  - O domínio auditado nunca aparece como segredo nem compõe o link.
- **Abrir um relatório nunca dispara auditoria:** as rotas de leitura só servem arquivos.
- **Política de terceiros:** ao solicitar, o usuário declara ter autorização para auditar o
  domínio, e a declaração é registrada. O compartilhamento é ato explícito, e o relatório
  compartilhado traz o aviso de que não é certificação.

## 4. Antiabuso e limites

- Limite diário de auditorias por usuário e por domínio.
- Máximo de páginas por auditoria.
- Fila com tamanho máximo.
- Login com limite de tentativas por conta e global, com atraso.
- Sessões com expiração.
- CSRF em todos os formulários.

## 5. Logs e dados

- **Logs mínimos:** tipo de evento e IDs internos. Ficam fora IPs, user-agent, query strings,
  tokens e senhas.
- **Banco:** a URL auditada fica no banco, porque é necessária para o produto, e é removida com
  a auditoria.
- **Retenção configurável** (padrão 90 dias), com remoção pelo dono a qualquer momento.

## 6. Decisões e riscos (para revisão)

1. **`node:sqlite`:** é experimental no Node 22. A alternativa seria uma dependência nativa
   (`better-sqlite3`), que exige script de build, hoje bloqueado no pnpm do projeto.
2. **Isolamento de rede e Chromium sem root:** são documentados (Dockerfile e compose de
   exemplo). O daemon Docker não estava ativo neste ambiente, então não foram testados aqui.
3. **Pacote educacional no servidor:** desligado, porque D1 (download de PDF) segue pendente.
4. **Um relatório por auditoria, versionado:** uma nova auditoria do mesmo endereço cria nova
   versão; as anteriores ficam até a retenção.
