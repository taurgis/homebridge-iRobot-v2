---
name: homebridge-plugin-development
description: "Use when changing code in this repository: the platform, the accessory, discovery, cleaning power, the config schema, the custom UI or the mock Roomba. Repo-specific rules, commands and traps for a TypeScript Homebridge plugin."
---

# Homebridge plugin development (homebridge-irobot-v2)

A Homebridge *platform plugin* is a Node module that Homebridge loads at startup. It registers a
platform, discovers devices, and creates one HomeKit *accessory* per device. Here every device is an
iRobot robot reached over the local network with the `@karlvr/dorita980` library (MQTT over TLS).

Read first: `goal-and-requirements.md`, `architecture.md`, then the spec in `specs/` that owns the
area you touch (see the **spec-graph** skill). A change to what the plugin does starts with
**choosing-a-workflow**.

## Commands

| Command | What it checks |
| --- | --- |
| `npm run lint` | ESLint over `src/`, no warnings allowed |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest, including the mock Roomba and the config schema |
| `npm run build` | Compiles to `dist/` (CommonJS) |
| `node scripts/spec-graph-check.mjs` | The spec graph is valid |

CI runs all five on Node 20, 22, 24 and 26. Run them all before you push.

## Rules that are easy to break

- **Config schema and code move together.** `config.schema.json` is checked by
  `test/configSchema.test.ts`. Use a `required` array, never a boolean `required` flag. Every
  optional option read in `src/` needs a fallback equal to the schema default, because users who
  write `config.json` by hand leave options out.
- **Cached accessories.** Homebridge stores HomeKit services on disk. Find services by their
  subtype with `findOrAddService`, never by display name: the name holds the robot's name, and a
  renamed robot would otherwise add a second service with the same subtype, which HomeKit rejects.
  If you change a service type, remove the old service in code (see `getMainService`), or users
  get duplicate tiles.
- **Mock first.** Add the behaviour to `tools/mock-roomba/` when you add a command or state field
  the plugin relies on, and base it on public sources (dorita980, Roomba980-Python, roombapy, Home
  Assistant). Say in the mock where a value is a guess.
- **Testing without hardware.** `tools/mock-roomba/README.md` and `docker-compose.yml` explain how
  to run the mock next to a real Homebridge.
- **Rationale lives in specs.** Write the *why* in the owning spec, not in code comments.
- **Privacy.** Never log or commit robot passwords, BLIDs, e-mail addresses or iRobot credentials.
  Use obviously fake values (`MOCKBLID0001`, `mock-password`) in tests and examples.

## Tests

Follow **test-driven-development**. Pure logic (`cleaningPower.ts`, `errors.ts`, `getMultiRoom`)
is tested directly. Accessory logic is tested through the prototype with a small fake `this`
(see `test/plugin.test.ts`). Protocol behaviour is tested against the mock with a real dorita980
client (see `test/mockRoomba.test.ts`).
