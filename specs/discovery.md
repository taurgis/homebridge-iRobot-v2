---
id: discovery
type: module-design
title: Discovery — finding robots, their address, model and room support
status: draft
parent: architecture
references: [config]
tags: [src/getRoombas.ts, src/scripts]
---

# Discovery

## Responsibility

Turn the user's config into a list of reachable robots, each with everything the accessory needs:
`name`, `blid` (the robot's username), `password`, `ip`, `model`, `multiRoom` and an `info` object.
`getRoombas.ts` orchestrates; two Node scripts in `src/scripts/` do the network work.

## Two ways to get robots

- **Cloud login (default).** `getRoombaCredentials.js <email> <password>` logs in to iRobot's
  account service (Gigya, then iRobot's own API) and prints a JSON list of the account's robots with
  their BLID and password. This is the only cloud contact; the result is read from stdout.
- **Manual discovery (`manualDiscovery: true`).** The robots come straight from `config.roombas`.
  No e-mail or password is needed.

## Finding the address

A robot missing name, BLID or password is skipped with an error. For every other robot there are
two cases:

- **`autoConfig: false` with an `ip` and a `model` (or `info.sku`) in the config.** The user typed
  the details in, so no lookup runs. `model` and `multiRoom` are filled from the sku when left out.
- **Everything else, including `autoConfig: false` with no address.** `getRoombaIP.js <blid>` broadcasts the UDP message
`irobotmcs` on port 5678 and waits for a reply whose hostname is `Roomba-<blid>` or `iRobot-<blid>`.
It retries up to 5 times, 5 seconds each, then prints "No Roomba Found". The reply provides `ip`,
`sku` (stock keeping unit, the model code), `ver`, `mac`, `sw` and, on newer firmware, `cap`
(capabilities).

A robot that does not answer is logged as an error with a hint about the network, then dropped with
a warning. Neither case stops other robots.

## Model and room support

- `getModel(sku)` shortens the sku to a family name: `i7`, `j7`, `s9`, `c7`, `x1`, `m6`, … (first
  two characters) for series starting with `j i s c x m`; `R980…` becomes `980`; anything else is
  kept as is.
- `getMultiRoom(model, cap)` follows decision D5 in [[architecture]]: if the reply has `cap` with a
  `maps` key, `maps === 1` means rooms are supported. Without `cap`, fall back to the model: `s` and
  `j` above 4, `i` above 2 and `m6`.
- `disableMultiRoom` in the config overrides the result for every robot ([[platform]]).

## Logging

The output of the credential script contains the password of every robot on the account, so it is
never logged; only the number of robots found is.

## Known deviations

- Both scripts are run with `spawnSync`, which blocks Homebridge's event loop for the length of the
  lookup (up to about 25 seconds per unreachable robot).
