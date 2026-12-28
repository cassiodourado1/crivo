#!/usr/bin/env bash
# Isolamento de rede de saida do conteiner do Crivo.
#
# O Compose sozinho nao e firewall: a bridge do Docker alcanca o host, redes
# privadas e o servico de metadados da nuvem se nada bloquear. A sub-rede e a
# ponte sao fixas (infra/compose.beta.yaml: 172.30.0.0/24, ponte crivo-bridge),
# entao as regras podem ser instaladas ANTES de o Docker e o conteiner subirem
# e continuam valendo no boot. As regras vivem em cadeias proprias ligadas na
# posicao 1 de DOCKER-USER e INPUT, restritas a ponte do Crivo:
#
#   CRIVO-SAIDA (trafego encaminhado do conteiner):
#     - bloqueia loopback, RFC1918, link-local (inclui 169.254.169.254,
#       metadados da Oracle), CGNAT, benchmark e faixas reservadas;
#     - libera DNS (53/udp e 53/tcp) e HTTP/HTTPS publicos (80/443);
#     - bloqueia qualquer outra porta de saida.
#   CRIVO-HOST (conteiner falando com o proprio host):
#     - bloqueia conexoes novas vindas da ponte (SSH, Caddy e qualquer
#       servico do host ficam inalcancaveis a partir do conteiner).
#   IPv6: se o Docker tiver cadeia DOCKER-USER IPv6, todo o trafego IPv6 da
#     ponte e bloqueado (a rede do Compose nao tem IPv6; nao ative sem revisar).
#
# Reaplicar nao abre janela: a nova geracao de cadeias e montada ao lado e o
# salto e trocado de uma vez; a geracao antiga so e apagada depois.
#
# Uso:  sudo infra/isolamento-saida.sh aplicar|remover|mostrar
# Conferencia sem alterar:  CRIVO_DRY_RUN=1 infra/isolamento-saida.sh aplicar
set -euo pipefail

ACAO="${1:-aplicar}"
SUBREDE="${CRIVO_SUBREDE:-172.30.0.0/24}"
PONTE="${CRIVO_PONTE:-crivo-bridge}"
DRY="${CRIVO_DRY_RUN:-0}"

run() {
  if [ "$DRY" = 1 ]; then
    printf '[dry-run] %s\n' "$*"
  else
    "$@"
  fi
}

existe_cadeia() { # <iptables|ip6tables> <cadeia>
  [ "$DRY" = 1 ] && return 1
  "$1" -S "$2" >/dev/null 2>&1
}

garantir_cadeia() { # <cmd> <cadeia>
  existe_cadeia "$1" "$2" || run "$1" -N "$2"
}

# Qual geracao esta ligada hoje num salto? Imprime A, B ou vazio.
geracao_atual() { # <cmd> <cadeia-pai> <prefixo>
  [ "$DRY" = 1 ] && return 0
  "$1" -S "$2" 2>/dev/null | grep -oE -- "-j $3-[AB]" | head -1 | sed 's/.*-//' || true
}

montar_saida() { # <cadeia>
  local cadeia="$1" destino
  run iptables -F "$cadeia"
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
    run iptables -A "$cadeia" -s "$SUBREDE" -d "$destino" -j DROP
  done
  run iptables -A "$cadeia" -s "$SUBREDE" -p udp --dport 53 -j RETURN
  run iptables -A "$cadeia" -s "$SUBREDE" -p tcp --dport 53 -j RETURN
  run iptables -A "$cadeia" -s "$SUBREDE" -p tcp -m multiport --dports 80,443 -j RETURN
  run iptables -A "$cadeia" -s "$SUBREDE" -j DROP
}

montar_host() { # <cadeia>
  run iptables -F "$1"
  run iptables -A "$1" -s "$SUBREDE" -m conntrack --ctstate NEW -j DROP
}

# Liga <prefixo>-<nova> na posicao 1 de <pai> (restrito a ponte) e apaga a
# geracao anterior. A troca do salto e uma operacao so (-R ou -I).
trocar_salto() { # <cmd> <pai> <prefixo> <nova-geracao>
  local cmd="$1" pai="$2" prefixo="$3" nova="$4" atual posicao
  atual="$(geracao_atual "$cmd" "$pai" "$prefixo")"
  if [ -n "$atual" ] && [ "$DRY" = 0 ]; then
    posicao="$("$cmd" -S "$pai" | grep -n -- "-j $prefixo-$atual" | head -1 | cut -d: -f1)"
    # -S lista a politica na linha 1; a posicao da regra e linha-1.
    run "$cmd" -R "$pai" "$((posicao - 1))" -i "$PONTE" -j "$prefixo-$nova"
    run "$cmd" -F "$prefixo-$atual"
    run "$cmd" -X "$prefixo-$atual"
  else
    run "$cmd" -I "$pai" 1 -i "$PONTE" -j "$prefixo-$nova"
  fi
}

aplicar() {
  echo "Aplicando isolamento: subrede $SUBREDE, ponte $PONTE."
  local atual nova
  atual="$(geracao_atual iptables DOCKER-USER CRIVO-SAIDA)"
  if [ "$atual" = "A" ]; then nova="B"; else nova="A"; fi

  # Cadeias novas montadas antes de qualquer troca de salto.
  garantir_cadeia iptables "CRIVO-SAIDA-$nova"
  garantir_cadeia iptables "CRIVO-HOST-$nova"
  montar_saida "CRIVO-SAIDA-$nova"
  montar_host "CRIVO-HOST-$nova"

  # DOCKER-USER pode nao existir se o Docker ainda nao subiu (boot): cria a
  # cadeia e o salto em FORWARD; o Docker preserva o conteudo de DOCKER-USER.
  if ! existe_cadeia iptables DOCKER-USER; then
    run iptables -N DOCKER-USER
    run iptables -I FORWARD 1 -j DOCKER-USER
  fi
  trocar_salto iptables DOCKER-USER CRIVO-SAIDA "$nova"
  trocar_salto iptables INPUT CRIVO-HOST "$nova"

  # IPv6 explicito: sem cadeia do Docker nao ha encaminhamento IPv6 dele;
  # com cadeia, a ponte inteira fica bloqueada em IPv6.
  if existe_cadeia ip6tables DOCKER-USER; then
    garantir_cadeia ip6tables "CRIVO-SAIDA6-$nova"
    garantir_cadeia ip6tables "CRIVO-HOST6-$nova"
    run ip6tables -F "CRIVO-SAIDA6-$nova"
    run ip6tables -A "CRIVO-SAIDA6-$nova" -j DROP
    run ip6tables -F "CRIVO-HOST6-$nova"
    run ip6tables -A "CRIVO-HOST6-$nova" -m conntrack --ctstate NEW -j DROP
    trocar_salto ip6tables DOCKER-USER CRIVO-SAIDA6 "$nova"
    trocar_salto ip6tables INPUT CRIVO-HOST6 "$nova"
  else
    echo "IPv6: sem cadeia DOCKER-USER do Docker; nada a bloquear (rede sem IPv6)."
  fi

  echo "Isolamento aplicado (geracao $nova). Prove com infra/verificar-isolamento.sh."
}

remover() {
  local cmd pai prefixo geracao
  for cmd in iptables ip6tables; do
    for pai in DOCKER-USER INPUT; do
      existe_cadeia "$cmd" "$pai" || continue
      # Remove saltos para as cadeias do Crivo, um a um.
      while [ "$DRY" = 0 ] && "$cmd" -S "$pai" 2>/dev/null | grep -qE -- '-j CRIVO-(SAIDA|HOST)6?-[AB]'; do
        local linha
        linha="$("$cmd" -S "$pai" | grep -E -- '-j CRIVO-(SAIDA|HOST)6?-[AB]' | head -1)"
        # shellcheck disable=SC2086
        $cmd ${linha/-A/-D}
      done
      [ "$DRY" = 1 ] && printf '[dry-run] removeria saltos CRIVO-* de %s %s\n' "$cmd" "$pai"
    done
    for prefixo in CRIVO-SAIDA CRIVO-HOST CRIVO-SAIDA6 CRIVO-HOST6; do
      for geracao in A B; do
        if existe_cadeia "$cmd" "$prefixo-$geracao"; then
          run "$cmd" -F "$prefixo-$geracao"
          run "$cmd" -X "$prefixo-$geracao"
        fi
      done
    done
  done
  echo "Isolamento removido."
}

mostrar() {
  local cmd cadeia
  for cmd in iptables ip6tables; do
    for cadeia in FORWARD DOCKER-USER INPUT CRIVO-SAIDA-A CRIVO-SAIDA-B CRIVO-HOST-A CRIVO-HOST-B; do
      if existe_cadeia "$cmd" "$cadeia"; then
        echo "== $cmd $cadeia"
        if [ "$cadeia" = "FORWARD" ] || [ "$cadeia" = "DOCKER-USER" ] || [ "$cadeia" = "INPUT" ]; then
          "$cmd" -S "$cadeia" | grep -E 'CRIVO|DOCKER-USER' || echo "(sem saltos do Crivo)"
        else
          "$cmd" -L "$cadeia" -v -n -x --line-numbers
        fi
      fi
    done
  done
  [ "$DRY" = 1 ] && echo "[dry-run] mostraria cadeias e contadores CRIVO-*"
  return 0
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
