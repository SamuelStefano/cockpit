#!/usr/bin/env bash
# Prints what keeps a restart from being safe right now. Idle = empty output AND
# exit 0; anything else (output, or a non-zero exit when a check could not run)
# means busy. Shared by deploy-when-idle.sh (its wait) and redeploy.sh (the last
# look after the frontend build).
#
# A `claude -p` that already answered and only waits on a background task (dev
# server, poll loop) stays alive for hours and blocked every deploy. The CLI's own
# registry (~/.claude/sessions/<pid>.json) says `idle` for it; past the grace
# window it no longer counts as work in flight. No registry file = busy.
BG_IDLE_GRACE=${BG_IDLE_GRACE:-600}
pids=$(pgrep -f 'claude -p')
rc=$?
# pgrep: 0 = found, 1 = none, >1 = it could not look. Not knowing is not idle.
if [ "$rc" -gt 1 ]; then
  echo "box-busy: pgrep falhou (exit $rc)" >&2
  exit 2
fi
for pid in $pids; do
  python3 - "$pid" "$BG_IDLE_GRACE" <<'PY' 2>/dev/null || echo "claude -p pid $pid"
import json, os, sys, time
pid, grace = sys.argv[1], int(sys.argv[2])
d = json.load(open(os.path.expanduser(f"~/.claude/sessions/{pid}.json")))
idle_for = time.time() - d.get("updatedAt", 0) / 1000
sys.exit(0 if d.get("status") == "idle" and idle_for > grace else 1)
PY
done
# A live process still holds messages to run next; restarting now would cut in.
# The parked queue (parked.json), the team outbox and due crons may wait for hours
# and do not block: that is where a deploy hold keeps the bot work it delays.
if ! bash "$(dirname "${BASH_SOURCE[0]}")/pending-live.sh"; then
  echo "box-busy: pending-live.sh não rodou" >&2
  exit 2
fi
