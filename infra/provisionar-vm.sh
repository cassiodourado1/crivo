#!/usr/bin/env bash
# Prepara uma VM Ubuntu 24.04 ARM64 exclusiva para o Crivo (beta hospedado).
# Idempotente: pode rodar de novo sem duplicar configuracao.
#
# Uso na VM, a partir do clone do repositorio:
#   sudo bash infra/provisionar-vm.sh
# Conferencia sem alterar nada (imprime o que faria):
#   bash infra/provisionar-vm.sh --dry-run
#
# Instala Docker Engine + Compose e Caddy pelos repositorios oficiais, liga
# UFW (22/80/443), fail2ban e atualizacoes automaticas, cria swap, diretorios
# de dados/backup e os timers de backup, saude e isolamento de saida.
# Nao cria conta administrativa, nao aponta DNS e nao sobe a aplicacao:
# isso e o infra/deploy.sh, depois do DNS. Nenhum segredo entra neste script.
set -euo pipefail

DRY=0
[ "${1:-}" = "--dry-run" ] && DRY=1

run() {
  if [ "$DRY" = 1 ]; then
    printf '[dry-run] %s\n' "$*"
  else
    "$@"
  fi
}

# write_file <caminho> <modo>  (conteudo vem do stdin)
write_file() {
  local caminho="$1" modo="$2"
  if [ "$DRY" = 1 ]; then
    printf '[dry-run] escreveria %s (modo %s):\n' "$caminho" "$modo"
    sed 's/^/    /'
  else
    install -m "$modo" /dev/stdin "$caminho"
  fi
}

aviso() { printf 'AVISO: %s\n' "$*" >&2; }
erro() {
  printf 'ERRO: %s\n' "$*" >&2
  exit 1
}

# --- Conferencia do ambiente -------------------------------------------------
ARQ="$(uname -m)"
if [ "$ARQ" != "aarch64" ]; then
  if [ "$DRY" = 1 ]; then
    aviso "arquitetura $ARQ (esperado aarch64); dry-run continua so para conferencia."
  else
    erro "arquitetura $ARQ; este script e para a VM ARM64 (aarch64). Nada foi alterado."
  fi
fi

if [ -r /etc/os-release ]; then
  # shellcheck disable=SC1091
  . /etc/os-release
  if [ "${ID:-}" != "ubuntu" ] || [ "${VERSION_ID:-}" != "24.04" ]; then
    aviso "sistema ${PRETTY_NAME:-desconhecido}; o alvo testado e Ubuntu 24.04."
  fi
fi

if [ "$DRY" = 0 ] && [ "$(id -u)" != 0 ]; then
  erro "rode com sudo: sudo bash infra/provisionar-vm.sh"
fi

export DEBIAN_FRONTEND=noninteractive

# --- Base do sistema ---------------------------------------------------------
run hostnamectl set-hostname crivo-beta
run timedatectl set-timezone America/Sao_Paulo

run apt-get update
run apt-get install -y ca-certificates curl gnupg git jq iptables ufw fail2ban unattended-upgrades

write_file /etc/apt/apt.conf.d/20auto-upgrades 0644 <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF
run dpkg-reconfigure -f noninteractive unattended-upgrades

# Firewall de entrada: SSH e o proxy HTTPS. A aplicacao (8080) fica no
# loopback pelo Compose e nunca e aberta aqui.
run ufw default deny incoming
run ufw default allow outgoing
run ufw allow 22/tcp
run ufw allow 80/tcp
run ufw allow 443/tcp
run ufw --force enable
run systemctl enable --now fail2ban

# Swap de 2 GB como folga para picos do Chromium (a VM tem 12 GB de RAM).
# Convergente: execucao parcial anterior (arquivo sem assinatura, sem ativar
# ou sem fstab) e completada, nao pulada.
TAMANHO_SWAP=0
[ -f /swapfile ] && TAMANHO_SWAP="$(stat -c %s /swapfile)"
if [ "$TAMANHO_SWAP" -lt 2147483648 ]; then
  if [ "$DRY" = 0 ] && grep -q '^/swapfile ' /proc/swaps; then
    aviso "swapfile ativo com menos de 2 GB; nao mexido com ele em uso."
  else
    run rm -f /swapfile
    run fallocate -l 2G /swapfile
  fi
fi
run chmod 600 /swapfile
if [ "$DRY" = 1 ] || [ "$(blkid -o value -s TYPE /swapfile 2>/dev/null)" != "swap" ]; then
  run mkswap /swapfile
fi
if [ "$DRY" = 1 ] || ! grep -q '^/swapfile ' /proc/swaps; then
  run swapon /swapfile
fi
if [ "$DRY" = 0 ] && ! grep -q '^/swapfile ' /etc/fstab; then
  printf '/swapfile none swap sw 0 0\n' >>/etc/fstab
fi
write_file /etc/sysctl.d/60-crivo-swap.conf 0644 <<'EOF'
vm.swappiness=10
EOF
run sysctl -p /etc/sysctl.d/60-crivo-swap.conf

# Teto do journal para nao encher o disco de 50 GB.
run install -d -m 0755 /etc/systemd/journald.conf.d
write_file /etc/systemd/journald.conf.d/crivo.conf 0644 <<'EOF'
[Journal]
SystemMaxUse=500M
EOF
run systemctl restart systemd-journald

# --- Docker Engine + Compose (repositorio oficial) ---------------------------
if [ "$DRY" = 0 ]; then
  install -d -m 0755 /etc/apt/keyrings
  if [ ! -s /etc/apt/keyrings/docker.asc ] ||
    ! grep -q 'BEGIN PGP PUBLIC KEY BLOCK' /etc/apt/keyrings/docker.asc; then
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc
  fi
  # shellcheck disable=SC1091
  . /etc/os-release
  printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu %s stable\n' \
    "$(dpkg --print-architecture)" "${UBUNTU_CODENAME:-noble}" >/etc/apt/sources.list.d/docker.list
else
  printf '[dry-run] configuraria o repositorio oficial do Docker (arch=%s)\n' "$(uname -m)"
fi
run apt-get update
run apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
run systemctl enable --now docker
if id ubuntu >/dev/null 2>&1; then
  run usermod -aG docker ubuntu
fi

# --- Caddy (repositorio oficial) ---------------------------------------------
if [ "$DRY" = 0 ]; then
  if [ ! -s /usr/share/keyrings/caddy-stable-archive-keyring.gpg ]; then
    curl -fsSL 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' |
      gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  fi
  if [ ! -s /etc/apt/sources.list.d/caddy-stable.list ]; then
    curl -fsSL 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' |
      tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  fi
else
  printf '[dry-run] configuraria o repositorio oficial do Caddy\n'
fi
run apt-get update
run apt-get install -y caddy
# O Caddy so emite certificado depois que o DNS apontar para esta VM e o
# Caddyfile final estiver em /etc/caddy/Caddyfile (ver docs/hospedagem-oracle.md).
run systemctl enable caddy

# --- Diretorios --------------------------------------------------------------
run install -d -m 0755 /opt/crivo
run install -d -m 0755 /opt/crivo-infra
run install -d -m 0700 /var/backups/crivo
run install -d -m 0700 /etc/crivo
# Infra operacional separada do checkout da aplicacao (rollback de versao nao
# apaga os scripts do systemd). O deploy mantem esta copia atualizada.
RAIZ_SCRIPT="$(cd "$(dirname "$0")/.." && pwd)"
if [ "$DRY" = 1 ]; then
  printf '[dry-run] cp -a %s/infra/. /opt/crivo-infra/\n' "$RAIZ_SCRIPT"
else
  for arquivo in "$RAIZ_SCRIPT"/infra/*; do
    case "$arquivo" in
      *.sh) install -o root -g root -m 0755 "$arquivo" /opt/crivo-infra/ ;;
      *) install -o root -g root -m 0644 "$arquivo" /opt/crivo-infra/ ;;
    esac
  done
fi

# --- Unidades systemd --------------------------------------------------------
# Isolamento de saida do contêiner: reaplica as regras a cada boot, depois
# que o Docker sobe (a rede do Compose precisa existir; se ainda nao existir,
# o deploy chama o script de novo).
write_file /etc/systemd/system/crivo-isolamento.service 0644 <<'EOF'
[Unit]
Description=Crivo: isolamento de rede de saida do conteiner
After=network-pre.target
Before=docker.service network.target
Wants=network-pre.target

[Service]
Type=oneshot
ExecStart=/opt/crivo-infra/isolamento-saida.sh aplicar
RemainAfterExit=yes

[Install]
WantedBy=multi-user.target
EOF

write_file /etc/systemd/system/crivo-backup.service 0644 <<'EOF'
[Unit]
Description=Crivo: backup criptografado do volume de dados
After=docker.service

[Service]
Type=oneshot
ExecStart=/opt/crivo-infra/backup.sh
EOF

write_file /etc/systemd/system/crivo-backup.timer 0644 <<'EOF'
[Unit]
Description=Crivo: backup diario as 03:30 (America/Sao_Paulo)

[Timer]
OnCalendar=*-*-* 03:30:00 America/Sao_Paulo
Persistent=true

[Install]
WantedBy=timers.target
EOF

# Saude: aplicacao responde no loopback e disco nao esta enchendo.
# Falha aparece no journal (journalctl -u crivo-saude), sem servico externo.
write_file /etc/systemd/system/crivo-saude.service 0644 <<'EOF'
[Unit]
Description=Crivo: verificacao de saude local

[Service]
Type=oneshot
ExecStart=/opt/crivo-infra/saude.sh
EOF

write_file /etc/systemd/system/crivo-saude.timer 0644 <<'EOF'
[Unit]
Description=Crivo: verificacao de saude a cada 5 minutos

[Timer]
OnBootSec=3min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
EOF

# Fail-closed no boot: se o isolamento falhar, o Docker nao sobe e o
# conteiner nao reinicia sem protecao.
run install -d -m 0755 /etc/systemd/system/docker.service.d
write_file /etc/systemd/system/docker.service.d/crivo-isolamento.conf 0644 <<'EOF'
[Unit]
Requires=crivo-isolamento.service
After=crivo-isolamento.service
EOF

run systemctl daemon-reload
run systemctl enable crivo-isolamento.service
# Aplica ja, antes de qualquer conteiner: a sub-rede e fixa, nao depende do
# Docker estar de pe.
run /opt/crivo-infra/isolamento-saida.sh aplicar
run systemctl enable --now crivo-backup.timer crivo-saude.timer

cat <<'EOF'

Provisionamento concluido. Proximos passos (docs/hospedagem-oracle.md):
  1. Apontar o DNS crivo.cassiodourado.tech (registro A) para o IP publico da VM.
  2. Criar a senha de backup:  sudo install -m 600 /dev/null /etc/crivo/backup-senha
     e gravar a senha nesse arquivo (fora do Git, guardar copia no gerenciador).
  3. Clonar o repositorio em /opt/crivo e rodar infra/deploy.sh.
  4. Instalar o Caddyfile (infra/Caddyfile.exemplo), recarregar o Caddy e
     criar a conta administrativa.
  5. Rodar infra/verificar-isolamento.sh e testar uma restauracao de backup
     antes de convidar qualquer pessoa para o beta.
EOF
