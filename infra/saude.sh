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
  if docker exec "$CONTAINER" node -e '
      const { DatabaseSync } = require("node:sqlite");
      const db = new DatabaseSync("/dados/servidor.db", { readOnly: true });
      db.prepare("SELECT count(*) AS n FROM usuarios").get();
    ' >/dev/null 2>&1; then
    echo "SQLite abre e consulta dentro do conteiner"
  else
    echo "FALHA: SQLite nao consultavel dentro do conteiner" >&2
    FALHAS=$((FALHAS + 1))
  fi
  VERSAO_ARQUIVO="${CRIVO_VERSAO_ARQUIVO:-/opt/crivo-infra/versao-saudavel}"
  if [ -s "$VERSAO_ARQUIVO" ]; then
    ESPERADA="crivo-crivo:$(cut -c1-12 "$VERSAO_ARQUIVO")"
    REAL="$(docker inspect -f '{{.Config.Image}}' "$CONTAINER" 2>/dev/null || true)"
    if [ "$REAL" = "$ESPERADA" ]; then
      echo "imagem em execucao e a da versao saudavel ($REAL)"
    else
      echo "FALHA: imagem $REAL, esperado $ESPERADA" >&2
      FALHAS=$((FALHAS + 1))
    fi
  fi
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
