---
id: mock-roomba
type: module-design
title: Mock Roomba — a simulated robot for tests and Docker
status: active
parent: architecture
references: [cleaning-power, rooms, errors, delivery]
tags: [tools/mock-roomba, docker-compose.yml, test/mockRobot.test.ts, test/mockRoomba.test.ts, scripts/e2e-docker.mjs, scripts/e2e-fleet.mjs, scripts/e2e-faults.mjs, scripts/e2e-config.mjs, scripts/e2e-cloud.mjs, test/mockCloud.test.ts, scripts/lib/e2e.mjs, scripts/screenshots-docker.mjs]
---

# Mock Roomba

## Responsibility

Speak the robot's local protocol well enough that the plugin and its client library cannot tell it
from the real thing, so changes can be tested and shown without hardware. Decision D7 in
[[architecture]]: new behaviour the plugin relies on is added here in the same change.

## Parts

- `server.mjs` — MQTT over TLS on port 8883 (username = BLID, password = robot password) and UDP
  discovery on port 5678 (replies to the `irobotmcs` broadcast). State goes out on
  `$aws/things/<blid>/shadow/update`; commands arrive on `cmd` (missions) and `delta` (preferences).
  One client at a time, like a real robot: the client that is connected stays, and a newcomer is cut off at once
  without an MQTT answer (that the real firmware stays silent is a guess; `slot: 'newest'` gives the old behaviour,
  where the newcomer wins). A throwaway TLS certificate is made with `openssl`.
- `robot.mjs` — the state machine, with no networking: `start`/`clean`/`resume`, `pause`/`stop`,
  `dock`, `find`; battery drain while cleaning, charging on the dock, automatic return to the dock
  at 15 %, a stuck state, optional mission completion (`hmPostMsn`, `evac` on a Clean Base, then
  `charge`), error codes, and map versions.
- **Control API** (`controlPort`, `MOCK_ROOMBA_CONTROL_PORT`; off by default, on in Docker). Plain JSON over
  HTTP so a script or `curl` can change the robot while Homebridge is connected: `GET /status`; `POST`
  `/error`, `/stuck`, `/clear-error`, `/bin`, `/battery`, `/tank`, `/command` (as if from the iRobot app),
  `/tick`, `/mission-minutes`, `/bump-map`, `/drop` (close the client), `/offline` (refuse connections for N
  seconds), `/app-session` and `/app-session-end` (the iRobot app holds the one connection: the plugin is cut off and refused until it ends), `/cloud` and `/cloud-status` (the mock cloud, below), `/freeze` (go silent without closing the connection, like a robot whose Wi-Fi died), `/app-session` (the iRobot app takes the one connection for N seconds: the plugin is cut off and refused until it ends, `/app-session-end` lets go), `/cloud` and `/cloud-status` (see `cloud.mjs`), `/raw` (publish any
  text as a state message) and `/raw-state`. Each `POST` publishes the new state, except the `/raw` routes: they
  publish exactly what was asked, so a real state message does not overwrite it.
- `cloud.mjs` — the iRobot cloud the plugin logs in to: a Gigya login (`POST /accounts.login`) and the iRobot robot list
  (`POST /v2/login` on `unauth1` and `unauth2`), one HTTPS server that tells the three host names apart by the Host header.
  Started by `MOCK_CLOUD_PORT` (443 in Docker) with `MOCK_CLOUD_EMAIL`, `MOCK_CLOUD_PASSWORD`; it lists the mock robot with
  its BLID and password. Each service can be set to `ok`, `bad-credentials`, `locked`, `down`, `garbage`, `slow`,
  `missing-fields` or `no-robots` through `POST /cloud`. In Docker the Homebridge container maps the real host names to
  the mock (`extra_hosts`) and trusts its certificate (`NODE_EXTRA_CA_CERTS`, fetched from `GET /cloud-ca.pem` by
  `docker/homebridge/startup.sh`), so the plugin's login code runs unchanged. Answers follow dorita980, roombapy and Home
  Assistant; a guess is marked in the file. Passwords are only compared, never returned or logged.
- `models.mjs` — profiles (`i7`, `j7`, `s9`, `980`, `690`, `m6`); each reports only the fields and
  capabilities that family has. `errors.mjs` — the error table for log text.

## Contracts

- **Fidelity.** Shapes and error texts come from public MIT projects (dorita980, Roomba980-Python,
  roombapy, Home Assistant). No recorded device dumps are copied. A value that is a guess is said so
  where it is used (for example the `phase` a real robot shows for error 32).
- **Cycles.** `cycle` is `clean` on robots with rooms and Braava, `quick` on 600/900 series; the
  plugin treats both as active ([[accessory]]).
- **Maps.** `pmaps` is `[{ "<pmap_id>": "<user_pmapv_id>" }]`. A whole-home start bumps the version; a
  room mission with an old version is refused with error 32 ([[rooms]]).
- **Preferences.** Only preferences the model has are accepted; others are ignored, as on a real
  robot ([[cleaning-power]]).

## How it is used

- `npm run mock` starts it locally; environment variables set BLID, password, clock speed, model,
  mission length and the address in discovery replies (`tools/mock-roomba/README.md`).
- `docker-compose.yml` runs the mock next to Homebridge with the packed plugin, and optionally Home
  Assistant ([[delivery]]). The profile `fleet` adds five more mocks (j7, s9, 980, 690, m6) with their
  own BLID, address and control port (9001 is the default robot, 9002 to 9006 the fleet).
- `npm test` starts it on a random port and drives it with `@karlvr/dorita980`; `test/mockRobot.test.ts`
  tests the state machine directly.
- `npm run test:e2e`, `test:e2e:faults`, `test:e2e:config`, `test:e2e:cloud` and `test:e2e:fleet` drive the plugin inside Homebridge
  against it ([[delivery]], scenario list in [[e2e-scenarios]]). `npm run screenshots` takes screenshots of the Homebridge UI (tiles and settings form).

## Limits

The mock has no real firmware, so it cannot show firmware quirks. When a user reports one, the fix
starts with a scenario in the mock built from their state messages (with BLIDs and passwords
removed, and with their consent).
