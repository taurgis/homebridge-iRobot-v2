---
id: delivery
type: module-design
title: Delivery — checks, CI, releases and docs
status: active
parent: architecture
tags: [test/verifiedByHomebridge.test.ts, .github/workflows, package.json, docs, scripts, CONTRIBUTING.md]
---

# Delivery

## Checks

Five checks: `node scripts/spec-graph-check.mjs` (the spec graph), `npm run lint` (ESLint over the whole repository: `src`, `test`, `tools`, `scripts`; no
warnings; one style with 4 spaces, single quotes and semicolons; naming rules for types, variables and functions), `npm run typecheck`, `npm test` (Vitest) and `npm run build`. CI (`build.yml`) runs all
five on Node 22, 24 and 26 for pushes to `develop` and `master`, for pull requests, and on
demand. The supported Node range is in `engines` of `package.json` (^22.13, ^24, ^26) and
must match the CI matrix. A second job (`e2e.yml`) starts Homebridge 2 and the mock in Docker and
runs five end-to-end suites: `test:e2e` (one robot in normal use), `test:e2e:faults` (network loss, a
silent connection, another app taking the connection, broken messages, missions that end by themselves), `test:e2e:config` (start-up problems
and every option), `test:e2e:cloud` (the cloud login against a mock cloud) and `test:e2e:fleet` (six robots, one per model). They drive Homebridge through its UI API
and break the mock through its control API ([[mock-roomba]]). The scenarios are listed in [[e2e-scenarios]].
Pull requests may be merged once CI is green.

The spec graph check also enforces the spec rules: valid `status`, a `parent` on every spec but the
goal, and `tags` paths that exist.

## Releases

Publishing runs when a GitHub release is published (`publish.yml`). The release's tag becomes the
package version; a version with a `-` suffix (for example `3.2.5-alpha.6`) is published to npm
under the `alpha` tag, any other under `latest`. The workflow also prepends the release notes to
`CHANGELOG.md`.

The workflow never pushes to the repository (a release run has no branch to push to, and `develop` has moved on). So the version and changelog must already be in `master` when the release is published, as the steps below say. The first 4.0.0 attempt failed at a push step for this reason, before anything reached npm.

To release (the steps a maintainer or an agent follows):

1. Collect the notes in `CHANGELOG.md` under a heading `### <version>` (for example `### 4.0.0`), in plain language: breaking changes first. Set `version` in `package.json` and `package-lock.json` to the same number (`npm version <version> --no-git-tag-version`). Semver: a breaking change means a new major number.
2. Open a pull request from `develop` to `master`, merge it once CI is green.
3. Publish a GitHub release on `master` whose tag and name are the version, with the same notes as its text. Publishing the release is the irreversible step: it starts `publish.yml`, which puts the version on npm through npm trusted publishing (no token; configured on npmjs.com for `publish.yml`). If `CHANGELOG.md` already has the heading, the workflow does not add the notes a second time.
4. Check `npm view homebridge-irobot-v2 dist-tags` afterwards: a plain version must be `latest`, a `-alpha.N` version must be `alpha`.

## Packaging

The npm package ships only what the `files` list in `package.json` names: `dist/`,
`config.schema.json`, `homebridge-ui/`, `README.md`, `CHANGELOG.md` and `LICENSE` (npm adds
`package.json` itself). This is an allowlist, so a new folder in the repository is never published by
accident. There is no `.npmignore`. Check the content with `npm pack --dry-run`.

Supported versions: Node.js 22.13+/24/26 (Node 20 reached its end of life in April 2026 and was dropped) and **Homebridge 2.0 or newer** (`engines` in
`package.json`). The code is type-checked against the current Homebridge 2 release, which has stricter
types than Homebridge 1.

## Verified by Homebridge

The plugin carries the *Verified by Homebridge* badge (verified 2024-09-22). The Homebridge team can take the badge
away when a plugin stops meeting the current requirements
(https://github.com/homebridge/plugins/wiki/Verified-Plugins, last changed 2026-11-01), so the plugin keeps meeting them:

| Requirement | How the plugin meets it | Checked by |
| --- | --- | --- |
| Dynamic platform plugin | `registerPlatform` in `src/index.ts`; accessories are restored from the cache | `test/platform.test.ts` |
| Source on GitHub with issues, published to npm, a GitHub release with notes for every version | `publish.yml` runs when a release is published ([Releases](#releases)) | release process |
| Runs on Node 22, 24 and 26 (the supported LTS lines) | `engines` and the CI matrix list exactly these | `build.yml`, `test/verifiedByHomebridge.test.ts` |
| Installs, and does nothing until configured | No settings: one warning in the log, no accessory | e2e scenario "No robots and no cloud login" |
| No install scripts that change the system, no TTY needed | No `preinstall`, `install` or `postinstall` | `test/verifiedByHomebridge.test.ts` |
| Settings form | `config.schema.json` (`pluginType: platform`, `singular`) and a custom UI in `homebridge-ui/` | `test/configSchema.test.ts`, `test/verifiedByHomebridge.test.ts` |
| No analytics or tracking | The only internet calls are the cloud login ([[discovery]]). The settings form and custom UI load nothing from other sites (the logo is in `homebridge-ui/public/`) | `test/verifiedByHomebridge.test.ts` |
| Files only in the Homebridge storage directory | The plugin writes no files at all | `test/verifiedByHomebridge.test.ts` |
| No unhandled exceptions: errors are caught and logged | Event handlers catch errors ([[errors]]); no global handlers | e2e suites (`expectNoCrash`) |
| Works with Homebridge 2 and does not trigger its warnings | e2e suites run against Homebridge `latest` and `beta` and fail on "illegal value" or "deprecated" in the log | `e2e.yml`, `expectNoHomebridgeWarnings` |
| `supports-hap` keyword (transport declaration) | In `keywords` of `package.json`. The plugin publishes over HAP only, so it has no `supports-matter` | `test/verifiedByHomebridge.test.ts` |

A requirement that is new on that page becomes a row here and, when it can be tested, a test.

## Documentation

- API documentation is generated by Typedoc into `docs/` by `typedoc.yml` whenever `src/` changes on
  `develop`. Do not edit `docs/` by hand.
- `README.md` and the GitHub wiki are for users; `CONTRIBUTING.md`, `AGENTS.md`,
  `goal-and-requirements.md`, `architecture.md` and `specs/` are for maintainers and agents.
  A change to a command, a CI job or a supported version updates `CONTRIBUTING.md`, `AGENTS.md` and
  the skill `homebridge-plugin-development` in the same change.
- Documentation explains terms plainly for readers who are new to Homebridge and MQTT (goal
  principle "Beginner-readable").
- Dependabot updates npm and GitHub Actions weekly.

## Spec tooling

`node scripts/spec-graph-check.mjs` validates the spec graph. Claude Code hooks (`.claude/settings.json`)
inject the project orientation at session start, remind to update specs after code edits, block
`git commit`/`git push` while the graph is invalid, and run lint, typecheck and the graph check when
a turn ends. `git config core.hooksPath .githooks` turns on the same gate for commits.
`SPEC_HOOKS_SKIP=1` bypasses the hooks.
