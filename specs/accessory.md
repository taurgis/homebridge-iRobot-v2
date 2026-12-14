---
id: accessory
type: module-design
title: Accessory — one robot in HomeKit (services, state, commands, connection)
status: active
parent: architecture
depends-on: [cleaning-power, errors, rooms, config]
tags: [src/accessory, src/offAction.ts, src/types/robotState.ts, src/types/roombaContext.ts, src/types/dorita980.d.ts, test/accessory, test/helpers, test/offAction.test.ts]
---

# Accessory

## Responsibility

`RoombaAccessory` (`src/accessory/roombaAccessory.ts`) owns one robot's HomeKit services. It
translates robot state into HomeKit characteristics and HomeKit writes into robot commands. The parts
that can stand alone have their own file in `src/accessory/`:

| File | Does |
| --- | --- |
| `robotConnection.ts` | `RobotConnection`: the MQTT client, ciphers, reconnect storms, clean-up, the `isConnected` flag |
| `ciphers.ts` | the two cipher suites and the rules for choosing one |
| `homekitState.ts` | `toHomeKitState`: robot state to plain values (active, fan state, bin, stuck, battery) |
| `activeStatus.ts` | the `status` and `eveStatus` mini-language |
| `binSensors.ts` | which bin sensors to show |
| `cleaningController.ts` | `CleaningController`: the commands behind on and off (start, rooms, off action) |
| `cleaningPowerSlider.ts` | `CleaningPowerSlider`: the fan speed slider ([[cleaning-power]]) |
| `hapValues.ts` | plain values to HomeKit numbers (`CurrentFanState.BLOWING_AIR` and so on) |
| `roomSwitches.ts` | `RoomSwitches`: the room switches ([[rooms]]) |
| `serviceHelpers.ts` | `findOrAddService`: find a service by subtype or add it |
| `robotLog.ts` | a logger that puts `[robot name]` in front of every message |

Everything except `roombaAccessory.ts` knows nothing about the other files' state, so it is tested on its own. Rooms are in [[rooms]], the fan speed slider in
[[cleaning-power]], error texts in [[errors]], options in [[config]].

## Services

| Service | Subtype | When | Meaning |
| --- | --- | --- | --- |
| Main: `Fanv2` (default) or `Switch` | `Main-Service` | always | on/off for the robot; `accessoryType` chooses |
| Battery | `Battery-Service` | always | level, charging state, low-battery warning |
| Stuck motion sensor | `Stuck-MotionSensor` | unless `hideStuckSensor` | motion detected while the robot is stuck |
| Bin filter / contact / motion | `Filter-Bin` / `Contact-Bin` / `Motion-Bin` | per `bin` option | bin full; the filter also reports `FilterLifeLevel` (100 %, or 0 % when full) |
| One `Switch` per room | `<map>:<region>:<type>` | robots with room support and a saved map | see [[rooms]] |

- **Identity.** Services are found by subtype, never by display name (decision D4 in
  [[architecture]]). When the robot's name changed since the last run, the existing service is kept
  and renamed. Without this, a rename in the iRobot app made Homebridge refuse the duplicate
  `Main-Service` and the robot failed to start.
- **Fan vs switch.** A fan has `Active`, `CurrentFanState` (`INACTIVE`, `IDLE`, `BLOWING_AIR`), an
  optional `RotationSpeed` ([[cleaning-power]]) and, with room support, `TargetFanState` (auto = clean
  everywhere, manual = room by room). A switch has only `On`, and turning on a room switch selects
  room-by-room cleaning by itself. The switch exists so that Siri's "turn on the fan" does not
  start the robot (README, "Choosing how the Roomba appears").
- **Changing `accessoryType`.** The main service is found by its subtype; if its type is the other
  kind it is removed and a new one added.
- **Settings that remove services.** Homebridge keeps services on disk between runs, so turning a
  setting off must remove the cached service, or the tile stays in the Home app. The accessory does
  this at every start for the cleaning power slider (`fanSpeed`), for the bin sensors (`bin`,
  `ignoreMultiRoomBin`), for the stuck sensor (`hideStuckSensor`) and for the room switches and the room
  mode characteristic (a robot without room support, for example with `disableMultiRoom`).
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
  accepts the same pattern syntax. The fan state is `BLOWING_AIR` when active, else `INACTIVE` if "Eve inactive" holds,
  else `IDLE`.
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
- **A command while the robot is disconnected is refused**, not dropped: the write throws HomeKit's
  *service communication failure*, so the Home app shows "No Response" and the tile does not stay on
  for a robot that never got the command. This covers on/off and the cleaning power slider.
- **A new command cancels the pending second off command.** Turning the robot on again within the 5
  seconds would otherwise send it back to the dock. Found by the Docker stress test.

## Connection

- One MQTT connection per robot through `@karlvr/dorita980`, protocol version from `info.ver`
  (default 2). Robots allow a single client at a time.
- **Connected means a live session.** `RobotConnection.isConnected` becomes true on the `connect` event and
  false on `offline` and `close`. It is not kept in `accessory.context`, because Homebridge saves that to disk and a
  saved flag would be wrong after a restart. The `reconnect` event only says an attempt started, so it does not
  set the flag.
- **Ciphers.** Two cipher suites are tried in order, `AES128-SHA256` then `TLS_AES_256_GCM_SHA384`.
  A TLS error or "identifier rejected" moves to the next one and reconnects. `j` series robots start
  on the second one. The choice is per robot and passed as an option: the library also reads a
  process-wide `ROBOT_CIPHERS` environment variable that beats the option, so the plugin must never
  set it (it once did, which forced the `j` cipher on every robot of the user).
- **Reconnect storms.** More than five reconnect attempts within 30 seconds stops the connection,
  logs a hint (the robot may be off or out of range, or another app may be using its single slot), and
  retries later. The wait grows with every storm in a row: 30 seconds, 1 minute, 2 minutes, then 5 minutes
  for every further one. A connection that works again starts over at 30 seconds, so a router restart
  costs half a minute and not five minutes. The numbers are named constants in `robotConnection.ts`.
- **Clean-up.** Before a client is replaced (a cipher change, the retry after a storm) its
  listeners are removed and `end()` is called, so an old client cannot keep reconnecting or report
  states. `end()` is also called on shutdown when the robot never connected, because mqtt.js keeps
  trying until it is ended. The retry timer is cancelled on shutdown. A no-op `error` listener
  stays on a closed client, because an unhandled `error` event would crash Homebridge.
- **Reads.** Every HomeKit read goes through one helper (`readWhenConnected`): it returns the value
  from the cache or throws *service communication failure* while disconnected (`requireConnection`,
  also used by writes). Reads are not logged,
  because HomeKit reads very often.

## Logging

- Every message of a robot starts with `[robot name]` (`robotLog.ts`), written as a normal sentence.
- `info`: normal events (connected, a cycle starts, a map is learned). `warn`: a lost connection, a
  robot error, a setting the user can fix. `error`: something broke (a command failed, a storm).
  `debug`: details such as the full mission update.
- State changes of `cycle` or `phase` are logged at debug level.

## Checked by

`test/accessory/` (one file per module: `roombaAccessory.test.ts` drives a real accessory on a real
HAP accessory with a fake robot client from `test/helpers/`, `robotConnection.test.ts`,
`homekitState.test.ts`, `activeStatus.test.ts`, `ciphers.test.ts`, `roomSwitches.test.ts`),
`test/offAction.test.ts`, and the end-to-end run in [[delivery]].

## Known limits

- A disconnect leaves `RotationSpeed`, room and bin values as they were; nothing marks them stale
  other than the failing reads.
