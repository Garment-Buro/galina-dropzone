#!/bin/bash
# Install outside the checkout as the forced command for the deployment key.
set -euo pipefail
umask 077
[[ ${SSH_ORIGINAL_COMMAND:-} =~ ^release\ ([a-f0-9]{40})\ ([a-zA-Z0-9_-]{1,100})$ ]] || exit 64
rev=${BASH_REMATCH[1]}
build=${BASH_REMATCH[2]}
cd "$HOME/galina-dropzone"
backups="$HOME/galina-dropzone-backups"
exec 9>"$backups/ui.lock"
flock -w 120 9
repo=galina-dropzone-app
app=galina-dropzone-app-1
candidate="$repo:ci-$rev"
# Accept only a complete image stream. Compose and secrets stay on the host.
timeout 480 docker load -q >/dev/null
test "$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$candidate")" = "$rev"
test "$(docker image inspect -f '{{.Config.User}}' "$candidate")" = node
previous=$(docker inspect -f '{{.Image}}' "$app")
test "$previous" = "$(docker image inspect -f '{{.Id}}' "$repo:latest")"
r=$(mktemp -d "$backups/main-${rev:0:10}-XXXXXXXX")
echo "$previous" > "$r/previous"
echo "$rev" > "$r/revision"
docker tag "$previous" "$repo:before-${r##*/}"
docker exec "$app" node -e '
const {DatabaseSync,backup}=require("node:sqlite");
const source=new DatabaseSync(process.env.DROPZONE_DB_PATH,{readOnly:true});
const dest="/tmp/main-backup.sqlite";
backup(source,dest).then(()=>{
  const copy=new DatabaseSync(dest,{readOnly:true});
  if(copy.prepare("pragma quick_check").get().quick_check!=="ok") process.exit(1);
});'
docker cp "$app:/tmp/main-backup.sqlite" "$r/before.sqlite"
test -s "$r/before.sqlite"
cat > "$r/restart.sh" <<'RESTART'
set -eu
cd "$HOME/galina-dropzone"
docker compose -f compose.yaml -f compose.override.yaml -f compose.payouts.yaml up -d --no-build --no-deps --force-recreate --wait --wait-timeout 90 app
RESTART
cat > "$r/rollback.sh" <<'ROLLBACK'
set -eu
r=$(cd "$(dirname "$0")" && pwd)
docker tag "$(cat "$r/previous")" galina-dropzone-app:latest
bash "$r/restart.sh"
ROLLBACK
echo "Backup: ${r##*/}"
trap 'trap - ERR; echo "Restoring previous image"; bash "$r/rollback.sh"; exit 1' ERR
docker tag "$candidate" "$repo:latest"
bash "$r/restart.sh"
test "$(docker exec "$app" cat .next/BUILD_ID)" = "$build"
curl -fsS --max-time 10 http://127.0.0.1:3400/api/health
curl -fsS --max-time 15 http://127.0.0.1:3400/constructor -o /dev/null
trap - ERR
echo "Running $rev ($build)"
# The deployment lock is still held. Cleanup failure must not roll back a healthy app.
if ! python3 "$HOME/.local/bin/atelier-cleanup" --apply; then
    echo "::warning::Atelier cleanup incomplete. Check server retention."
fi
