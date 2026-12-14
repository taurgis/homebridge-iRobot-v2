---
id: cleaning-power
type: submodule-design
title: Cleaning power — one slider for carpet boost and pad wetness
status: active
parent: accessory
references: [mock-roomba]
tags: [src/cleaningPower.ts, test/cleaningPower.test.ts, test/mockRoomba.test.ts]
---

# Cleaning power

## Responsibility

Map the robot's own power setting to HomeKit's 0–100 fan speed slider and back. The pure logic is in
`cleaningPower.ts`; the accessory wires it to the `RotationSpeed` characteristic.

## Who has a setting

The robot's reported state decides, never the model number (decision D5 in [[architecture]]):

- **Vacuum with carpet boost:** `cap.carpetBoost === 1` and a boolean `carpetBoost` in the state.
  Three modes built from the preferences `carpetBoost` and `vacHigh`: **Eco** (both off),
  **Automatic** (`carpetBoost` on), **Performance** (`vacHigh` on).
- **Braava mop:** `padWetness.disposable` is a number from 1 (low) to 3 (high).
- Anything else has no slider.

## Slider mapping

Both kinds have three levels. Slider 0–33 is level 1, 34–66 level 2, 67–100 level 3. A robot's level
is shown as 33, 66 or 100. A write of 0 is HomeKit turning the fan off and is ignored.

## Behaviour

- The slider is added to the main service on the first state message that shows a setting, and the
  log says so once. Later messages update its value.
- It is never added on a switch, and `fanSpeed: false` turns it off. A slider that an earlier run
  already cached is removed at startup when `fanSpeed` is `false` (Homebridge keeps characteristics on
  disk, see decision D4 in [[architecture]]).
- Writes go to the robot as `setCarpetBoostEco|Auto|Performance`, or as `setPreferences({ padWetness:
  { disposable, reusable } })` with both values equal. A failure is logged and the slider keeps the
  old value.
- Preference names follow dorita980 and the Home Assistant roomba integration (both MIT).

## Checked by

`test/cleaningPower.test.ts` (the mapping), `test/mockRoomba.test.ts` (the preference commands
against the mock with the real client library).
