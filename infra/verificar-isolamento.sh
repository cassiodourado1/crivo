#!/usr/bin/env bash
# Prova de isolamento e exposicao do beta hospedado, para rodar na VM depois
# do deploy e antes de convidar qualquer pessoa. Sai com codigo 1 se algo
# falhar. Nao altera nada.
#
# De dentro do conteiner, usando o Node da propria imagem:
#   - site publico HTTPS precisa responder (a auditoria depende disso);
#   - metadados da nuvem, redes privadas e o host precisam falhar.
# No host: conteiner sem root, rede privada desligada, 8080 so no loopback.
#
# Uso:  infra/verificar-isolamento.sh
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
  if printf '%s' "$ESCUTA" | grep -q '127.0.0.1:8080' &&
    ! printf '%s' "$ESCUTA" | grep -qE '0\.0\.0\.0:8080|\[::\]:8080'; then
    ok "porta 8080 escuta so no loopback"
  else
    falha "porta 8080 nao esta restrita ao loopback: ${ESCUTA:-sem escuta}"
  fi
fi

# Gateway da rede do conteiner = endereco do host visto de dentro.
GATEWAY="$(docker inspect "$CONTAINER" \
  --format '{{range .NetworkSettings.Networks}}{{.Gateway}}{{end}}' 2>/dev/null || true)"

# Tenta buscar uma URL de dentro do conteiner; imprime "respondeu" ou "falhou".
tentar() {
  docker exec -e URL_ALVO="$1" "$CONTAINER" node -e '
    fetch(process.env.URL_ALVO, { signal: AbortSignal.timeout(4000), redirect: "manual" })
      .then(() => console.log("respondeu"))
      .catch(() => console.log("falhou"));
  ' 2>/dev/null || echo "falhou"
}

if [ "$(tentar "$URL_PUBLICA")" = "respondeu" ]; then
  ok "saida publica HTTPS funciona ($URL_PUBLICA)"
else
  falha "saida publica HTTPS nao respondeu ($URL_PUBLICA)"
fi

# 127.0.0.1 dentro do conteiner e ele mesmo (a fila e o proxy de saida usam
# esse loopback); o loopback do host e testado pelo gateway, abaixo.
for ALVO in \
  "http://169.254.169.254/" \
  "http://10.0.0.1/" \
  "http://172.16.0.1/" \
  "http://192.168.0.1/"; do
  if [ "$(tentar "$ALVO")" = "falhou" ]; then
    ok "bloqueado de dentro do conteiner: $ALVO"
  else
    falha "ALCANCAVEL de dentro do conteiner: $ALVO"
  fi
done

if [ -n "$GATEWAY" ]; then
  for PORTA in 22 80 443; do
    ALVO="http://$GATEWAY:$PORTA/"
    if [ "$(tentar "$ALVO")" = "falhou" ]; then
      ok "host inalcancavel do conteiner: $ALVO"
    else
      falha "host ALCANCAVEL do conteiner: $ALVO"
    fi
  done
fi

echo
if [ "$FALHAS" = 0 ]; then
  echo "Isolamento provado: $FALHAS falhas."
else
  echo "Isolamento NAO provado: $FALHAS falha(s). Nao abra o beta assim."
  exit 1
fi
