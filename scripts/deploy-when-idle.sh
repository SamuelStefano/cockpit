#!/usr/bin/env bash
# Redeploy adiado até a box ficar ociosa. tsx não tem hot-reload: mudança em
# server/ só vale depois de reiniciar o inner — e reiniciar mata TODO `claude -p`
# em voo, inclusive o turno que está pedindo o deploy. Este script quebra o
# impasse: sai do turno atual, espera ninguém mais estar rodando, e só então
# reinicia.
#
# Uso: nohup bash scripts/deploy-when-idle.sh >/dev/null 2>&1 &  (do próprio turno)
#
# Substitui os ~/.cockpit/deploy-*.sh ad-hoc que eram recriados a cada lote — um
# deles chegou a reiniciar o agente com outros turnos vivos.
#
# Deploy hold: numa box com bot e cron sempre rodando, a janela ociosa quase não
# abre (7 dias: espera média 62 min, p90 131). Quando a versão pendente já espera
# HOLD_AFTER (15 min), o script escreve ~/.cockpit/deploy-hold.json com um prazo de
# HOLD_MAX (10 min): enquanto ele vale, turno NOVO de bot e de cron espera (o
# backend lê o prazo do próprio arquivo, server/deploy-hold.ts). Humano nunca
# espera e turno em voo nunca é cortado. Prazo vencido = solto, mesmo se este
# script morrer. Janela que não abriu: solta e não segura de novo por
# HOLD_COOLDOWN (30 min). DECK_DEPLOY_HOLD=0 desliga.
set -uo pipefail

# Overrides exist for scripts/deploy-when-idle.test.ts, which runs this against a
# scratch repo and HOME; the defaults are the box's real checkout.
REPO=${DEPLOY_REPO:-/home/samuel/cockpit}
LOG="$HOME/.cockpit/deploy-when-idle.log"
LOCK=${DEPLOY_LOCK:-/tmp/deck-deploy-when-idle.lock}
MAX_WAIT=${MAX_WAIT:-3600}   # teto duro: nenhum watcher deste repo vira órfão eterno
# Passo da sondagem. O gatilho por DRIFT (doctor.sh, passo 4c) aperta pra 5s: numa
# box com turno quase sempre vivo a janela ociosa é curta, e sondar de 20 em 20
# segundos passava batido por ela — o watcher rodava o tempo todo sem nunca pegar.
STEP=${STEP:-20}
BUSY=${BOX_BUSY:-$REPO/scripts/box-busy.sh}
REDEPLOY=${REDEPLOY:-$REPO/scripts/redeploy.sh}

HOLD_FILE=${COCKPIT_DEPLOY_HOLD_FILE:-$HOME/.cockpit/deploy-hold.json}
# "<running-commit> <waiting since> <no hold before>", epoch seconds. Keyed by what
# is RUNNING, not by HEAD: a newer merge while the box waits keeps the clock.
WAIT_FILE="$HOME/.cockpit/deploy-wait"
HOLD_AFTER=${HOLD_AFTER:-900}
HOLD_MAX=${HOLD_MAX:-600}
# The backend treats a deadline past 10 min (+1 min skew) as corrupt and ignores it.
[ "$HOLD_MAX" -gt 600 ] && HOLD_MAX=600
HOLD_COOLDOWN=${HOLD_COOLDOWN:-1800}
# Same reading as server/deploy-hold.ts: trimmed, any case.
hold_env=$(printf '%s' "${DECK_DEPLOY_HOLD:-}" | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]')
case "$hold_env" in 0|false|off) HOLD_ON=0 ;; *) HOLD_ON=1 ;; esac

mkdir -p "$(dirname "$LOG")"
exec 9>"$LOCK"
flock -n 9 || exit 0   # já tem um deploy adiado armado

ts() { date -Is; }
log() { echo "[$(ts)] $*" >>"$LOG"; }
now() { date +%s; }

target=$(git -C "$REPO" rev-parse --short HEAD 2>/dev/null)
head_full=$(git -C "$REPO" rev-parse HEAD 2>/dev/null)
running=$(cat "$HOME/.cockpit/running-commit" 2>/dev/null || true)
running=${running:-desconhecido}

w_running=""; w_since=""; w_cool=""
[ -f "$WAIT_FILE" ] && read -r w_running w_since w_cool < "$WAIT_FILE"
if [ "$w_running" != "$running" ] || ! [[ "$w_since" =~ ^[0-9]+$ ]]; then
  w_since=$(now); w_cool=0
fi
[[ "$w_cool" =~ ^[0-9]+$ ]] || w_cool=0
save_wait() {
  printf '%s %s %s\n' "$running" "$w_since" "$w_cool" > "$WAIT_FILE.tmp" && mv -f "$WAIT_FILE.tmp" "$WAIT_FILE"
}
save_wait

release_hold() {
  [ -e "$HOLD_FILE" ] || return 0
  rm -f "$HOLD_FILE"
  log "liberando bots e crons: $1"
}

# True while a valid hold is on. A hold past its deadline (this run's, or one left by
# a run that died) is released here and starts the cooldown; the backend already
# ignored it the moment the deadline passed.
hold_active() {
  [ -e "$HOLD_FILE" ] || return 1
  if [ "$HOLD_ON" != 1 ]; then release_hold "DECK_DEPLOY_HOLD desligado"; return 1; fi
  local until left
  until=$(sed -n 's/.*"until":\([0-9][0-9]*\).*/\1/p' "$HOLD_FILE" 2>/dev/null | head -1)
  left=$(( ${until:-0} / 1000 - $(now) ))
  if [ "$left" -le 0 ] || [ "$left" -gt 660 ]; then
    w_cool=$(( $(now) + HOLD_COOLDOWN )); save_wait
    release_hold "janela de ${HOLD_MAX}s fechou com turno em voo; sem nova espera por ${HOLD_COOLDOWN}s"
    return 1
  fi
  return 0
}

# Why the checkout cannot ship now (empty = it can).
not_shippable() {
  # Working tree sujo = humano (ou outro agente) editando; o redeploy subiria
  # código pela metade.
  if [ -n "$(git -C "$REPO" status --porcelain 2>/dev/null)" ]; then echo "tree sujo"; return; fi
  # Only main deploys: the incident triager works on a branch in this checkout.
  local branch
  branch=$(git -C "$REPO" rev-parse --abbrev-ref HEAD 2>/dev/null)
  [ "$branch" != "main" ] && echo "HEAD em '$branch' (não main)"
}

# Idle = empty output AND exit 0. A missing or failing check is busy, never idle:
# reading only the output let a broken check restart over live turns.
check_failed=0
box_busy() {
  local out rc
  out=$(bash "$BUSY" 2>&1)
  rc=$?
  if [ "$rc" != 0 ]; then
    [ "$check_failed" = 1 ] || log "checagem de ocupado falhou (exit $rc: $(echo "$out" | head -1)); tratando como ocupada"
    check_failed=1
    return 0
  fi
  check_failed=0
  [ -n "$out" ]
}

maybe_hold() {
  [ "$HOLD_ON" = 1 ] || return 0
  [ -e "$HOLD_FILE" ] && return 0
  # Nothing pending: armed by hand on the version already running.
  [ "$head_full" != "$running" ] || return 0
  local t waiting
  t=$(now); waiting=$(( t - w_since ))
  [ "$waiting" -ge "$HOLD_AFTER" ] || return 0
  [ "$t" -ge "$w_cool" ] || return 0
  [ -z "$(not_shippable)" ] || return 0
  mkdir -p "$(dirname "$HOLD_FILE")"
  printf '{"until":%s,"since":%s,"target":"%s"}\n' "$(( (t + HOLD_MAX) * 1000 ))" "$(( t * 1000 ))" "$target" > "$HOLD_FILE.tmp" \
    && mv -f "$HOLD_FILE.tmp" "$HOLD_FILE" \
    && log "segurando bots e crons por até ${HOLD_MAX}s; $target espera há ${waiting}s"
}

log "armado em $target; esperando a box ficar ociosa (teto ${MAX_WAIT}s)"

waited=0
# A hold keeps this run alive past MAX_WAIT: the run that holds is the one that
# releases, on the redeploy or at the deadline.
while [ "$waited" -lt "$MAX_WAIT" ] || hold_active; do
  sleep "$STEP"; waited=$(( waited + STEP ))
  hold_active
  # Qualquer `claude -p` vivo = trabalho de alguém em voo (turno, one-shot de
  # triagem, triador de incidentes), ou fila in-turn de um processo vivo.
  # Reiniciar agora é exatamente o bug que este script fecha, então esperamos.
  if box_busy; then
    # A broken check holds nothing: bots would wait on a window that cannot open.
    [ "$check_failed" = 1 ] || maybe_hold
    continue
  fi
  why=$(not_shippable)
  if [ -n "$why" ]; then
    log "$why aos ${waited}s; seguindo em espera"
    continue
  fi
  log "box ociosa aos ${waited}s; redeployando $target"
  # redeploy.sh looks again after the frontend build: a turn that started meanwhile,
  # a branch switch, a dirty tree or a new HEAD make it skip the restart with 75,
  # leaving dist/ untouched.
  REDEPLOY_BUSY_CHECK="$BUSY" bash "$REDEPLOY" >>"$LOG" 2>&1 9>&-
  rc=$?
  if [ "$rc" = 75 ]; then
    log "box mudou durante o build aos ${waited}s; restart adiado, seguindo em espera"
    continue
  fi
  log "redeploy terminou (exit $rc)"
  release_hold "redeploy de $target feito"
  exit 0
done

# Desistir aqui deixou de ser definitivo: o doctor.sh compara o
# ~/.cockpit/running-commit com o HEAD a cada 3 min e re-arma este watcher enquanto
# houver drift. Antes o ABORT era o fim da linha e o fix ficava no disco (04/09/2026,
# o #519 esperou 6h e o incidente aconteceu no meio).
log "sem janela ociosa em ${MAX_WAIT}s; $target ainda não ativado — o doctor re-arma em até 3min"
