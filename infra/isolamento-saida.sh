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
#     - portas TCP extras publicas somente por configuracao explicita do
#       operador (CRIVO_PORTAS_EXTRAS_SAIDA, ex.: 8888 para o caso da PR #97,
#       redirect/meta refresh mesmo host em porta nao padrao); padrao fechado,
#       sem abertura global, e os bloqueios de rede privada vem ANTES, entao
#       porta extra nunca alcanca rede privada/metadata;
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
# Configuracao persistente do operador (sobrevive a deploy e boot); a
# variavel de ambiente, quando presente, prevalece para um teste avulso.
if [ -z "${CRIVO_PORTAS_EXTRAS_SAIDA:-}" ] && [ -r /etc/crivo/isolamento.env ]; then
  CRIVO_PORTAS_EXTRAS_SAIDA="$(sed -n 's/^CRIVO_PORTAS_EXTRAS_SAIDA=//p' /etc/crivo/isolamento.env | head -1)"
fi
PORTAS_EXTRAS="${CRIVO_PORTAS_EXTRAS_SAIDA:-}"

validar_portas_extras() {
  [ -z "$PORTAS_EXTRAS" ] && return 0
  case "$PORTAS_EXTRAS" in
    ,*|*,|*,,*) echo "CRIVO_PORTAS_EXTRAS_SAIDA invalida: lista malformada '$PORTAS_EXTRAS'." >&2; exit 2 ;;
  esac
  local porta total=0
  local IFS=','
  for porta in $PORTAS_EXTRAS; do
    total=$((total + 1))
    case "$porta" in
      ''|*[!0-9]*) echo "CRIVO_PORTAS_EXTRAS_SAIDA invalida: '$porta' nao e porta." >&2; exit 2 ;;
    esac
    if [ "$porta" -lt 1 ] || [ "$porta" -gt 65535 ] || [ "$porta" -eq 53 ] || [ "$porta" -eq 80 ] || [ "$porta" -eq 443 ]; then
      echo "CRIVO_PORTAS_EXTRAS_SAIDA invalida: '$porta' fora de 1-65535 ou ja liberada." >&2; exit 2
    fi
  done
  if [ "$total" -gt 15 ]; then
    echo "CRIVO_PORTAS_EXTRAS_SAIDA invalida: no maximo 15 portas (limite multiport)." >&2; exit 2
  fi
}
validar_portas_extras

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
  # Portas extras autorizadas: depois dos DROP de rede privada acima, logo
  # so alcancam destino publico; sem configuracao, nada muda (padrao fechado).
  if [ -n "$PORTAS_EXTRAS" ]; then
    run iptables -A "$cadeia" -s "$SUBREDE" -p tcp -m multiport --dports "$PORTAS_EXTRAS" -j RETURN
  fi
  run iptables -A "$cadeia" -s "$SUBREDE" -j DROP
}

montar_host() { # <cadeia>
  run iptables -F "$1"
  run iptables -A "$1" -s "$SUBREDE" -m conntrack --ctstate NEW -j DROP
}

# Liga <prefixo>-<nova> na posicao 1 de <pai> (restrito a ponte) e apaga a
# geracao anterior. O salto novo entra primeiro; o antigo so sai depois, entao
# nao ha janela sem protecao nem salto atras de regra alheia.
trocar_salto() { # <cmd> <pai> <prefixo> <nova-geracao>
  local cmd="$1" pai="$2" prefixo="$3" nova="$4" atual
  atual="$(geracao_atual "$cmd" "$pai" "$prefixo")"
  run "$cmd" -I "$pai" 1 -i "$PONTE" -j "$prefixo-$nova"
  if [ -n "$atual" ] && [ "$atual" != "$nova" ] && [ "$DRY" = 0 ]; then
    run "$cmd" -D "$pai" -i "$PONTE" -j "$prefixo-$atual"
    run "$cmd" -F "$prefixo-$atual"
    run "$cmd" -X "$prefixo-$atual"
  fi
}

# Proxima geracao de UMA cadeia, olhando so o salto dela: uma execucao que
# falhou no meio nunca faz a seguinte apagar a cadeia ainda ativa.
proxima_geracao() { # <cmd> <pai> <prefixo>
  if [ "$(geracao_atual "$1" "$2" "$3")" = "A" ]; then printf 'B'; else printf 'A'; fi
}

# Recupera estado interrompido: se as duas geracoes estiverem referenciadas
# (falha entre inserir o salto novo e remover o antigo), mantem o primeiro
# salto, remove os duplicados e apaga a cadeia que ficou sem referencia.
normalizar_saltos() { # <cmd> <pai> <prefixo>
  local cmd="$1" pai="$2" prefixo="$3" saltos primeiro geracao
  [ "$DRY" = 1 ] && return 0
  existe_cadeia "$cmd" "$pai" || return 0
  saltos="$("$cmd" -S "$pai" 2>/dev/null | grep -oE -- "-j $prefixo-[AB]" | sed 's/.*-//' || true)"
  [ "$(printf '%s\n' "$saltos" | grep -c .)" -le 1 ] && return 0
  # Mantem a geracao cuja cadeia tem regras (a vazia e o resto da interrupcao);
  # se as duas tiverem, mantem a do primeiro salto. Apagar o salto descartado
  # nunca abre janela: o salto mantido continua valendo durante a limpeza.
  local regras_a regras_b
  regras_a="$("$cmd" -S "$prefixo-A" 2>/dev/null | grep -c '^-A' || true)"
  regras_b="$("$cmd" -S "$prefixo-B" 2>/dev/null | grep -c '^-A' || true)"
  if [ "${regras_a:-0}" -gt 0 ] && [ "${regras_b:-0}" = 0 ]; then
    primeiro="A"
  elif [ "${regras_b:-0}" -gt 0 ] && [ "${regras_a:-0}" = 0 ]; then
    primeiro="B"
  else
    primeiro="$(printf '%s\n' "$saltos" | head -1)"
  fi
  for geracao in A B; do
    if [ "$geracao" != "$primeiro" ]; then
      while "$cmd" -S "$pai" 2>/dev/null | grep -q -- "-j $prefixo-$geracao"; do
        "$cmd" -D "$pai" -i "$PONTE" -j "$prefixo-$geracao"
      done
      if existe_cadeia "$cmd" "$prefixo-$geracao"; then
        "$cmd" -F "$prefixo-$geracao"
        "$cmd" -X "$prefixo-$geracao"
      fi
    fi
  done
  # Duplicados da propria geracao mantida tambem saem, sobra um salto.
  while [ "$("$cmd" -S "$pai" 2>/dev/null | grep -c -- "-j $prefixo-$primeiro")" -gt 1 ]; do
    "$cmd" -D "$pai" -i "$PONTE" -j "$prefixo-$primeiro"
  done
  echo "Estado interrompido normalizado em $pai ($prefixo-$primeiro mantido)."
}

aplicar() {
  echo "Aplicando isolamento: subrede $SUBREDE, ponte $PONTE, portas extras de saida: ${PORTAS_EXTRAS:-nenhuma}."
  normalizar_saltos iptables DOCKER-USER CRIVO-SAIDA
  normalizar_saltos iptables INPUT CRIVO-HOST
  normalizar_saltos ip6tables DOCKER-USER CRIVO-SAIDA6
  normalizar_saltos ip6tables INPUT CRIVO-HOST6
  local gen_saida gen_host gen_saida6 gen_host6
  gen_saida="$(proxima_geracao iptables DOCKER-USER CRIVO-SAIDA)"
  gen_host="$(proxima_geracao iptables INPUT CRIVO-HOST)"
  gen_saida6="$(proxima_geracao ip6tables DOCKER-USER CRIVO-SAIDA6)"
  gen_host6="$(proxima_geracao ip6tables INPUT CRIVO-HOST6)"

  # Cadeias novas montadas antes de qualquer troca de salto. Geracao e por
  # cadeia: falha no meio nao deixa a proxima execucao apagar cadeia ativa.
  garantir_cadeia iptables "CRIVO-SAIDA-$gen_saida"
  garantir_cadeia iptables "CRIVO-HOST-$gen_host"
  montar_saida "CRIVO-SAIDA-$gen_saida"
  montar_host "CRIVO-HOST-$gen_host"
  garantir_cadeia ip6tables "CRIVO-HOST6-$gen_host6"
  run ip6tables -F "CRIVO-HOST6-$gen_host6"
  run ip6tables -A "CRIVO-HOST6-$gen_host6" -m conntrack --ctstate NEW -j DROP

  # DOCKER-USER pode nao existir se o Docker ainda nao subiu (boot): cria a
  # cadeia e o salto em FORWARD; o Docker preserva o conteudo de DOCKER-USER.
  # Cadeia e salto reconciliados separadamente: interrupcao entre criar a
  # cadeia e inserir o salto nao pode anunciar sucesso desconectado.
  existe_cadeia iptables DOCKER-USER || run iptables -N DOCKER-USER
  if [ "$DRY" = 1 ] || ! iptables -C FORWARD -j DOCKER-USER 2>/dev/null; then
    run iptables -I FORWARD 1 -j DOCKER-USER
  fi
  trocar_salto iptables DOCKER-USER CRIVO-SAIDA "$gen_saida"
  trocar_salto iptables INPUT CRIVO-HOST "$gen_host"
  # INPUT IPv6 independe do Docker: trafego da ponte para o host passa por
  # INPUT mesmo sem cadeia DOCKER-USER IPv6.
  trocar_salto ip6tables INPUT CRIVO-HOST6 "$gen_host6"

  if existe_cadeia ip6tables DOCKER-USER; then
    garantir_cadeia ip6tables "CRIVO-SAIDA6-$gen_saida6"
    run ip6tables -F "CRIVO-SAIDA6-$gen_saida6"
    run ip6tables -A "CRIVO-SAIDA6-$gen_saida6" -j DROP
    trocar_salto ip6tables DOCKER-USER CRIVO-SAIDA6 "$gen_saida6"
  else
    echo "IPv6: sem DOCKER-USER do Docker (sem encaminhamento IPv6 dele); INPUT ja protegido."
  fi

  echo "Isolamento aplicado. Prove com infra/verificar-isolamento.sh."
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
