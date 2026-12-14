# Mock Roomba

A simulated iRobot robot for testing the plugin without hardware. It speaks the same local protocol as a real robot:

- MQTT over TLS on port 8883 (username = BLID, password = robot password), state published on `$aws/things/<blid>/shadow/update`, commands on `cmd` and `delta`
- UDP discovery on port 5678 (answers the `irobotmcs` broadcast)

The robot is a small state machine (`robot.mjs`): `start`/`clean`/`resume`, `pause`/`stop`, `dock`, `find`, battery drain while cleaning, charging on the dock, automatic return to the dock at 15%, and a stuck state.

## Models

`MOCK_ROOMBA_MODEL` (or the `model` option) selects a profile from `models.mjs`; each reports only the state fields and capabilities that family really has:

| Model | SKU | Notes |
| --- | --- | --- |
| `i7` (default) | `i715020` | maps and rooms, bin sensor, cycle `clean` |
| `j7` | `j715020` | as i7, plus Clean Base emptying (`evac` phase) |
| `s9` | `s955020` | as j7 |
| `980` | `R980020` | no maps, cycle `quick`, discovery host `Roomba-<blid>` |
| `690` | `R690020` | no pose, no carpet boost, no `vacHigh` |
| `m6` | `m613020` | Braava jet: no bin, but `detectedPad`, `mopReady`, `tankLvl`, `rankOverlap`, `padWetness` |

Set `MOCK_ROOMBA_MISSION_MINUTES` to let a mission finish by itself (`hmPostMsn`, then `evac` on a Clean Base, then `charge` with cycle `none`).

## Errors and the err32 scenario

`robot.setError(code)` / `robot.getStuck(code)` report any code from `errors.mjs` (the table from roombapy, MIT) in `cleanMissionStatus.error`.

On models with maps the robot keeps a map version (`pmaps: [{ "<pmap_id>": "<user_pmapv_id>" }]`). A whole-home `start` creates a new version, as seen in issue #39. A room mission that carries an older `user_pmapv_id` is refused with error 32, so the stale-map bug can be reproduced without hardware. What the real firmware reports in `phase` for err32 is unknown, the mock uses `stop` with `notReady: 7`.

Reported state shapes and error texts come from public MIT projects: [dorita980](https://github.com/koalazak/dorita980), [Roomba980-Python](https://github.com/NickWaterton/Roomba980-Python), [roombapy](https://github.com/pschmitt/roombapy) and the Home Assistant roomba integration. Values are invented; no recorded device dumps are copied.

## Control API

Set `MOCK_ROOMBA_CONTROL_PORT` (for example `8080`) to start a small web server that changes the robot while a client is connected to it. The Docker setup turns it on and publishes it on `127.0.0.1:9001` (robot 1) and `9002` to `9006` (the fleet). Bodies are JSON; every `POST` publishes the new state to the connected client.

| Route | Body | What it does |
| --- | --- | --- |
| `GET /status` | | The model and the full state |
| `POST /error` | `{ "code": 32, "phase": "pause" }` | Report an error code; `phase` is `stuck` (default) or `pause` |
| `POST /stuck` | `{ "code": 1 }` | The robot gets stuck |
| `POST /clear-error` | | Clear the error |
| `POST /bin` | `{ "full": true }` | Bin full or empty |
| `POST /battery` | `{ "pct": 8 }` | Battery level |
| `POST /tank` | `{ "pct": 0 }` | Braava tank level |
| `POST /command` | a `cmd` message, for example `{ "command": "start" }` | Act like the iRobot app: start, dock, a room mission with `pmap_id`, `user_pmapv_id` and `regions` |
| `POST /tick` | `{ "minutes": 5 }` | Advance robot time by hand |
| `POST /mission-minutes` | `{ "minutes": 3 }` | Let missions finish by themselves after this long |
| `POST /bump-map` | | New map version, so a room mission with the old one gets error 32 |
| `POST /drop` | | Close the client's connection; it may reconnect at once |
| `POST /offline` | `{ "seconds": 30 }` | Close the connection and refuse new ones for this long |
| `POST /app-session` | `{ "seconds": 40 }` | The iRobot app takes the robot's one connection: the plugin is disconnected and every new attempt is cut off until the time is over |
| `POST /app-session-end` | | The app lets go, so the plugin can connect again |
| `GET /cloud-status` | | State of the mock cloud: account e-mail, robots, per-service modes and the requests it received |
| `POST /cloud` | `{ "modes": { "gigya": "down" }, "robots": [...], "reset": true }` | Change the mock cloud (see below) |
| `POST /freeze` | `{ "seconds": 200 }` | Go silent without closing the connection (a robot whose Wi-Fi died): no state, no ping answers, commands are lost, new connections are refused. The plugin's MQTT client notices after its keep-alive of about 2 minutes. At the end the connection is closed |
| `POST /raw` | `{ "payload": "not json" }` | Publish any text as a state message |
| `POST /raw-state` | `{ "state": { "batPct": null } }` | Publish this as the `reported` state, with nothing else filled in |

The `/raw` and `/raw-state` routes publish exactly what you send and nothing else, so a normal state message does not overwrite it. Every other `POST` publishes the new state.

`MOCK_ROOMBA_NAME` sets the robot name.

## One connection at a time

A real robot serves one local connection. In the mock, the client that is connected stays, and a second client is cut off at once without an MQTT answer (what the real firmware does here is a guess). Set `MOCK_ROOMBA_SLOT=newest` for the old behaviour, where the newcomer takes the connection. `POST /app-session` plays the iRobot app: it closes the plugin's connection and refuses new ones for the given seconds.

## Mock iRobot cloud

The plugin's cloud login (`src/discovery/cloudLogin.ts`) talks to two services: Gigya checks the e-mail and password, and iRobot's server trades the proof for the robot list with every robot's local password. `cloud.mjs` fakes both. Set `MOCK_CLOUD_PORT` (443 in Docker), `MOCK_CLOUD_EMAIL` (default `mock@example.com`) and `MOCK_CLOUD_PASSWORD` (default `mock-cloud-password`). The account lists this mock robot.

`POST /cloud` sets how each service answers: `{ "modes": { "gigya": "...", "irobot1": "...", "irobot2": "..." } }` with one of `ok`, `bad-credentials`, `locked`, `down` (HTTP 503), `garbage` (not JSON), `slow` (8 seconds), `missing-fields` (Gigya) or `no-robots` (iRobot). `robots` replaces the robot list, `email` and `password` replace the account, `reset` puts everything back. The plugin only reaches the mock if the real host names lead to it: `docker-compose.yml` does that for the Homebridge container, and `GET /cloud-ca.pem` serves the certificate to trust.

## Run locally

```sh
npm run mock          # needs openssl on the PATH (used to create a throwaway TLS certificate)
```

Environment variables: `MOCK_ROOMBA_BLID` (default `MOCKBLID0001`), `MOCK_ROOMBA_CONTROL_PORT` (off by default), `MOCK_ROOMBA_PASSWORD` (default `mock-password`), `MOCK_ROOMBA_TICK_MS` (real milliseconds per simulated minute, default 1000, `0` freezes the clock) and `MOCK_ROOMBA_IP` (address reported in discovery replies, default `127.0.0.1`).

Then use a Homebridge config like `docker/homebridge/config.json` with `manualDiscovery: true`.

## Run in Docker

See `docker-compose.yml` in the repository root: it starts the mock, a Homebridge container with the packed plugin, and optionally Home Assistant (`--profile homeassistant`).

The vitest suite (`npm test`) starts the mock on a random port and drives it with `@karlvr/dorita980`, the same client library the plugin uses.
