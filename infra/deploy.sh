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
esperar_saude() { # <sha-esperado> <id-imagem-esperado>
  local i imagem_id
  for i in $(seq 1 40); do
    imagem_id="$(docker inspect -f '{{.Image}}' "$CONTAINER" 2>/dev/null || true)"
    if [ "$imagem_id" = "$2" ] &&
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

# Cada operacao critica propaga erro explicitamente: funcao chamada em
# condicao suprime o set -e interno (SC2310), entao nada aqui confia nele.
publicar() { # <sha ja em checkout> ; imprime "sha id-da-imagem referencia"
  local sha="$1" imagem_id referencia
  run "${COMPOSE[@]}" config -q >&2 || return 1
  run "${COMPOSE[@]}" build crivo >&2 || return 1
  if [ "$DRY" = 1 ]; then
    imagem_id="sha256:dryrun"
  else
    imagem_id="$(docker image inspect -f '{{.Id}}' crivo-crivo:latest)" || return 1
  fi
  # Referencia unica por SHA + ID: reconstruir o mesmo SHA nunca sobrescreve
  # a referencia da ultima imagem saudavel antes da promocao.
  referencia="crivo-crivo:${sha:0:12}-${imagem_id:7:12}"
  run docker tag crivo-crivo:latest "$referencia" >&2 || return 1
  # Rede e conteiner criados sem iniciar; isolamento antes de liberar.
  CRIVO_IMAGEM="$referencia" run "${COMPOSE[@]}" up --no-start crivo >&2 || return 1
  aplicar_isolamento >&2 || return 1
  CRIVO_IMAGEM="$referencia" run "${COMPOSE[@]}" up -d --no-build crivo >&2 || return 1
  printf '%s %s %s' "$sha" "$imagem_id" "$referencia"
}

voltar() { # <sha-saudavel> <id-imagem-saudavel> <referencia-retida>
  # Se a troca de infra falhou no meio e o caminho original sumiu, usa a
  # copia presente em .quebrada em vez de depender de restaurar o caminho.
  local infra_ativa="$INFRA_DIR"
  if [ ! -f "$infra_ativa/compose.beta.yaml" ]; then
    infra_ativa="$INFRA_DIR.quebrada"
    [ -f "$infra_ativa/compose.beta.yaml" ] || infra_ativa="$INFRA_DIR.anterior"
  fi
  local -a compose_voltar=(docker compose -f compose.yaml -f "$infra_ativa/compose.beta.yaml")
  echo "Voltando para a versao saudavel $1 com a imagem retida $3..." >&2
  # Recusa rollback sem a imagem exata registrada: nada de reaproveitar latest.
  local id_atual
  id_atual="$(docker image inspect -f '{{.Id}}' "$3" 2>/dev/null)" || return 1
  [ "$id_atual" = "$2" ] || {
    echo "ERRO: imagem retida diverge do ID registrado; rollback recusado." >&2
    return 1
  }
  run git checkout --detach "$1" >&2 || return 1
  CRIVO_IMAGEM="$3" run "${compose_voltar[@]}" up --no-start crivo >&2 || return 1
  if [ "$infra_ativa" = "$INFRA_DIR" ]; then
    aplicar_isolamento >&2 || return 1
  else
    "$infra_ativa/isolamento-saida.sh" aplicar >&2 || return 1
  fi
  CRIVO_IMAGEM="$3" run "${compose_voltar[@]}" up -d --no-build crivo >&2 || return 1
  if [ "$infra_ativa" != "$INFRA_DIR" ] && [ ! -e "$INFRA_DIR" ]; then
    # Devolve a infra ao caminho canonico para a proxima intervencao manual.
    mv "$infra_ativa" "$INFRA_DIR" ||
      echo "ERRO GRAVE: infra ficou em $infra_ativa; restaure para $INFRA_DIR manualmente." >&2
  fi
}

if [ "$DRY" = 1 ]; then
  run git fetch origin
  run git checkout --detach "$REF"
  printf '[dry-run] instalaria infra/ desta revisao em %s e re-executaria\n' "$INFRA_DIR"
  publicar "$(git rev-parse HEAD)" >/dev/null || true
  echo "Deploy concluido. Rollback manual: sudo /opt/crivo-infra/deploy.sh <sha-anterior>."
  exit 0
fi

[ "$(id -u)" = 0 ] || {
  echo "ERRO: rode com sudo (infra e lock sao de root)." >&2
  exit 1
}
if [ -n "$(git status --porcelain)" ]; then
  echo "ERRO: arvore com alteracoes locais em $RAIZ. Nada foi publicado." >&2
  git status -sb >&2
  exit 1
fi
if [ "${CRIVO_LOCK_JA_TENHO:-0}" != 1 ]; then
  exec 9>"$LOCK"
  flock -w 600 9 || {
    echo "ERRO: outra operacao (backup/restauracao/deploy) em andamento." >&2
    exit 1
  }
fi

# Fase 1: seleciona a revisao pedida e instala a infraestrutura DELA, com
# dono e modos explicitos (o systemd a executa como root). Depois re-executa
# o deploy ja instalado, para aplicacao e infra serem da mesma revisao.
# O rollback mantem a infra mais nova instalada (compativel para tras por
# desenho); recuperar infra antiga e manual, a partir do SHA conhecido.
if [ "${CRIVO_DEPLOY_FASE2:-0}" != 1 ]; then
  CHECKOUT_ANTES="$(git rev-parse HEAD)"
  recuperar_fase1() {
    echo "ERRO na selecao da revisao; restaurando checkout e infra anteriores." >&2
    git checkout --detach "$CHECKOUT_ANTES" ||
      echo "ERRO GRAVE: checkout anterior nao restaurado ($CHECKOUT_ANTES)." >&2
    if [ -d "$INFRA_DIR.anterior" ]; then
      rm -rf "$INFRA_DIR"
      mv "$INFRA_DIR.anterior" "$INFRA_DIR"
    fi
    exit 1
  }
  git fetch origin || recuperar_fase1
  git checkout --detach "$REF" || recuperar_fase1
  SHA_ALVO="$(git rev-parse HEAD)"
  if [ -s "$INFRA_DIR/versoes-saudaveis" ] &&
    awk -v sha="$SHA_ALVO" '$1 == sha {achou = 1} END {exit !achou}' "$INFRA_DIR/versoes-saudaveis"; then
    echo "Rollback manual para SHA ja promovido: mantendo a infra mais nova instalada."
  elif [ -d "$RAIZ/infra" ]; then
    # Instala ao lado e troca por rename: falha no meio nao mistura revisoes.
    rm -rf "$INFRA_DIR.nova"
    install -d -o root -g root -m 0755 "$INFRA_DIR.nova" || recuperar_fase1
    for arquivo in "$RAIZ"/infra/*; do
      case "$arquivo" in
        *.sh) install -o root -g root -m 0755 "$arquivo" "$INFRA_DIR.nova/" || recuperar_fase1 ;;
        *) install -o root -g root -m 0644 "$arquivo" "$INFRA_DIR.nova/" || recuperar_fase1 ;;
      esac
    done
    # Registro da versao saudavel acompanha a troca.
    for registro in versao-saudavel versoes-saudaveis; do
      if [ -f "$INFRA_DIR/$registro" ]; then
        install -o root -g root -m 0644 "$INFRA_DIR/$registro" "$INFRA_DIR.nova/" ||
          recuperar_fase1
      fi
    done
    if [ -d "$INFRA_DIR" ]; then
      if [ -d "$INFRA_DIR.anterior" ]; then
        # Tentativa anterior nao promovida: a copia guardada continua sendo a
        # ultima infra conhecida boa; a atual vai para o slot recente.
        rm -rf "$INFRA_DIR.recente"
        mv "$INFRA_DIR" "$INFRA_DIR.recente" || recuperar_fase1
      else
        mv "$INFRA_DIR" "$INFRA_DIR.anterior" || recuperar_fase1
      fi
    fi
    mv "$INFRA_DIR.nova" "$INFRA_DIR" || recuperar_fase1
    # A infra anterior so e apagada na fase 2, com a transicao confirmada.
  else
    echo "Revisao sem infra/: mantendo a infraestrutura operacional instalada."
  fi
  shopt -s execfail
  CRIVO_DEPLOY_FASE2=1 CRIVO_LOCK_JA_TENHO=1 CRIVO_CHECKOUT_ANTES="$CHECKOUT_ANTES" exec "$INFRA_DIR/deploy.sh" "$REF" || recuperar_fase1
fi

SHA_NOVO="$(git rev-parse HEAD)"
ANTERIOR=""
ANTERIOR_ID=""
ANTERIOR_REF=""
if [ -s "$INFRA_DIR/versao-saudavel" ]; then
  read -r ANTERIOR ANTERIOR_ID ANTERIOR_REF <"$INFRA_DIR/versao-saudavel" || true
fi
# Falha na fase 2 antes de tocar no servico restaura checkout e infra.
TRANSICAO_OK=0
recuperar_transicao() {
  local rc=$?
  if [ "$rc" != 0 ] && [ "$TRANSICAO_OK" = 0 ]; then
    local imagem_atual
    imagem_atual="$(docker inspect -f '{{.Image}}' "$CONTAINER" 2>/dev/null || true)"
    if [ -z "$ANTERIOR_ID" ] || [ "$imagem_atual" = "$ANTERIOR_ID" ]; then
      echo "Falha na transicao; restaurando checkout e infra anteriores." >&2
      if [ -n "${CRIVO_CHECKOUT_ANTES:-}" ]; then
        git checkout --detach "$CRIVO_CHECKOUT_ANTES" >/dev/null 2>&1 || true
      fi
      if [ -d "$INFRA_DIR.anterior" ]; then
        rm -rf "$INFRA_DIR.falhou"
        if mv "$INFRA_DIR" "$INFRA_DIR.falhou"; then
          if ! mv "$INFRA_DIR.anterior" "$INFRA_DIR"; then
            mv "$INFRA_DIR.falhou" "$INFRA_DIR" ||
              echo "ERRO GRAVE: infra ficou fora do caminho canonico; restaure $INFRA_DIR manualmente." >&2
          fi
        fi
      fi
    fi
  fi
  exit "$rc"
}
trap recuperar_transicao EXIT

if [ -n "$ANTERIOR" ]; then
  echo "Ultima versao saudavel registrada: $ANTERIOR ($ANTERIOR_ID)"
else
  echo "Primeira instalacao: nenhuma versao anterior registrada."
fi

rollback() {
  if [ -n "$ANTERIOR" ] && [ -n "$ANTERIOR_ID" ] && [ -n "$ANTERIOR_REF" ]; then
    if voltar "$ANTERIOR" "$ANTERIOR_ID" "$ANTERIOR_REF" && esperar_saude "$ANTERIOR" "$ANTERIOR_ID"; then
      TRANSICAO_OK=1
      if ! { printf '%s %s %s\n' "$ANTERIOR" "$ANTERIOR_ID" "$ANTERIOR_REF" \
        >"$INFRA_DIR/.versao-saudavel.tmp" &&
        mv "$INFRA_DIR/.versao-saudavel.tmp" "$INFRA_DIR/versao-saudavel"; }; then
        echo "ERRO GRAVE: servico voltou para $ANTERIOR mas o registro nao foi regravado; corrija $INFRA_DIR/versao-saudavel manualmente." >&2
        return 1
      fi
      echo "Rollback concluido para $ANTERIOR." >&2
      return 0
    fi
    if [ -d "$INFRA_DIR.anterior" ]; then
      echo "Rollback com a infra nova falhou; restaurando a infra anterior e tentando de novo." >&2
      # Best-effort com registro de cada falha: mesmo se a troca de infra
      # falhar no meio, a tentativa de subir o servico acontece.
      rm -rf "$INFRA_DIR.quebrada" || echo "AVISO: nao removeu $INFRA_DIR.quebrada" >&2
      if mv "$INFRA_DIR" "$INFRA_DIR.quebrada" && mv "$INFRA_DIR.anterior" "$INFRA_DIR"; then
        for registro in versao-saudavel versoes-saudaveis; do
          if [ -f "$INFRA_DIR.quebrada/$registro" ]; then
            cp "$INFRA_DIR.quebrada/$registro" "$INFRA_DIR/$registro" ||
              echo "AVISO: nao copiou $registro para a infra restaurada" >&2
          fi
        done
      else
        echo "AVISO: troca de infra falhou; tentando subir com a infra presente." >&2
        [ -d "$INFRA_DIR" ] || mv "$INFRA_DIR.quebrada" "$INFRA_DIR" || true
      fi
      if voltar "$ANTERIOR" "$ANTERIOR_ID" "$ANTERIOR_REF" && esperar_saude "$ANTERIOR" "$ANTERIOR_ID"; then
        TRANSICAO_OK=1
        if ! { printf '%s %s %s\n' "$ANTERIOR" "$ANTERIOR_ID" "$ANTERIOR_REF" \
          >"$INFRA_DIR/.versao-saudavel.tmp" &&
          mv "$INFRA_DIR/.versao-saudavel.tmp" "$INFRA_DIR/versao-saudavel"; }; then
          echo "ERRO GRAVE: servico voltou para $ANTERIOR mas o registro nao foi regravado; corrija $INFRA_DIR/versao-saudavel manualmente." >&2
          return 1
        fi
        echo "Rollback concluido para $ANTERIOR com a infra anterior." >&2
        return 0
      fi
    fi
    echo "ERRO: rollback tambem falhou; veja docker compose logs crivo." >&2
    return 1
  fi
  if "${COMPOSE[@]}" stop crivo &&
    [ "$(docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null)" = "false" ]; then
    echo "Sem versao anterior: servico parado confirmado, nada exposto." >&2
  else
    echo "ERRO: nao deu para confirmar a parada do servico." >&2
  fi
  return 1
}

# Rollback manual para qualquer SHA ja promovido usa a imagem retida do
# historico, sem reconstruir.
HIST_ID=""
HIST_REF=""
if [ -s "$INFRA_DIR/versoes-saudaveis" ]; then
  read -r _ HIST_ID HIST_REF <<<"$(awk -v sha="$SHA_NOVO" '$1 == sha {linha = $0} END {print linha}' "$INFRA_DIR/versoes-saudaveis")" || true
fi
if [ -n "$HIST_REF" ]; then
  echo "Rollback manual para $SHA_NOVO: executando a imagem retida $HIST_REF."
  if voltar "$SHA_NOVO" "$HIST_ID" "$HIST_REF" &&
    esperar_saude "$SHA_NOVO" "$HIST_ID"; then
    printf '%s %s %s\n' "$SHA_NOVO" "$HIST_ID" "$HIST_REF" >"$INFRA_DIR/.versao-saudavel.tmp" &&
      mv "$INFRA_DIR/.versao-saudavel.tmp" "$INFRA_DIR/versao-saudavel" || {
      echo "ERRO ao registrar rollback manual; recuperando servico." >&2
      rollback || true
      exit 1
    }
  rm -rf "$INFRA_DIR.anterior" "$INFRA_DIR.recente"
  TRANSICAO_OK=1
    echo "Rollback manual concluido: $SHA_NOVO"
    exit 0
  fi
  echo "ERRO: rollback manual falhou; recuperando a versao que estava no ar." >&2
  rollback || true
  exit 1
fi

if ! PUBLICADO="$(publicar "$SHA_NOVO")"; then
  echo "ERRO: publicacao de $REF falhou." >&2
  rollback || true
  exit 1
fi
read -r SHA_NOVO IMAGEM_NOVA_ID IMAGEM_NOVA_REF <<<"$PUBLICADO"

promover() {
  if [ -f "$INFRA_DIR/versoes-saudaveis" ]; then
    cp "$INFRA_DIR/versoes-saudaveis" "$INFRA_DIR/.versoes-saudaveis.tmp" || return 1
  else
    : >"$INFRA_DIR/.versoes-saudaveis.tmp" || return 1
  fi
  printf '%s %s %s\n' "$SHA_NOVO" "$IMAGEM_NOVA_ID" "$IMAGEM_NOVA_REF" \
    >>"$INFRA_DIR/.versoes-saudaveis.tmp" || return 1
  printf '%s %s %s\n' "$SHA_NOVO" "$IMAGEM_NOVA_ID" "$IMAGEM_NOVA_REF" \
    >"$INFRA_DIR/.versao-saudavel.tmp" || return 1
  chmod 644 "$INFRA_DIR/.versao-saudavel.tmp" "$INFRA_DIR/.versoes-saudaveis.tmp" || return 1
  mv "$INFRA_DIR/.versao-saudavel.tmp" "$INFRA_DIR/versao-saudavel" || return 1
  mv "$INFRA_DIR/.versoes-saudaveis.tmp" "$INFRA_DIR/versoes-saudaveis" || return 1
}

echo "Aguardando prontidao (HTTP + SQLite + imagem $IMAGEM_NOVA_ID)..."
if esperar_saude "$SHA_NOVO" "$IMAGEM_NOVA_ID"; then
  if ! promover; then
    echo "ERRO ao registrar a promocao; voltando para a versao anterior." >&2
    rollback || true
    exit 1
  fi
  TRANSICAO_OK=1
  rm -rf "$INFRA_DIR.anterior" "$INFRA_DIR.recente"
  echo "Aplicacao pronta: $(git log --oneline -1)"
  "${COMPOSE[@]}" ps
else
  echo "ERRO: versao nova nao ficou pronta." >&2
  rollback || true
  exit 1
fi

echo "Deploy concluido. Rollback manual: sudo /opt/crivo-infra/deploy.sh <sha-anterior>."
