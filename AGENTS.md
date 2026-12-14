# Agent notes: homebridge-irobot-v2

Homebridge platform plugin for iRobot Roomba robots, using the local MQTT API through `@karlvr/dorita980`.

- Source in `src/` (TypeScript, CommonJS output in `dist/`). Supported: Node 20/22/24, Homebridge 1.8+ and 2.x.
- Checks, all of which CI runs: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
- Human-readable guide for all of the below: `CONTRIBUTING.md`. Keep it in sync when you change commands or workflows.
- Full-stack check: `npm run docker:up && npm run test:e2e && npm run docker:down` (Homebridge 2 container + mock robot; also runs in CI as `e2e.yml`). Needs a Docker daemon.
- `.npmignore` patterns without a leading `/` match at any depth: `dist/scripts` must ship, so anchor repo-only folders (`/scripts`, `/tools`, ...). Check with `npm pack --dry-run`.
- Test without hardware: `tools/mock-roomba/` simulates a robot (MQTT over TLS + UDP discovery); `docker-compose.yml` runs it next to Homebridge (see `tools/mock-roomba/README.md`). Add behaviour to the mock when you add a command or state the plugin relies on.
- `config.schema.json` is validated in `test/configSchema.test.ts`. Never use boolean `required` flags (draft 3); use `required` arrays and keep every option that has a default optional.
- Every optional config value read in `src/` needs a fallback equal to the schema default: hand-written configs omit them.
- Publishing: the version decides the npm dist-tag (a `-` suffix means `alpha`, otherwise `latest`); see `.github/workflows/publish.yml`.
