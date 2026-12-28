# Hospedagem do beta na Oracle Cloud (Always Free)

Roteiro da etapa 2 do plano de entrega: VM exclusiva para o Crivo em
`crivo.cassiodourado.tech`, custo adicional de R$ 0, beta primeiro para
convidados. O guia genérico de VPS continua em [deploy-vps.md](deploy-vps.md);
a política de rede da aplicação está em [seguranca-e-rede.md](seguranca-e-rede.md).
Os scripts citados ficam em `infra/` e não contêm segredos nem dados da conta.

## Franquia Always Free

Números da documentação oficial de recursos Always Free da Oracle, conferidos
em 28/12/2026:

| Recurso           | Franquia gratuita                                         | Uso do Crivo                                   |
| ----------------- | --------------------------------------------------------- | ---------------------------------------------- |
| Ampere A1 (ARM)   | 1.500 horas de OCPU e 9.000 GB-hora/mês = 2 OCPUs e 12 GB | 1 VM `VM.Standard.A1.Flex` com 2 OCPUs e 12 GB |
| AMD Micro         | 2 instâncias `VM.Standard.E2.1.Micro`                     | Nenhuma; as existentes não são tocadas         |
| Bloco/boot        | 200 GB no total, somando boot e volumes de todas as VMs   | Boot de 50 GB                                  |
| Backups de volume | 5, somando boot e volumes                                 | Opcional; o backup da aplicação é próprio      |
| Saída de dados    | 10 TB/mês                                                 | Sobra para o beta                              |

Mês de 31 dias com a VM ligada o tempo todo consome 1.488 horas de OCPU e
8.928 GB-hora, dentro da franquia. A Oracle pode recuperar instâncias Always
Free consideradas ociosas pelos critérios de utilização publicados (janela de
sete dias); backup externo é a proteção real contra isso.

Antes de criar, confira no console, no dia: uso A1 já consumido no mês,
volumes desvinculados somando nos 200 GB de bloco, backups de volume
existentes contra a cota separada de 5, região de origem da conta e tamanho
efetivo do boot. O que geraria cobrança e deve ser
recusado: upgrade para Pay As You Go, shape maior que 2 OCPUs/12 GB no A1,
disco total acima de 200 GB e qualquer recurso fora da lista Always Free. Se
a estimativa do console mostrar valor maior que zero, pare e não crie.

## 1. Criar a VM no console (passo manual, com MFA)

Sem credencial de API configurada, a criação é pelo console da Oracle, na
região de origem da conta. Gere o par de chaves na máquina de operação e
guarde a privada fora do Git:

```sh
ssh-keygen -t ed25519 -f ~/.ssh/crivo-beta.key -C crivo-beta
cat ~/.ssh/crivo-beta.key.pub   # esta linha publica vai para o console
```

Em **Compute → Instances → Create instance**:

1. Nome: `crivo-beta`. Availability domain: o disponível na região.
2. Imagem: **Canonical Ubuntu 24.04** (variante aarch64). Confira a
   arquitetura na tela; imagem x86 não serve para o shape A1.
3. Shape: **VM.Standard.A1.Flex**, 2 OCPUs e 12 GB de memória. O selo
   "Always Free eligible" precisa aparecer.
4. Rede: sub-rede pública com tabela de rotas contendo `0.0.0.0/0` para o
   Internet Gateway, **atribuir IPv4 público**. Não edite uma security list
   compartilhada com outras VMs: associe à sub-rede do Crivo uma security
   list exclusiva com entrada liberada apenas para TCP 22, 80 e 443. Um NSG
   sozinho não restringe nada, porque as permissões de NSG e security list
   são aditivas; quem fecha a entrada é a lista exclusiva da sub-rede. A
   porta 8080 não entra: ela fica no loopback da VM.
5. Chave SSH: colar a chave pública gerada acima.
6. Boot volume: **50 GB**. Não marque backup automático nem volume extra.
7. Conferir a estimativa em zero e criar.

Capacidade A1 na região já faltou antes ("Out of host capacity"). Se
acontecer de novo: nada foi criado nem cobrado; tente em outro horário. Não
troque para shape pago nem aceite upgrade para "resolver" a capacidade.

Registre no registro privado de operação (fora do Git, na máquina de
operação): conta, região, nome e shape da VM, boot, sub-rede, security list
e IPv4 público. Esse inventário não vai para o repositório. Teste o acesso:

```sh
ssh -i ~/.ssh/crivo-beta.key ubuntu@<ipv4-publico>
```

## 2. DNS

No painel do domínio (TechDomains/Orderbox), **DNS → DNS Records**: registro
**A**, host/nome `crivo`, valor igual ao IPv4 público da VM, TTL 300. Mantenha
os nameservers atuais e não use Domain Forwarding. Sem IPv6 público na VM, não
crie registro AAAA. O IP público efêmero pode mudar se a VM for parada e
iniciada; nesse caso atualize o registro A.

## 3. Provisionar e publicar

Na VM, como usuário `ubuntu`:

```sh
sudo apt-get update && sudo apt-get install -y git
sudo git clone https://github.com/cassiodourado1/crivo.git /opt/crivo
sudo chown -R ubuntu:ubuntu /opt/crivo
cd /opt/crivo
sudo bash infra/provisionar-vm.sh
```

O provisionamento instala Docker e Caddy oficiais, UFW (22/80/443), fail2ban,
atualizações automáticas, swap de 2 GB, os timers `crivo-backup` (diário,
03:30) e `crivo-saude` (5 min) e o serviço `crivo-isolamento`, que instala
as regras de saída antes de o Docker subir no boot (sub-rede e ponte fixas em
`infra/compose.beta.yaml`). A infraestrutura operacional fica copiada em
`/opt/crivo-infra`, separada do checkout da aplicação. Para conferir antes
sem alterar nada: `bash infra/provisionar-vm.sh --dry-run`. Depois do
primeiro login com o grupo `docker`, saia e entre de novo no SSH.

Senha do backup criptografado, fora do Git:

```sh
sudo install -m 600 /dev/null /etc/crivo/backup-senha
sudoedit /etc/crivo/backup-senha   # uma senha forte, copia no gerenciador
```

Publicar a aplicação (build ARM64 da imagem, limites do beta em
`infra/compose.beta.yaml`: 1 auditoria por vez, até 3 páginas, 10 auditorias
por usuário/dia, 3 por domínio/dia, retenção de 30 dias, fila de 20). O
isolamento é aplicado antes de o contêiner subir; se a versão nova não
responder, o deploy volta sozinho para a anterior:

```sh
sudo /opt/crivo-infra/deploy.sh
```

HTTPS com beta somente para convidados. O `basic_auth` do exemplo é
obrigatório e o hash de exemplo é inválido de propósito: o Caddy recusa a
configuração até o hash real ser gerado na VM.

```sh
caddy hash-password   # gera o hash; nao cole o hash no Git
sudo cp infra/Caddyfile.exemplo /etc/caddy/Caddyfile
sudoedit /etc/caddy/Caddyfile   # substituir o hash de exemplo pelo gerado
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
systemctl is-active caddy
curl -sI https://crivo.cassiodourado.tech | head -1   # esperado: 401 sem credenciais
```

Se o Caddy não subir, confira `journalctl -u caddy` e a escrita em
`/var/log/caddy` pelo usuário `caddy`.

Conta administrativa (sem cadastro público; convidados são criados do mesmo
jeito, um por pessoa):

```sh
cd /opt/crivo
docker compose -f compose.yaml -f /opt/crivo-infra/compose.beta.yaml exec -it crivo bash
read -r -s -p 'Senha inicial: ' VALIDADOR_SENHA; printf '\n'
export VALIDADOR_SENHA
node apps/servidor/scripts/admin.ts criar-usuario admin@seu-dominio
unset VALIDADOR_SENHA
exit
```

## 4. Provas antes de convidar qualquer pessoa

Isolamento do navegador (metadados, rede privada e host inalcançáveis de
dentro do contêiner, com contadores do firewall avançando; DNS e saída
pública funcionando; 8080 só no loopback). Repetir depois de reiniciar a VM
e depois de reiniciar o Docker:

```sh
sudo /opt/crivo-infra/verificar-isolamento.sh
curl -sI http://<ipv4-publico>:8080 --max-time 5   # de fora: nao pode responder
```

Backup e restauração testada, ainda sem dados reais de convidados:

```sh
sudo /opt/crivo-infra/backup.sh
ARQ=$(sudo bash -c 'ls -t /var/backups/crivo/crivo-dados-*.tar.gz.gpg.ok | head -1')
ARQ=${ARQ%.ok}
sudo /opt/crivo-infra/restaurar.sh "$ARQ"
sudo /opt/crivo-infra/restaurar.sh "$ARQ" --confirmar
```

A primeira chamada só verifica (checksum obrigatório, descriptografia,
conteúdo e integridade do SQLite). A confirmada guarda um snapshot
criptografado do estado atual antes de substituir o volume e volta sozinha a
ele se a aplicação não responder. Depois, o login precisa funcionar.

Cópia externa: os backups ficam em diretório `0700` de root, então o `scp`
como `ubuntu` não lê direto. Exporte o trio completo (`.gpg`, `.sha256`,
`.ok`) com dono trocado, baixe, devolva o mesmo trio à VM e restaure a partir
dele pelo menos uma vez antes de abrir:

```sh
sudo cp "$ARQ" "$ARQ.sha256" "$ARQ.ok" /home/ubuntu/
sudo chown ubuntu:ubuntu /home/ubuntu/crivo-dados-*
# na maquina de operacao, baixar e devolver o mesmo trio:
scp -i ~/.ssh/crivo-beta.key ubuntu@<ipv4-publico>:'crivo-dados-*' .
ssh -i ~/.ssh/crivo-beta.key ubuntu@<ipv4-publico> 'mkdir -p /home/ubuntu/volta'
scp -i ~/.ssh/crivo-beta.key crivo-dados-* ubuntu@<ipv4-publico>:/home/ubuntu/volta/
# na VM, restaurar a partir da copia que voltou:
sudo /opt/crivo-infra/restaurar.sh "/home/ubuntu/volta/$(basename "$ARQ")" --confirmar
```

Auditoria completa de ponta a ponta na VM (página pública autorizada, até 3
páginas, pelo Chromium do contêiner e pelo proxy de saída), medindo tempo,
pico de memória (`docker stats`) e fila; se a notificação por e-mail estiver
configurada, exercitar o envio HTTPS dela também. Confirmar ainda: `401` sem
credenciais na borda, login de convidado, cotas efetivas e relatório de outro
usuário inacessível. Só depois o beta abre para convidados. Falha de
isolamento ou acesso indevido a relatórios bloqueia a abertura.

## 5. Operação

- Atualizar: backup antes (`sudo /opt/crivo-infra/backup.sh`), depois
  `sudo /opt/crivo-infra/deploy.sh`. Voltar versão:
  `sudo /opt/crivo-infra/deploy.sh <sha-anterior>` (sempre pela cópia
  persistente; um checkout antigo pode nem conter `infra/`). A imagem da
  última versão saudável fica retida com a tag do SHA dela e a volta a
  executa sem reconstruir. Mudança de esquema do banco entre versões pede
  conferir a compatibilidade antes de voltar; o snapshot de restauração é o
  caminho de dados.
- Suspender novas auditorias numa falha crítica, preservando os dados:
  `docker compose -f compose.yaml -f /opt/crivo-infra/compose.beta.yaml stop crivo`.
- Logs: `docker compose -f compose.yaml -f /opt/crivo-infra/compose.beta.yaml logs --tail=100 crivo`,
  `journalctl -u crivo-saude -u crivo-backup` e `/var/log/caddy/crivo.log`.
- Disco: relatórios e backups dividem os 50 GB; o timer de saúde registra o
  uso a cada 5 minutos e falha acima de 85%.
- Abertura pública é decisão separada: remover o `basic_auth`, revisar os
  limites de anônimos e medir uso real dos convidados antes.

## Limites conhecidos

- Servidor e worker/Chromium dividem o mesmo contêiner e namespace de rede;
  o isolamento é por firewall do host (cadeias `CRIVO-*` antes do Docker no
  boot) somado à política SSRF da aplicação, não por processo.
- Sem IPv6 na rede do contêiner; ativar IPv6 exige revisar
  `infra/isolamento-saida.sh` e o DNS antes.
- A conta administrativa não tem redefinição de senha pela interface; a
  recuperação é operacional, pelo utilitário `admin.ts` no contêiner.
- A análise anônima não tem interruptor na aplicação; no beta ela só é
  alcançável atrás do `basic_auth`, com cota de 1 sessão/hora.
- Site auditado em porta pública não padrão só é alcançável com liberação
  explícita e persistente do operador; veja "Portas extras de saída".

## Portas extras de saída (compatibilidade com a PR #97)

A saída do contêiner é fechada por padrão: DNS e TCP 80/443 públicos, rede
privada e metadados sempre bloqueados. Site auditado que redireciona no mesmo
host para porta não padrão (caso Cine Eldorado, porta 8888, autorizado na
aplicação pela PR #97) só funciona com a porta liberada de forma explícita e
persistente, num fluxo único:

```sh
sudo install -d -m 700 /etc/crivo
printf 'CRIVO_PORTAS_EXTRAS_SAIDA=8888\n' | sudo tee /etc/crivo/isolamento.env
sudo chmod 600 /etc/crivo/isolamento.env
sudo /opt/crivo-infra/isolamento-saida.sh aplicar
sudo /opt/crivo-infra/verificar-isolamento.sh
```

A configuração persistente é a que o isolamento lê no boot e a que o
verificador confere: porta liberada na cadeia sem configuração, ou
configuração diferente da liberada, reprova a verificação. Variável avulsa
no shell não é o fluxo suportado, porque desaparece na reaplicação do deploy
e do boot. Porta extra nunca alcança rede privada nem metadados: os
bloqueios vêm antes da liberação nas regras, e o verificador sonda a porta
extra nesses destinos com delta de contador. Não abrir faixa global de
portas. Registre a porta habilitada no inventário operacional privado.
