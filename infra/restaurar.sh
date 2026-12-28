#!/usr/bin/env bash
# Restaura um backup do infra/backup.sh no volume de dados do Crivo.
#
# Sem --confirmar, so verifica: confere o SHA-256, descriptografa em memoria
# de arquivo temporario e lista o conteudo. Nada e alterado.
# Com --confirmar: para o conteiner, substitui TODO o conteudo do volume
# pelo backup, devolve a posse ao UID 1001 (pwuser) e religa.
#
# Uso:
#   sudo infra/restaurar.sh /var/backups/crivo/crivo-dados-<data>.tar.gz.gpg
#   sudo infra/restaurar.sh /var/backups/crivo/crivo-dados-<data>.tar.gz.gpg --confirmar
# Variaveis: CRIVO_VOLUME, CRIVO_IMAGEM, CRIVO_CONTAINER, CRIVO_SENHA_ARQUIVO,
#            CRIVO_SAUDE_URL (conferencia apos religar; vazio pula).
set -euo pipefail

ARQUIVO="${1:-}"
CONFIRMAR=0
[ "${2:-}" = "--confirmar" ] && CONFIRMAR=1
VOLUME="${CRIVO_VOLUME:-crivo_dados}"
IMAGEM="${CRIVO_IMAGEM:-crivo-crivo}"
CONTAINER="${CRIVO_CONTAINER:-crivo-crivo-1}"
SENHA_ARQUIVO="${CRIVO_SENHA_ARQUIVO:-/etc/crivo/backup-senha}"
SAUDE_URL="${CRIVO_SAUDE_URL-http://127.0.0.1:8080/estilo.css}"

erro() {
  echo "ERRO: $*" >&2
  exit 1
}

[ -n "$ARQUIVO" ] && [ -f "$ARQUIVO" ] || erro "informe o arquivo .tar.gz.gpg do backup."
command -v docker >/dev/null || erro "docker nao encontrado."
command -v gpg >/dev/null || erro "gpg nao encontrado."
[ -s "$SENHA_ARQUIVO" ] || erro "senha de backup ausente ou vazia em $SENHA_ARQUIVO."

if [ -f "$ARQUIVO.sha256" ]; then
  (cd "$(dirname "$ARQUIVO")" && sha256sum -c "$(basename "$ARQUIVO").sha256")
else
  echo "AVISO: sem arquivo .sha256 ao lado; integridade nao conferida." >&2
fi

TMPDIR_TRABALHO="$(mktemp -d)"
chmod 700 "$TMPDIR_TRABALHO"
PAROU=0
limpar() {
  rm -rf "$TMPDIR_TRABALHO"
  if [ "$PAROU" = 1 ]; then
    docker start "$CONTAINER" >/dev/null || true
  fi
}
trap limpar EXIT

gpg --batch --yes --pinentry-mode loopback \
  --passphrase-file "$SENHA_ARQUIVO" \
  -d -o "$TMPDIR_TRABALHO/dados.tar.gz" "$ARQUIVO"

echo "Conteudo do backup (primeiros itens):"
tar -tzf "$TMPDIR_TRABALHO/dados.tar.gz" | head -20
if ! tar -tzf "$TMPDIR_TRABALHO/dados.tar.gz" | grep -q 'servidor\.db'; then
  echo "AVISO: servidor.db nao aparece no backup; confira antes de confirmar." >&2
fi

if [ "$CONFIRMAR" = 0 ]; then
  echo "Verificacao concluida, nada alterado. Para restaurar de verdade, repita com --confirmar."
  exit 0
fi

docker volume inspect "$VOLUME" >/dev/null 2>&1 || erro "volume $VOLUME nao existe."

if docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  echo "Parando $CONTAINER..."
  docker stop "$CONTAINER" >/dev/null
  PAROU=1
fi

echo "Substituindo o conteudo do volume $VOLUME..."
docker run --rm \
  -v "$VOLUME:/dados" \
  -v "$TMPDIR_TRABALHO:/backup:ro" \
  --entrypoint sh "$IMAGEM" -c '
    set -eu
    rm -rf /dados/* /dados/.[!.]* 2>/dev/null || true
    tar -xzf /backup/dados.tar.gz -C /dados
    chown -R 1001:1001 /dados
  '

if [ "$PAROU" = 1 ]; then
  docker start "$CONTAINER" >/dev/null
  PAROU=0
  echo "Conteiner $CONTAINER religado."
fi

if [ -n "$SAUDE_URL" ]; then
  echo "Conferindo $SAUDE_URL ..."
  for _ in $(seq 1 20); do
    if curl -fsS --max-time 5 "$SAUDE_URL" >/dev/null 2>&1; then
      echo "Aplicacao respondendo apos a restauracao."
      exit 0
    fi
    sleep 3
  done
  erro "aplicacao nao respondeu apos a restauracao; veja docker compose logs crivo."
fi

echo "Restauracao concluida."
