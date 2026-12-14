---
id: config
type: module-design
title: Config — options, schema and defaults
status: draft
parent: architecture
references: [custom-ui]
tags: [config.schema.json, test/configSchema.test.ts]
---

# Config

## Responsibility

`config.schema.json` describes the plugin's options for the Homebridge UI form and is the contract
with users who edit `config.json` by hand. `test/configSchema.test.ts` checks that it is valid and
accepts or rejects the configurations below.

## Rules

- The schema uses JSON Schema `required` arrays. Boolean `required` flags (draft 3) are not allowed,
  because the Homebridge UI treats them as errors.
- Every option that has a default is optional, and `src/` repeats the default as a fallback
  (decision D6 in [[architecture]]).
- A change to an option's meaning or default is a breaking change for hand-written configs; say so
  in the pull request and the changelog.

## Options (platform level)

| Option | Default | Effect |
| --- | --- | --- |
| `name` (required) | `iRobot` | name in logs |
| `email`, `password` | – | iRobot cloud login for discovery ([[discovery]]) |
| `manualDiscovery`, `roombas[]` | `false` | robots typed in; each needs `name`, `blid`, `password`; with `autoConfig: false` also `ip`, `model`, `multiRoom`, `info` |
| `accessoryType` | `fan` | `fan` or `switch` ([[accessory]]) |
| `fanSpeed` | `true` | show the cleaning power slider ([[cleaning-power]]) |
| `lowBattery` | `20` | percent below which charging robots warn |
| `offAction` | `pause:dock` | what *off* does ([[accessory]]) |
| `status` | `auto` | when HomeKit shows the robot active |
| `eveStatus` | `auto` | when Eve shows it inactive |
| `bin` | `filter:contact` | bin-full sensors |
| `ignoreMultiRoomBin` | `true` | no bin sensors on robots with rooms |
| `hideStuckSensor` | `false` | hide the stuck sensor |
| `disableMultiRoom` | `false` | no room switches |

`status` and `eveStatus` also accept `key:value` and `inverted:key:value` patterns, `true` and
`false` (see [[accessory]]).

## Accepted configurations (tested)

- Manual discovery with a robot that has name, BLID and password.
- Cloud login (e-mail and password) with no `roombas` list.
- Rejected: a robot without credentials.
