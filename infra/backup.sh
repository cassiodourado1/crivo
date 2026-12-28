#!/usr/bin/env bash
# Backup criptografado do volume de dados do Crivo (SQLite + relatorios).
#
# Para o conteiner por alguns segundos para a copia ser consistente, arquiva
# o volume, criptografa com GPG simetrico (AES256) e publica o par
# .tar.gz.gpg + .sha256 de uma vez (temporarios privados ate o fim; falha no
# meio nao deixa arquivo com cara de backup valido). A senha vive fora do Git,
# em /etc/crivo/backup-senha (modo 600); sem ela o backup nao abre, entao
# guarde copia no gerenciador de senhas e copie os backups para fora da VM.
#
# Uso:  sudo infra/backup.sh        (timer diario: crivo-backup.timer)
# Variaveis: CRIVO_BACKUP_DIR, CRIVO_VOLUME, CRIVO_IMAGEM, CRIVO_CONTAINER,
#            CRIVO_SENHA_ARQUIVO, CRIVO_RETENCAO (pares completos mantidos).
set -euo pipefail

DIR="${CRIVO_BACKUP_DIR:-/var/backups/crivo}"
VOLUME="${CRIVO_VOLUME:-crivo_dados}"
IMAGEM="${CRIVO_IMAGEM:-crivo-crivo}"
CONTAINER="${CRIVO_CONTAINER:-crivo-crivo-1}"
SENHA_ARQUIVO="${CRIVO_SENHA_ARQUIVO:-/etc/crivo/backup-senha}"
RETENCAO="${CRIVO_RETENCAO:-7}"
LOCK="${CRIVO_LOCK:-/run/lock/crivo-operacao.lock}"

erro() {
  echo "ERRO: $*" >&2
  exit 1
}

command -v docker >/dev/null || erro "docker nao encontrado."
command -v gpg >/dev/null || erro "gpg nao encontrado."
command -v flock >/dev/null || erro "flock nao encontrado."
[ -s "$SENHA_ARQUIVO" ] || erro "senha de backup ausente ou vazia em $SENHA_ARQUIVO."
case "$RETENCAO" in
  '' | *[!0-9]*) erro "CRIVO_RETENCAO invalida: $RETENCAO" ;;
esac
[ "${#RETENCAO}" -le 3 ] && [ "$((10#$RETENCAO))" -ge 1 ] || erro "CRIVO_RETENCAO invalida: $RETENCAO"
docker volume inspect "$VOLUME" >/dev/null 2>&1 || erro "volume $VOLUME nao existe."

# Uma operacao por vez: backup, restauracao e deploy compartilham o lock.
exec 9>"$LOCK"
flock -w 600 9 || erro "outra operacao (backup/restauracao/deploy) em andamento."

mkdir -p "$DIR"
chmod 700 "$DIR" 2>/dev/null || true

LIVRE_KB="$(df -Pk "$DIR" | tail -1 | awk '{print $4}')"
[ "${LIVRE_KB:-0}" -gt 1048576 ] || erro "menos de 1 GB livre em $DIR; backup nao iniciado."

CARIMBO="$(date -u +%Y%m%dT%H%M%SZ)"
BASE="crivo-dados-$CARIMBO"
TMP_TAR="$DIR/.$BASE.tar.gz"
TMP_GPG="$DIR/.$BASE.tar.gz.gpg"
TMP_SHA="$DIR/.$BASE.tar.gz.gpg.sha256"
SAIDA="$DIR/$BASE.tar.gz.gpg"

PAROU=0
limpar() {
  rm -f "$TMP_TAR" "$TMP_GPG" "$TMP_SHA"
  if [ "$PAROU" = 1 ]; then
    docker start "$CONTAINER" >/dev/null
    echo "Conteiner $CONTAINER religado."
  fi
}
trap limpar EXIT

if docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  echo "Parando $CONTAINER para copia consistente..."
  docker stop "$CONTAINER" >/dev/null
  PAROU=1
fi

docker run --rm --network none \
  -v "$VOLUME:/dados:ro" \
  -v "$DIR:/backup" \
  --entrypoint tar "$IMAGEM" \
  -czf "/backup/.$BASE.tar.gz" -C /dados .

gpg --batch --yes --pinentry-mode loopback \
  --passphrase-file "$SENHA_ARQUIVO" \
  --symmetric --cipher-algo AES256 \
  -o "$TMP_GPG" "$TMP_TAR"
chmod 600 "$TMP_GPG"
(cd "$DIR" && sha256sum ".$BASE.tar.gz.gpg" | sed "s|\.$BASE|$BASE|" >".$BASE.tar.gz.gpg.sha256")
chmod 600 "$TMP_SHA"

# Publicacao: par primeiro, marcador .ok por ultimo. Consumidor so aceita
# backup com marcador; interrupcao no meio nao deixa copia com cara de valida.
mv "$TMP_GPG" "$SAIDA"
mv "$TMP_SHA" "$SAIDA.sha256"
rm -f "$TMP_TAR"
printf '%s\n' "$BASE" >"$DIR/.$BASE.ok"
chmod 600 "$DIR/.$BASE.ok"
mv "$DIR/.$BASE.ok" "$SAIDA.ok"

# Retencao: mantem os $RETENCAO pares completos mais recentes.
# shellcheck disable=SC2012
ls -1t "$DIR"/crivo-dados-*.tar.gz.gpg 2>/dev/null | while read -r arquivo; do
  [ -f "$arquivo.sha256" ] && [ -f "$arquivo.ok" ] && printf '%s\n' "$arquivo"
done | tail -n "+$((10#$RETENCAO + 1))" | while read -r velho; do
  rm -f "$velho" "$velho.sha256" "$velho.ok"
  echo "Removido backup antigo: $velho"
done

echo "Backup gravado: $SAIDA ($(du -h "$SAIDA" | cut -f1))"
echo "Copie o trio .gpg + .sha256 + .ok para fora da VM e teste a restauracao."
