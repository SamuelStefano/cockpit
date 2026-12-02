set -e
npx playwright install chromium >/dev/null 2>&1 || true
rm -rf /tmp/shots
node scripts/shots/monitor-modal-shots.mjs /tmp/shots
U=$(git remote get-url origin)
rm -rf /tmp/tg && mkdir /tmp/tg && cp /tmp/shots/*.png /tmp/tg/ && cd /tmp/tg
git init -q && git add . && git -c user.name=shots -c user.email=s@x commit -qm shots
git push -q -f $U HEAD:refs/heads/tmp/vila-m1-shots-1202 2>&1 | tail -2
echo pushed
