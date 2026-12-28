#!/usr/bin/env bash
# Verificacao de saude local do beta (timer crivo-saude, a cada 5 minutos).
# Falha aparece no journal: journalctl -u crivo-saude.
set -uo pipefail

CONTAINER="${CRIVO_CONTAINER:-crivo-crivo-1}"
LIMITE_DISCO="${CRIVO_LIMITE_DISCO:-85}"
FALHAS=0

if curl -fsS --max-time 10 http://127.0.0.1:8080/estilo.css >/dev/null 2>&1; then
  echo "aplicacao responde no loopback"
else
  echo "FALHA: aplicacao nao responde em 127.0.0.1:8080" >&2
  FALHAS=$((FALHAS + 1))
fi

if docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$CONTAINER"; then
  echo "conteiner $CONTAINER rodando"
else
  echo "FALHA: conteiner $CONTAINER nao esta rodando" >&2
  FALHAS=$((FALHAS + 1))
fi

USO_DISCO="$(df -P / | tail -1 | awk '{gsub(/%/, "", $5); print $5}')"
echo "disco / em ${USO_DISCO}% (limite ${LIMITE_DISCO}%), mem livre $(free -m | awk '/Mem:/{print $7}') MB"
if [ "${USO_DISCO:-100}" -ge "$LIMITE_DISCO" ]; then
  echo "FALHA: disco acima de ${LIMITE_DISCO}%" >&2
  FALHAS=$((FALHAS + 1))
fi

[ "$FALHAS" = 0 ] || exit 1
echo "saude ok"
