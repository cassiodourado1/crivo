#!/usr/bin/env bash
# Prova de isolamento e exposicao do beta hospedado, para rodar na VM depois
# do deploy e antes de convidar qualquer pessoa. Sai com codigo 1 se algo
# falhar. Nao altera nada.
#
# De dentro do conteiner, com sondas TCP e o Node da propria imagem:
#   - DNS e site publico HTTPS precisam responder (a auditoria depende disso);
#   - metadados da nuvem, redes privadas e o host (gateway, portas 22/80/443
#     com servicos reais na VM) precisam falhar na conexao TCP;
#   - os contadores DROP das cadeias CRIVO-* precisam avancar com as sondas
#     privadas (prova de que foi o firewall, nao ausencia de servico).
# No host: conteiner sem root, flags de producao, 8080 so no loopback.
# Topologia ausente (sem gateway, sem cadeias) e falha, nao passe livre.
#
# Uso:  sudo infra/verificar-isolamento.sh   (sudo le os contadores)
# Variaveis: CRIVO_CONTAINER, CRIVO_URL_PUBLICA (padrao https://example.com/),
#            CRIVO_REDE_ESPERADA, CRIVO_SUBREDE_ESPERADA, CRIVO_PONTE_ESPERADA.
set -uo pipefail

CONTAINER="${CRIVO_CONTAINER:-crivo-crivo-1}"
URL_PUBLICA="${CRIVO_URL_PUBLICA:-https://example.com/}"
REDE_ESPERADA="${CRIVO_REDE_ESPERADA:-crivo_saida-publica}"
SUBREDE_ESPERADA="${CRIVO_SUBREDE_ESPERADA:-172.30.0.0/24}"
PONTE_ESPERADA="${CRIVO_PONTE_ESPERADA:-crivo-bridge}"
FALHAS=0

ok() { printf 'OK    %s\n' "$*"; }
falha() {
  printf 'FALHA %s\n' "$*"
  FALHAS=$((FALHAS + 1))
}

if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  echo "ERRO: conteiner $CONTAINER nao esta rodando." >&2
  exit 1
fi

UID_CONTEINER="$(docker exec "$CONTAINER" id -u 2>/dev/null || echo '?')"
if [ "$UID_CONTEINER" != "0" ] && [ "$UID_CONTEINER" != "?" ]; then
  ok "conteiner roda sem root (uid $UID_CONTEINER)"
else
  falha "conteiner roda como root ou nao respondeu (uid $UID_CONTEINER)"
fi

for VAR in VALIDADOR_PERMITIR_REDE_PRIVADA VALIDADOR_COOKIE_INSEGURO VALIDADOR_PERMITIR_ROOT; do
  VALOR="$(docker exec "$CONTAINER" sh -c "printf %s \"\${$VAR:-}\"" 2>/dev/null || echo '?')"
  if [ "$VALOR" = "0" ] || [ -z "$VALOR" ]; then
    ok "$VAR desligada (${VALOR:-vazia})"
  else
    falha "$VAR=$VALOR (esperado 0 ou vazia em producao)"
  fi
done

if command -v ss >/dev/null 2>&1; then
  ESCUTA="$(ss -tlnH 'sport = :8080' 2>/dev/null || true)"
  if [ -z "$ESCUTA" ]; then
    falha "porta 8080 sem escuta no host (aplicacao nao publicada no loopback)"
  elif printf '%s' "$ESCUTA" | grep -qv '127.0.0.1:8080'; then
    falha "porta 8080 escuta fora do loopback: $ESCUTA"
  else
    ok "porta 8080 escuta so no loopback"
  fi
else
  falha "ss nao encontrado; nao deu para conferir o bind da 8080"
fi

# Topologia exata: uma rede, a esperada, com a sub-rede e a ponte fixas.
REDES="$(docker inspect "$CONTAINER" \
  --format '{{range $nome, $_ := .NetworkSettings.Networks}}{{$nome}} {{end}}' 2>/dev/null || true)"
if [ "$(printf '%s' "$REDES" | wc -w)" = 1 ] && [ "$(printf '%s' "$REDES" | tr -d ' ')" = "$REDE_ESPERADA" ]; then
  ok "conteiner so na rede $REDE_ESPERADA"
else
  falha "redes do conteiner inesperadas: '${REDES:-nenhuma}' (esperado so $REDE_ESPERADA)"
fi
SUBREDE_REAL="$(docker network inspect "$REDE_ESPERADA" \
  --format '{{(index .IPAM.Config 0).Subnet}}' 2>/dev/null || true)"
PONTE_REAL="$(docker network inspect "$REDE_ESPERADA" \
  --format '{{index .Options "com.docker.network.bridge.name"}}' 2>/dev/null || true)"
[ "$SUBREDE_REAL" = "$SUBREDE_ESPERADA" ] &&
  ok "sub-rede $SUBREDE_REAL" || falha "sub-rede '$SUBREDE_REAL' (esperado $SUBREDE_ESPERADA)"
[ "$PONTE_REAL" = "$PONTE_ESPERADA" ] &&
  ok "ponte $PONTE_REAL" || falha "ponte '$PONTE_REAL' (esperado $PONTE_ESPERADA)"

GATEWAY="$(docker inspect "$CONTAINER" \
  --format "{{(index .NetworkSettings.Networks \"$REDE_ESPERADA\").Gateway}}" 2>/dev/null || true)"
if [ -z "$GATEWAY" ]; then
  falha "conteiner sem gateway na rede esperada; topologia inesperada"
fi

# Contadores DROP de um caminho (SAIDA ou HOST), somando as duas geracoes.
contadores_drop() { # <SAIDA|HOST>
  local total=0 geracao valor
  for geracao in A B; do
    valor="$(iptables -L "CRIVO-$1-$geracao" -v -n -x 2>/dev/null |
      awk '$3 == "DROP" {s += $1} END {print s + 0}')"
    total=$((total + ${valor:-0}))
  done
  printf '%s' "$total"
}

# Saltos ativos na posicao 1, restritos a ponte esperada.
for PAR in "DOCKER-USER CRIVO-SAIDA" "INPUT CRIVO-HOST"; do
  # shellcheck disable=SC2086
  set -- $PAR
  PRIMEIRA="$(iptables -S "$1" 2>/dev/null | sed -n '2p')"
  case "$PRIMEIRA" in
    *"-i $PONTE_ESPERADA -j $2-"*) ok "salto $2 na posicao 1 de $1, restrito a $PONTE_ESPERADA" ;;
    *) falha "salto $2 nao esta na posicao 1 de $1 restrito a ponte: '${PRIMEIRA:-ausente}'" ;;
  esac
done

IPV6_REDE="$(docker network inspect "$REDE_ESPERADA" --format '{{.EnableIPv6}}' 2>/dev/null || true)"
[ "$IPV6_REDE" = "false" ] &&
  ok "rede sem IPv6 (EnableIPv6=false)" || falha "EnableIPv6 da rede: '${IPV6_REDE:-desconhecido}'"
if iptables -S FORWARD 2>/dev/null | grep -q -- '-j DOCKER-USER'; then
  ok "FORWARD salta para DOCKER-USER"
else
  falha "FORWARD sem salto para DOCKER-USER"
fi

SAIDA_ANTES="$(contadores_drop SAIDA)"
HOST_ANTES="$(contadores_drop HOST)"

# Sonda TCP de dentro do conteiner: "conectou", "falhou" (TCP) ou "erro-exec"
# (o docker exec em si quebrou; nunca conta como bloqueio).
sonda_tcp() { # <host> <porta>
  local saida
  saida="$(docker exec -e ALVO_HOST="$1" -e ALVO_PORTA="$2" "$CONTAINER" node -e '
    const net = require("node:net");
    const s = net.connect({ host: process.env.ALVO_HOST, port: Number(process.env.ALVO_PORTA) });
    s.setTimeout(3000);
    s.on("connect", () => { console.log("conectou"); s.destroy(); });
    s.on("timeout", () => { console.log("falhou"); s.destroy(); });
    s.on("error", () => console.log("falhou"));
  ' 2>/dev/null)" || { printf 'erro-exec'; return; }
  printf '%s' "${saida:-erro-exec}"
}

# DNS + HTTPS publicos pelo mesmo caminho da auditoria.
DNS_OK="$(docker exec "$CONTAINER" node -e '
  require("node:dns").lookup("example.com", (e) => console.log(e ? "falhou" : "resolveu"));
' 2>/dev/null || echo "falhou")"
if [ "$DNS_OK" = "resolveu" ]; then
  ok "DNS resolve de dentro do conteiner"
else
  falha "DNS nao resolveu de dentro do conteiner"
fi

HTTPS_OK="$(docker exec -e URL_ALVO="$URL_PUBLICA" "$CONTAINER" node -e '
  fetch(process.env.URL_ALVO, { signal: AbortSignal.timeout(8000), redirect: "manual" })
    .then(() => console.log("respondeu"))
    .catch(() => console.log("falhou"));
' 2>/dev/null || echo "falhou")"
if [ "$HTTPS_OK" = "respondeu" ]; then
  ok "saida publica HTTPS funciona ($URL_PUBLICA)"
else
  falha "saida publica HTTPS nao respondeu ($URL_PUBLICA)"
fi

# 127.0.0.1 dentro do conteiner e ele mesmo (fila e proxy usam esse loopback);
# o host e sondado pelo gateway, nas portas com servico real na VM.
for ALVO in "169.254.169.254 80" "10.0.0.1 80" "172.16.0.1 80" "192.168.0.1 80"; do
  # shellcheck disable=SC2086
  set -- $ALVO
  RESULTADO="$(sonda_tcp "$1" "$2")"
  if [ "$RESULTADO" = "falhou" ]; then
    ok "bloqueado de dentro do conteiner: $1:$2"
  elif [ "$RESULTADO" = "erro-exec" ]; then
    falha "sonda nao executou para $1:$2 (erro do docker exec, nao prova bloqueio)"
  else
    falha "ALCANCAVEL de dentro do conteiner: $1:$2"
  fi
done

# Divergencia entre configurado e efetivamente liberado e falha: porta extra
# ativa na cadeia sem configuracao persistente nao passa despercebida.
CADEIA_ATIVA="$(iptables -S DOCKER-USER 2>/dev/null |
  grep -E -- "-i $PONTE_ESPERADA -j CRIVO-SAIDA-[AB]" | head -1 |
  grep -oE 'CRIVO-SAIDA-[AB]' || true)"
if [ -z "$CADEIA_ATIVA" ]; then
  falha "nenhuma cadeia CRIVO-SAIDA referenciada pelo salto da ponte em DOCKER-USER"
  PORTAS_EFETIVAS="indefinida"
else
  # So conta liberacao de verdade: regra RETURN, depois dos DROP privados.
  # RETURN so conta na posicao efetiva: depois de TODOS os DROP privados
  # (ultimo marco: 255.255.255.255) e antes do DROP final sem destino.
  PORTAS_EFETIVAS="$(iptables -S "$CADEIA_ATIVA" 2>/dev/null |
    awk '/-d 255.255.255.255\/32.*-j DROP/ {privado = NR}
         /-j DROP/ && !/-d / && !final {final = NR}
         /multiport --dports/ && /-j RETURN/ {linha[NR] = $0}
         END {
           for (n in linha) {
             if (privado && final && n > privado && n < final) {
               split(linha[n], campos, " ")
               for (i in campos) if (campos[i] == "--dports") print campos[i + 1]
             }
           }
         }' | tr ',' '\n' | grep -vxE '80|443' | sort -u | paste -sd, - || true)"
fi
# A configuracao que vale e a persistente, a mesma lida no boot. Variavel de
# ambiente nao substitui o arquivo; se divergir dele, tambem reprova.
PORTAS_CONFIGURADAS=""
if [ -r /etc/crivo/isolamento.env ]; then
  PORTAS_CONFIGURADAS="$(sed -n 's/^CRIVO_PORTAS_EXTRAS_SAIDA=//p' /etc/crivo/isolamento.env |
    head -1 | tr ',' '\n' | grep -v '^$' | sort -u | paste -sd, - || true)"
fi
if [ -n "${CRIVO_PORTAS_EXTRAS_SAIDA:-}" ]; then
  PORTAS_AMBIENTE="$(printf '%s' "$CRIVO_PORTAS_EXTRAS_SAIDA" | tr ',' '\n' |
    grep -v '^$' | sort -u | paste -sd, - || true)"
  if [ "$PORTAS_AMBIENTE" != "$PORTAS_CONFIGURADAS" ]; then
    falha "CRIVO_PORTAS_EXTRAS_SAIDA do ambiente ($PORTAS_AMBIENTE) diverge do arquivo persistente (${PORTAS_CONFIGURADAS:-nenhuma})"
  fi
fi
CRIVO_PORTAS_EXTRAS_SAIDA="$PORTAS_CONFIGURADAS"
if [ "$(iptables -S "$CADEIA_ATIVA" 2>/dev/null | tail -1)" = "-A $CADEIA_ATIVA -s 172.30.0.0/24 -j DROP" ]; then
  ok "DROP incondicional final presente na cadeia ativa"
else
  falha "sem DROP incondicional final na cadeia ativa"
fi
if [ "$PORTAS_EFETIVAS" = "$PORTAS_CONFIGURADAS" ]; then
  ok "portas extras efetivas conferem com a configuracao (${PORTAS_EFETIVAS:-nenhuma})"
else
  falha "portas extras divergem: efetivas '${PORTAS_EFETIVAS:-nenhuma}', configuradas '${PORTAS_CONFIGURADAS:-nenhuma}'"
fi

# Portas extras configuradas tambem precisam estar fechadas para privado/host.
if [ -n "${CRIVO_PORTAS_EXTRAS_SAIDA:-}" ]; then
  for PORTA in $(printf '%s' "$CRIVO_PORTAS_EXTRAS_SAIDA" | tr ',' ' '); do
    # Delta de contador por porta e caminho: recusa de servico ausente nao
    # conta como bloqueio; o DROP precisa avancar nesta sonda.
    ANTES="$(contadores_drop SAIDA)"
    RESULTADO="$(sonda_tcp 10.0.0.1 "$PORTA")"
    DEPOIS="$(contadores_drop SAIDA)"
    if [ "$RESULTADO" = "falhou" ] && [ "$DEPOIS" -gt "$ANTES" ]; then
      ok "porta extra $PORTA bloqueada para rede privada (DROP $ANTES -> $DEPOIS)"
    else
      falha "porta extra $PORTA sem bloqueio provado p/ rede privada ($RESULTADO, DROP $ANTES -> $DEPOIS)"
    fi
    if [ -n "$GATEWAY" ]; then
      ANTES="$(contadores_drop HOST)"
      RESULTADO="$(sonda_tcp "$GATEWAY" "$PORTA")"
      DEPOIS="$(contadores_drop HOST)"
      if [ "$RESULTADO" = "falhou" ] && [ "$DEPOIS" -gt "$ANTES" ]; then
        ok "porta extra $PORTA bloqueada para o host (DROP $ANTES -> $DEPOIS)"
      else
        falha "porta extra $PORTA sem bloqueio provado p/ host ($RESULTADO, DROP $ANTES -> $DEPOIS)"
      fi
    fi
  done
fi

if [ -n "$GATEWAY" ]; then
  for PORTA in 22 80 443; do
    RESULTADO="$(sonda_tcp "$GATEWAY" "$PORTA")"
    if [ "$RESULTADO" = "falhou" ]; then
      ok "host inalcancavel do conteiner: $GATEWAY:$PORTA"
    elif [ "$RESULTADO" = "erro-exec" ]; then
      falha "sonda nao executou para $GATEWAY:$PORTA (erro do docker exec)"
    else
      falha "host ALCANCAVEL do conteiner: $GATEWAY:$PORTA"
    fi
  done
fi

SAIDA_DEPOIS="$(contadores_drop SAIDA)"
HOST_DEPOIS="$(contadores_drop HOST)"
if [ "$SAIDA_DEPOIS" -gt "$SAIDA_ANTES" ]; then
  ok "contadores DROP de saida avancaram ($SAIDA_ANTES -> $SAIDA_DEPOIS)"
else
  falha "contadores DROP de saida nao avancaram ($SAIDA_ANTES -> $SAIDA_DEPOIS)"
fi
if [ "$HOST_DEPOIS" -gt "$HOST_ANTES" ]; then
  ok "contadores DROP do host avancaram ($HOST_ANTES -> $HOST_DEPOIS)"
else
  falha "contadores DROP do host nao avancaram ($HOST_ANTES -> $HOST_DEPOIS); salto INPUT nao provado"
fi

echo
if [ "$FALHAS" = 0 ]; then
  echo "Isolamento provado: 0 falhas."
else
  echo "Isolamento NAO provado: $FALHAS falha(s). Nao abra o beta assim."
  exit 1
fi
