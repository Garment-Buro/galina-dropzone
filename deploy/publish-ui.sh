#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
test -z "$(git status --porcelain)"
rev=$(git rev-parse HEAD)
build=$(cat .next/standalone/.next/BUILD_ID)
test "$(cat .data/ui-ready)" = "$rev $build" || { echo "Запустите bash deploy/prepare-ui.sh"; exit 1; }
base=$(ssh gb-server 'docker inspect -f "{{index .Config.Labels \"org.opencontainers.image.revision\"}}" galina-dropzone-app-1')
[[ $base =~ ^[a-f0-9]{40}$ ]]
git merge-base --is-ancestor "$base" "$rev"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
# Only existing UI files and tests. No dependency, storage, route or configuration changes.
git diff --name-only --no-renames "$base" "$rev" | grep -vE '^(deploy/(prepare|publish)-ui\.sh|ATELIER-LIVE\.md)$' >"$out/files"
while IFS= read -r f; do
  [[ $f =~ ^(components|hooks|tests)/[a-zA-Z0-9_/.-]+\.(tsx?|css)$ ]] &&
    git cat-file -e "$base:$f" && git cat-file -e "$rev:$f" || { echo "Требуется отдельная выкладка для $f"; exit 1; }
  git show "$base:$f" | shasum -a 256 | sed "s|  -$|  $f|" >>"$out/base.sha"
  shasum -a 256 "$f" >>"$out/new.sha"
done <"$out/files"
cat "$out/files"
git archive "$rev" $(cat "$out/files") | gzip > "$out/source.tgz"
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$out/next.tgz" --exclude='.next/cache' --exclude='.next/node_modules' -C .next/standalone .next server.js
(cd "$out" && shasum -a 256 source.tgz next.tgz files base.sha new.sha >SHA256SUMS)
short=$(git rev-parse --short HEAD)
r=/home/garment/galina-dropzone-backups/atelier-$short-$(date +%Y%m%d%H%M%S)
ssh gb-server "umask 077; mkdir '$r'"
echo "Резервная копия $r"
rsync -az "$out/" "gb-server:$r/"
ssh gb-server bash -se -- "$base" "$rev" "$build" "$r" <<'REMOTE'
set -euo pipefail
umask 077
cd /home/garment/galina-dropzone
base=$1 rev=$2 build=$3 r=$4
exec 9>../galina-dropzone-backups/ui.lock
flock -n 9
app=galina-dropzone-app-1
repo=galina-dropzone-app
tag=$(basename "$r")
check_base() {
  test "$(docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$app")" = "$base"
  sha256sum --quiet -c "$r/base.sha"
}
check_base
(cd "$r" && sha256sum -c SHA256SUMS && mkdir build src && tar xzf next.tgz -C build && tar xzf source.tgz -C src && cd src && sha256sum --quiet -c ../new.sha)
test "$(cat "$r/build/.next/BUILD_ID")" = "$build"
docker inspect -f '{{.Image}}' "$app" >"$r/previous"
docker tag "$(cat "$r/previous")" "$repo:before-$tag"
cat > "$r/build/Dockerfile" <<DOCKER
FROM $repo:before-$tag
WORKDIR /app
USER root
RUN rm -rf /app/.next/server /app/.next/cache && install -d -o node -g node -m 0750 /app/.next/cache
COPY --chown=node:node .next/ /app/.next/
COPY --chown=node:node server.js /app/server.js
LABEL org.opencontainers.image.revision="$rev"
USER node
DOCKER
docker build -q -t "$repo:$tag" "$r/build"
probe=$(docker run --rm -d --network none "$repo:$tag")
trap 'docker rm -f "$probe" >/dev/null 2>&1 || true' EXIT
docker exec "$probe" node -e 'setTimeout(async()=>{for(const path of ["/api/health","/constructor"]){const res=await fetch("http://127.0.0.1:3000"+path);if(!res.ok)process.exit(1)}},2500)'
docker rm -f "$probe" >/dev/null
trap - EXIT
check_base
tar czf "$r/before.tgz" -T "$r/files"
docker exec "$app" node -e 'const {DatabaseSync,backup}=require("node:sqlite"); const db=new DatabaseSync(process.env.DROPZONE_DB_PATH,{readOnly:true}); backup(db,"/tmp/ui-backup.sqlite").then(()=>{const copy=new DatabaseSync("/tmp/ui-backup.sqlite"); if(copy.prepare("pragma quick_check").get().quick_check!=="ok")process.exit(1)})'
docker cp "$app:/tmp/ui-backup.sqlite" "$r/before.sqlite"
test -s "$r/before.sqlite"
cat > "$r/rollback.sh" <<'ROLLBACK'
#!/bin/bash
set -euo pipefail
r=$(cd "$(dirname "$0")" && pwd)
cd /home/garment/galina-dropzone
tar xzf "$r/before.tgz"
docker tag "$(cat "$r/previous")" galina-dropzone-app:latest
bash "$r/restart.sh"
ROLLBACK
cat > "$r/restart.sh" <<'RESTART'
set -euo pipefail
docker compose -f compose.yaml -f compose.override.yaml -f compose.payouts.yaml up -d --no-build --no-deps --force-recreate --wait --wait-timeout 90 app
RESTART
check_base
trap 'trap - ERR; bash "$r/rollback.sh"; exit 1' ERR
tar xzf "$r/source.tgz"
sha256sum --quiet -c "$r/new.sha"
docker tag "$repo:$tag" "$repo:latest"
bash "$r/restart.sh"
test "$(docker exec "$app" cat .next/BUILD_ID)" = "$build"
curl -fsS http://127.0.0.1:3400/api/health
trap - ERR
echo "Готово $rev, откат через bash $r/rollback.sh"
REMOTE
curl --retry 3 -fsS https://atelier-collaba.ru/api/health
