# Agent notes: homebridge-irobot-v2

Homebridge platform plugin for iRobot Roomba robots, using the local MQTT API through `@karlvr/dorita980`.

- Source in `src/` (TypeScript, CommonJS output in `dist/`). Supported: Node 20.19+/22.13+/24/26 (see `engines` in `package.json` and the CI matrix), Homebridge 2.0+.
- Checks, all of which CI runs: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `node scripts/spec-graph-check.mjs` (the spec graph, see below).
- Human-readable guide for all of the below: `CONTRIBUTING.md`. Keep it in sync when you change commands or workflows.
- Full-stack check: `npm run docker:up && npm run test:e2e && npm run docker:down` (Homebridge 2 container + mock robot; also runs in CI as `e2e.yml`). Needs a Docker daemon. More suites: `test:e2e:faults` (things going wrong), `test:e2e:config` (settings and start-up problems), `test:e2e:cloud` (the cloud login against the mock cloud), `test:e2e:fleet` (six robots, needs `docker:up:fleet`), `test:e2e:all`. The scenario catalog is `specs/e2e-scenarios.md`: add a scenario there and in the script when you fix a bug that unit tests cannot show (cached services, restarts, real timing).
- The npm package content is the `files` allowlist in `package.json` (there is no `.npmignore`). Check with `npm pack --dry-run`.
- Test without hardware: `tools/mock-roomba/` simulates a robot (MQTT over TLS + UDP discovery); `docker-compose.yml` runs it next to Homebridge (see `tools/mock-roomba/README.md`). Add behaviour to the mock when you add a command or state the plugin relies on.
- `config.schema.json` is validated in `test/configSchema.test.ts`. Never use boolean `required` flags (draft 3); use `required` arrays and keep every option that has a default optional.
- Every optional config value read in `src/` needs a fallback equal to the schema default: hand-written configs omit them.
- Publishing: the version decides the npm dist-tag (a `-` suffix means `alpha`, otherwise `latest`); see `.github/workflows/publish.yml`.
- The mock mirrors real robots: `cycle` is `clean` (i/j/s/Braava) or `quick` (600/900); `pmaps` is `[{ "<pmap_id>": "<user_pmapv_id>" }]`. Keep new mock behaviour based on public sources (dorita980, Roomba980-Python, roombapy, Home Assistant) and say where it is a guess.
- Cached accessories: HomeKit services live in Homebridge's cache. When you change a service type, remove the old service in code (see `getMainService`), or users get duplicate tiles.
- Cleaning power (`src/cleaningPower.ts`): the robot's own state decides whether the slider exists (`cap.carpetBoost` plus `carpetBoost`, or `padWetness`). Add new settings there and to the mock (`delta` in `tools/mock-roomba/robot.mjs`).

## Specs and workflow (ThinkRail method)

The product is described by a *spec graph*: plain Markdown files whose frontmatter (`id`, `type`, `parent`, `depends-on`, `references`) links them together. A spec records what the code does not show: intent, boundaries, decisions and invariants. Treat specs as ground truth.

- Read first: [`goal-and-requirements.md`](goal-and-requirements.md) (what the plugin is for), [`architecture.md`](architecture.md) (shape and decisions), then the file in [`specs/`](specs/) that owns the area you change: `platform`, `discovery`, `accessory`, `rooms`, `cleaning-power`, `errors`, `config`, `custom-ui`, `mock-roomba`, `delivery`.
- Any change to what the plugin does (feature, behaviour change, bug fix) starts with the `choosing-a-workflow` skill, then `brainstorming`: ask what the change is for, write a temporary task-spec in `.thinkrail/context/TASK-<slug>.md` (gitignored), build, then update the owning specs in the same change. Typos, documentation-only edits and mechanical refactors skip this.
- Put the *why* in specs, not in code comments. Say each fact once and link by `id`.
- All specs are `status: active`: they were audited against the code, tests, config schema and docs, and are in force. A spec that no longer matches the code is a bug in one of the two: fix it in the same change, or set the spec to `stale` until it is fixed. "Known limits" sections list what the plugin knowingly does not do.
- Validate with `node scripts/spec-graph-check.mjs` (duplicate ids, dangling links, parent cycles, unknown `status`, missing `parent`, `tags` paths that do not exist). CI runs it.

Skills live in `.agents/skills/` (checked in); `.claude/skills/` holds relative symlinks to them. Start with `choosing-a-workflow`; the others are `brainstorming`, `spec-graph`, `writing-specs`, `asking-user-questions`, `shipping-a-pr`, `reviewing-a-pr`, `test-driven-development`, `code-review`, `research`, `skill-authoring`, `beginner-technical-writing` and the repo-specific `homebridge-plugin-development`. Write documentation in the style of `beginner-technical-writing`: explain terms plainly.

Hooks (`.claude/settings.json`, scripts in `scripts/` and `.claude/hooks/`): session orientation at start, a reminder to update specs after code edits, `git commit`/`git push` blocked while the spec graph is invalid, and lint + typecheck + spec graph when a turn ends. `SPEC_HOOKS_SKIP=1` bypasses them. For git hooks run once: `git config core.hooksPath .githooks`.
