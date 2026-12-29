# Operação do servidor (M7)

Guia para publicar relatórios com segurança. Arquitetura e decisões em
`docs/planejamento/arquitetura-m7.md`.

## 1. Requisitos

- Node 22 e o Chromium do Playwright instalados (`pnpm install`).
- Um **usuário sem privilégios** dedicado. Servidor e worker recusam rodar como root, salvo
  `VALIDADOR_PERMITIR_ROOT=1`, que é desaconselhado.
- **HTTPS na frente**, por proxy reverso (nginx, Caddy ou outro). O servidor escuta em
  `127.0.0.1` por padrão e marca os cookies como `Secure`.
- Isolamento de rede do processo de auditoria (seção 4).

## 2. Configuração (variáveis de ambiente)

| Variável                                | Padrão               | Uso                                                                        |
| --------------------------------------- | -------------------- | -------------------------------------------------------------------------- |
| `VALIDADOR_DADOS`                       | `./dados-servidor`   | Banco e relatórios (pasta 700, banco 600)                                  |
| `VALIDADOR_HOST` / `VALIDADOR_PORTA`    | `127.0.0.1` / `8080` | Escuta HTTP local, atrás do proxy reverso                                  |
| `VALIDADOR_RETENCAO_DIAS`               | 90                   | Prazo de retenção de auditorias e relatórios                               |
| `VALIDADOR_LIMITE_USUARIO_DIA`          | 10                   | Auditorias por usuário a cada 24 h                                         |
| `VALIDADOR_LIMITE_DOMINIO_DIA`          | 3                    | Auditorias por domínio a cada 24 h                                         |
| `VALIDADOR_LIMITE_ANONIMOS_HORA`        | 30                   | Novas sessões com primeira análise admitida por hora (landing não consome) |
| `VALIDADOR_ORIGEM_PUBLICA`              | (sem padrão)         | Origem pública que valida o `Origin` dos POST atrás de proxy/túnel         |
| `VALIDADOR_LIMITE_SESSOES_CONTATO_HORA` | 300                  | Sessões temporárias de contato por hora, fora da cota de análise           |
| `VALIDADOR_LIMITE_CONTATO_SESSAO_HORA`  | 3                    | Mensagens de contato por sessão a cada hora                                |
| `VALIDADOR_LIMITE_CONTATO_GLOBAL_HORA`  | 30                   | Mensagens de contato no total a cada hora                                  |
| `VALIDADOR_INTERVALO_CONTATO_SEGUNDOS`  | 30                   | Intervalo mínimo entre mensagens de contato da mesma sessão                |
| `VALIDADOR_EMAIL_TOKEN`                 | (sem padrão)         | Token da API transacional de e-mail do aviso de contato                    |
| `VALIDADOR_EMAIL_REMETENTE`             | (sem padrão)         | Remetente verificado do aviso de contato                                   |
| `VALIDADOR_EMAIL_DESTINO`               | (sem padrão)         | Caixa que recebe o aviso de novo contato (nunca aparece na landing)        |
| `VALIDADOR_EMAIL_API_URL`               | Resend               | Endpoint HTTPS da API de e-mail                                            |
| `VALIDADOR_MAX_PAGINAS`                 | 3                    | Páginas por auditoria (1 a 8)                                              |
| `VALIDADOR_FILA_MAX`                    | 50                   | Tamanho máximo da fila                                                     |
| `VALIDADOR_TIMEOUT_MIN`                 | 25                   | Tempo máximo por auditoria; ao estourar, o grupo de processos é encerrado  |
| `VALIDADOR_MEMORIA_MB`                  | 1536                 | Memória do processo Node do worker                                         |
| `VALIDADOR_COMPARTILHAMENTO_DIAS`       | 30                   | Expiração padrão dos links compartilhados                                  |
| `VALIDADOR_COOKIE_INSEGURO`             | —                    | `1` só em desenvolvimento local sem HTTPS                                  |
| `VALIDADOR_PERMITIR_REDE_PRIVADA`       | —                    | `1` **só em testes locais**: aceita endereços não públicos                 |
| `VALIDADOR_PERMITIR_ROOT`               | —                    | `1` permite rodar como root; desaconselhado                                |

`VALIDADOR_PROXY_SAIDA` não é configurado pelo operador: o servidor o repassa ao worker para que
toda requisição de auditoria saia pelo proxy de saída.

## 3. Uso

```sh
pnpm build
cd apps/servidor
VALIDADOR_SENHA='…' node scripts/admin.ts criar-usuario pessoa@exemplo.com   # senha pela variável, não pela linha de comando
node scripts/admin.ts listar
node scripts/admin.ts desativar pessoa@exemplo.com                          # encerra as sessões
node scripts/admin.ts contatos                                              # pendentes primeiro
node scripts/admin.ts contato <id>                                          # lê a mensagem
node scripts/admin.ts contato-resolvido <id>                                # marca como atendido
node scripts/servidor.ts
```

- **Fluxo:** login, painel, nova auditoria com declaração de autorização, fila, relatório
  privado e, opcionalmente, link de compartilhamento.
- **Contato da landing:** o formulário grava a mensagem no banco do servidor. Não há envio
  nenhum endereço fica exposto na página. O contato com especialista pelo WhatsApp é a
  alternativa com link direto. **Aviso de chegada:** com `VALIDADOR_EMAIL_TOKEN`,
  `VALIDADOR_EMAIL_REMETENTE` e `VALIDADOR_EMAIL_DESTINO` definidos, cada contato novo
  dispara um e-mail de aviso só com o ID, sem nome, e-mail, assunto ou mensagem do
  visitante. A fila fica no SQLite, tenta de novo com backoff em falha transitória e
  desiste após 5 tentativas; o formulário nunca espera o envio. Para ativar: criar conta
  no provedor transacional, verificar o domínio remetente e guardar o token como segredo
  do servidor. Configuração parcial ou vazia é erro de inicialização, não desligamento
  silencioso; sem nenhuma variável, nenhum aviso sai e vale a rotina manual: rodar
  `admin.ts contatos`, ler cada pendente com `admin.ts contato <id>`, responder pelo
  e-mail informado e marcar `admin.ts contato-resolvido <id>`. Se o aviso desistir
  após falha de credencial, corrigir o token e rodar `admin.ts notificacoes-reativar`.
- **Link de compartilhamento:**
  - é exibido **uma única vez**, porque o banco guarda só o hash;
  - expira em 7, 30 ou 90 dias, ou não expira;
  - pode ser revogado a qualquer momento.
- **Remoção:** apaga a auditoria, o relatório, as capturas e os links.
- **Opções da auditoria** (todas desligadas por padrão, gravadas com a auditoria e exibidas no
  detalhe):
  - **Pacote educacional:** acrescenta as regras do M6 com referências eMAG 3.1. É indício
    técnico, sem selo de conformidade com o eMAG; a classificação segue sujeita a revisão
    técnica.
  - **Inspecionar PDFs:** exige o pacote. Limites: até 10 PDFs únicos por auditoria, 10 MB cada,
    em memória, com limite imposto durante a transferência e descompressão limitada. Cada
    redirecionamento é validado antes de ser seguido, e o download passa pelo proxy de saída.
  - **Instituição pública federal:** exige o pacote; inclui o padrão federal do eMAG.
  - **Desempenho:** mede em laboratório as páginas carregadas, com o Chromium lançado pelo
    proxy de saída. O resultado aparece numa seção separada do relatório (HTML e PDF) e não
    altera cobertura, barreiras nem plano. O PageSpeed Insights nunca é chamado pelo servidor:
    não há chave nem custo.
  - Pedir PDF ou padrão federal sem o pacote é recusado na solicitação.
  - **Diagnóstico ampliado:** segurança, privacidade, SEO, tracking e e-commerce, pelo proxy de
    saída. No servidor, DNS e certificado não são consultados.

## 4. Rede isolada (obrigatório em produção)

O **proxy de saída** é a defesa da aplicação contra SSRF:

- todo o tráfego do Chromium e da descoberta passa por ele;
- cada conexão é resolvida e verificada, inclusive redirecionamentos, subrecursos e loopback;
- a conexão vai para o IP verificado, o que impede DNS rebinding.

A defesa da infraestrutura é complementar e necessária:

- O worker roda num contêiner ou VM **sem rota** para redes internas (10/8, 172.16/12,
  192.168/16, 169.254/16, faixas da nuvem) e **sem acesso ao serviço de metadados** (por
  exemplo, bloqueio de 169.254.169.254 e IMDSv2 com limite de saltos 1).
- A saída fica liberada só para as portas 80 e 443 da internet.
- O banco e os relatórios ficam num volume próprio, sem acesso a outros serviços.

### Contêiner (testado em 18/11/2026, Docker Desktop, arm64)

O `Dockerfile` real está em `apps/servidor/Dockerfile`. O contexto de build é a raiz do
repositório, e o `.dockerignore` exclui dados, auditorias, relatórios locais e
`node_modules`.

```sh
docker build -f apps/servidor/Dockerfile -t validador-servidor .
```

- **Base:** imagem oficial do Playwright 1.65.1 (Chromium da versão do projeto). Ela traz Node
  26, mas o projeto declara Node 22. O `Dockerfile` instala o Node 22.22.0 oficial de
  nodejs.org, com verificação do SHA-256 publicado (`SHASUMS256.txt`), e o pnpm 10.34.9.
- **Usuário:** o processo roda como `pwuser` (uid 1001), e a pasta `/app` é dele. O Chromium do
  Playwright roda sem o sandbox próprio; o contêiner é a camada de isolamento.

**Verificado dentro do contêiner, como `pwuser`:**

- os testes de SSRF, proxy, ponta a ponta e carga pelo Node passam (9/9), inclusive com o
  Chromium real atrás do proxy e o build do relatório;
- com `--cap-drop ALL`, `--security-opt no-new-privileges:true`, `--memory 2g`,
  `--pids-limit 512` e `--tmpfs /tmp`, a auditoria ponta a ponta continua passando.

**Rede (medido):**

- **A rede padrão do Docker não isola o host.** De dentro do contêiner, um acesso direto (sem
  proxy) a `host.docker.internal` chegou a um serviço da máquina hospedeira.
- **O proxy de saída recusou** (HTTP 403), e a validação da solicitação também recusou:
  - `host.docker.internal`;
  - `169.254.169.254` (metadados);
  - `172.17.0.1` (gateway);
  - `localhost`.
- **Conclusão:** o proxy protege as auditorias, mas outro processo no contêiner, ou um defeito
  futuro, alcançaria a rede interna. O isolamento de rede é obrigatório na implantação: uma
  rede própria com regras de firewall do host que bloqueiem as faixas internas e o serviço de
  metadados, liberando só as portas 80 e 443 da internet. Essas regras dependem do ambiente de
  produção e **não foram testadas aqui**.

O exemplo Compose abaixo é apenas uma referência. As opções de segurança descritas acima foram
testadas com `docker run`; o exemplo YAML não foi validado como configuração de produção. A
publicação ainda exige validar a imagem, o volume, o proxy HTTPS e as regras de firewall no ambiente
real.

```yaml
services:
  validador:
    build:
      context: .
      dockerfile: apps/servidor/Dockerfile
    shm_size: 512m
    # Sem read_only: a geração do relatório faz um build do Nuxt por auditoria e escreve em
    # apps/report/.nuxt, .output e .gerado.
    tmpfs: [/tmp]
    volumes: ['dados:/dados']
    security_opt: ['no-new-privileges:true']
    cap_drop: [ALL]
    mem_limit: 2g
    pids_limit: 512
    networks: [saida-publica]
volumes:
  dados: {}
networks:
  # O firewall do host deve bloquear faixas internas e metadados para esta rede.
  saida-publica: {}
```

## 5. Logs e dados

- **Logs** (stdout, JSON por linha): só evento e IDs internos (`auditoria`, `usuario`,
  `compartilhamento`, `contato`). Ficam fora URLs auditadas, e-mails, IPs, user-agent,
  tokens, senhas e o texto das mensagens de contato.
- **URL auditada:** fica no banco, porque o produto precisa dela, e sai com a remoção ou a
  retenção.
- **Retenção:** roda a cada hora e remove auditorias concluídas ou com falha além do prazo,
  sessões vencidas, links expirados e contatos da landing com mais de 90 dias.
- **Backup:** pasta `VALIDADOR_DADOS`, com o servidor parado ou por cópia do SQLite em modo
  WAL. A rotação do backup precisa acompanhar a retenção: contato apagado do banco pode
  continuar em backup antigo até a rotação expirar esse backup.

## 6. Incidentes

- **Link vazado:** revogue no painel (Auditoria, Compartilhamento, Revogar). O efeito é
  imediato.
- **Conta comprometida:** `admin.ts desativar` encerra as sessões. Depois, troque a senha
  recriando o usuário.
- **Auditoria indevida de terceiro:** remova a auditoria. A declaração de autorização fica
  registrada no banco até a remoção.
