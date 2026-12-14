#!/usr/bin/env node
// Spec-graph upkeep hooks, shared by every harness wiring (see .claude/settings.json,
// .githooks/pre-commit). Zero dependencies, Node >= 20.
//
//   node scripts/spec-hooks.mjs <verb>      # JSON hook payload on stdin
//
// Verbs:
//   session-start  inject the spec-graph rule as session context (never blocks)
//   post-tool      after an edit/write/patch/bash tool call that touched src/, test/,
//                  tools/, the config schema or package.json, append a reminder to update the owning spec; after a
//                  spec-file edit, remind to keep the graph valid
//   pre-tool       on `git commit` with spec files staged, or on any `git push`, run
//                  scripts/spec-graph-check.mjs and deny the command when the graph
//                  is invalid
//
// The harness is detected from the payload's hook_event_name (PascalCase = Claude
// Code, snake_case = Vibe) or CLAUDE_PROJECT_DIR, and the response is shaped for it:
// Vibe wants decision/hook_specific_output, Claude Code wants decision:"block" /
// hookSpecificOutput. Fail open: malformed stdin or any unexpected error exits 0
// with nothing on stdout. SPEC_HOOKS_SKIP=1 disables every verb.

import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const CHECKER = join(SCRIPT_DIR, 'spec-graph-check.mjs');

const SESSION_CONTEXT = [
    'homebridge-irobot-v2 orientation: the specs are ground truth — goal-and-requirements.md,',
    'architecture.md and specs/ (frontmatter id/type plus parent/depends-on/references/implements',
    'links). Read goal-and-requirements.md and the spec that owns the area before you change',
    'behaviour. Any change to what the plugin does (a feature, a behaviour change, a bug fix)',
    'starts with the choosing-a-workflow skill, then brainstorming. When a change alters a',
    'boundary, contract, invariant or decision, update the owning spec in the same change and',
    'keep its links valid. Validate with `node scripts/spec-graph-check.mjs`; commits that stage',
    'spec files are gated on it. Checks CI runs: npm run lint, npm run typecheck, npm test,',
    'npm run build.',
].join(' ');

const CODE_REMINDER = [
    'spec-graph: you changed code. If this alters a boundary, contract, invariant, or',
    'decision, update the owning spec (specs/**, architecture.md, goal-and-requirements.md)',
    'in the same change. Commits staging spec files must pass `node scripts/spec-graph-check.mjs`.',
].join(' ');

const SPEC_REMINDER = [
    'spec-graph: you changed a spec file. Keep its frontmatter links valid —',
    '`node scripts/spec-graph-check.mjs` checks the whole graph and gates commits that',
    'stage spec files (SPEC_HOOKS_SKIP=1 bypasses the hook).',
].join(' ');

const SPEC_PATH = /^specs\//;
const SPEC_ROOT_FILES = new Set([
    'goal-and-requirements.md',
    'architecture.md',
]);
const isSpecPath = (p) => SPEC_PATH.test(p) || SPEC_ROOT_FILES.has(p);
const CODE_ROOT_FILES = new Set(['config.schema.json', 'package.json']);
const isCodePath = (p) =>
    /^(src|test|tools|homebridge-ui)\//.test(p) || CODE_ROOT_FILES.has(p);

function readPayload() {
    return new Promise((resolvePromise) => {
        let data = '';
        process.stdin.setEncoding('utf8');
        process.stdin.on('data', (chunk) => (data += chunk));
        process.stdin.on('end', () => {
            try {
                resolvePromise(JSON.parse(data));
            } catch {
                resolvePromise(null); // fail open
            }
        });
        process.stdin.on('error', () => resolvePromise(null));
    });
}

function detectHarness(payload) {
    const event = String(payload?.hook_event_name ?? '');
    if (event && /^[A-Z]/.test(event)) {return 'claude';}
    if (process.env.CLAUDE_PROJECT_DIR) {return 'claude';}
    return 'vibe';
}

function emitContext(harness, text) {
    const body =
        harness === 'claude'
            ? { hookSpecificOutput: { additionalContext: text } }
            : { hook_specific_output: { additional_context: text } };
    process.stdout.write(JSON.stringify(body) + '\n');
}

function emitDeny(harness, reason) {
    const body = harness === 'claude' ? { decision: 'block', reason } : { decision: 'deny', reason };
    process.stdout.write(JSON.stringify(body) + '\n');
}

function touchedPaths(toolInput) {
    if (!toolInput || typeof toolInput !== 'object') {return [];}
    const paths = [];
    for (const key of ['file_path', 'path', 'filePath', 'filename']) {
        if (typeof toolInput[key] === 'string') {paths.push(toolInput[key]);}
    }
    if (typeof toolInput.command === 'string') {
        for (const match of toolInput.command.matchAll(/[\w./-]+\.(?:ts|js|mjs|json|md|sh)/g)) {
            paths.push(match[0]);
        }
    }
    return paths.map((p) => p.replaceAll('\\', '/').replace(/^\.\//, ''));
}

// `git commit` is gated only when it stages spec files (`--staged`); `git push` always
// checks the working-tree graph so a --no-verify commit cannot slip through.
function runChecker(root, stagedOnly) {
    const args = stagedOnly ? [CHECKER, '--staged', root] : [CHECKER, root];
    return spawnSync(process.execPath, args, { encoding: 'utf8' });
}

function checkerFailureReason(result) {
    const detail = (result.stderr || result.stdout || '').trim().split('\n').slice(0, 10).join('\n');
    return [
        'spec graph is invalid — fix the findings below (or bypass this hook with',
        'SPEC_HOOKS_SKIP=1):',
        detail,
    ].join('\n');
}

async function main() {
    if (process.env.SPEC_HOOKS_SKIP === '1') {return 0;}
    const verb = process.argv[2];
    const payload = await readPayload();
    if (!payload) {return 0;} // fail open
    const harness = detectHarness(payload);
    const root = resolve(payload.cwd || process.cwd());

    if (verb === 'session-start') {
        emitContext(harness, SESSION_CONTEXT);
        return 0;
    }

    if (verb === 'post-tool') {
        const paths = touchedPaths(payload.tool_input);
        if (paths.some(isCodePath)) {emitContext(harness, CODE_REMINDER);}
        else if (paths.some(isSpecPath)) {emitContext(harness, SPEC_REMINDER);}
        return 0;
    }

    if (verb === 'pre-tool') {
        const command = String(payload.tool_input?.command ?? '');
        const gitCall = /(?:^|\s)git(?:\s+-C\s+\S+)*(?:\s+\S+)*\s+(commit|push)\b/.exec(command);
        if (!gitCall) {return 0;}
        try {
            const result = runChecker(root, gitCall[1] === 'commit');
            if (result.status !== 0) {
                emitDeny(harness, checkerFailureReason(result));
                return 0; // the deny is in the response; the process itself exits 0
            }
        } catch {
            return 0; // fail open: git unavailable etc.
        }
        return 0;
    }

    return 0; // unknown verb: silent passthrough
}

main().then(
    (code) => process.exit(code),
    () => process.exit(0), // never block on an unexpected error
);
