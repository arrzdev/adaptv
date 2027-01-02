#!/usr/bin/env bash
# What a new developer does first: `create-adaptv`'s app and `examples/basic`, installed from
# the packed tarballs with no lockfile, outside the checkout, then built for the web. A release
# of a dependency of a dependency can break that install with no change in this repository.
#
#   bash .github/fresh-install/install.sh
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/fresh-install.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

echo "pack"
(cd "$REPO" && pnpm build >/dev/null && pnpm pack --pack-destination "$WORK" >/dev/null)
(cd "$REPO/packages/create-adaptv" && pnpm pack --pack-destination "$WORK" >/dev/null)
ADAPTV_TGZ="$(ls "$WORK"/adaptv-[0-9]*.tgz)"
CREATE_TGZ="$(ls "$WORK"/create-adaptv-*.tgz)"

echo "scaffold"
mkdir "$WORK/create"
tar -xzf "$CREATE_TGZ" -C "$WORK/create"
node --input-type=module -e '
  const { create } = await import(process.argv[1])
  create({ dir: process.argv[2], name: "fresh-app", adaptv: `file:${process.argv[3]}` })
' "$WORK/create/package/create.mjs" "$WORK/created" "$ADAPTV_TGZ"

# The example names the tarball two levels up, so it keeps that shape outside the checkout.
# Only tracked files: no node_modules or lockfile from an earlier run.
echo "copy examples/basic"
(cd "$REPO" && git ls-files -z examples/basic | xargs -0 -I{} sh -c 'mkdir -p "$1/$(dirname "$2")" && cp "$2" "$1/$2"' _ "$WORK" {})

for app in "$WORK/created" "$WORK/examples/basic"; do
  echo "install and build: ${app#"$WORK"/}"
  (cd "$app" && CI= pnpm install --no-frozen-lockfile && pnpm build)
done

echo "fresh install passed"
