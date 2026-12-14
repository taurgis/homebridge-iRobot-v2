---
id: config
type: module-design
title: Config — options, schema and defaults
status: active
parent: architecture
references: [custom-ui]
tags: [config.schema.json, test/configSchema.test.ts, src/config.ts, src/offAction.ts]
---

# Config

## Responsibility

`config.schema.json` describes the plugin's options for the Homebridge UI form and is the contract
with users who edit `config.json` by hand. `test/configSchema.test.ts` checks that it is valid and
accepts or rejects the configurations below. The settings form and the code must agree on every value: a
choice the form offers must pass the schema and must be understood by the code.

## Rules

- The schema uses JSON Schema `required` arrays. Boolean `required` flags (draft 3) are not allowed,
  because the Homebridge UI treats them as errors.
- Every option that has a default is optional. The default is applied in one place,
  `resolveConfig` in `src/config.ts` (decision D6 in [[architecture]]); the rest of `src/` reads the
  `ResolvedConfig` it returns and never repeats a default. `test/configSchema.test.ts` fails when a
  default in `resolveConfig` differs from the `default` in the schema, so a new option with a default
  needs both. `resolveConfig` also turns `offAction` into a parsed object and `bin` into a list of
  sensors (`none` becomes an empty list), and falls back to the default for a value of the wrong kind.
- A value of the wrong kind (`"fanSpeed": "yes"`, `"status": 42`, `"roombas": "none"`) falls back to the
  default in `resolveConfig`. Without that it would fail later, inside an event handler, where nothing is
  logged and every state update is silently lost (found by the end-to-end suite, [[e2e-scenarios]]).
- A change to an option's meaning or default is a breaking change for hand-written configs; say so
  in the pull request and the changelog.

- **Robots list layout.** The settings form needs an explicit layout for one entry of the `roombas` list (one `array` item holding every robot field, `roombas[].name` and so on). With only the plain key `"roombas"` in the layout, the Homebridge form shows the list empty: no entries and no *Add robot* button. `test/configSchema.test.ts` checks that every robot field is in the entry layout.
- **Form layout.** The schema has a `layout` that groups the options into *Account*, *Display*,
  *Behavior* and *Advanced* (collapsed). Every option must appear in the layout exactly once
  (`test/configSchema.test.ts` checks this). Titles and descriptions are short sentences in normal
  sentence case, and "HomeKit" is spelled that way.
- `roombas[].multiRoom` has the default `false`: it is only asked when `autoConfig` is off.

## Options (platform level)

| Option | Default | Effect |
| --- | --- | --- |
| `name` (required) | `iRobot` | name in logs |
| `email`, `password` | – | iRobot cloud login for discovery ([[discovery]]) |
| `manualDiscovery`, `roombas[]` | `false` | robots typed in; each needs `name`, `blid`, `password`; with `autoConfig: false` also `ip` and `model` (or `info.sku`); `multiRoom` and `info` are optional |
| `accessoryType` | `fan` | `fan` or `switch` ([[accessory]]) |
| `fanSpeed` | `true` | show the cleaning power slider ([[cleaning-power]]) |
| `lowBattery` | `20` | percent below which a robot that is not charging warns; `0` never warns |
| `offAction` | `pause:dock` | what *off* does ([[accessory]]) |
| `status` | `auto` | when HomeKit shows the robot active |
| `eveStatus` | `auto` | when Eve shows it inactive |
| `bin` | `filter:contact` | bin-full sensors (`none` for no sensors) |
| `ignoreMultiRoomBin` | `true` | no bin sensors on robots with rooms |
| `hideStuckSensor` | `false` | hide the stuck sensor |
| `disableMultiRoom` | `false` | no room switches |

`status` and `eveStatus` also accept `key:value` and `inverted:key:value` patterns, and `true` and
`false` (see [[accessory]]). The schema types them as strings, so the form writes the *text* "true"
or "false"; the code accepts the text and real booleans. `info.ver` (the robot's protocol version)
is 2 or 3.

## Accepted configurations (tested)

- Manual discovery with a robot that has name, BLID and password.
- Cloud login (e-mail and password) with no `roombas` list.
- Rejected: a robot without credentials, a protocol version outside 2 to 3.
- Every choice the form offers for `status` and `eveStatus` passes the schema.
