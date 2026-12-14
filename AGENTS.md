# Agent notes: homebridge-irobot-v2

Homebridge platform plugin for iRobot Roomba robots, using the local MQTT API through `@karlvr/dorita980`.

- Source in `src/` (TypeScript, CommonJS output in `dist/`). Supported: Node 20/22/24, Homebridge 1.8+ and 2.x.
- Checks, all of which CI runs: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
- Test without hardware: `tools/mock-roomba/` simulates a robot (MQTT over TLS + UDP discovery); `docker-compose.yml` runs it next to Homebridge (see `tools/mock-roomba/README.md`). Add behaviour to the mock when you add a command or state the plugin relies on.
- `config.schema.json` is validated in `test/configSchema.test.ts`. Never use boolean `required` flags (draft 3); use `required` arrays and keep every option that has a default optional.
- Every optional config value read in `src/` needs a fallback equal to the schema default: hand-written configs omit them.
- Publishing: the version decides the npm dist-tag (a `-` suffix means `alpha`, otherwise `latest`); see `.github/workflows/publish.yml`.
- The mock mirrors real robots: `cycle` is `clean` (i/j/s/Braava) or `quick` (600/900); `pmaps` is `[{ "<pmap_id>": "<user_pmapv_id>" }]`. Keep new mock behaviour based on public sources (dorita980, Roomba980-Python, roombapy, Home Assistant) and say where it is a guess.
- Cached accessories: HomeKit services live in Homebridge's cache. When you change a service type, remove the old service in code (see `getMainService`), or users get duplicate tiles.
- Cleaning power (`src/cleaningPower.ts`): the robot's own state decides whether the slider exists (`cap.carpetBoost` plus `carpetBoost`, or `padWetness`). Add new settings there and to the mock (`delta` in `tools/mock-roomba/robot.mjs`).
