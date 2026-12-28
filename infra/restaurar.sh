#!/usr/bin/env bash
# Restaura um backup do infra/backup.sh no volume de dados do Crivo.
#
# Sem --confirmar, so verifica: checksum obrigatorio, descriptografia,
# conteudo e integridade do SQLite. Nada e alterado.
# Com --confirmar: extrai e valida numa area temporaria, guarda um snapshot
# criptografado do volume atual, so entao substitui o conteudo, religa e
# confere a saude. Se a aplicacao nao responder, volta sozinho ao snapshot.
#
# Uso:
#   sudo infra/restaurar.sh /var/backups/crivo/crivo-dados-<data>.tar.gz.gpg
#   sudo infra/restaurar.sh /var/backups/crivo/crivo-dados-<data>.tar.gz.gpg --confirmar
# Variaveis: CRIVO_VOLUME, CRIVO_IMAGEM, CRIVO_CONTAINER, CRIVO_SENHA_ARQUIVO,
#            CRIVO_BACKUP_DIR (snapshot), CRIVO_SAUDE_URL (vazio pula a
#            conferencia e o rollback automatico).
set -euo pipefail

ARQUIVO="${1:-}"
CONFIRMAR=0
[ "${2:-}" = "--confirmar" ] && CONFIRMAR=1
VOLUME="${CRIVO_VOLUME:-crivo_dados}"
IMAGEM="${CRIVO_IMAGEM:-crivo-crivo}"
CONTAINER="${CRIVO_CONTAINER:-crivo-crivo-1}"
SENHA_ARQUIVO="${CRIVO_SENHA_ARQUIVO:-/etc/crivo/backup-senha}"
BACKUP_DIR="${CRIVO_BACKUP_DIR:-/var/backups/crivo}"
SAUDE_URL="${CRIVO_SAUDE_URL-http://127.0.0.1:8080/estilo.css}"
LOCK="${CRIVO_LOCK:-/run/lock/crivo-operacao.lock}"

erro() {
  echo "ERRO: $*" >&2
  exit 1
}

[ -n "$ARQUIVO" ] && [ -f "$ARQUIVO" ] || erro "informe o arquivo .tar.gz.gpg do backup."
command -v docker >/dev/null || erro "docker nao encontrado."
command -v gpg >/dev/null || erro "gpg nao encontrado."
command -v flock >/dev/null || erro "flock nao encontrado."
[ -s "$SENHA_ARQUIVO" ] || erro "senha de backup ausente ou vazia em $SENHA_ARQUIVO."

# Lock antes de ler o par: nenhum backup/backup concorrente troca os arquivos
# entre a conferencia e o uso.
exec 9>"$LOCK"
flock -w 600 9 || erro "outra operacao (backup/restauracao/deploy) em andamento."
[ -f "$ARQUIVO.ok" ] || erro "marcador de conclusao ausente ($ARQUIVO.ok); backup incompleto recusado."
[ -f "$ARQUIVO.sha256" ] || erro "checksum ausente ($ARQUIVO.sha256); restauracao recusada."
(cd "$(dirname "$ARQUIVO")" && sha256sum -c "$(basename "$ARQUIVO").sha256")

TRABALHO="$(mktemp -d)"
chmod 700 "$TRABALHO"
PAROU=0
MUTOU=0
CONCLUIDO=0
SNAPSHOT=""

reter_snapshots() {
  # Mantem os snapshots de pre-restauracao mais recentes (padrao 3).
  local manter="${CRIVO_RETENCAO_SNAPSHOTS:-3}"
  case "$manter" in
    '' | *[!0-9]*) manter=3 ;;
    *) { [ "${#manter}" -le 3 ] && [ "$((10#$manter))" -ge 1 ]; } || manter=3 ;;
  esac
  # shellcheck disable=SC2012
  ls -1t "$BACKUP_DIR"/pre-restauracao-*.tar.gz.gpg 2>/dev/null | tail -n "+$((10#$manter + 1))" |
    while read -r velho; do rm -f "$velho"; done || true
}

parar_confirmado() {
  # Consulta precisa funcionar e o estado precisa ser explicitamente parado;
  # erro de inspect/ps nunca conta como confirmacao.
  local estado i
  estado="$(docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null)" || return 1
  [ "$estado" = "false" ] && return 0
  docker stop "$CONTAINER" >/dev/null || return 1
  for i in $(seq 1 20); do
    estado="$(docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null)" || return 1
    [ "$estado" = "false" ] && return 0
    sleep 1
  done
  return 1
}

substituir_volume() { # <diretorio-origem-no-host>
  docker run --rm --network none \
    -v "$VOLUME:/dados" \
    -v "$1:/origem:ro" \
    --entrypoint sh "$IMAGEM" -c '
      set -eu
      find /dados -mindepth 1 -delete
      cp -a /origem/. /dados/
      chown -R 1001:1001 /dados
    '
}

# Qualquer falha depois da primeira mutacao volta ao snapshot, com o
# conteiner parado de forma confirmada antes de escrever no volume.
voltar_snapshot() {
  [ -n "$SNAPSHOT" ] && [ -f "$SNAPSHOT" ] || return 1
  parar_confirmado || return 1
  mkdir -p "$TRABALHO/volta"
  gpg --batch --yes --pinentry-mode loopback \
    --passphrase-file "$SENHA_ARQUIVO" \
    -d -o "$TRABALHO/volta.tar.gz" "$SNAPSHOT" || return 1
  tar -xzf "$TRABALHO/volta.tar.gz" -C "$TRABALHO/volta" || return 1
  substituir_volume "$TRABALHO/volta" || return 1
  docker start "$CONTAINER" >/dev/null || return 1
}

limpar() {
  local rc=$?
  if [ "$MUTOU" = 1 ] && [ "$CONCLUIDO" = 0 ]; then
    echo "Falha apos mutacao do volume; voltando ao snapshot $SNAPSHOT ..." >&2
    if voltar_snapshot; then
      echo "Estado anterior restaurado." >&2
    else
      echo "ERRO GRAVE: volta ao snapshot falhou; snapshot em $SNAPSHOT, nao religue sem conferir." >&2
    fi
  elif [ "$PAROU" = 1 ]; then
    docker start "$CONTAINER" >/dev/null || true
  fi
  rm -rf "$TRABALHO"
  exit "$rc"
}
trap limpar EXIT

gpg --batch --yes --pinentry-mode loopback \
  --passphrase-file "$SENHA_ARQUIVO" \
  -d -o "$TRABALHO/dados.tar.gz" "$ARQUIVO"

# Indice lido uma vez para arquivo: sem SIGPIPE de head/grep em backup grande.
tar -tzf "$TRABALHO/dados.tar.gz" >"$TRABALHO/indice.txt"
echo "Conteudo do backup (primeiros itens):"
head -20 "$TRABALHO/indice.txt"
grep -q 'servidor\.db' "$TRABALHO/indice.txt" ||
  erro "servidor.db nao esta no backup; restauracao recusada."

# Extrai e valida fora do volume ativo.
mkdir -p "$TRABALHO/extraido"
tar -xzf "$TRABALHO/dados.tar.gz" -C "$TRABALHO/extraido"
[ -f "$TRABALHO/extraido/servidor.db" ] || erro "servidor.db nao extraiu do backup."
docker run --rm --network none \
  -v "$TRABALHO/extraido:/dados:ro" \
  --entrypoint node "$IMAGEM" -e '
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync("/dados/servidor.db", { readOnly: true });
    const r = db.prepare("PRAGMA integrity_check").get();
    const valor = Object.values(r)[0];
    if (valor !== "ok") { console.error("integrity_check:", valor); process.exit(1); }
    console.log("SQLite integro (integrity_check ok).");
  '

if [ "$CONFIRMAR" = 0 ]; then
  echo "Verificacao concluida, nada alterado. Para restaurar de verdade, repita com --confirmar."
  exit 0
fi

docker volume inspect "$VOLUME" >/dev/null 2>&1 || erro "volume $VOLUME nao existe."
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR" 2>/dev/null || true

ESTADO_CONTEINER="$(docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null)" ||
  erro "nao deu para consultar o conteiner $CONTAINER; nada foi alterado."
if [ "$ESTADO_CONTEINER" = "true" ]; then
  echo "Parando $CONTAINER..."
  PAROU=1
fi
# Parada explicitamente confirmada antes do snapshot e da escrita, inclusive
# quando o servico ja estava parado. Servico ja parado e religado ao final
# para a conferencia de saude (comportamento definido, nao acidente).
parar_confirmado || erro "conteiner nao esta parado confirmado; nada foi alterado."

# Snapshot do estado atual antes de tocar no volume: e o caminho de volta.
SNAPSHOT="$BACKUP_DIR/pre-restauracao-$(date -u +%Y%m%dT%H%M%SZ).tar.gz.gpg"
docker run --rm --network none \
  -v "$VOLUME:/dados:ro" \
  -v "$TRABALHO:/backup" \
  --entrypoint tar "$IMAGEM" -czf /backup/atual.tar.gz -C /dados .
gpg --batch --yes --pinentry-mode loopback \
  --passphrase-file "$SENHA_ARQUIVO" \
  --symmetric --cipher-algo AES256 \
  -o "$SNAPSHOT" "$TRABALHO/atual.tar.gz"
chmod 600 "$SNAPSHOT"
echo "Snapshot do estado atual: $SNAPSHOT"

echo "Substituindo o conteudo do volume $VOLUME pelo backup validado..."
MUTOU=1
substituir_volume "$TRABALHO/extraido"

docker start "$CONTAINER" >/dev/null
PAROU=0
echo "Conteiner $CONTAINER religado para conferencia."

if [ -n "$SAUDE_URL" ]; then
  echo "Conferindo $SAUDE_URL ..."
  for _ in $(seq 1 20); do
    if curl -fsS --max-time 5 "$SAUDE_URL" >/dev/null 2>&1 &&
      docker exec "$CONTAINER" node -e '
        const { DatabaseSync } = require("node:sqlite");
        const db = new DatabaseSync("/dados/servidor.db", { readOnly: true });
        db.prepare("SELECT count(*) AS n FROM usuarios").get();
      ' >/dev/null 2>&1; then
      CONCLUIDO=1
      reter_snapshots
      echo "Aplicacao respondendo e SQLite consultavel apos a restauracao."
      exit 0
    fi
    sleep 3
  done
  erro "aplicacao nao respondeu apos a restauracao; volta automatica ao snapshot."
fi

CONCLUIDO=1
reter_snapshots
echo "Restauracao concluida."
