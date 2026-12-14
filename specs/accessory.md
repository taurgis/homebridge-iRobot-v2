---
id: accessory
type: module-design
title: Accessory — one robot in HomeKit (services, state, commands, connection)
status: draft
parent: architecture
depends-on: [cleaning-power, errors, rooms, config]
tags: [src/platformAccessory.ts]
---

# Accessory

## Responsibility

`iRobotPlatformAccessory` owns one robot: the MQTT connection, the cached state, and all HomeKit
services on that robot's accessory. It translates robot state into HomeKit characteristics and
HomeKit writes into robot commands. Rooms are in [[rooms]], the fan speed slider in
[[cleaning-power]], error texts in [[errors]], options in [[config]].

## Services

| Service | When | Meaning |
| --- | --- | --- |
| Main: `Fanv2` (default) or `Switch` | always | on/off for the robot; `accessoryType` chooses |
| Battery | always | level, charging state, low-battery warning |
| Stuck motion sensor | unless `hideStuckSensor` | motion detected while the robot is stuck |
| Bin filter / contact / motion | per `bin` option | bin full |
| One `Switch` per room | robots with room support and a saved map | see [[rooms]] |

- **Fan vs switch.** A fan has `Active`, `CurrentFanState` (0 inactive, 1 idle, 2 blowing), an
  optional `RotationSpeed` ([[cleaning-power]]) and, with room support, `TargetFanState` (auto = clean
  everywhere, manual = room by room). A switch has only `On`, and turning on a room switch selects
  room-by-room cleaning by itself. The switch exists for users who do not want Siri's "turn on the
  fan" to start the robot (wording from the schema; the motivation is otherwise unconfirmed).
- **Changing `accessoryType`.** The main service is looked up by the robot's name; if its type is
  the other kind, it is removed and a new one added (decision D4 in [[architecture]]).
- **Bin.** `bin` is a colon list of `filter`, `contact`, `motion`. On robots with room support the
  list is ignored when `ignoreMultiRoomBin` is true (the default), because those robots empty
  themselves. Robots that report no `bin` (Braava) leave the value unchanged.

## State to HomeKit

Every state message updates the cache, then the characteristics. HomeKit reads are answered from the
cache, and fail with *service communication failure* while the robot is disconnected.

- **Active.** Default (`status: "auto"`): the robot is on while `cycle` is `clean`, `quick` or
  `spot`. Other values are `key:value` or `inverted:key:value` checks on `cleanMissionStatus` (for
  example `phase:run`), or a fixed `true` / `false`.
- **Eve inactive** (the third fan state value). Default `auto`: no cleaning cycle runs. `eveStatus`
  accepts the same pattern syntax. The fan state is 2 when active, else 0 if "Eve inactive" holds,
  else 1.
- **Battery.** Level is `batPct`. Charging is `phase === "charge"`. Low is true only while
  charging and below `lowBattery` percent (default 20). (This reads as inverted, but it is what the
  code does; no decision recorded.)
- **Stuck.** True while `phase === "stuck"`. The log says "Is Stuck!" on entry and "Thank You For
  Freeing Me" on exit.

## Commands from HomeKit

- **On.** Starts a cycle after a short delay (1 s on robots with room support, so scenes that set
  rooms first can finish). A second *on* while one is starting is ignored. Whole-home cleaning
  sends `clean` then `resume`; room-by-room cleaning sends a region list ([[rooms]]).
- **Off.** `offAction` is `<first>:<second>` with first in `pause|stop` and second in
  `dock|find|none`. The first command runs at once, the second 5 seconds later. Default
  `pause:dock`.
- **Identify.** Sends `find` (the robot beeps; some models stay silent while docked).
- Every command is dropped silently when the robot is disconnected.

## Connection

- One MQTT connection per robot through `@karlvr/dorita980`, protocol version from `info.ver`
  (default 2). Robots allow a single client at a time.
- **Ciphers.** Two cipher suites are tried in order, `AES128-SHA256` then `TLS_AES_256_GCM_SHA384`.
  A TLS error or "identifier rejected" moves to the next one and reconnects. `j` series robots are
  forced to the second one.
- **Reconnect storms.** More than five reconnects within 30 seconds stops the connection, logs a
  hint (another app may be using the robot's single slot), and retries after 5 minutes.
- **Logging.** State changes of `cycle` or `phase` are logged at debug level; connect, offline and
  reconnect events at info or warn.

## Known deviations

- With `offAction` ending in `:none`, the second command looks up `roomba.none`, which does not
  exist; the resulting error is thrown inside a timer callback and is not caught.
- `updatePlatformAccessoryCharacteristics` updates the stuck sensor only when `hideStuckSensor` is
  **true**, when `this.stuck` does not exist. With the sensor shown, HomeKit only sees changes when
  it reads the value.
- Disconnects leave `RotationSpeed`, room and bin values as they were; nothing marks them stale
  other than the failing reads.
