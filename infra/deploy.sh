#!/usr/bin/env bash
# Publica (ou volta) uma versao do Crivo na VM do beta. Rodar com sudo: a
# infraestrutura operacional e o lock sao de root, como os timers do systemd.
#
# Uso:
#   sudo /opt/crivo-infra/deploy.sh           # origin/main
#   sudo /opt/crivo-infra/deploy.sh <sha>     # versao exata; tambem e o rollback
#
# A infraestrutura operacional vive em /opt/crivo-infra, separada do checkout
# da aplicacao em /opt/crivo: voltar a aplicacao para um SHA antigo nao apaga
# os scripts que o systemd e este deploy usam. O isolamento de saida e
# aplicado antes de o conteiner subir. Qualquer falha de checkout, build,
# Compose, isolamento ou saude volta para a ultima versao saudavel registrada,
# executando a imagem retida dela (sem reconstruir). O volume crivo_dados nao
# e tocado; faca backup antes de atualizar (infra/backup.sh).
# Conferencia sem alterar:  CRIVO_DRY_RUN=1 infra/deploy.sh
set -euo pipefail

REF="${1:-origin/main}"
DRY="${CRIVO_DRY_RUN:-0}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
if [ -f "$SCRIPT_DIR/../compose.yaml" ]; then
  RAIZ="$(cd "$SCRIPT_DIR/.." && pwd)"
else
  RAIZ="${CRIVO_RAIZ:-/opt/crivo}"
fi
INFRA_DIR="${CRIVO_INFRA_DIR:-/opt/crivo-infra}"
LOCK="${CRIVO_LOCK:-/run/lock/crivo-operacao.lock}"
CONTAINER="${CRIVO_CONTAINER:-crivo-crivo-1}"
cd "$RAIZ"

run() {
  if [ "$DRY" = 1 ]; then
    printf '[dry-run] %s\n' "$*"
  else
    "$@"
  fi
}

COMPOSE=(docker compose -f compose.yaml -f "$INFRA_DIR/compose.beta.yaml")

# Prontidao de verdade: HTTP responde, SQLite abre e consulta dentro do
# conteiner, e a imagem em execucao e a da versao esperada.
esperar_saude() { # <sha-esperado>
  local i imagem
  for i in $(seq 1 40); do
    imagem="$(docker inspect -f '{{.Config.Image}}' "$CONTAINER" 2>/dev/null || true)"
    if [ "$imagem" = "crivo-crivo:${1:0:12}" ] &&
      curl -fsS --max-time 5 http://127.0.0.1:8080/estilo.css >/dev/null 2>&1 &&
      docker exec "$CONTAINER" node -e '
        const { DatabaseSync } = require("node:sqlite");
        const db = new DatabaseSync("/dados/servidor.db", { readOnly: true });
        db.prepare("SELECT count(*) AS n FROM usuarios").get();
      ' >/dev/null 2>&1; then
      return 0
    fi
    sleep 3
  done
  return 1
}

aplicar_isolamento() {
  if [ "$DRY" = 1 ]; then
    printf '[dry-run] %s/isolamento-saida.sh aplicar\n' "$INFRA_DIR"
  else
    "$INFRA_DIR/isolamento-saida.sh" aplicar
  fi
}

publicar() { # <ref> ; imprime o SHA publicado
  run git checkout --detach "$1" >&2
  local sha
  sha="$(git rev-parse HEAD)"
  run "${COMPOSE[@]}" config -q >&2
  run "${COMPOSE[@]}" build crivo >&2
  run docker tag crivo-crivo:latest "crivo-crivo:${sha:0:12}" >&2
  # Rede e conteiner criados sem iniciar; isolamento antes de liberar.
  run "${COMPOSE[@]}" up --no-start crivo >&2
  aplicar_isolamento >&2
  # Sobe a imagem exata desta versao, nao um latest que possa ter mudado.
  CRIVO_IMAGEM="crivo-crivo:${sha:0:12}" run "${COMPOSE[@]}" up -d --no-build crivo >&2
  printf '%s' "$sha"
}

voltar() { # <sha-saudavel>
  echo "Voltando para a versao saudavel $1 com a imagem retida..." >&2
  run git checkout --detach "$1" >&2
  run "${COMPOSE[@]}" up --no-start crivo >&2
  aplicar_isolamento >&2
  CRIVO_IMAGEM="crivo-crivo:${1:0:12}" run "${COMPOSE[@]}" up -d --no-build crivo >&2
}

if [ "$DRY" = 0 ]; then
  [ "$(id -u)" = 0 ] || {
    echo "ERRO: rode com sudo (infra e lock sao de root)." >&2
    exit 1
  }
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
  # Infra operacional instalada com dono e modos explicitos: o systemd a
  # executa como root, entao nada aqui pode ser gravavel pelo usuario ubuntu.
  install -d -o root -g root -m 0755 "$INFRA_DIR"
  for arquivo in "$RAIZ"/infra/*; do
    case "$arquivo" in
      *.sh) install -o root -g root -m 0755 "$arquivo" "$INFRA_DIR/" ;;
      *) install -o root -g root -m 0644 "$arquivo" "$INFRA_DIR/" ;;
    esac
  done
fi

run git fetch origin

ANTERIOR=""
if [ "$DRY" = 0 ]; then
  if [ -s "$INFRA_DIR/versao-saudavel" ]; then
    ANTERIOR="$(cat "$INFRA_DIR/versao-saudavel")"
  elif docker image inspect crivo-crivo:latest >/dev/null 2>&1; then
    ANTERIOR="$(git rev-parse HEAD)"
  fi
  if [ -n "$ANTERIOR" ]; then
    echo "Ultima versao saudavel registrada: $ANTERIOR"
    # Imagem da versao saudavel retida com a tag do SHA, se ainda nao houver.
    docker image inspect "crivo-crivo:${ANTERIOR:0:12}" >/dev/null 2>&1 ||
      docker tag crivo-crivo:latest "crivo-crivo:${ANTERIOR:0:12}" || true
  else
    echo "Primeira instalacao: nenhuma versao anterior registrada."
  fi
fi

if ! SHA_NOVO="$(publicar "$REF")"; then
  echo "ERRO: publicacao de $REF falhou." >&2
  if [ -n "$ANTERIOR" ] && [ "$DRY" = 0 ]; then
    voltar "$ANTERIOR" && esperar_saude "$ANTERIOR" &&
      echo "Rollback concluido para $ANTERIOR." >&2 ||
      echo "ERRO: rollback tambem falhou; veja docker compose logs crivo." >&2
  fi
  exit 1
fi

if [ "$DRY" = 0 ]; then
  echo "Aguardando prontidao (HTTP + SQLite + imagem $SHA_NOVO)..."
  if esperar_saude "$SHA_NOVO"; then
    printf '%s\n' "$SHA_NOVO" >"$INFRA_DIR/versao-saudavel"
    chmod 644 "$INFRA_DIR/versao-saudavel"
    echo "Aplicacao pronta: $(git log --oneline -1)"
    "${COMPOSE[@]}" ps
  else
    echo "ERRO: versao nova nao ficou pronta." >&2
    if [ -n "$ANTERIOR" ]; then
      voltar "$ANTERIOR" && esperar_saude "$ANTERIOR" &&
        echo "Rollback concluido para $ANTERIOR." >&2 ||
        echo "ERRO: rollback tambem nao ficou pronto; veja docker compose logs crivo." >&2
    else
      "${COMPOSE[@]}" stop crivo || true
      echo "Primeira instalacao sem versao anterior: servico parado, nada exposto." >&2
    fi
    exit 1
  fi
fi

echo "Deploy concluido. Rollback manual: sudo /opt/crivo-infra/deploy.sh <sha-anterior>."
