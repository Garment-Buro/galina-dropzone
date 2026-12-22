#!/bin/bash
# Run from the production worktree on the Mac.
set -euo pipefail
cd "$(dirname "$0")/.."
test -z "$(git status --porcelain)" || { echo "Сначала сохраните изменения в Git"; exit 1; }
rev=$(git rev-parse HEAD)
mkdir -p .data
rm -f .data/ui-ready
DROPZONE_STANDALONE=1 DROPZONE_DB_PATH=.data/qa-build.sqlite npm run build
cp -R .next/static .next/standalone/.next/
cp -R public assets .next/standalone/
db=".data/ui-$rev/qa-$(date +%s).sqlite"
mkdir -p "$(dirname "$db")"
export DROPZONE_TEST_URL=http://127.0.0.1:3291
HOSTNAME=127.0.0.1 PORT=3291 DROPZONE_DB_PATH="$PWD/$db" DROPZONE_PUBLIC_ORIGIN="$DROPZONE_TEST_URL" DROPZONE_EMAIL_CODE_SECRET="$(uuidgen)" node .next/standalone/server.js &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for i in {1..30}; do
  kill -0 "$pid"
  if curl -fs "$DROPZONE_TEST_URL/api/health" >/dev/null; then break; fi
  sleep 1
done
kill -0 "$pid"
curl -fsS "$DROPZONE_TEST_URL/api/health"
DROPZONE_TEST_DATABASE="$db" node_modules/.bin/playwright test tests/{buyer-ui,card-photos,checkout-browser,checkout-providers,checkout-widget,constructor,constructor-camera,fit-popup,partner-cabinet,partner-item-ui,product-fields,release,wardrobe-button}.spec.ts --workers=3
test -z "$(git status --porcelain)"
test "$rev" = "$(git rev-parse HEAD)"
echo "$rev $(cat .next/standalone/.next/BUILD_ID)" > .data/ui-ready
