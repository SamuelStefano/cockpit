#!/usr/bin/env bash
# Prints the in-turn queue files owned by a LIVE Deck process (server/ws/pending-store.ts).
# Dead owners are ignored (recovered at boot), so they never block a deploy.
for f in "$HOME"/.cockpit/pending/*.json; do
  [ -e "$f" ] || continue
  owner=$(basename "$f" .json)
  pid=${owner%-*}
  start=${owner##*-}
  kill -0 "$pid" 2>/dev/null || continue
  if [ "$start" != 0 ]; then
    stat=$(cat "/proc/$pid/stat" 2>/dev/null) || continue
    [ "$(echo "${stat##*) }" | cut -d' ' -f20)" = "$start" ] || continue
  fi
  echo "$f"
done
exit 0
