#!/usr/bin/env bash
# Reinicia backend + agente reerguendo o código atual do working tree. tsx não tem
# hot-reload e os supervisores (./run-backend.sh / ./run-agent.sh na raiz do repo,
# `while true`) só reiniciam o inner quando ELE sai — então a correção é matar só o
# processo inner (node ...server/index.ts | server/agent.ts), nunca o supervisor. O
# supervisor pega o exit e relança com o código novo. Resolve a recorrência "fix no
# main mas processo rodando código de dias atrás" (causa-raiz de 2026-06-17).
#
# Uso: bash scripts/redeploy.sh  (ou `npm run redeploy`). Disparado também pelos
# git hooks em scripts/git-hooks ao atualizar o main tocando server/.
set -uo pipefail

# Mesma porta do supervisor: fixar 7777 aqui faria o redeploy de uma box com
# COCKPIT_PORT diferente sondar uma porta que nunca responde e sempre avisar falha.
HEALTH_URL="http://127.0.0.1:${COCKPIT_PORT:-7777}/healthz"
# Raiz DESTE checkout. O argv do inner é relativo (`tsx server/index.ts`), então o
# argv sozinho não distingue um worktree do outro — o `git worktree list` deste repo
# tem 8. Sem âncora, um redeploy aqui derrubava o backend de todos eles.
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)

# É um inner DESTE checkout? Duas condições, ambas necessárias:
#  - UM ARGUMENTO INTEIRO é o caminho do .ts. `pgrep -f` casa qualquer processo que só
#    MENCIONE a string: um `git commit -m "fix server/index.ts"`, um turno do agente
#    com esse texto no prompt ou o próprio `pgrep -af` entravam na lista e levavam
#    SIGKILL. Nesses, a string vive DENTRO de um argumento maior (o `-c` inteiro), e
#    comparar argumento a argumento os elimina.
#  - o cwd do processo é a raiz deste checkout — é o único discriminador de worktree,
#    já que o argv do inner é relativo e idêntico nos oito.
# Sem conseguir ler o /proc, NÃO mata: perder um restart avisa na tela; matar o
# backend errado não tem volta.
is_ours() {
  local pid="$1" script="$2" cwd
  cwd=$(readlink "/proc/$pid/cwd" 2>/dev/null) || return 1
  [ "$cwd" = "$ROOT" ] || return 1
  tr '\0' '\n' < "/proc/$pid/cmdline" 2>/dev/null | grep -qxF "$script"
}

# Collects the inners of THIS checkout matching one pattern into PICKED.
pick_inner() {
  local pattern="$1" label="$2" outros=0
  PICKED=""
  for pid in $(pgrep -f "$pattern" 2>/dev/null); do
    [ "$pid" = "$$" ] && continue
    if is_ours "$pid" "$pattern"; then PICKED="$PICKED $pid"; else outros=$((outros + 1)); fi
  done
  if [ -z "${PICKED// /}" ]; then
    if [ "$outros" -gt 0 ]; then
      echo "[redeploy] $label: nenhum processo DESTE checkout ($ROOT); $outros de fora preservado(s)"
    else
      echo "[redeploy] $label: nenhum processo ativo (supervisor reergue sozinho)"
    fi
  elif [ -n "${REDEPLOY_DRY_RUN:-}" ]; then
    # Um script que manda SIGKILL precisa ser inspecionável sem matar nada — foi assim
    # que o alvo errado (worktree vizinha, processo que só citava o caminho) passou
    # despercebido. É o que redeploy.test.ts aciona.
    echo "[redeploy] $label: DRY RUN, mataria:$PICKED"
  else
    echo "[redeploy] $label: reiniciando inner (pids:$PICKED)"
  fi
}

# Backend and agent get TERM in the same instant, right after the last look: a
# backend-first `kill; sleep 3` left the agent a 3 s window to start a human turn
# that the agent kill then cut.
restart_inners() {
  local all
  pick_inner "server/index.ts" "backend"; all="$PICKED"
  pick_inner "server/agent.ts" "agente"; all="$all $PICKED"
  [ -z "${all// /}" ] && return 0
  [ -n "${REDEPLOY_DRY_RUN:-}" ] && return 0
  # shellcheck disable=SC2086
  kill -TERM $all 2>/dev/null
  sleep 3
  # Escalada SÓ nos PIDs originais que sobreviveram ao TERM — nunca re-grepar, pra
  # não matar um inner novo que o supervisor já tenha reerguido nesse meio-tempo.
  for pid in $all; do
    if kill -0 "$pid" 2>/dev/null; then kill -KILL "$pid" 2>/dev/null; fi
  done
}

# The backend serves dist/ straight from disk, but nothing rebuilt it: on 11/09/2026
# the server already ran #544 (Fable in the cron model picker) while the UI was still
# the 10/09 bundle. The build goes to a staging dir and dist/ only changes once the
# restart is certain: a deferred restart (75) used to leave the new UI talking to the
# old backend until the next idle window. On the guarded path the staging dir is
# keyed by checkout and HEAD, so the retry after a 75 reuses it instead of building
# again on a 3.7 GB box.
STAGE_BASE="${TMPDIR:-/tmp}/deck-dist-$(printf '%s' "$ROOT" | cksum | cut -d' ' -f1)"
stage=""

build_frontend() {
  # Only the guarded path keys a build by HEAD: it saw a clean main before the build.
  local head=""
  [ -n "$guarded" ] && head=$(git -C "$ROOT" rev-parse HEAD 2>/dev/null)
  if [ -n "$head" ] && [ -s "$STAGE_BASE-$head/index.html" ]; then
    stage="$STAGE_BASE-$head"
    echo "[redeploy] frontend: reaproveitando o build de ${head:0:9}"
    return 0
  fi
  local tmp
  tmp=$(mktemp -d "$STAGE_BASE-build.XXXXXX") || return 1
  local ok=1
  if [ -n "${REDEPLOY_BUILD:-}" ]; then
    bash "$REDEPLOY_BUILD" "$tmp" >/dev/null 2>&1 || ok=0
  else
    (cd "$ROOT" && npx vite build --outDir "$tmp" --emptyOutDir >/dev/null 2>&1) || ok=0
  fi
  if [ "$ok" = 0 ] || [ ! -s "$tmp/index.html" ]; then
    echo "[redeploy] frontend: vite build falhou, dist/ anterior mantido"
    rm -rf -- "$tmp"
    return 1
  fi
  # Older staged builds of this checkout are stale once a new one exists.
  for old in "$STAGE_BASE"-*; do
    [ -d "$old" ] && [ "$old" != "$tmp" ] && rm -rf -- "$old"
  done
  if [ -n "$head" ] && mv "$tmp" "$STAGE_BASE-$head" 2>/dev/null; then
    stage="$STAGE_BASE-$head"
  else
    stage="$tmp"
  fi
}

# Merge additively, since an open tab still lazy-loads its old hashed chunks, then
# swap index.html last.
install_frontend() {
  [ -n "$stage" ] || return 0
  local out="$ROOT/dist" entry name
  mkdir -p "$out"
  for entry in "$stage"/*; do
    name=$(basename "$entry")
    [ "$name" = index.html ] && continue
    if [ -d "$entry" ]; then
      mkdir -p "$out/$name" && cp -r "$entry/." "$out/$name/"
    else
      cp "$entry" "$out/$name.new" && mv -f "$out/$name.new" "$out/$name"
    fi
  done
  cp "$stage/index.html" "$out/index.html.new" && mv -f "$out/index.html.new" "$out/index.html"
  # Chunks rewritten by this build get a fresh mtime; only orphans age out.
  find "$out/assets" -type f -mtime +7 -delete 2>/dev/null
  rm -rf -- "$stage"
  echo "[redeploy] frontend: dist/ atualizado"
}

# Why this checkout cannot ship now (empty = it can). Same rule as deploy-when-idle.
not_shippable() {
  if [ -n "$(git -C "$ROOT" status --porcelain 2>/dev/null)" ]; then echo "tree sujo"; return; fi
  local branch
  branch=$(git -C "$ROOT" rev-parse --abbrev-ref HEAD 2>/dev/null)
  [ "$branch" != "main" ] && echo "HEAD em '${branch:-?}' (não main)"
}

defer() {
  echo "[redeploy] $1; restart adiado"
  exit 75
}

# REDEPLOY_BUSY_CHECK = called by deploy-when-idle.sh, which saw an idle, clean main
# before this run. The build takes a while: a human turn may start meanwhile, and
# incident-ai.sh edits files and creates fix/incidente-* in this same checkout. Any
# of those (or a check that cannot run) makes the caller get 75 and keep waiting.
guarded=""
[ -n "${REDEPLOY_BUSY_CHECK:-}" ] && guarded=1
if [ -n "$guarded" ]; then
  why=$(not_shippable)
  [ -n "$why" ] && defer "$why antes do build"
  head_before=$(git -C "$ROOT" rev-parse HEAD 2>/dev/null)
  [ -n "$head_before" ] || defer "HEAD ilegível antes do build"
fi

if [ -z "${REDEPLOY_DRY_RUN:-}" ] || [ -n "${REDEPLOY_BUILD:-}" ]; then build_frontend; fi

if [ -n "$guarded" ]; then
  # Idle = empty output AND exit 0. A missing or broken check reads as busy.
  busy=$(bash "$REDEPLOY_BUSY_CHECK" 2>&1)
  rc=$?
  if [ "$rc" != 0 ]; then defer "checagem de ocupado falhou (exit $rc: $(echo "$busy" | head -1))"; fi
  [ -n "$busy" ] && defer "turno em voo depois do build ($(echo "$busy" | head -1))"
  why=$(not_shippable)
  [ -n "$why" ] && defer "$why depois do build"
  head_now=$(git -C "$ROOT" rev-parse HEAD 2>/dev/null)
  [ "$head_now" = "$head_before" ] || defer "HEAD mudou durante o build (${head_before:0:9} -> ${head_now:0:9})"
fi

install_frontend
restart_inners

[ -n "${REDEPLOY_DRY_RUN:-}" ] && exit 0

# Carimbo do commit que acabou de subir. É o que permite ao doctor.sh detectar
# DRIFT (processo rodando código velho) sem adivinhar: comparar este arquivo com o
# HEAD é barato e não depende de ninguém lembrar de rodar o deploy.
# Existe por causa de 04/09/2026: o fix #519 foi commitado às 22:17 e o backend
# seguiu rodando o código das 19:33 a noite toda, porque o deploy-when-idle exige
# ZERO `claude -p` vivo e desiste depois de 1h — numa box com sessão sempre viva
# ele nunca entrava. O fix estava no disco durante o incidente que ele previne.
mkdir -p "$HOME/.cockpit"
git -C "$ROOT" rev-parse HEAD > "$HOME/.cockpit/running-commit" 2>/dev/null || true

# Espera o supervisor reerguer a porta (até ~20s) pra o redeploy ser observável.
for i in $(seq 1 10); do
  sleep 2
  code=$(curl -sS -m 4 -o /dev/null -w '%{http_code}' "$HEALTH_URL" 2>/dev/null || echo 000)
  if [ "$code" = "200" ]; then
    echo "[redeploy] backend saudável (HTTP 200) após ${i}x2s"
    exit 0
  fi
done
echo "[redeploy] aviso: backend não respondeu 200 em 20s — confira run-backend.sh / doctor.sh"
exit 0
