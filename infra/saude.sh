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
    read -r SHA_SAUDAVEL ID_ESPERADO _REF <"$VERSAO_ARQUIVO" || true
    ID_REAL="$(docker inspect -f '{{.Image}}' "$CONTAINER" 2>/dev/null || true)"
    if [ -n "${ID_ESPERADO:-}" ] && [ "$ID_REAL" = "$ID_ESPERADO" ]; then
      echo "imagem em execucao e a da versao saudavel $SHA_SAUDAVEL"
    else
      echo "FALHA: imagem $ID_REAL, esperado $ID_ESPERADO (versao $SHA_SAUDAVEL)" >&2
      FALHAS=$((FALHAS + 1))
    fi
  else
    echo "FALHA: registro de versao saudavel ausente ($VERSAO_ARQUIVO)" >&2
    FALHAS=$((FALHAS + 1))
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
