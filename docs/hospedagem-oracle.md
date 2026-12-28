# Hospedagem do beta na Oracle Cloud (Always Free)

Roteiro da etapa 2 do plano de entrega: VM exclusiva para o Crivo em
`crivo.cassiodourado.tech`, custo adicional de R$ 0, beta primeiro para
convidados. O guia genérico de VPS continua em [deploy-vps.md](deploy-vps.md);
a política de rede da aplicação está em [seguranca-e-rede.md](seguranca-e-rede.md).
Os scripts citados ficam em `infra/` e não contêm segredos nem dados da conta.

## Franquia conferida

Números da documentação oficial de recursos Always Free da Oracle, conferidos
em 28/12/2026:

| Recurso           | Franquia gratuita                                         | Uso do Crivo                                   |
| ----------------- | --------------------------------------------------------- | ---------------------------------------------- |
| Ampere A1 (ARM)   | 1.500 horas de OCPU e 9.000 GB-hora/mês = 2 OCPUs e 12 GB | 1 VM `VM.Standard.A1.Flex` com 2 OCPUs e 12 GB |
| AMD Micro         | 2 instâncias `VM.Standard.E2.1.Micro`                     | Nenhuma; as duas existentes não são tocadas    |
| Bloco/boot        | 200 GB no total, somando boot e volumes de todas as VMs   | Boot de 50 GB                                  |
| Backups de volume | 5, somando boot e volumes                                 | Opcional; o backup da aplicação é próprio      |
| Saída de dados    | 10 TB/mês                                                 | Sobra para o beta                              |

Inventário da conta na mesma data: as duas VMs AMD existentes usam boot de
50 GB cada (100 GB dos 200 GB). Restam 100 GB; o boot de 50 GB do Crivo cabe e
ainda sobram 50 GB. A franquia A1 está inteira livre. Mês de 31 dias com a VM
ligada o tempo todo consome 1.488 horas de OCPU e 8.928 GB-hora, dentro da
franquia. A Oracle pode recuperar instâncias Always Free ociosas; o beta em
uso e os timers de saúde/backup reduzem esse risco, sem eliminá-lo.

O que geraria cobrança e deve ser recusado no console: upgrade para Pay As
You Go, shape maior que 2 OCPUs/12 GB no A1, disco total acima de 200 GB e
qualquer recurso fora da lista Always Free. Se a estimativa do console mostrar
valor maior que zero, pare e não crie.

## 1. Criar a VM no console (passo manual, com MFA)

Sem credencial de API configurada, a criação é pelo console da Oracle, na
região de origem da conta (`sa-saopaulo-1`). Em **Compute → Instances →
Create instance**:

1. Nome: `crivo-beta`. Availability domain: o disponível na região (AD-1).
2. Imagem: **Canonical Ubuntu 24.04** (variante aarch64). Confira a arquitetura
   na tela; imagem x86 não serve para o shape A1.
3. Shape: **VM.Standard.A1.Flex**, 2 OCPUs e 12 GB de memória. O selo
   "Always Free eligible" precisa aparecer.
4. Rede: VCN existente ou nova, sub-rede pública, **atribuir IPv4 público**.
   Na security list da sub-rede, entrada liberada só para TCP 22, 80 e 443.
   A porta 8080 não entra: ela fica no loopback da VM.
5. Chave SSH: colar a chave pública gerada para esta VM (a privada fica fora
   do Git, na máquina de operação).
6. Boot volume: **50 GB**. Não marque backup automático pago nem volume extra.
7. Conferir a estimativa em zero e criar.

Capacidade A1 em São Paulo já faltou antes ("Out of host capacity"). Se
acontecer de novo: nada foi criado nem cobrado; tente em outro horário. Não
troque para shape pago nem aceite upgrade para "resolver" a capacidade.

Guarde o IPv4 público exibido ao final; ele entra no DNS e no SSH.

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
atualizações automáticas, swap de 2 GB e os timers `crivo-backup` (diário,
03:30) e `crivo-saude` (5 min), além do serviço `crivo-isolamento`. Para
conferir antes sem alterar nada: `bash infra/provisionar-vm.sh --dry-run`.
Depois do primeiro login com o grupo `docker`, saia e entre de novo no SSH.

Senha do backup criptografado, fora do Git:

```sh
sudo install -m 600 /dev/null /etc/crivo/backup-senha
sudoedit /etc/crivo/backup-senha   # uma senha forte, copia no gerenciador
```

Publicar a aplicação (build ARM64 da imagem, limites do beta em
`infra/compose.beta.yaml`: 1 auditoria por vez, até 3 páginas, 10 auditorias
por usuário/dia, 3 por domínio/dia, retenção de 30 dias, fila de 20):

```sh
cd /opt/crivo
infra/deploy.sh
```

HTTPS e beta só para convidados:

```sh
caddy hash-password   # gera o hash; nao cole o hash no Git
sudo cp infra/Caddyfile.exemplo /etc/caddy/Caddyfile
sudoedit /etc/caddy/Caddyfile   # descomentar basic_auth e colar o hash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

Conta administrativa (sem cadastro público; convidados são criados do mesmo
jeito, um por pessoa):

```sh
cd /opt/crivo
docker compose -f compose.yaml -f infra/compose.beta.yaml exec -it crivo bash
read -r -s -p 'Senha inicial: ' VALIDADOR_SENHA; printf '\n'
export VALIDADOR_SENHA
node apps/servidor/scripts/admin.ts criar-usuario admin@seu-dominio
unset VALIDADOR_SENHA
exit
```

## 4. Provas antes de convidar qualquer pessoa

Isolamento do navegador (metadados, rede privada e host inalcançáveis de
dentro do contêiner; saída pública funcionando; 8080 só no loopback):

```sh
cd /opt/crivo
sudo infra/isolamento-saida.sh aplicar
infra/verificar-isolamento.sh
```

Backup e restauração testada, ainda sem dados reais de convidados:

```sh
sudo infra/backup.sh
sudo infra/restaurar.sh /var/backups/crivo/crivo-dados-<data>.tar.gz.gpg
sudo infra/restaurar.sh /var/backups/crivo/crivo-dados-<data>.tar.gz.gpg --confirmar
```

A primeira chamada só verifica (SHA-256, descriptografia e conteúdo). Depois
da restauração confirmada, a aplicação precisa responder e o login funcionar.
Copie os backups para fora da VM (por exemplo `scp` para a máquina de
operação); backup só na mesma VM não protege contra perda da VM. Retenção
local padrão: 7 cópias.

Auditoria completa de ponta a ponta na VM (página pública autorizada, até 3
páginas), medindo tempo, pico de memória (`docker stats`) e fila. Só depois
disso o beta abre para convidados, com o `basic_auth` ativo. Falha de
isolamento ou acesso indevido a relatórios bloqueia a abertura.

## 5. Operação

- Atualizar: `cd /opt/crivo && infra/deploy.sh`. Voltar versão:
  `infra/deploy.sh <sha-anterior>`. O volume `crivo_dados` não é tocado.
- Suspender novas auditorias numa falha crítica, preservando os dados:
  `docker compose -f compose.yaml -f infra/compose.beta.yaml stop crivo`.
- Logs: `docker compose -f compose.yaml -f infra/compose.beta.yaml logs --tail=100 crivo`,
  `journalctl -u crivo-saude -u crivo-backup` e `/var/log/caddy/crivo.log`.
- Disco: relatórios e backups dividem os 50 GB; o timer de saúde registra o
  uso a cada 5 minutos no journal.
- Abertura pública é decisão separada: remover o `basic_auth`, revisar os
  limites de anônimos e medir uso real dos convidados antes.

## Limites conhecidos

- Servidor e worker/Chromium dividem o mesmo contêiner e namespace de rede;
  o isolamento é por firewall do host (regras `crivo-isolamento`), não por
  processo. A política SSRF da aplicação é a outra camada.
- Sem IPv6 na rede do contêiner; ativar IPv6 exige revisar
  `infra/isolamento-saida.sh` e o DNS antes.
- A conta administrativa não tem redefinição de senha pela interface; a
  recuperação é operacional, pelo utilitário `admin.ts` no contêiner.
