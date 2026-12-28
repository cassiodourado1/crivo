#!/usr/bin/env bash
# Publica (ou volta) uma versao do Crivo na VM do beta.
#
# Uso, dentro do clone em /opt/crivo:
#   infra/deploy.sh              # origin/main
#   infra/deploy.sh <sha>        # versao exata; tambem e o rollback
#
# A infraestrutura operacional vive copiada em /opt/crivo-infra, separada do
# checkout da aplicacao: voltar a aplicacao para um SHA antigo nao apaga os
# scripts que o systemd e este deploy usam. O isolamento de saida e aplicado
# antes de o conteiner subir. Se a versao nova nao responder, o deploy volta
# sozinho para a versao anterior registrada. O volume crivo_dados nao e
# tocado; faca backup antes de atualizar (infra/backup.sh).
# Conferencia sem alterar:  CRIVO_DRY_RUN=1 infra/deploy.sh
set -euo pipefail

REF="${1:-origin/main}"
DRY="${CRIVO_DRY_RUN:-0}"
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
INFRA_DIR="${CRIVO_INFRA_DIR:-/opt/crivo-infra}"
LOCK="${CRIVO_LOCK:-/run/lock/crivo-operacao.lock}"
cd "$RAIZ"

run() {
  if [ "$DRY" = 1 ]; then
    printf '[dry-run] %s\n' "$*"
  else
    "$@"
  fi
}

COMPOSE=(docker compose -f compose.yaml -f "$INFRA_DIR/compose.beta.yaml")

esperar_saude() {
  local i
  for i in $(seq 1 40); do
    if curl -fsS --max-time 5 http://127.0.0.1:8080/estilo.css >/dev/null 2>&1; then
      return 0
    fi
    sleep 3
  done
  return 1
}

publicar() { # <ref>
  run git checkout --detach "$1"
  run "${COMPOSE[@]}" config -q
  run "${COMPOSE[@]}" build crivo
  # Rede e conteiner criados sem iniciar; isolamento antes de liberar.
  run "${COMPOSE[@]}" up --no-start crivo
  if [ "$DRY" = 1 ]; then
    printf '[dry-run] sudo %s/isolamento-saida.sh aplicar\n' "$INFRA_DIR"
  elif [ "$(id -u)" = 0 ]; then
    "$INFRA_DIR/isolamento-saida.sh" aplicar
  else
    sudo "$INFRA_DIR/isolamento-saida.sh" aplicar
  fi
  run "${COMPOSE[@]}" up -d crivo
}

if [ "$DRY" = 0 ]; then
  if [ -n "$(git status --porcelain)" ]; then
    echo "ERRO: arvore com alteracoes locais em $RAIZ. Nada foi publicado." >&2
    git status -sb >&2
    exit 1
  fi
  exec 9>"$LOCK"
  flock -w 600 9 || {
    echo "ERRO: outra operacao (backup/restauracao/deploy) em andamento." >&2
    exit 1
  }
  # Infra operacional atualizada a partir deste checkout, antes da troca.
  mkdir -p "$INFRA_DIR"
  cp -a "$RAIZ/infra/." "$INFRA_DIR/"
  chmod +x "$INFRA_DIR"/*.sh
fi

run git fetch origin
ANTERIOR=""
if [ "$DRY" = 0 ]; then
  ANTERIOR="$(git rev-parse HEAD)"
  printf '%s\n' "$ANTERIOR" >"$INFRA_DIR/versao-anterior"
  echo "Versao atual: $(git log --oneline -1)"
  # Imagem anterior retida para volta manual se o build novo quebrar.
  docker image inspect crivo-crivo:latest >/dev/null 2>&1 &&
    docker tag crivo-crivo:latest crivo-crivo:anterior || true
fi

publicar "$REF"

if [ "$DRY" = 0 ]; then
  echo "Aguardando a aplicacao responder em 127.0.0.1:8080..."
  if esperar_saude; then
    echo "Aplicacao respondendo: $(git log --oneline -1)"
    "${COMPOSE[@]}" ps
  else
    echo "ERRO: versao nova nao respondeu; voltando para $ANTERIOR ..." >&2
    publicar "$ANTERIOR"
    if esperar_saude; then
      echo "Rollback concluido: $(git log --oneline -1)" >&2
    else
      echo "ERRO: rollback tambem nao respondeu; veja docker compose logs crivo." >&2
    fi
    exit 1
  fi
fi

echo "Deploy concluido. Rollback manual: infra/deploy.sh <sha-anterior>."
