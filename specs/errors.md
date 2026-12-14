---
id: errors
type: submodule-design
title: Errors — robot error codes in the log
status: active
parent: accessory
references: [rooms, mock-roomba]
tags: [src/errors.ts, test/errors.test.ts, test/accessory/roombaAccessory.test.ts]
---

# Errors

## Responsibility

A robot reports a number in `cleanMissionStatus.error` (0 means none). `errors.ts` turns it into the
text the iRobot app shows, so a user reading the Homebridge log learns what is wrong.

## Contracts

- `ERROR_MESSAGES` is the table from roombapy (MIT licence, copyright notice kept in the file),
  extracted from the iRobot Android app. `describeError(code)` returns the text, or `Unknown error
  <code>` for a missing code.
- The accessory logs an error **once** when it appears (warn level, "reports error N: text") and
  logs "no longer reports an error" when it goes back to 0. The same code repeated in later
  messages is not logged again.
- Error 32 (`ERROR_SMART_MAP`) gets its own text: the saved map version was out of date, it has
  been refreshed, try again ([[rooms]]).
- Errors only reach the log. They do not change any HomeKit characteristic, except that a stuck robot
  (`phase: stuck`) turns the stuck sensor on ([[accessory]]). This is a decision: HomeKit has no
  good place to show an error code, and the log keeps the text for support requests.
- A state message without an error field counts as code 0.

## Checked by

`test/errors.test.ts` (text lookup) and `test/accessory/roombaAccessory.test.ts` (log once, recovery, text lookup).
