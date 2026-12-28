#!/bin/sh
# Makes the draft of a release from the programs that GitHub built for a tag: scripts/release.sh v0.1.0
# It runs on a Mac with the Developer ID of Reyz Inc. in its keychain.
#   UDON_NOTARY_PROFILE  the login of notarytool in the keychain (default: tusk, as for Ramen)
set -eu

IDENTITY='Developer ID Application: Reyz Inc. (24UQQNNV3U)'
TEAM=24UQQNNV3U
PROFILE="${UDON_NOTARY_PROFILE:-tusk}"

fail() {
  echo "release: $1" >&2
  exit 1
}

sign() {
  system="$1"
  mkdir "$work/$system"
  tar -xzf "$work/unsigned-$system.tar.gz" -C "$work/$system"
  program="$work/$system/udon"
  codesign --force --options runtime --timestamp --entitlements scripts/macos-entitlements.plist \
    --sign "$IDENTITY" "$program"
  codesign --verify --strict \
    -R="anchor apple generic and certificate leaf[subject.OU] = \"$TEAM\"" "$program"
  codesign --display --verbose=2 "$program" 2> "$work/$system.txt"
  grep -q 'flags=.*runtime' "$work/$system.txt" || fail "$system has no hardened runtime."
  grep -q '^Timestamp=' "$work/$system.txt" || fail "$system has no timestamp."

  echo "Apple checks $system"
  ditto -c -k "$program" "$work/$system.zip"
  # It can end without an error although Apple said no, so only the status counts.
  xcrun notarytool submit "$work/$system.zip" --keychain-profile "$PROFILE" \
    --wait --timeout 40m --output-format json > "$work/$system.json" || true
  status="$(jq -r .status "$work/$system.json" || true)"
  [ "$status" = Accepted ] || fail "Apple did not accept $system. $(cat "$work/$system.json")"

  # This runs our own commit, as its build does. It proves that the program works with its signature.
  UDON_PROGRAM="$program" bun --eval \
    "const { tryProgram } = await import('./scripts/try-program.ts'); await tryProgram(Bun.env.UDON_PROGRAM);"
  tar -czf "$work/release/udon-$system.tar.gz" -C "$work/$system" udon LICENSE THIRD-PARTY-LICENSES.txt
}

main() {
  tag="${1:-}"
  [ -n "$tag" ] || fail 'name the tag, for example v0.1.0.'
  cd "$(dirname "$0")/.."
  repository="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"
  # A branch of a fork can have the name of the tag, so the commit and the event count too.
  commit="$(gh api "repos/$repository/commits/refs/tags/$tag" --jq .sha)"
  run="$(gh run list --workflow release.yaml --event push --branch "$tag" --commit "$commit" \
    --status success --limit 1 --json databaseId --jq '.[0].databaseId // empty')"
  [ -n "$run" ] || fail "GitHub has not built $tag yet."
  source="$(gh api "repos/$repository/actions/runs/$run" --jq .head_repository.full_name)"
  [ "$source" = "$repository" ] || fail "$source built this, not $repository."

  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  mkdir "$work/release"
  gh run download "$run" --dir "$work/all"
  for system in linux-arm64 linux-x64; do
    mv "$work/all/udon-$system/udon-$system.tar.gz" "$work/release/"
  done
  for system in darwin-arm64 darwin-x64; do
    mv "$work/all/unsigned-$system/unsigned-$system.tar.gz" "$work/"
    sign "$system"
  done

  downloads="https://github.com/$repository/releases/download/$tag"
  sed "s|@DOWNLOADS@|$downloads|" scripts/install.sh > "$work/release/install.sh"
  (cd "$work/release" && shasum -a 256 -- * > "$work/SHA256SUMS")
  mv "$work/SHA256SUMS" "$work/release/"
  gh release create "$tag" "$work"/release/* --draft --verify-tag --title "Udon ${tag#v}" --generate-notes
}

main "$@"
