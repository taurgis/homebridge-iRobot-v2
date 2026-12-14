---
id: rooms
type: submodule-design
title: Rooms — saved maps, room switches and map versions
status: active
parent: accessory
references: [mock-roomba, errors]
tags: [src/accessory/roomSwitches.ts, src/rooms.ts, test/rooms.test.ts, test/accessory/roomSwitches.test.ts, issue-39]
---

# Rooms

## Responsibility

On robots that keep maps, let the user clean chosen rooms from HomeKit. A *map* is one floor plan the
robot has learned (`pmap_id`); a *region* is a room or zone on it (`region_id` plus `type`).

## How the plugin learns rooms

The robot does not list its rooms over the local connection. The plugin learns them from
`lastCommand`: when the user cleans rooms in the iRobot app, the robot reports that command with its
`pmap_id`, `user_pmapv_id` and `regions`. When `pmap_id` changes, the plugin saves the map and
regions in `accessory.context.maps` (kept by Homebridge between runs) and creates the room switches.
`mergeMapUpdate` (a pure function in `src/rooms.ts`, so it is tested without Homebridge) merges the mission into the saved maps without changing its input: it adds an unknown map, updates the map version, replaces a known region (same `region_id` and `type`) or adds a new one, and keeps the old `parameters` when the new command has none.
So a room switch appears only after that room has been cleaned once from the iRobot app.

## Room switches

- A robot without room support (including `disableMultiRoom`) has no room switches: the ones an earlier
  run cached are removed at the start (`RoomSwitches.removeAll`) and the saved selection is cleared.
- One `Switch` per region, named `<robot name> Room <region_id>` (`Zone` for type `zid`; with more
  than one saved map `<robot name> Map <n> Room <region_id>`, `n` from 1), subtype
  `<index>:<region_id>:<type>`. The robot name comes first because the Homebridge UI lists every service
  on its own tile, and the rooms of two robots would otherwise look the same (`roomSwitchName`). The
  local connection gives no room names. Entries without a `region_id` or `type` are not rooms and are
  left out when a mission is merged, so no switch is called "undefined".
- Selection is kept by `setRoomActive` (`src/rooms.ts`): switching a room on or off changes only that
  room. Turning one on selects its map as the active map, adds the region to `activeRooms` and switches the
  main service to room-by-room mode ([[accessory]]). Turning the last one off switches back to
  cleaning everywhere. Only one map is active at a time.
- Every learned or updated map rebuilds the room switches (`updateRooms`) but keeps the selection:
  `keepKnownRooms` drops only the selected rooms that are no longer on the active map. If that leaves
  nothing selected, room mode switches back to cleaning everywhere. Otherwise room mode is not touched,
  so the mode can say "room by room" with no room selected; starting then does nothing and logs a
  warning ([[accessory]]).
- A room switch is always found by its subtype (`roomSwitchSubtype`), never by name, like every other
  service (architecture decision D4). A switch whose room left the saved maps is removed.
- `updateRooms` must not call `removeAllListeners()` on a switch: HAP-NodeJS keeps its own `change`
  listener there that tells HomeKit about changes made by another device or automation. `onSet` and
  `onGet` replace the earlier handlers by themselves.
- Starting a clean in room-by-room mode sends `cleanRoom` with `ordered: 1`, the active map's
  `pmap_id` and `user_pmapv_id`, and the full region objects of the selected rooms, in the order the
  user switched them on (`ordered: 1` makes the robot follow that order).

## Map versions and error 32

`user_pmapv_id` is the version of a map. The robot refuses a room mission that carries an old
version with error 32 ("Smart map problem"). The version changes whenever the map is edited or a
whole-home clean runs (issue #39).

Contract: every state message that lists `pmaps` (`[{ "<pmap_id>": "<user_pmapv_id>" }]`) refreshes
the saved versions, so the next room mission carries the current one. Error 32 is logged as a hint
to try again ([[errors]]). The mock reproduces this ([[mock-roomba]]).

## Checked by

`test/rooms.test.ts` (selection, subtypes, `keepKnownRooms`, `mergeMapUpdate`, `refreshMapVersions`),
`test/accessory/roomSwitches.test.ts` (switch identity, listeners and cleanup), `test/accessory/roombaAccessory.test.ts` (the region list that is sent, learning rooms from a mission, map version refresh), `test/mockRobot.test.ts` (error 32 in the mock).

## Known limits

- The room switch names use ids, not the room names the robot knows; the robot does not tell them
  over the local connection.
- Only rooms cleaned once from the iRobot app, on one active map at a time, can be selected
  (the README says room-by-room is only tested with one map).
