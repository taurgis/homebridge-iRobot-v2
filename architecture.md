---
id: architecture
type: architecture-design
title: homebridge-irobot-v2 — architecture and cross-cutting decisions
status: draft
parent: goal-homebridge-irobot
---

# Architecture

## Shape

```
Homebridge ──loads──▶ index.ts ──registers──▶ platform.ts (iRobotPlatform)
                                                 │ discoverDevices()
                              getRoombas.ts ◀────┤  (spawns src/scripts/*.js)
                                                 │ one per robot
                                                 ▼
                                   platformAccessory.ts ──MQTT/TLS──▶ robot
                                     ├─ cleaningPower.ts   (fan speed ⇄ robot setting)
                                     └─ errors.ts          (error code ⇄ text)

homebridge-ui/ (custom settings page)         tools/mock-roomba/ (simulated robot, tests, Docker)
```

Each box is described by a spec: [[platform]], [[discovery]], [[accessory]], [[rooms]],
[[cleaning-power]], [[errors]], [[config]], [[custom-ui]], [[mock-roomba]], [[delivery]].

## Decisions

**D1. Platform plugin with one accessory per robot.** The accessory UUID is generated from the
robot's BLID (its unique id), so a robot keeps its HomeKit identity across restarts, renames and IP
changes. See [[platform]].

**D2. Discovery runs in child processes.** The credential and IP lookups are small standalone
scripts, started with `spawnSync`. Their output is JSON on stdout. This keeps the legacy cloud and
UDP code out of the plugin process and lets `discoverDevices` stay synchronous. See [[discovery]].

**D3. The robot reports state; the plugin never polls.** `@karlvr/dorita980` keeps one MQTT
connection per robot and emits a `state` event on every robot message. The accessory caches the
latest values and answers HomeKit reads from the cache; a read while disconnected fails with
*service communication failure*, so the Home app shows "No response" rather than stale data. See
[[accessory]].

**D4. Cached HomeKit services are state the plugin does not control.** Homebridge stores services
on disk between runs. Any change to a service type or name must remove the old service in code,
otherwise users get duplicate tiles. See [[accessory]].

**D5. Capabilities beat model numbers.** Room support and cleaning-power support are decided from
what the robot reports (`cap.maps`, `cap.carpetBoost`, `padWetness`); model-number rules are only a
fallback for old firmware. See [[discovery]], [[cleaning-power]].

**D6. Config defaults live in the schema and in the code.** `config.schema.json` is what the UI
shows, but users also hand-write `config.json`, so every optional value read in `src/` repeats the
schema default as a fallback. See [[config]].

**D7. The mock is a first-class part of the product.** New robot behaviour is added to the mock in
the same change, and tests drive the mock with the real client library. See [[mock-roomba]].

**D8. Plain CommonJS output, Node 20/22/24, Homebridge 1.8+ and 2.x.** TypeScript compiles to
`dist/` as CommonJS. The build copies `src/scripts/` and keeps the files executable. See
[[delivery]].

## Cross-cutting invariants

- A robot that cannot be reached at startup gets no accessory and a warning; it never blocks the
  other robots.
- Robot credentials, e-mail addresses and passwords must not reach the log. Known deviation:
  `getRoombas` logs the raw credential-script output, which contains robot passwords, at debug
  level (see [[discovery]]).
- Every command to a robot is skipped when the connection is down (`context.connected` is false).
