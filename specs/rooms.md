---
id: rooms
type: submodule-design
title: Rooms — saved maps, room switches and map versions
status: draft
parent: accessory
references: [mock-roomba, errors]
tags: [src/platformAccessory.ts, issue-39]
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
Known regions are updated in place, keeping their old `parameters` when the new command has none.
So a room switch appears only after that room has been cleaned once from the iRobot app.

## Room switches

- One `Switch` per region, named `Map <index> Room <region_id> <type>`, subtype
  `<index>:<region_id>:<type>`.
- Turning one on selects its map as the active map, adds the region to `activeRooms` and switches the
  main service to room-by-room mode ([[accessory]]). Turning the last one off switches back to
  cleaning everywhere. Only one map is active at a time.
- Starting a clean in room-by-room mode sends `cleanRoom` with `ordered: 1`, the active map's
  `pmap_id` and `user_pmapv_id`, and the full region objects of the active rooms.

## Map versions and error 32

`user_pmapv_id` is the version of a map. The robot refuses a room mission that carries an old
version with error 32 ("Smart map problem"). The version changes whenever the map is edited or a
whole-home clean runs (issue #39).

Contract: every state message that lists `pmaps` (`[{ "<pmap_id>": "<user_pmapv_id>" }]`) refreshes
the saved versions, so the next room mission carries the current one. Error 32 is logged as a hint
to try again ([[errors]]). The mock reproduces this ([[mock-roomba]]).

## Known deviations

- Turning a room off calls `activeRooms.splice(index)` without a count, which also removes every room
  after it in the list.
- The room switch names use ids, not the room names the robot knows.
