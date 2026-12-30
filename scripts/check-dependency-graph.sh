#!/usr/bin/env bash
# Reports whether the repository's dependency graph is enabled, which
# actions/dependency-review-action needs. Enabling it is a repository setting
# that only an administrator can change, so pull requests skip the review
# with a warning while pushes to main fail with instructions.
#
# Report a disabled graph only when GitHub says so explicitly. An ambiguous
# 403 can also indicate missing token permissions. Check for an empty
# index separately, requiring proof that the base lockfile is readable.
#
# Usage: check-dependency-graph.sh <base-sha> <head-sha> [--require]
# Needs GH_TOKEN and REPO; writes `enabled=true|false` and
# `state=enabled|disabled|empty|unavailable` to GITHUB_OUTPUT.
# Optional: DEPENDENCY_GRAPH_ATTEMPTS (default 3),
# DEPENDENCY_GRAPH_RETRY_SECONDS (default 10) and DEPENDENCY_GRAPH_DEBUG=1,
# which prints the attempt, exit status and decision without response bodies.
set -euo pipefail
BASE="${1:?base commit is required}"
HEAD="${2:?head commit is required}"
MODE="${3:-}"
ATTEMPTS="${DEPENDENCY_GRAPH_ATTEMPTS:-3}"
RETRY_SECONDS="${DEPENDENCY_GRAPH_RETRY_SECONDS:-10}"
SETTINGS="https://github.com/${REPO:?REPO is required}/settings/security_analysis"

debug() {
  if [ "${DEPENDENCY_GRAPH_DEBUG:-0}" = 1 ]; then echo "[debug] $*"; fi
}

# Prints enabled, disabled, unavailable or retry for one answer of `gh api`.
classify() {
  local status="$1" response="$2" diagnostic="$3"
  if [ "$status" = 0 ]; then
    if jq -se 'length == 1 and (.[0] | type == "array" and all(.[];
      type == "object" and (.change_type == "added" or .change_type == "removed")
      and ([.manifest, .ecosystem, .name, .version] | all(type == "string" and test("[^[:space:]]")))))' <<< "$response" >/dev/null 2>&1; then
      echo enabled
    else
      echo retry
    fi
  elif grep -Eqi 'rate limit|\(HTTP (429|5[0-9][0-9])\)|unexpected end of JSON input|connection reset|timed? out' <<< "$response $diagnostic"; then
    echo retry
  elif [[ "$diagnostic" == *'(HTTP 403)' ]]; then
    # Only a complete 403 message can authorize skipping PR review. When
    # gh also returns a REST body it must agree with the CLI diagnostic.
    local message="${diagnostic#gh: }"
    message="${message% (HTTP 403)}"
    if [[ "$diagnostic" != "gh: $message (HTTP 403)" ]] ||
       { [ -n "$response" ] && ! jq -se --arg message "$message" \
         'length == 1 and .[0].message == $message and (.[0].status | tostring) == "403"' \
         <<< "$response" >/dev/null 2>&1; }; then
      echo unavailable
    elif [[ "${message,,}" =~ ^(the\ )?dependency\ graph\ (is|has\ been)\ (disabled|not\ enabled)(\ for\ this\ repository)?\.?$ ]]; then
      echo disabled
    elif [ "$message" = Forbidden ] && empty_graph; then
      echo empty
    else
      echo unavailable
    fi
  elif grep -Eq '\(HTTP 4[0-9][0-9]\)' <<< "$diagnostic"; then
    echo unavailable
  else
    echo retry
  fi
}

empty_graph() {
  # The variables in the query are bound by GraphQL, not the shell.
  # shellcheck disable=SC2016
  gh api graphql -F owner="${REPO%/*}" -F name="${REPO#*/}" \
    -F expression="$BASE:package-lock.json" \
    -f query='query($owner:String!, $name:String!, $expression:String!) {
      repository(owner:$owner,name:$name) {
        object(expression:$expression) { __typename }
        dependencyGraphManifests(first:1) { totalCount }
      }
    }' | jq -se 'length == 1 and (.[0] | .errors == null and
      .data.repository.object.__typename == "Blob" and
      .data.repository.dependencyGraphManifests.totalCount == 0)' >/dev/null
}

diagnostics="$(mktemp)"
trap 'rm -f "$diagnostics"' EXIT
state=unavailable
response=""
for attempt in $(seq 1 "$ATTEMPTS"); do
  status=0
  response="$(gh api "repos/$REPO/dependency-graph/compare/$BASE...$HEAD" 2>"$diagnostics")" || status=$?
  verdict="$(classify "$status" "$response" "$(cat "$diagnostics")")"
  debug "attempt $attempt/$ATTEMPTS: exit $status, verdict $verdict"
  # A just-enabled graph may still be indexing the first lockfile.
  if [ "$verdict" = empty ] && [ "$attempt" -lt "$ATTEMPTS" ]; then
    echo "No indexed manifests yet. Checking again in ${RETRY_SECONDS}s."
    sleep "$RETRY_SECONDS"
    RETRY_SECONDS=$((RETRY_SECONDS * 2))
    continue
  fi
  if [ "$verdict" != retry ]; then
    state="$verdict"
    break
  fi
  if [ "$attempt" -lt "$ATTEMPTS" ]; then
    echo "GitHub did not give a definite answer (attempt $attempt/$ATTEMPTS); retrying in ${RETRY_SECONDS}s."
    sleep "$RETRY_SECONDS"
    RETRY_SECONDS=$((RETRY_SECONDS * 2))
  fi
done

enabled=false
[ "$state" = enabled ] && enabled=true
{
  echo "enabled=$enabled"
  echo "state=$state"
} >> "${GITHUB_OUTPUT:-/dev/null}"
[ "$state" = enabled ] && { echo "The dependency graph is enabled."; exit 0; }


if [ "$state" = disabled ]; then
  message="The dependency graph of $REPO is disabled, so dependency review cannot run. \
A repository administrator has to enable \"Dependency graph\" at $SETTINGS."
elif [ "$state" = empty ]; then
  message="GitHub reports no indexed dependency manifests for $REPO despite a readable lockfile. \
Ask a repository administrator to enable \"Dependency graph\" at $SETTINGS and wait for indexing."
else
  message="Could not tell whether the dependency graph of $REPO is enabled: \
the GitHub API could not confirm access. Check \"Dependency graph\" at $SETTINGS \
and verify that the workflow token has repository contents access. \
Set DEPENDENCY_GRAPH_DEBUG=1 to trace each attempt."
fi
if [ "$state" = unavailable ] || [ "$MODE" = "--require" ]; then
  echo "::error::$message"
  exit 1
fi
echo "::warning::$message Skipping dependency review for this pull request."
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  printf '### Dependency review unavailable\n\n%s\n\nThe npm lock audits run independently.\n' "$message" >> "$GITHUB_STEP_SUMMARY"
fi
