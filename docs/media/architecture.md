---
id: architecture
type: architecture-design
title: homebridge-irobot-v2 — architecture and cross-cutting decisions
status: active
parent: goal-homebridge-irobot
---

# Architecture

## Shape

```
Homebridge ──loads──▶ index.ts ──registers──▶ platform.ts (RoombaPlatform) ◀── config.ts (resolveConfig)
                                                 │ discoverDevices()
                  discovery/discoverRobots.ts ◀──┤  (cloud login + UDP lookup, in-process)
                                                 │ one per robot
                                                 ▼
                              accessory/roombaAccessory.ts (RoombaAccessory)
                                ├─ accessory/robotConnection.ts ──MQTT/TLS──▶ robot
                                ├─ accessory/homekitState.ts, activeStatus.ts, binSensors.ts  (pure)
                                ├─ accessory/roomSwitches.ts + rooms.ts  (room switches, saved maps)
                                ├─ cleaningPower.ts   (fan speed ⇄ robot setting)
                                └─ errors.ts          (error code ⇄ text)
types/  robotState.ts, roombaContext.ts, dorita980.d.ts

homebridge-ui/ (custom settings page)         tools/mock-roomba/ (simulated robot, tests, Docker)
```

Each box is described by a spec: [[platform]], [[discovery]], [[accessory]], [[rooms]],
[[cleaning-power]], [[errors]], [[config]], [[custom-ui]], [[mock-roomba]], [[delivery]].

## Dependencies between modules

`platform` uses `discovery` (to get robots) and `accessory` (one per robot). `accessory` uses
`rooms`, `cleaning-power`, `errors` and reads `config`. `discovery` reads `config`. These modules
never call upwards: `rooms`, `cleaning-power` and `errors` hold pure logic that knows nothing about
Homebridge. `custom-ui` shares only the cached-accessory data and the config with the rest.
`mock-roomba` and `delivery` are not imported by the plugin; they check it from outside.

## Decisions

**D1. Platform plugin with one accessory per robot.** The accessory UUID is generated from the
robot's BLID (its unique id), so a robot keeps its HomeKit identity across restarts, renames and IP
changes. See [[platform]].

**D2. Discovery runs inside the plugin process.** The cloud login uses the built-in `fetch`, and the
address lookup uses a UDP socket from Node's `dgram` module. Both are asynchronous, so Homebridge keeps
running while they wait, and both have a time limit. Errors are typed (`CloudLoginError`) and have safe
messages. Earlier versions started two small scripts as child processes; that needed an executable
build step and a self-restarting script that does not work on Windows. `discoverDevices` is asynchronous
and all robots are looked up at the same time. See [[discovery]].

**D3. The robot reports state; the plugin never polls.** `@karlvr/dorita980` keeps one MQTT
connection per robot and emits a `state` event on every robot message. The accessory caches the
latest values and answers HomeKit reads from the cache; a read while disconnected fails with
*service communication failure*, so the Home app shows "No response" rather than stale data. See
[[accessory]].

**D4. Cached HomeKit services are state the plugin does not control.** Homebridge stores services
on disk between runs. A service is identified by its *subtype* (a fixed id such as `Main-Service`),
never by its display name, because the name contains the robot's name and the user can rename the
robot; HomeKit refuses a second service with the same type and subtype. A change to a service type
must remove the old service in code, otherwise users get duplicate tiles. See [[accessory]].

**D5. Capabilities beat model numbers.** Room support and cleaning-power support are decided from
what the robot reports (`cap.maps`, `cap.carpetBoost`, `padWetness`); model-number rules are only a
fallback for old firmware. See [[discovery]], [[cleaning-power]].

**D6. Config defaults live in the schema and, once, in `resolveConfig`.** `config.schema.json` is
what the UI shows, but users also hand-write `config.json`, so a missing option must behave like its
default. `src/config.ts` has one function, `resolveConfig`, that fills in every default (`??`, not
`||`, so that `0` and `false` stay valid choices) and returns a `ResolvedConfig` without optional
values. The platform calls it once and the rest of the plugin reads only the result. A test compares
each default with the schema. See [[config]].

**D7. The mock is a first-class part of the product.** New robot behaviour is added to the mock in
the same change, and tests drive the mock with the real client library. See [[mock-roomba]].

**D8. Plain CommonJS output, Node 20.19+/22.13+/24/26, Homebridge 2.0+.** The `homebridge` dev dependency is the current 2.x release, so the types are the real ones. TypeScript
compiles to `dist/` as CommonJS. The build is plain `tsc`: there are no extra scripts to copy or
make executable. See [[delivery]].

**D9. Cached accessories are never removed by the plugin.** A robot that is off or unreachable at
startup gets no new accessory, but its cached one stays, so its HomeKit identity, room assignments
and automations survive a bad night. The Home app typically shows it as "No Response". Users remove a robot
for good in the Homebridge UI. See [[platform]].

## Cross-cutting invariants

- A robot that cannot be reached at startup gets no new accessory and a warning, and a robot whose
  accessory fails to build is logged and skipped. Neither stops the other robots.
- Robot credentials, e-mail addresses and passwords must not reach the log (see [[discovery]]).
  `test/discovery/discoverRobots.test.ts` checks this for the cloud login.
- Every command to a robot is skipped when the connection is down (the accessory's `connected` field is false; it is never saved in `accessory.context`).
  The flag is true from the MQTT `connect` event until `offline` or `close`; an attempt to
  reconnect does not count as connected.
- An optional config value that is missing behaves exactly like the schema default.
