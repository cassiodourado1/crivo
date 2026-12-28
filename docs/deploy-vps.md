# Publicar o Crivo em uma VPS

Guia para uma VPS Linux com Docker Compose e proxy HTTPS instalado no host. O Compose mantém
SQLite e relatórios no volume `crivo_dados`, publica a aplicação apenas no loopback e aplica
limites ao contêiner. Ele **não configura DNS, TLS nem firewall de saída**.

Para a VM exclusiva do beta na Oracle Cloud (Always Free), com scripts de
provisionamento, isolamento, backup e restauração, veja
[hospedagem-oracle.md](hospedagem-oracle.md).

## Arquitetura de execução

O projeto usa **Node.js 22 e TypeScript**. Não há componente Python nem uma aplicação de front-end
separada para hospedar. A interface é renderizada pelo servidor Node, com CSS compilado antes da
imagem; o mesmo contêiner executa a fila, o worker e o Playwright/Chromium que analisa os sites e
gera relatórios. Para o deploy atual, mantenha esses processos no mesmo serviço: a fila e o proxy
de saída usam o estado e o loopback desse contêiner. Caddy ou nginx com HTTPS roda no host e
encaminha para `127.0.0.1:8080`.

## 1. Pré-requisitos

- VPS Linux com Docker Engine e o plugin Docker Compose.
- Domínio `crivo.cassiodourado.tech` apontado para o IP público da VPS. No painel TechDomains/
  Orderbox, abra **DNS → DNS Records** e crie um registro **A** com host/nome `crivo`, valor igual
  ao IPv4 público da VPS e TTL padrão (ou 300 segundos). Mantenha os nameservers atuais; não use
  Domain Forwarding. Crie um registro AAAA apenas se a VPS tiver IPv6 público e firewall IPv6
  configurado.
- Acesso administrativo à VPS e ao DNS. Nenhuma credencial de provedor está incluída no repo.
- Firewall de entrada que permita SSH somente às origens administrativas e TCP 80/443 ao proxy.
  A porta 8080 não deve ser acessível pela internet.
- Memória suficiente para o limite de 2 GB do contêiner e o sistema/proxy. Reserve espaço em
  disco para relatórios, backups e crescimento do volume.

O Dockerfile compila com Node 22 e Chromium do Playwright. O banco é SQLite (`node:sqlite`) no
mesmo volume dos relatórios; não há banco externo, Redis ou serviço de worker separado. A fila
executa o worker como processo filho dentro do mesmo contêiner e usa um proxy de saída interno.

## 2. Compose e volume

O arquivo `compose.yaml` usa o Dockerfile do repositório e configura:

- bind `127.0.0.1:8080:8080`, para receber tráfego apenas do proxy local;
- volume nomeado `crivo_dados` montado em `/dados`, com o banco e os relatórios;
- execução como `pwuser` (definida no Dockerfile), sem capabilities e sem `ipc: host`;
- limite de memória de 2 GB, limite de 512 processos, `/tmp` em tmpfs e 512 MB de shared memory;
- cookies seguros e bloqueio de rede privada ativado por padrão.

> O volume nomeado vazio herda a posse `pwuser` do diretório `/dados` da imagem na primeira
> montagem. Não remova esse volume ao atualizar o serviço. Bind mounts e volumes antigos precisam
> permitir escrita para o UID 1001; o serviço falhará ao criar o banco se `/dados` não for gravável.

> O relatório também grava arquivos temporários em `/app`; por isso o contêiner não usa filesystem
> read-only.

Na VPS, clone/atualize o repositório e, na raiz do projeto, valide e inicie:

```sh
docker compose config
docker compose build crivo
docker compose up -d crivo
docker compose ps
docker compose logs --tail=100 crivo
curl -fsS http://127.0.0.1:8080/estilo.css >/dev/null
```

O `healthcheck` usa `/estilo.css` e não cria sessões nem grava auditorias. Atualizações podem ser
feitas com `docker compose build crivo && docker compose up -d crivo`; o volume permanece fora da
imagem.

## 3. HTTPS com Caddy

Instale Caddy no host e confirme que DNS aponta para a VPS e que as portas públicas TCP 80 e 443
chegam ao host. Use `/etc/caddy/Caddyfile`:

```caddyfile
crivo.cassiodourado.tech {
    reverse_proxy 127.0.0.1:8080
}
```

Caddy pode emitir e renovar o certificado automaticamente quando DNS e portas estão acessíveis.
Valide a configuração e recarregue o serviço Caddy. O `reverse_proxy` do Caddy repassa o `Host`
original; o login valida `Origin` contra `Host`.

Antes de iniciar o Caddy, confirme que `crivo.cassiodourado.tech` resolve para o IPv4 da VPS
(`dig +short crivo.cassiodourado.tech`) e que as portas públicas TCP 80 e 443 chegam ao host.

## 4. Alternativa: nginx e Certbot

Emita o certificado com Certbot após apontar o DNS e liberar a porta 80. Exemplo resumido de
virtual host HTTPS; use os caminhos de certificado gerados na VPS:

```nginx
server {
    listen 80;
    server_name crivo.cassiodourado.tech;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name crivo.cassiodourado.tech;

    ssl_certificate /etc/letsencrypt/live/crivo.cassiodourado.tech/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/crivo.cassiodourado.tech/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

Não exponha a porta 8080 fora do loopback. A aplicação não tem configuração nativa de prefixo
`/crivo`; publique-a na raiz de um host, como `crivo.cassiodourado.tech`.

## 5. Criar a conta administrativa

Não há cadastro público. Crie a primeira conta dentro do contêiner e leia a senha em prompt
silencioso; assim ela não entra no comando, no histórico do shell nem no Git:

```sh
docker compose exec -it crivo bash
read -r -s -p 'Senha inicial: ' VALIDADOR_SENHA
printf '\n'
export VALIDADOR_SENHA
node apps/servidor/scripts/admin.ts criar-usuario admin@seu-dominio
unset VALIDADOR_SENHA
exit
```

Escolha uma senha forte e guarde-a em um gerenciador de senhas. Não defina
`VALIDADOR_COOKIE_INSEGURO=1` nem `VALIDADOR_PERMITIR_REDE_PRIVADA=1` em produção. O utilitário
administrativo cria e desativa contas, mas não oferece redefinição de senha; mantenha um processo
operacional para recuperação de acesso.

## 6. Firewall e isolamento de saída

O Compose **não é um firewall**. A rede `saida-publica` é uma bridge Docker comum; ela, por si só,
não impede acesso ao host, a redes internas ou ao serviço de metadados. Essa limitação foi medida
neste projeto. A política SSRF do proxy é defesa da aplicação, mas não substitui a defesa da
infraestrutura.

Configure firewall do provedor e regras no host para:

| Direção            | Regra necessária                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Entrada            | SSH apenas de origens administrativas; TCP 80/443 para Caddy/nginx; negar acesso público à 8080.                      |
| Saída do contêiner | HTTP/HTTPS para destinos públicos nas portas TCP 80/443 e DNS para o resolvedor usado pelo host/contêiner.            |
| Saída bloqueada    | Loopback, RFC1918, link-local, redes internas, endereços de metadados de nuvem, multicast e faixas IPv6 não públicas. |

Use regras que realmente cubram tráfego encaminhado pelo Docker (por exemplo, política na
interface de rede do provedor e cadeia `DOCKER-USER`/nftables no host, conforme a distribuição).
Não dependa apenas de regras UFW aplicadas ao tráfego local: portas e tráfego encaminhados pelo
Docker podem seguir caminhos diferentes. Teste de fora da VPS que 8080 está fechada e teste, a
partir do contêiner, que destinos internos e metadata são inacessíveis. O Compose atual mantém
servidor e worker no mesmo namespace de rede; não há isolamento de rede por processo.

## 7. Backup e recuperação

Faça backups criptografados fora da VPS e teste a restauração. Para uma cópia consistente do
SQLite e dos relatórios, pare o serviço antes de arquivar o volume:

```sh
mkdir -p backups
docker compose stop crivo
docker run --rm \
  -v crivo_dados:/dados:ro \
  -v "$PWD/backups:/backup" \
  alpine sh -c 'tar -czf /backup/crivo-dados-$(date -u +%Y%m%dT%H%M%SZ).tar.gz -C /dados .'
docker compose start crivo
```

Para restaurar, pare o serviço, extraia um backup validado no volume `crivo_dados` preservando a
posse do UID 1001 e reinicie. A remoção de auditoria pela interface apaga arquivos de trabalho;
backups fora do volume seguem a própria política de retenção e devem ser protegidos.

## 8. Verificação antes de abrir ao público

- `https://crivo.cassiodourado.tech` apresenta certificado válido e redireciona HTTP para HTTPS.
- O login funciona atrás do proxy com `Host` público preservado.
- A porta 8080 não responde externamente.
- `/dados` sobrevive à recriação do contêiner e o backup pode ser restaurado.
- Firewall bloqueia rede privada e metadata a partir do contêiner; saída pública e DNS funcionam.
- Conta inicial criada; `VALIDADOR_PERMITIR_REDE_PRIVADA` permanece desligada.

Este guia não configura credenciais, DNS, VPS, proxy TLS ou firewall automaticamente. O deploy
público e a validação de rede de produção ainda precisam ser executados no ambiente escolhido.
