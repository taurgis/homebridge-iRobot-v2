#!/usr/bin/env bash
# Claude Code Stop hook: the fast checks, run when Claude is about to finish a turn.
# Spec graph + lint + typecheck take a few seconds; tests and build stay manual/CI.
#
# A red check exits 2, which hands stderr back to Claude so it fixes the problem before
# stopping. To nudge rather than trap, a turn that was already continued by this hook
# (`stop_hook_active: true`) is allowed to stop. Fails open when node_modules is missing.
set -uo pipefail
input=$(cat)
if printf '%s' "$input" | grep -Eq '"stop_hook_active"[[:space:]]*:[[:space:]]*true'; then
  exit 0
fi
[ "${SPEC_HOOKS_SKIP:-}" = "1" ] && exit 0
cd "${CLAUDE_PROJECT_DIR:-$(dirname "$0")/../..}" || exit 0
[ -d node_modules ] || exit 0
out=$(
  {
    node scripts/spec-graph-check.mjs &&
      npm run --silent lint &&
      npm run --silent typecheck
  } 2>&1
)
status=$?
if [ "$status" -ne 0 ]; then
  printf 'quick-ci failed (fix before finishing):\n%s\n' "$(printf '%s' "$out" | tail -n 40)" >&2
  exit 2
fi
exit 0
