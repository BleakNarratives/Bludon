#!/bin/sh
# Runs "bun test" with its own temporary folder, so that nothing of the tests stays on the disk.
# The name is short, because the path of a socket must be short.
base="${TMPDIR:-/tmp}"
folder="${base%/}/u-$$"
mkdir -m 700 "$folder" || exit 1
# A test can leave a session that goes on in the background, as it does for a developer.
stop_sessions() {
  ps eww -Ao pid=,command= | grep -F "main.ts host " | grep -F "/u-$$/" | while read -r id _; do
    kill "$id" 2>/dev/null
  done
}
trap 'stop_sessions; rm -rf "$folder"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Most tests start whole programs. With more of them than processors, a small computer only waits.
cores=$(getconf _NPROCESSORS_ONLN)
case "$*" in
  *--max-concurrency=*) ;;
  *) set -- "--max-concurrency=$((cores < 8 ? cores : 8))" "$@" ;;
esac
TMPDIR="$folder" bun test "$@"
