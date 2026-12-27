#!/bin/sh
# Installs Udon for macOS or Linux, or brings it up to date.
#   UDON_INSTALL    the folder for the program (default: ~/.local/bin)
#   UDON_DOWNLOADS  another address with the files of a release
set -eu

fail() {
  echo "udon: $1" >&2
  exit 1
}

# Everything is in a function, so a download that breaks off runs nothing.
main() {
  # The release writes the address of its own files here. Nothing else in the repository names it.
  downloads="${UDON_DOWNLOADS:-@DOWNLOADS@}"
  target="${UDON_INSTALL:-$HOME/.local/bin}"

  case "$(uname -s)" in
    Darwin) system=darwin ;;
    Linux) system=linux ;;
    *) fail "there is no program for $(uname -s). On Windows, use Udon inside of WSL." ;;
  esac
  case "$(uname -m)" in
    arm64 | aarch64) processor=arm64 ;;
    x86_64 | amd64) processor=x64 ;;
    *) fail "there is no program for the processor $(uname -m)." ;;
  esac
  # A shell that runs through Rosetta names the wrong processor.
  if [ "$system" = darwin ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]; then
    processor=arm64
  fi
  if [ "$system" = linux ] && [ -z "$(find /lib /lib64 -maxdepth 1 -name 'ld-linux*' 2>/dev/null)" ]; then
    fail "this Linux has no glibc, and Udon needs it. Alpine is such a Linux."
  fi

  file="udon-$system-$processor.tar.gz"
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  echo "Downloading $file"
  curl -fsSL --retry 3 -o "$work/$file" "$downloads/$file"
  curl -fsSL --retry 3 -o "$work/SHA256SUMS" "$downloads/SHA256SUMS"

  wanted="$(awk -v file="$file" '$2 == file { print $1 }' "$work/SHA256SUMS")"
  if command -v sha256sum >/dev/null 2>&1; then
    found="$(sha256sum "$work/$file")"
  else
    found="$(shasum -a 256 "$work/$file")"
  fi
  if [ -z "$wanted" ] || [ "$wanted" != "${found%% *}" ]; then
    fail "the checksum of $file is wrong. Nothing changed."
  fi

  tar -xzf "$work/$file" -C "$work"
  mkdir -p "$target"
  # A move replaces the program at once, also while an older one runs.
  cp "$work/udon" "$target/.udon-new"
  mv -f "$target/.udon-new" "$target/udon"
  echo "Installed Udon $("$target/udon" --version) in $target"
  case ":$PATH:" in
    *":$target:"*) ;;
    *) echo "Add $target to your PATH to start it with: udon" ;;
  esac
  command -v git >/dev/null 2>&1 || echo "Udon also needs git: https://git-scm.com/downloads"
}

main
