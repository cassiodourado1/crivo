#!/usr/bin/env bash
# Publica (ou volta) uma versao do Crivo na VM do beta.
#
# Uso, dentro do clone em /opt/crivo:
#   infra/deploy.sh              # origin/main
#   infra/deploy.sh <sha>        # versao exata; tambem e o rollback
#
# O volume crivo_dados (SQLite + relatorios) nao e tocado. Apos subir,
# reaplica o isolamento de saida e confere a saude no loopback.
# Conferencia sem alterar:  CRIVO_DRY_RUN=1 infra/deploy.sh
set -euo pipefail

REF="${1:-origin/main}"
DRY="${CRIVO_DRY_RUN:-0}"
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
cd "$RAIZ"

run() {
  if [ "$DRY" = 1 ]; then
    printf '[dry-run] %s\n' "$*"
  else
    "$@"
  fi
}

COMPOSE=(docker compose -f compose.yaml -f infra/compose.beta.yaml)

if [ "$DRY" = 0 ]; then
  if [ -n "$(git status --porcelain)" ]; then
    echo "ERRO: arvore com alteracoes locais em $RAIZ. Nada foi publicado." >&2
    git status -sb >&2
    exit 1
  fi
fi

run git fetch origin
run git checkout --detach "$REF"
if [ "$DRY" = 0 ]; then
  echo "Versao: $(git log --oneline -1)"
fi

run "${COMPOSE[@]}" config -q
run "${COMPOSE[@]}" build crivo
run "${COMPOSE[@]}" up -d crivo

if [ "$DRY" = 0 ]; then
  echo "Aguardando a aplicacao responder em 127.0.0.1:8080..."
  for _ in $(seq 1 40); do
    if curl -fsS --max-time 5 http://127.0.0.1:8080/estilo.css >/dev/null 2>&1; then
      break
    fi
    sleep 3
  done
  curl -fsS --max-time 5 http://127.0.0.1:8080/estilo.css >/dev/null
  echo "Aplicacao respondendo no loopback."
  "${COMPOSE[@]}" ps
fi

# A rede do Compose pode ter sido recriada; as regras acompanham a subrede.
if [ "$DRY" = 1 ]; then
  printf '[dry-run] sudo %s/infra/isolamento-saida.sh aplicar\n' "$RAIZ"
elif [ "$(id -u)" = 0 ]; then
  "$RAIZ/infra/isolamento-saida.sh" aplicar
else
  sudo "$RAIZ/infra/isolamento-saida.sh" aplicar
fi

echo "Deploy concluido. Rollback: infra/deploy.sh <sha-anterior>."
