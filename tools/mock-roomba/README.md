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

## Run locally

```sh
npm run mock          # needs openssl on the PATH (used to create a throwaway TLS certificate)
```

Environment variables: `MOCK_ROOMBA_BLID` (default `MOCKBLID0001`), `MOCK_ROOMBA_PASSWORD` (default `mock-password`), `MOCK_ROOMBA_TICK_MS` (real milliseconds per simulated minute, default 1000, `0` freezes the clock) and `MOCK_ROOMBA_IP` (address reported in discovery replies, default `127.0.0.1`).

Then use a Homebridge config like `docker/homebridge/config.json` with `manualDiscovery: true`.

## Run in Docker

See `docker-compose.yml` in the repository root: it starts the mock, a Homebridge container with the packed plugin, and optionally Home Assistant (`--profile homeassistant`).

The vitest suite (`npm test`) starts the mock on a random port and drives it with `@karlvr/dorita980`, the same client library the plugin uses.
