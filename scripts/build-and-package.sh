#!/usr/bin/env bash

set -euo pipefail
set -x

cd "$(git rev-parse --show-toplevel)"

VERSION="$(jq -r ".version" <package.json)"
DIST_NAME="aimi-music.$1.v${VERSION}"

# Rollback: if any step fails after `dist` has been renamed to $DIST_NAME,
# move it back so the next build starts from a usable `dist`.
trap 'rc=$?; if [ "$rc" -ne 0 ] && [ -d "${DIST_NAME}" ] && [ ! -d dist ]; then echo "Build failed, rolling back ${DIST_NAME} -> dist" >&2; mv "${DIST_NAME}" dist; fi' EXIT

case "$1" in
"modern") npm run build -- --modern ;;
"legacy") npm run build ;;
"extension") npm run make-extension ;;
"--all")
  "$0" legacy
  "$0" extension
  "$0" modern
  exit 0
  ;;

*)
  echo "Unknown command: $1"
  exit 1
  ;;
esac

if [ ! -d dist ]; then
  echo "dist/ not found after build step: $1" >&2
  exit 1
fi

cp README.md LICENSE dist/
mv dist "${DIST_NAME}"
zip -rJ9 "${DIST_NAME}.zip" "${DIST_NAME}"

if [ "$1" = "legacy" ]; then
  # For upcoming extension build
  mv "${DIST_NAME}" dist
else
  rm -rf "${DIST_NAME}"
fi
