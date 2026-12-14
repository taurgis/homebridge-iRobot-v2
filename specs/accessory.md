---
id: accessory
type: module-design
title: Accessory — one robot in HomeKit (services, state, commands, connection)
status: active
parent: architecture
depends-on: [cleaning-power, errors, rooms, config]
tags: [src/platformAccessory.ts, src/offAction.ts, src/types/robotState.ts, src/types/roombaContext.ts, src/types/dorita980.d.ts, test/accessory.test.ts, test/plugin.test.ts, test/offAction.test.ts]
---

# Accessory

## Responsibility

`iRobotPlatformAccessory` owns one robot: the MQTT connection, the cached state, and all HomeKit
services on that robot's accessory. It translates robot state into HomeKit characteristics and
HomeKit writes into robot commands. Rooms are in [[rooms]], the fan speed slider in
[[cleaning-power]], error texts in [[errors]], options in [[config]].

## Services

| Service | Subtype | When | Meaning |
| --- | --- | --- | --- |
| Main: `Fanv2` (default) or `Switch` | `Main-Service` | always | on/off for the robot; `accessoryType` chooses |
| Battery | `Battery-Service` | always | level, charging state, low-battery warning |
| Stuck motion sensor | `Stuck-MotionSensor` | unless `hideStuckSensor` | motion detected while the robot is stuck |
| Bin filter / contact / motion | `Filter-Bin` / `Contact-Bin` / `Motion-Bin` | per `bin` option | bin full |
| One `Switch` per room | `<map>:<region>:<type>` | robots with room support and a saved map | see [[rooms]] |

- **Identity.** Services are found by subtype, never by display name (decision D4 in
  [[architecture]]). When the robot's name changed since the last run, the existing service is kept
  and renamed. Without this, a rename in the iRobot app made Homebridge refuse the duplicate
  `Main-Service` and the robot failed to start.
- **Fan vs switch.** A fan has `Active`, `CurrentFanState` (0 inactive, 1 idle, 2 blowing), an
  optional `RotationSpeed` ([[cleaning-power]]) and, with room support, `TargetFanState` (auto = clean
  everywhere, manual = room by room). A switch has only `On`, and turning on a room switch selects
  room-by-room cleaning by itself. The switch exists so that Siri's "turn on the fan" does not
  start the robot (README, "Choosing how the Roomba appears").
- **Changing `accessoryType`.** The main service is found by its subtype; if its type is the other
  kind it is removed and a new one added.
- **Bin.** `bin` is a colon list of `filter`, `contact`, `motion` (`none` shows nothing), default
  `filter:contact`. On robots with room support the list is ignored while `ignoreMultiRoomBin` is
  true (the default), because those robots empty themselves. Both defaults apply when the option is
  missing. Robots that report no `bin` (Braava) leave the value unchanged.

## State to HomeKit

Every state message updates the cache, then the characteristics. HomeKit reads are answered from the
cache, and fail with *service communication failure* while the robot is disconnected.

- **Active.** Default (`status: "auto"`): the robot is on while `cycle` is `clean`, `quick` or
  `spot`. Other values are `key:value` or `inverted:key:value` checks on `cleanMissionStatus` (for
  example `phase:run`), or a fixed `true` / `false` (the settings form writes them as the text
  "true" and "false"; both spellings work).
- **Eve inactive** (the third fan state value). Default `auto`: no cleaning cycle runs. `eveStatus`
  accepts the same pattern syntax. The fan state is 2 when active, else 0 if "Eve inactive" holds,
  else 1.
- **Battery.** Level is `batPct`. Charging is `phase === "charge"`. The low-battery warning is on
  while the robot is *not* charging and `batPct` is below `lowBattery` percent (default 20, `0`
  means never). A robot on its dock is about to recover, so it never warns. (Until this was fixed
  the condition was inverted: the warning showed only while charging, against the changelog entry
  "Made Low Battery Warnings Not Appear If Roomba Is Charging".)
- **Stuck.** The sensor (when not hidden) is pushed to HomeKit on every state message, and is true
  while `phase === "stuck"`. The log says "Is Stuck!" on entry and "Thank You For Freeing Me" on exit.

## Commands from HomeKit

- **On.** Starts a cycle after a short delay (1 s on robots with room support, so scenes that set
  rooms first can finish). A second *on* while one is starting is ignored. The "starting" flag is
  always cleared when the attempt ends, also when the robot refuses the command, so one failure
  cannot block every later start. Whole-home cleaning sends `clean` then `resume`; room-by-room
  cleaning sends a region list ([[rooms]]). Room-by-room mode with no room switched on logs a warning
  and sends nothing.
- **Off.** `offAction` is `<first>:<second>` with first in `pause|stop` and second in
  `dock|find|none` (`src/offAction.ts`). The first command runs at once, the second 5 seconds
  later; `none` means there is no second command. An unknown value falls back to the default
  `pause:dock`. A failing first command is logged as an error; a failing second command is logged,
  never thrown.
- **Identify.** Listens to the accessory's `identify` event (not the old `Identify` characteristic callback, which would never be answered) and sends `find` (the robot beeps; some models stay silent while docked). A failure is logged as a warning.
- Every command is dropped silently when the robot is disconnected.

## Connection

- One MQTT connection per robot through `@karlvr/dorita980`, protocol version from `info.ver`
  (default 2). Robots allow a single client at a time.
- **Connected means a live session.** The private field `connected` becomes true on the `connect` event and
  false on `offline` and `close`. It is not kept in `accessory.context`, because Homebridge saves that to disk and a
  saved flag would be wrong after a restart. The `reconnect` event only says an attempt started, so it does not
  set the flag.
- **Ciphers.** Two cipher suites are tried in order, `AES128-SHA256` then `TLS_AES_256_GCM_SHA384`.
  A TLS error or "identifier rejected" moves to the next one and reconnects. `j` series robots start
  on the second one. The choice is per robot and passed as an option: the library also reads a
  process-wide `ROBOT_CIPHERS` environment variable that beats the option, so the plugin must never
  set it (it once did, which forced the `j` cipher on every robot of the user).
- **Reconnect storms.** More than five reconnect attempts within 30 seconds stops the connection,
  logs a hint (another app may be using the robot's single slot), and retries after 5 minutes.
- **Logging.** State changes of `cycle` or `phase` are logged at debug level; connect, offline and
  reconnect events at info or warn.

## Checked by

`test/accessory.test.ts` (commands, connection flag, ciphers, battery, service identity, bin
defaults), `test/plugin.test.ts` (status patterns, error logging, map versions),
`test/offAction.test.ts`, and the end-to-end run in [[delivery]].

## Known limits

- A disconnect leaves `RotationSpeed`, room and bin values as they were; nothing marks them stale
  other than the failing reads.
