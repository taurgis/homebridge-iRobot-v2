#!/usr/bin/env node
// Validates the repo's spec graph: every .md file whose frontmatter carries `id` and
// `type` is a spec node. Checks duplicate ids, dangling parent/depends-on/references/
// implements/covers links, parent cycles, unknown `status` values, missing parents and
// `tags` paths that no longer exist. Mirrors what the host's spec_validate
// reports, so agents in harnesses without the spec tools can run
// the same gate: `node scripts/spec-graph-check.mjs` (exit 1 on any finding).
//
// Zero dependencies, Node >= 20. Used by .githooks/pre-commit and
// scripts/spec-hooks.mjs. SPEC_GRAPH_CHECK_SKIP=1 exits 0 without checking.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const SKIP_DIRS = new Set(['.git', 'dist', 'docs', 'node_modules', '.thinkrail']);
const SPEC_PATH = /^specs\//;
const SPEC_ROOT_FILES = new Set(['goal-and-requirements.md', 'architecture.md']);

// A path counts as a spec when it sits in a known spec location or its file carries
// id+type frontmatter.
function looksLikeSpec(root, path) {
    if (SPEC_PATH.test(path) || SPEC_ROOT_FILES.has(path)) {return true;}
    if (!path.endsWith('.md')) {return false;}
    try {
        const head = readFileSync(join(root, path), 'utf8').slice(0, 2000);
        if (!head.startsWith('---\n')) {return false;}
        const end = head.indexOf('\n---', 4);
        const frontmatter = end === -1 ? head : head.slice(0, end);
        return /^id:\s*\S/m.test(frontmatter) && /^type:\s*\S/m.test(frontmatter);
    } catch {
        return false;
    }
}

function stagedSpecFiles(root) {
    try {
        const out = execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR'], {
            cwd: root,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
        });
        return out.split('\n').filter((line) => line !== '' && looksLikeSpec(root, line));
    } catch {
        return null; // not a git repo / git missing
    }
}
const LINK_FIELDS = ['parent', 'depends-on', 'references', 'implements', 'covers'];
const STATUSES = new Set(['draft', 'active', 'stale', 'done', 'deprecated']);
const LIST_FIELDS = new Set(['depends-on', 'references', 'implements', 'covers', 'tags']);

function* walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.') && entry.name !== '.') {
            if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) {continue;}
        }
        if (SKIP_DIRS.has(entry.name)) {continue;}
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            yield* walk(full);
        } else if (entry.isFile() && entry.name.endsWith('.md')) {
            yield full;
        }
    }
}

// Parses the YAML-subset frontmatter the spec tools use: `key: value` scalars and
// `key:` followed by `  - item` list entries. A scalar value may itself contain
// colons; only the first `: ` splits key from value.
function parseFrontmatter(text) {
    if (!text.startsWith('---\n')) {return null;}
    const end = text.indexOf('\n---', 4);
    if (end === -1) {return null;}
    const lines = text.slice(4, end).split('\n');
    const fields = {};
    let lastKey = null;
    for (const line of lines) {
        const listItem = /^\s+-\s+(.*)$/.exec(line);
        if (listItem && lastKey && LIST_FIELDS.has(lastKey)) {
            fields[lastKey].push(unquote(listItem[1].trim()));
            continue;
        }
        const scalar = /^([A-Za-z][\w-]*):(?:\s+(.*))?$/.exec(line);
        if (!scalar) {continue;}
        const [, key, raw] = scalar;
        if (raw === undefined || raw.trim() === '') {
            fields[key] = LIST_FIELDS.has(key) ? [] : '';
        } else if (LIST_FIELDS.has(key) && raw.trim().startsWith('[')) {
            // Flow-style list, as the spec tools write them: `depends-on: [a, b]`.
            const inner = raw.trim().slice(1, raw.trim().endsWith(']') ? -1 : undefined);
            fields[key] = inner
                .split(',')
                .map((item) => unquote(item.trim()))
                .filter((item) => item !== '');
        } else {
            fields[key] = unquote(raw.trim());
        }
        lastKey = key;
    }
    return fields;
}

function unquote(value) {
    if (
        value.length >= 2 &&
        ((value.startsWith('"') && value.endsWith('"')) ||
            (value.startsWith('\'') && value.endsWith('\'')))
    ) {
        return value.slice(1, -1);
    }
    return value;
}

function main() {
    if (process.env.SPEC_GRAPH_CHECK_SKIP === '1') {
        console.log('spec-graph-check: skipped (SPEC_GRAPH_CHECK_SKIP=1)');
        return 0;
    }
    const args = process.argv.slice(2);
    const stagedOnly = args[0] === '--staged';
    const root = resolve(args[stagedOnly ? 1 : 0] ?? process.cwd());
    if (stagedOnly) {
        const staged = stagedSpecFiles(root);
        if (staged === null) {return 0;} // not a git repo: nothing staged to gate
        if (staged.length === 0) {
            console.log('spec-graph-check: no staged spec files, nothing to gate');
            return 0;
        }
    }
    const nodes = new Map(); // id -> { path, fields }
    const filesWithIdOnly = [];
    const errors = [];

    for (const file of walk(root)) {
        const fields = parseFrontmatter(readFileSync(file, 'utf8'));
        if (!fields) {continue;}
        const hasId = typeof fields.id === 'string' && fields.id !== '';
        const hasType = typeof fields.type === 'string' && fields.type !== '';
        if (!hasId && !hasType) {continue;}
        const rel = relative(root, file);
        if (hasId && !hasType) {
            filesWithIdOnly.push(rel);
            continue;
        }
        if (!hasId) {continue;} // type without id is not a spec
        if (nodes.has(fields.id)) {
            errors.push(
                `duplicate id "${fields.id}" in ${rel} and ${relative(root, nodes.get(fields.id).path)}`,
            );
            continue;
        }
        nodes.set(fields.id, { path: file, fields });
    }

    for (const rel of filesWithIdOnly) {
        errors.push(`${rel}: has frontmatter id but no type; not indexed as a spec`);
    }

    // Dangling links.
    for (const [, node] of nodes) {
        const rel = relative(root, node.path);
        for (const field of LINK_FIELDS) {
            const value = node.fields[field];
            if (value === undefined) {continue;}
            const links = Array.isArray(value) ? value : [value];
            for (const link of links) {
                if (!nodes.has(link)) {errors.push(`${rel}: ${field} -> "${link}" has no spec with that id`);}
            }
        }
    }

    // Lifecycle, hierarchy and code paths. A `tags` entry that contains "/" or "." is a path into the repository
    // and must exist, so a spec cannot keep pointing at a file that was renamed or deleted.
    for (const node of nodes.values()) {
        const rel = relative(root, node.path);
        const { status, type, parent, tags } = node.fields;
        if (status !== undefined && !STATUSES.has(status)) {
            errors.push(`${rel}: status "${status}" is not one of ${[...STATUSES].join(', ')}`);
        }
        if (type !== 'goal-and-requirements' && (typeof parent !== 'string' || parent === '')) {
            errors.push(`${rel}: only the goal-and-requirements spec may have no parent`);
        }
        for (const tag of Array.isArray(tags) ? tags : []) {
            if (/[/.]/.test(tag) && !existsSync(join(root, tag))) {
                errors.push(`${rel}: tag "${tag}" is not a path that exists in the repository`);
            }
        }
    }

    // Inline `[[id]]` links in the body must point at a spec too.
    for (const node of nodes.values()) {
        const rel = relative(root, node.path);
        const body = readFileSync(node.path, 'utf8');
        for (const match of body.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
            if (!nodes.has(match[1])) {errors.push(`${rel}: [[${match[1]}]] has no spec with that id`);}
        }
    }

    // Parent cycles.
    const WHITE = 0, GRAY = 1, BLACK = 2;
    const color = new Map([...nodes.keys()].map((id) => [id, WHITE]));
    const stack = [];
    const visit = (id) => {
        color.set(id, GRAY);
        stack.push(id);
        const parent = nodes.get(id).fields.parent;
        if (typeof parent === 'string' && parent !== '' && nodes.has(parent)) {
            if (color.get(parent) === GRAY) {
                const cycle = [...stack.slice(stack.indexOf(parent)), parent].join(' -> ');
                errors.push(`parent cycle: ${cycle}`);
            } else if (color.get(parent) === WHITE) {
                visit(parent);
            }
        }
        stack.pop();
        color.set(id, BLACK);
    };
    for (const id of nodes.keys()) {if (color.get(id) === WHITE) {visit(id);}}

    if (errors.length > 0) {
        console.error(`spec graph invalid (${errors.length} finding${errors.length === 1 ? '' : 's'}):`);
        for (const error of errors) {console.error(`  - ${error}`);}
        return 1;
    }
    let linkCount = 0;
    for (const node of nodes.values()) {
        for (const field of LINK_FIELDS) {
            const value = node.fields[field];
            if (value === undefined) {continue;}
            linkCount += Array.isArray(value) ? value.length : 1;
        }
        linkCount += (readFileSync(node.path, 'utf8').match(/\[\[[^\]\n]+\]\]/g) ?? []).length;
    }
    console.log(`spec graph valid: ${nodes.size} nodes, ${linkCount} links`);
    return 0;
}

process.exit(main());
