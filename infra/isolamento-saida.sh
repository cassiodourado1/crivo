#!/usr/bin/env bash
# Isolamento de rede de saida do conteiner do Crivo.
#
# O Compose sozinho nao e firewall: a bridge do Docker alcanca o host, redes
# privadas e o servico de metadados da nuvem se nada bloquear. Este script
# instala regras iptables marcadas com "crivo-isolamento":
#
#   DOCKER-USER (trafego encaminhado do conteiner):
#     - bloqueia loopback, RFC1918, link-local (inclui 169.254.169.254,
#       metadados da Oracle), CGNAT, benchmark e faixas reservadas;
#     - libera DNS (53/udp e 53/tcp) e HTTP/HTTPS publicos (80/443);
#     - bloqueia qualquer outra porta de saida.
#   INPUT (conteiner falando com o proprio host):
#     - bloqueia conexoes novas vindas da rede do conteiner (SSH, Caddy e
#       qualquer servico do host ficam inalcancaveis a partir dele).
#   ip6tables: bloqueia encaminhamento para loopback, link-local e ULA
#     (inclui fd00:ec2::254, metadados IPv6). A rede do Compose nao tem IPv6;
#     nao ative IPv6 no Docker sem revisar estas regras.
#
# Uso:  sudo infra/isolamento-saida.sh aplicar|remover|mostrar
# Conferencia sem alterar:  CRIVO_DRY_RUN=1 infra/isolamento-saida.sh aplicar
set -euo pipefail

ACAO="${1:-aplicar}"
REDE="${CRIVO_REDE_DOCKER:-crivo_saida-publica}"
TAG="crivo-isolamento"
DRY="${CRIVO_DRY_RUN:-0}"

run() {
  if [ "$DRY" = 1 ]; then
    printf '[dry-run] %s\n' "$*"
  else
    "$@"
  fi
}

subrede() {
  if [ -n "${CRIVO_SUBREDE:-}" ]; then
    printf '%s' "$CRIVO_SUBREDE"
    return
  fi
  if [ "$DRY" = 1 ]; then
    printf '172.30.0.0/16'
    return
  fi
  docker network inspect "$REDE" \
    --format '{{(index .IPAM.Config 0).Subnet}}' 2>/dev/null || true
}

# Remove todas as regras marcadas de uma cadeia (idempotencia).
limpar_cadeia() {
  local cmd="$1" cadeia="$2"
  if [ "$DRY" = 1 ]; then
    printf '[dry-run] removeria regras %s de %s %s\n' "$TAG" "$cmd" "$cadeia"
    return
  fi
  command -v "$cmd" >/dev/null 2>&1 || return 0
  # -S lista as regras; cada linha "-A CADEIA ..." vira "-D CADEIA ...".
  "$cmd" -S "$cadeia" 2>/dev/null | grep -- "$TAG" | while read -r linha; do
    # shellcheck disable=SC2086
    $cmd ${linha/-A/-D} 2>/dev/null || true
  done || true
}

aplicar() {
  local s
  s="$(subrede)"
  if [ -z "$s" ]; then
    echo "ERRO: rede Docker '$REDE' nao encontrada. Suba a aplicacao (infra/deploy.sh) e rode de novo." >&2
    exit 1
  fi
  echo "Aplicando isolamento para a subrede $s (rede $REDE)."

  limpar_cadeia iptables DOCKER-USER
  limpar_cadeia iptables INPUT
  limpar_cadeia ip6tables DOCKER-USER

  local destino
  for destino in \
    0.0.0.0/8 \
    10.0.0.0/8 \
    100.64.0.0/10 \
    127.0.0.0/8 \
    169.254.0.0/16 \
    172.16.0.0/12 \
    192.0.0.0/24 \
    192.168.0.0/16 \
    198.18.0.0/15 \
    240.0.0.0/4 \
    255.255.255.255/32; do
    run iptables -A DOCKER-USER -s "$s" -d "$destino" \
      -m comment --comment "$TAG" -j DROP
  done

  run iptables -A DOCKER-USER -s "$s" -p udp --dport 53 \
    -m comment --comment "$TAG" -j RETURN
  run iptables -A DOCKER-USER -s "$s" -p tcp --dport 53 \
    -m comment --comment "$TAG" -j RETURN
  run iptables -A DOCKER-USER -s "$s" -p tcp -m multiport --dports 80,443 \
    -m comment --comment "$TAG" -j RETURN
  run iptables -A DOCKER-USER -s "$s" \
    -m comment --comment "$TAG" -j DROP

  run iptables -A INPUT -s "$s" -m conntrack --ctstate NEW \
    -m comment --comment "$TAG" -j DROP

  if [ "$DRY" = 1 ] || command -v ip6tables >/dev/null 2>&1; then
    for destino in ::1/128 fe80::/10 fc00::/7; do
      run ip6tables -A DOCKER-USER -d "$destino" \
        -m comment --comment "$TAG" -j DROP
    done
  fi

  echo "Isolamento aplicado. Prove com infra/verificar-isolamento.sh."
}

remover() {
  limpar_cadeia iptables DOCKER-USER
  limpar_cadeia iptables INPUT
  limpar_cadeia ip6tables DOCKER-USER
  echo "Regras $TAG removidas."
}

mostrar() {
  local cmd cadeia
  for cmd in iptables ip6tables; do
    for cadeia in DOCKER-USER INPUT; do
      echo "== $cmd $cadeia"
      if [ "$DRY" = 1 ]; then
        printf '[dry-run] %s -S %s | grep %s\n' "$cmd" "$cadeia" "$TAG"
      else
        "$cmd" -S "$cadeia" 2>/dev/null | grep -- "$TAG" || echo "(nenhuma regra $TAG)"
      fi
    done
  done
}

case "$ACAO" in
  aplicar) aplicar ;;
  remover) remover ;;
  mostrar) mostrar ;;
  *)
    echo "Uso: $0 aplicar|remover|mostrar" >&2
    exit 2
    ;;
esac
