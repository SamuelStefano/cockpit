#!/usr/bin/env bash
# Turns the Deck agent of this Linux/WSL box off (and back on) without uninstalling it.
#   deck-power.sh off|on|status        DRY_RUN=1 prints the plan and changes nothing.
#   Outside WSL, off leaves the anti-freeze watchdog (vps-guard) running unless --force.
set -uo pipefail

AGENT_DIR="${DECK_AGENT_DIR:-$HOME/.deck-agent}"
UNIT_DIR="${DECK_UNIT_DIR:-/etc/systemd/system}"
CRON_D="${DECK_CRON_D:-/etc/cron.d}"
STATE="$AGENT_DIR/off.state"
RESTART="$AGENT_DIR/off.restart.sh"
DRY="${DRY_RUN:-${DECK_DRY_RUN:-}}"
OFF_TAG='#deck-off# '
PENDING=0

say() { echo "[deck] $*"; }
manual() { PENDING=1; say "FALTOU: $1"; say "  rode à mão: $2"; }
dry() { [ "$DRY" = "1" ]; }

is_wsl() {
  if [ -n "${DECK_POWER_IS_WSL:-}" ]; then [ "$DECK_POWER_IS_WSL" = "1" ]; return; fi
  [ -n "${WSL_DISTRO_NAME:-}" ] || [ -e /proc/sys/fs/binfmt_misc/WSLInterop ] \
    || uname -r 2>/dev/null | grep -qi microsoft
}

as_root() {
  if [ "$(id -u)" -eq 0 ]; then "$@"
  elif command -v sudo >/dev/null 2>&1 && sudo -n true >/dev/null 2>&1; then sudo -n "$@"
  elif command -v sudo >/dev/null 2>&1 && [ -t 0 ]; then sudo "$@"
  else return 126; fi
}

# step <description> <manual command> <function or command...>
step() {
  local what="$1" fix="$2"; shift 2
  if dry; then say "[dry-run] $what"; return 0; fi
  if "$@"; then say "ok: $what"; else manual "$what" "$fix"; return 1; fi
}

units() {
  local f
  for f in "$UNIT_DIR"/deck-agent*.service; do [ -f "$f" ] && basename "$f" .service; done
}

agent_dirs() {
  local u d
  { echo "$AGENT_DIR"
    for u in $(units); do
      d="$(sed -n 's/^Environment=DECK_AGENT_DIR=//p' "$UNIT_DIR/$u.service" | head -n1)"
      [ -n "$d" ] && echo "$d"
    done
  } | awk '!seen[$0]++'
}

write_marker() {
  if mkdir -p "$1" 2>/dev/null && { date -u +%FT%TZ >"$1/off"; } 2>/dev/null; then return 0; fi
  as_root touch "$1/off"
}

remove_marker() {
  [ -e "$1/off" ] || return 0
  rm -f "$1/off" 2>/dev/null || as_root rm -f "$1/off"
}

remember() {
  dry && return 0
  grep -qxF "$1" "$STATE" 2>/dev/null || echo "$1" >>"$STATE"
}

find_powershell() {
  if [ -n "${DECK_POWERSHELL:-}" ]; then echo "$DECK_POWERSHELL"; return 0; fi
  command -v powershell.exe 2>/dev/null && return 0
  local p=/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe
  [ -x "$p" ] && echo "$p"
}

run_ps() {
  local ps
  ps="$(find_powershell)"
  [ -n "$ps" ] || return 127
  # A systemd service has no WSL_INTEROP, and without it .exe files may not launch.
  if [ -z "${WSL_INTEROP:-}" ] && [ -S /run/WSL/1_interop ]; then export WSL_INTEROP=/run/WSL/1_interop; fi
  "$ps" -NoProfile -NonInteractive -Command "\$ErrorActionPreference = 'Stop'; $1" </dev/null
}

PS_TASKS="\$t = @(Get-ScheduledTask -TaskName 'DeckWslKeepAlive*' -ErrorAction SilentlyContinue)"
PS_MARK="Set-Content -Path (Join-Path \$env:USERPROFILE '.deck-off') -Value 'off'"
PS_UNMARK="Remove-Item -Path (Join-Path \$env:USERPROFILE '.deck-off') -Force -ErrorAction SilentlyContinue"
PS_DISABLE="$PS_TASKS; \$t | ForEach-Object { Disable-ScheduledTask -InputObject \$_ | Out-Null }"
PS_STOP="$PS_TASKS; \$t | ForEach-Object { Stop-ScheduledTask -InputObject \$_ }; Get-CimInstance Win32_Process -Filter \"Name='wsl.exe'\" | Where-Object { \$_.CommandLine -like '*--exec sleep infinity*' } | ForEach-Object { Stop-Process -Id \$_.ProcessId -Force }"
PS_ENABLE="$PS_TASKS; \$t | ForEach-Object { Enable-ScheduledTask -InputObject \$_ | Out-Null; Start-ScheduledTask -InputObject \$_ }"
PS_STATUS="$PS_TASKS; \$t | ForEach-Object { 'tarefa ' + \$_.TaskName + ': ' + \$_.State }; if (\$t.Count -eq 0) { 'nenhuma tarefa DeckWslKeepAlive' }; if (Test-Path (Join-Path \$env:USERPROFILE '.deck-off')) { 'marcador do Windows: presente' } else { 'marcador do Windows: ausente' }"

win_step() { # win_step <description> <powershell>
  step "$1" "no PowerShell do Windows: $2" run_ps "$2"
}

supervisors() {
  local p
  for p in $(pgrep -f deck-agent-loop 2>/dev/null); do
    tr '\0' '\n' <"/proc/$p/cmdline" 2>/dev/null | grep -qx deck-agent-loop && echo "$p"
  done
}

# Keeps what `on` needs to bring a nohup supervisor back. Only non-secret variables.
save_supervisor() {
  local p="$1" cwd arg kv seen=0
  local -a envs=() args=()
  cwd="$(readlink "/proc/$p/cwd")" || return 1
  while IFS= read -r -d '' kv; do
    case "$kv" in
      HOME=*|PATH=*|NPM_CONFIG_PREFIX=*|DECK_RELAY_URL=*|DECK_AGENT_ROLE=*|DECK_AGENT_TERMINAL=*|DECK_AGENT_DIR=*|DECK_SUPERVISED=*) envs+=("$kv") ;;
    esac
  done <"/proc/$p/environ" 2>/dev/null
  while IFS= read -r -d '' arg; do
    if [ "$seen" = 1 ]; then args+=("$arg"); fi
    [ "$arg" = deck-agent-loop ] && seen=1
  done <"/proc/$p/cmdline"
  [ "${#args[@]}" -gt 0 ] || return 1
  ( umask 077
    { printf 'cd %q || exit 1\n' "$cwd"
      printf 'nohup env -i'; printf ' %q' "${envs[@]}"
      printf ' sh -c %q deck-agent-loop' 'while [ ! -e "$DECK_AGENT_DIR/off" ]; do "$@"; sleep 3; done'
      printf ' %q' "${args[@]}"
      printf ' >>agent.log 2>&1 &\n'
    } >"$RESTART" )
}

tree_of() { # pids under $1, skipping this script and what it spawned
  local c
  for c in $(pgrep -P "$1" 2>/dev/null); do
    [ "$c" = "$$" ] && continue
    echo "$c"
    tree_of "$c"
  done
}

kill_supervisor() {
  local p="$1" kids
  kids="$(tree_of "$p")"
  kill "$p" 2>/dev/null || as_root kill "$p" || return 1
  # shellcheck disable=SC2086
  [ -z "$kids" ] || kill $kids 2>/dev/null || true
}

guard_installed() {
  [ -f "$UNIT_DIR/deck-vps-guard.timer" ] || [ -f "$CRON_D/deck-vps-guard" ] \
    || crontab -l 2>/dev/null | grep -qE '^[^#].*# deck-vps-guard$'
}

guard_off() {
  local f cur
  # On a server the guard protects everything else running there, not only the Deck.
  if ! is_wsl && [ "$FORCE" != 1 ]; then
    if guard_installed; then say "vps-guard mantido: fora do WSL ele só é desativado com --force"; fi
    return 0
  fi
  if [ -f "$UNIT_DIR/deck-vps-guard.timer" ] && systemctl is-enabled --quiet deck-vps-guard.timer 2>/dev/null; then
    step "desativar o timer deck-vps-guard" "sudo systemctl disable --now deck-vps-guard.timer" \
      as_root systemctl disable --now deck-vps-guard.timer && remember guard-timer
  fi
  f="$CRON_D/deck-vps-guard"
  if [ -f "$f" ] && grep -qE '^[^#].*vps-guard\.sh' "$f"; then
    step "comentar o cron $f" "sudo sed -i '/^[^#].*vps-guard/s/^/$OFF_TAG/' $f" \
      as_root sed -i "/^[^#].*vps-guard\.sh/s/^/$OFF_TAG/" "$f"
  fi
  command -v crontab >/dev/null 2>&1 || return 0
  cur="$(crontab -l 2>/dev/null)" || return 0
  if printf '%s\n' "$cur" | grep -qE '^[^#].*# deck-vps-guard$'; then
    step "comentar a linha deck-vps-guard do crontab" "crontab -e (comente a linha # deck-vps-guard)" \
      write_crontab "$(printf '%s\n' "$cur" | sed "/^[^#].*# deck-vps-guard\$/s/^/$OFF_TAG/")"
  fi
}

write_crontab() {
  crontab -l >"$AGENT_DIR/crontab.bak" 2>/dev/null || return 1
  printf '%s\n' "$1" | crontab -
}

guard_on() {
  local f="$CRON_D/deck-vps-guard" cur
  if grep -qxF guard-timer "$STATE" 2>/dev/null; then
    step "reativar o timer deck-vps-guard" "sudo systemctl enable --now deck-vps-guard.timer" \
      as_root systemctl enable --now deck-vps-guard.timer
  fi
  if [ -f "$f" ] && grep -q "^$OFF_TAG" "$f"; then
    step "restaurar o cron $f" "sudo sed -i 's/^$OFF_TAG//' $f" as_root sed -i "s/^$OFF_TAG//" "$f"
  fi
  command -v crontab >/dev/null 2>&1 || return 0
  cur="$(crontab -l 2>/dev/null)" || return 0
  if printf '%s\n' "$cur" | grep -q "^$OFF_TAG"; then
    step "restaurar a linha deck-vps-guard do crontab" "crontab -e (remova o prefixo $OFF_TAG)" \
      write_crontab "$(printf '%s\n' "$cur" | sed "s/^$OFF_TAG//")"
  fi
}

stop_unit() {
  local u="$1" pid
  # --no-block: stopping the unit also kills this script when the agent launched it.
  as_root systemctl stop --no-block "$u" && return 0
  # No sudo: ending the agent process is still possible for its own user, and the
  # marker makes every restart by systemd exit at once.
  pid="$(systemctl show -p MainPID --value "$u" 2>/dev/null)"
  [ -n "$pid" ] && [ "$pid" != 0 ] && kill "$pid" 2>/dev/null
  return 1
}

power_off() {
  local d u p
  dry || mkdir -p "$AGENT_DIR"
  for d in $(agent_dirs); do
    step "gravar o marcador $d/off" "sudo touch $d/off" write_marker "$d"
  done
  if is_wsl; then
    win_step "gravar o marcador %UserProfile%\\.deck-off" "$PS_MARK"
    win_step "desativar as tarefas DeckWslKeepAlive* do Windows" "$PS_DISABLE"
  fi
  guard_off
  for u in $(units); do
    if systemctl is-enabled --quiet "$u" 2>/dev/null; then
      step "desativar a unit $u" "sudo systemctl disable --now $u" as_root systemctl disable "$u" && remember "unit $u"
    else
      say "unit $u já estava desativada"
    fi
  done
  if is_wsl; then win_step "parar a tarefa DeckWslKeepAlive* em execução" "$PS_STOP"; fi
  if is_wsl; then say "agora rode no Windows, quando quiser liberar a memória: wsl --shutdown"; fi
  say "para ligar de novo: bash $(cd "$(dirname "$0")" && pwd)/deck-power.sh on"
  # Everything that kills the agent comes last: it may take this script with it.
  for p in $(supervisors); do
    dry || save_supervisor "$p" || say "aviso: não consegui guardar o comando do supervisor nohup; para religar rode o agent-setup.sh"
    step "encerrar o supervisor deck-agent-loop (pid $p)" "sudo kill $p" kill_supervisor "$p"
  done
  for u in $(units); do
    systemctl is-active --quiet "$u" 2>/dev/null || continue
    step "parar a unit $u" "sudo systemctl stop $u" stop_unit "$u"
  done
}

power_on() {
  local d u list
  for d in $(agent_dirs); do
    step "remover o marcador $d/off" "sudo rm -f $d/off" remove_marker "$d"
  done
  if is_wsl; then
    win_step "remover o marcador %UserProfile%\\.deck-off" "$PS_UNMARK"
    win_step "reativar e iniciar as tarefas DeckWslKeepAlive*" "$PS_ENABLE"
  fi
  guard_on
  list="$(sed -n 's/^unit //p' "$STATE" 2>/dev/null)"
  [ -n "$list" ] || list="$(units)"
  for u in $list; do
    step "ativar e iniciar a unit $u" "sudo systemctl enable --now $u" as_root systemctl enable --now "$u"
  done
  if [ -f "$RESTART" ] && [ -z "$(supervisors)" ]; then
    step "religar o supervisor nohup" "bash $RESTART" bash "$RESTART"
  fi
  if ! dry && [ "$PENDING" = 0 ]; then rm -f "$STATE" "$RESTART"; fi
}

power_status() {
  local d u p
  for d in $(agent_dirs); do
    if [ -e "$d/off" ]; then say "marcador $d/off: presente (desligado)"; else say "marcador $d/off: ausente"; fi
  done
  for u in $(units); do
    say "unit $u: $(systemctl is-enabled "$u" 2>/dev/null || true) / $(systemctl is-active "$u" 2>/dev/null || true)"
  done
  p="$(supervisors | tr '\n' ' ')"
  say "supervisor nohup: ${p:-nenhum}"
  if is_wsl; then run_ps "$PS_STATUS" || say "não consegui consultar o Windows (sem interop com powershell.exe)"; fi
}

FORCE=0
if [ "${2:-}" = "--force" ]; then FORCE=1; fi

case "${1:-}" in
  off) power_off ;;
  on) power_on ;;
  status) power_status; exit 0 ;;
  *) echo "uso: deck-power.sh off [--force]|on|status   (DRY_RUN=1 só mostra o plano)" >&2; exit 2 ;;
esac

if dry; then say "dry-run: nada foi alterado"; exit 0; fi
if [ "$PENDING" = 1 ]; then say "terminou com passos pendentes (veja FALTOU acima)"; exit 3; fi
say "concluído"
