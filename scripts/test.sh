#!/bin/sh
# Runs "bun test" with its own temporary folder, so that nothing of the tests stays on the disk.
# The name is short, because the path of a socket must be short.
base="${TMPDIR:-/tmp}"
folder="${base%/}/u-$$"
mkdir -m 700 "$folder" || exit 1
trap 'rm -rf "$folder"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
TMPDIR="$folder" bun test "$@"
