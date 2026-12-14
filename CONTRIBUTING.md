# Contributing

This plugin lets Homebridge control iRobot Roomba and Braava robots. You can develop and test it without owning a robot, because the repository contains a simulated robot (the *mock Roomba*) and a Docker setup that runs Homebridge against it.

## What you need

- Node.js 20.19 or newer (22, 24 or 26 also work; CI tests all four)
- Docker with Compose, only if you want to run the full setup

Install the dependencies once with `npm ci`.

## The five checks

CI runs these on every pull request. Run them locally before you push:

```sh
node scripts/spec-graph-check.mjs   # the spec files link up correctly (see AGENTS.md)
npm run lint        # code style (ESLint)
npm run typecheck   # TypeScript types, no output files
npm test            # unit and mock-robot tests (vitest)
npm run build       # compiles src/ to dist/
```

## Testing without a robot

A real Roomba exposes an MQTT server (MQTT is a lightweight publish/subscribe protocol) over TLS on port 8883. The plugin connects to it with the library `@karlvr/dorita980`, reads the robot's reported state, and publishes commands such as `start` or `dock`. The mock Roomba in `tools/mock-roomba/` offers the same interface, so the plugin cannot tell the difference. See [its README](tools/mock-roomba/README.md) for the robot models, error codes and environment variables.

There are two ways to use it.

### 1. Automated tests (no Docker)

`npm test` starts a mock robot on a random port inside the test and connects to it with the same client library the plugin uses. Add a test here when you change how the plugin reads state or sends commands.

### 2. The full stack (Docker)

This runs a real Homebridge 2 container with your build of the plugin, next to a mock robot, and checks that a HomeKit "turn on" really starts the robot.

```sh
npm run docker:up     # builds the plugin, packs it, starts mock robot + Homebridge
npm run test:e2e      # one robot: start/stop, errors, battery, broken messages, dropped connection (about 1 minute)
npm run docker:down   # stops everything and deletes the test data
```

There are five end-to-end suites. Each one is a script in `scripts/` that drives Homebridge the way the Home app would and breaks the mock robot on purpose. A *scenario* is one situation (for example "wrong robot password") with the checks for it.

| Command | What it covers | Needs |
| --- | --- | --- |
| `npm run test:e2e` | One robot, normal use: start and stop, quick toggling, errors, battery, cleaning power, a dropped and a vanished connection | `docker:up` |
| `npm run test:e2e:faults` | Things going wrong: the robot's network goes away, the connection goes silent without closing, broken and odd messages, a message burst, a mission that ends by itself, a low battery, every error code, a Homebridge restart, the iRobot app taking the robot's one connection | `docker:up` |
| `npm run test:e2e:config` | Settings and start-up: wrong password, missing fields, a robot that does not answer, a wrong address, the same robot twice, no robots, a failing cloud login, every option, wrong value types | `docker:up` |
| `npm run test:e2e:cloud` | The iRobot cloud login against a mock cloud (the real login code runs, only the servers are fake): a good login, a wrong or locked account, a service that is down, slow or answers nonsense, the fallback to the second iRobot server, an account with no robots or an unreachable robot | `docker:up` |
| `npm run test:e2e:fleet` | Six robots (one per model) at once: services per model, rooms, a map change, one robot away, a robot removed from the config | `docker:up:fleet` |
| `npm run test:e2e:all` | All of the above, one after the other (about 40 minutes) | `docker:up:fleet` |

The `faults`, `config`, `cloud` and `fleet` suites run every scenario even when an earlier one failed, and print a summary at the end. To run only the scenarios whose title contains some text: `E2E_ONLY="wrong password" npm run test:e2e:config`. Each scenario puts the stack in a known state first, so scenarios can run alone.

To try every robot model at once and look for problems between robots, start the *fleet*: six mock robots (i7, j7, s9, 980, 690 and the Braava m6) in one Homebridge.

```sh
npm run docker:up:fleet     # like docker:up, plus five more mock robots
npm run test:e2e:fleet      # all six at once, rooms, a map change, one robot that goes away
npm run screenshots         # screenshots of the Homebridge UI in screenshots/ (needs Playwright, see below)
```

#### Break the robot yourself

Every mock robot has a *control API*: a small web server that changes the robot while Homebridge is connected to it. Robot 1 listens on port 9001, the fleet on 9002 to 9006 (only reachable from your own computer).

```sh
curl -X POST localhost:9001/stuck   -d '{"code": 1}'          # the robot gets stuck, with an error code
curl -X POST localhost:9001/clear-error
curl -X POST localhost:9001/battery -d '{"pct": 8}'           # low battery
curl -X POST localhost:9001/bin     -d '{"full": true}'       # full bin
curl -X POST localhost:9001/drop                              # close the connection (a Wi-Fi hiccup)
curl -X POST localhost:9001/offline -d '{"seconds": 60}'      # refuse connections for a minute
curl -X POST localhost:9001/freeze  -d '{"seconds": 200}'     # go silent without closing (Wi-Fi died); the plugin notices after about 2 minutes
curl -X POST localhost:9001/raw     -d '{"payload": "not json"}'   # send a broken state message
curl localhost:9001/status                                    # the robot state
```

The full list of routes is in [`tools/mock-roomba/README.md`](tools/mock-roomba/README.md). Add a scenario for a bug you fix to the suite it belongs to (`scripts/e2e-*.mjs`; the helpers are in `scripts/lib/e2e.mjs`). The list of scenarios and what each one protects is in [`specs/e2e-scenarios.md`](specs/e2e-scenarios.md).

While the stack runs:

- Homebridge UI: <http://localhost:8581>. Create the admin user on first visit (the end-to-end test creates `admin` / `admin` itself).
- Homebridge logs: `docker compose logs -f homebridge`
- Mock robot logs: `docker compose logs -f mock-roomba`
- HomeKit pairing code for the test bridge: `134-52-871`

After you change code, run `npm run docker:down && npm run docker:up` so the container gets the new build. The plugin is installed from a tarball when the container starts, so the volume must be fresh.

#### Home Assistant (optional)

`docker compose --profile homeassistant up -d` also starts Home Assistant on <http://localhost:8123>. Use it to check how the mock looks to another client: add the built-in *iRobot Roomba* integration with host `172.28.0.10`, BLID `MOCKBLID0001` and password `mock-password`. Pairing Homebridge itself into Home Assistant over HomeKit needs mDNS (local device discovery), which does not cross Docker's bridge network. On Linux you can add `network_mode: host` to both services for that.

#### Limits

The mock is built from the public protocol notes of dorita980, roombapy and the Home Assistant integration. It has no firmware of a real robot, so it cannot reveal firmware quirks. If a user reports a firmware-specific problem, capture the robot's state messages (with the user's consent, and with BLIDs and passwords removed) and add a scenario to the mock.

## Changing the config schema

`config.schema.json` describes the settings form in the Homebridge UI. Two rules, both checked by `test/configSchema.test.ts`:

- Mark required fields with a `required` array on the object, never with `"required": true` on the field. The second form is an old JSON Schema draft that makes the UI report "config validation failed".
- Every option that has a default must stay optional, and the code in `src/` must fall back to the same default when the option is missing. People who edit `config.json` by hand leave options out.

## Releases

The npm dist-tag is chosen from the version in `package.json` (a suffix such as `-alpha.1` publishes under `alpha`, anything else under `latest`). This keeps pre-releases away from people on the stable version. See `.github/workflows/publish.yml`.
