#!/usr/bin/env bash
# Backup criptografado do volume de dados do Crivo (SQLite + relatorios).
#
# Para o conteiner por alguns segundos para a copia ser consistente, arquiva
# o volume, criptografa com GPG simetrico (AES256) e grava o SHA-256 ao lado.
# A senha vive fora do Git, em /etc/crivo/backup-senha (modo 600); sem ela o
# backup nao abre, entao guarde copia no gerenciador de senhas.
#
# Uso:  sudo infra/backup.sh        (timer diario: crivo-backup.timer)
# Variaveis: CRIVO_BACKUP_DIR, CRIVO_VOLUME, CRIVO_IMAGEM, CRIVO_CONTAINER,
#            CRIVO_SENHA_ARQUIVO, CRIVO_RETENCAO (quantidade mantida).
set -euo pipefail

DIR="${CRIVO_BACKUP_DIR:-/var/backups/crivo}"
VOLUME="${CRIVO_VOLUME:-crivo_dados}"
IMAGEM="${CRIVO_IMAGEM:-crivo-crivo}"
CONTAINER="${CRIVO_CONTAINER:-crivo-crivo-1}"
SENHA_ARQUIVO="${CRIVO_SENHA_ARQUIVO:-/etc/crivo/backup-senha}"
RETENCAO="${CRIVO_RETENCAO:-7}"

erro() {
  echo "ERRO: $*" >&2
  exit 1
}

command -v docker >/dev/null || erro "docker nao encontrado."
command -v gpg >/dev/null || erro "gpg nao encontrado."
[ -s "$SENHA_ARQUIVO" ] || erro "senha de backup ausente ou vazia em $SENHA_ARQUIVO."
docker volume inspect "$VOLUME" >/dev/null 2>&1 || erro "volume $VOLUME nao existe."

mkdir -p "$DIR"
chmod 700 "$DIR" 2>/dev/null || true

CARIMBO="$(date -u +%Y%m%dT%H%M%SZ)"
BASE="crivo-dados-$CARIMBO"
TMP="$DIR/.$BASE.tar.gz"
SAIDA="$DIR/$BASE.tar.gz.gpg"

PAROU=0
religar() {
  rm -f "$TMP"
  if [ "$PAROU" = 1 ]; then
    docker start "$CONTAINER" >/dev/null
    echo "Conteiner $CONTAINER religado."
  fi
}
trap religar EXIT

if docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  echo "Parando $CONTAINER para copia consistente..."
  docker stop "$CONTAINER" >/dev/null
  PAROU=1
fi

docker run --rm \
  -v "$VOLUME:/dados:ro" \
  -v "$DIR:/backup" \
  --entrypoint tar "$IMAGEM" \
  -czf "/backup/.$BASE.tar.gz" -C /dados .

gpg --batch --yes --pinentry-mode loopback \
  --passphrase-file "$SENHA_ARQUIVO" \
  --symmetric --cipher-algo AES256 \
  -o "$SAIDA" "$TMP"
chmod 600 "$SAIDA"
(cd "$DIR" && sha256sum "$BASE.tar.gz.gpg" >"$BASE.tar.gz.gpg.sha256")
chmod 600 "$SAIDA.sha256"

# Retencao: mantem os $RETENCAO mais recentes deste padrao.
# shellcheck disable=SC2012
ls -1t "$DIR"/crivo-dados-*.tar.gz.gpg 2>/dev/null | tail -n "+$((RETENCAO + 1))" |
  while read -r velho; do
    rm -f "$velho" "$velho.sha256"
    echo "Removido backup antigo: $velho"
  done

echo "Backup gravado: $SAIDA ($(du -h "$SAIDA" | cut -f1))"
echo "Copie para fora da VM (ex.: scp) e teste a restauracao com infra/restaurar.sh."
