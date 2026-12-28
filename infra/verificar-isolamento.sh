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
# Variaveis: CRIVO_CONTAINER, CRIVO_URL_PUBLICA (padrao https://example.com/).
set -uo pipefail

CONTAINER="${CRIVO_CONTAINER:-crivo-crivo-1}"
URL_PUBLICA="${CRIVO_URL_PUBLICA:-https://example.com/}"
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

GATEWAY="$(docker inspect "$CONTAINER" \
  --format '{{range .NetworkSettings.Networks}}{{.Gateway}}{{end}}' 2>/dev/null || true)"
if [ -z "$GATEWAY" ]; then
  falha "conteiner sem gateway de rede; topologia inesperada"
fi

# Soma dos contadores DROP das cadeias do Crivo (vazio se nao der para ler).
contadores_drop() {
  local total=0 cadeia valor
  for cadeia in CRIVO-SAIDA-A CRIVO-SAIDA-B CRIVO-HOST-A CRIVO-HOST-B; do
    valor="$(iptables -L "$cadeia" -v -n -x 2>/dev/null |
      awk '$3 == "DROP" {s += $1} END {print s + 0}')"
    total=$((total + ${valor:-0}))
  done
  printf '%s' "$total"
}

CONTADORES_ANTES="$(contadores_drop)"
if [ -z "$CONTADORES_ANTES" ] || ! iptables -S DOCKER-USER 2>/dev/null | grep -q 'CRIVO-SAIDA'; then
  falha "cadeias CRIVO-* nao encontradas em DOCKER-USER (rode com sudo e aplique o isolamento)"
fi

# Sonda TCP de dentro do conteiner: "conectou" ou "falhou".
sonda_tcp() { # <host> <porta>
  docker exec -e ALVO_HOST="$1" -e ALVO_PORTA="$2" "$CONTAINER" node -e '
    const net = require("node:net");
    const s = net.connect({ host: process.env.ALVO_HOST, port: Number(process.env.ALVO_PORTA) });
    s.setTimeout(3000);
    s.on("connect", () => { console.log("conectou"); s.destroy(); });
    s.on("timeout", () => { console.log("falhou"); s.destroy(); });
    s.on("error", () => console.log("falhou"));
  ' 2>/dev/null || echo "falhou"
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
  if [ "$(sonda_tcp "$1" "$2")" = "falhou" ]; then
    ok "bloqueado de dentro do conteiner: $1:$2"
  else
    falha "ALCANCAVEL de dentro do conteiner: $1:$2"
  fi
done

if [ -n "$GATEWAY" ]; then
  for PORTA in 22 80 443; do
    if [ "$(sonda_tcp "$GATEWAY" "$PORTA")" = "falhou" ]; then
      ok "host inalcancavel do conteiner: $GATEWAY:$PORTA"
    else
      falha "host ALCANCAVEL do conteiner: $GATEWAY:$PORTA"
    fi
  done
fi

CONTADORES_DEPOIS="$(contadores_drop)"
if [ -n "$CONTADORES_ANTES" ] && [ -n "$CONTADORES_DEPOIS" ] &&
  [ "$CONTADORES_DEPOIS" -gt "$CONTADORES_ANTES" ]; then
  ok "contadores DROP avancaram com as sondas ($CONTADORES_ANTES -> $CONTADORES_DEPOIS)"
else
  falha "contadores DROP nao avancaram ($CONTADORES_ANTES -> $CONTADORES_DEPOIS); bloqueio nao provado"
fi

echo
if [ "$FALHAS" = 0 ]; then
  echo "Isolamento provado: 0 falhas."
else
  echo "Isolamento NAO provado: $FALHAS falha(s). Nao abra o beta assim."
  exit 1
fi
