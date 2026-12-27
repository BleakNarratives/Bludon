#!/bin/sh
# Finds the checks that CI can skip, because Udon ran them for this commit in a clean sandbox.
# It trusts nothing that it cannot read, and then CI runs every check.
set -u
proven='[]'

say() {
  echo "$1"
  echo "$1" >> "$GITHUB_STEP_SUMMARY"
}

finish() {
  echo "proven=$proven" >> "$GITHUB_OUTPUT"
  exit 0
}

run_all() {
  say "CI runs every check, because $1."
  finish
}

read_event() { jq -r "$1 // empty" "$GITHUB_EVENT_PATH"; }

[ "$GITHUB_EVENT_NAME" = pull_request ] || run_all 'this is no pull request'
# A person who starts CI again wants to see it run.
[ "$GITHUB_RUN_ATTEMPT" = 1 ] || run_all 'somebody started it again'
[ "$(read_event .pull_request.head.repo.full_name)" = "$GITHUB_REPOSITORY" ] ||
  run_all 'the pull request comes from another repository'

# GitHub merges the pull request into its base for a trial. The first parent is the base.
base=$(git rev-parse --verify --quiet 'HEAD^1') || run_all 'the base is not here'
head=$(git rev-parse --verify --quiet 'HEAD^2') || run_all 'the head is not here'
if [ "$(git rev-parse HEAD)" != "$GITHUB_SHA" ] || [ "$(read_event .pull_request.head.sha)" != "$head" ]; then
  run_all 'this is not the merge of the pull request'
fi
# Nobody has reviewed the new definition of the checks yet.
git diff-tree -r --quiet "$base" "$head" -- .udon/environment.yaml .github ||
  run_all 'the pull request and its base do not have the same definition of the checks'
# The base has nothing that Udon did not test.
is_same=no
[ "$(git rev-parse 'HEAD^{tree}')" = "$(git rev-parse 'HEAD^2^{tree}')" ] && is_same=yes

while IFS= read -r line; do
  [ -n "$line" ] || continue
  name=${line%%: *}
  command=${line#*: }
  digest=$(printf %s "$command" | shasum -a 256 | cut -d ' ' -f 1)
  # The newest status is the first one. An app and a workflow are no "User", so they prove nothing.
  status=$(jq -r --arg context "udon/$name" '
    [.[][] | select(.context == $context)][0]
    | select(.state == "success" and .creator.type == "User")
    | .creator.login, .description' "$STATUSES") || status=''
  person=$(printf '%s\n' "$status" | sed -n 1p)
  claim=$(printf '%s\n' "$status" | sed 1d)
  if [ -z "$status" ]; then
    say "- $name runs. It has no proof."
  elif [ "$claim" = "base:any command:$digest" ] ||
    { [ $is_same = yes ] && [ "$claim" = "base:$base command:$digest" ]; }; then
    say "- $name is skipped. It passed in a sandbox of $person."
    proven=$(jq -cn --argjson proven "$proven" --arg name "$name" '$proven + [$name]')
  else
    say "- $name runs. Its proof is for another base or another command."
  fi
done << END
$CHECKS
END
finish
