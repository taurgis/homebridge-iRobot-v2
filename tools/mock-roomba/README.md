# Mock Roomba

A simulated iRobot robot for testing the plugin without hardware. It speaks the same local protocol as a real robot:

- MQTT over TLS on port 8883 (username = BLID, password = robot password), state published on `$aws/things/<blid>/shadow/update`, commands on `cmd` and `delta`
- UDP discovery on port 5678 (answers the `irobotmcs` broadcast)

The robot is a small state machine (`robot.mjs`): `start`/`clean`/`resume`, `pause`/`stop`, `dock`, `find`, battery drain while cleaning, charging on the dock, automatic return to the dock at 15%, and a stuck state.

## Run locally

```sh
npm run mock          # needs openssl on the PATH (used to create a throwaway TLS certificate)
```

Environment variables: `MOCK_ROOMBA_BLID` (default `MOCKBLID0001`), `MOCK_ROOMBA_PASSWORD` (default `mock-password`), `MOCK_ROOMBA_TICK_MS` (real milliseconds per simulated minute, default 1000, `0` freezes the clock) and `MOCK_ROOMBA_IP` (address reported in discovery replies, default `127.0.0.1`).

Then use a Homebridge config like `docker/homebridge/config.json` with `manualDiscovery: true`.

## Run in Docker

See `docker-compose.yml` in the repository root: it starts the mock, a Homebridge container with the packed plugin, and optionally Home Assistant (`--profile homeassistant`).

The vitest suite (`npm test`) starts the mock on a random port and drives it with `@karlvr/dorita980`, the same client library the plugin uses.
