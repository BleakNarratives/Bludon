#!/bin/sh
# Brings a published release to Homebrew: scripts/tap.sh v0.1.0
#   UDON_TAP  the repository of the formula (default: reyzai/homebrew-udon)
set -eu

main() {
  tag="${1:?Name the tag, for example v0.1.0.}"
  cd "$(dirname "$0")/.."
  repository="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"
  downloads="https://github.com/$repository/releases/download/$tag"
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  # Without a login, as Homebrew does it. So this fails when nobody else can load the release.
  # GitHub needs about a minute until everyone can load a new release.
  curl -fsSL --retry 12 --retry-delay 10 --retry-all-errors -o "$work/SHA256SUMS" "$downloads/SHA256SUMS"
  sum() {
    awk -v file="udon-$1.tar.gz" '$2 == file { print $1; found = 1 } END { exit !found }' "$work/SHA256SUMS"
  }
  gh repo clone "${UDON_TAP:-reyzai/homebrew-udon}" "$work/tap" -- --quiet
  mkdir -p "$work/tap/Formula"
  cat > "$work/tap/Formula/udon.rb" <<EOF
class Udon < Formula
  desc "Coding agent for the terminal, with a fleet of small agents"
  homepage "https://github.com/$repository"
  license "MIT"

  livecheck do
    url :stable
    strategy :github_latest
  end

  on_macos do
    depends_on macos: :ventura

    on_arm do
      url "$downloads/udon-darwin-arm64.tar.gz"
      sha256 "$(sum darwin-arm64)"
    end
    on_intel do
      url "$downloads/udon-darwin-x64.tar.gz"
      sha256 "$(sum darwin-x64)"
    end
  end

  on_linux do
    on_arm do
      url "$downloads/udon-linux-arm64.tar.gz"
      sha256 "$(sum linux-arm64)"
    end
    on_intel do
      url "$downloads/udon-linux-x64.tar.gz"
      sha256 "$(sum linux-x64)"
    end
  end

  def install
    bin.install "udon"
    doc.install "THIRD-PARTY-LICENSES.txt"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/udon --version")
  end
end
EOF
  cd "$work/tap"
  git add Formula/udon.rb
  if git diff --cached --quiet; then
    echo "The tap already has $tag."
  else
    git commit --quiet --message "Update udon to ${tag#v}"
    git push --quiet origin HEAD
    echo "The tap has $tag now."
  fi
}

main "$@"
