---
id: discovery
type: module-design
title: Discovery — finding robots, their address, model and room support
status: active
parent: architecture
references: [config]
tags: [src/discovery, test/discovery]
---

# Discovery

## Responsibility

Turn the user's config into a list of reachable robots, each with everything the accessory needs:
`name`, `blid` (the robot's username), `password`, `ip`, `model`, `multiRoom` and an `info` object.
`discoverRobots.ts` orchestrates. It lives in `src/discovery/` next to the helpers it uses:
`cloudLogin.ts` (iRobot account login), `findRobotAddress.ts` (UDP lookup), `robotModel.ts` (model
and room support) and `robot.ts` (the `Robot` types). All of it runs in the plugin process.

## Two ways to get robots

- **Cloud login (default).** `loginToIRobotCloud` (in `cloudLogin.ts`) logs in to iRobot's
  account service (Gigya, then iRobot's own API, trying a second server when the first fails) with the
  built-in `fetch` and returns the account's robots with their BLID and password. This is the
  only cloud contact, and it happens at every Homebridge start. The address in the cloud answer is
  ignored; the local lookup below provides it.
- **Manual discovery (`manualDiscovery: true`).** The robots come straight from `config.roombas`.
  No e-mail, password or cloud contact is needed.

- **One entry per robot.** Two entries with the same `blid` are a mistake: a robot allows one
  connection, so both would take it from each other forever, and both would claim the same HomeKit
  identity (the UUID comes from the `blid`). The first entry is kept and the rest are logged as an
  error and skipped (`withoutDuplicates`).

## Running in the plugin process

The login and the address lookup are asynchronous (`fetch` and a UDP socket), so Homebridge's event
loop is never blocked. Every request has a time limit (30 seconds per HTTP request). A network
problem becomes a `CloudLoginError` or an unreachable robot, never a crash.

`discoverRobots` is asynchronous. All robots are looked up at the same time and come back in config
order, so the startup cost of unreachable robots is about 25 seconds in total, not 25 per robot
(`test/discovery/discoverRobots.test.ts` checks the overlap). Homebridge's `didFinishLaunching` handler does not
wait for it: accessories appear when discovery ends, and a failure is logged, not thrown.

- **Failure output.** When the login fails, the plugin logs the safe message of the `CloudLoginError`
  (status codes and the service's own error text) and goes on with no robots. Any other error is
  logged only as "Unexpected error", because its text could hold secrets.
- **Secrets.** The robot list contains every robot's password, so it is never logged; only the
  number of robots is. The iRobot password is sent in the body of the HTTPS request, never in the URL
  and never as a process argument. Error messages never contain a raw request or response.
  `test/discovery/discoverRobots.test.ts` and `test/discovery/cloudLogin.test.ts` check this.

## Finding the address

A robot missing name, BLID or password is skipped with an error. For every other robot there are
two cases:

- **`autoConfig: false` with an `ip` and a `model` (or `info.sku`) in the config.** The user typed
  the details in, so no lookup runs. `model` is filled from the sku when left out, and `multiRoom`
  from the model (there is no `cap` to read) when left out.
- **Everything else, including `autoConfig: false` with no address.** `findRobotAddress(blid)`
  broadcasts the UDP message `irobotmcs` on port 5678 and waits for a reply whose hostname is
  `Roomba-<blid>` or `iRobot-<blid>`. It tries 5 times, waiting 5 seconds each, so a robot that is
  not there costs about 25 seconds. The reply provides `ip`, `sku` (stock keeping unit, the model
  code), `ver`, `mac`, `sw` and, on newer firmware, `cap` (capabilities). Replies that are not JSON
  or come from other robots are ignored. `test/discovery/findRobotAddress.test.ts` runs it against a
  fake robot on `127.0.0.1`.

A robot that does not answer is logged as an error with a hint about the network, then dropped with
a warning. It does not stop other robots.

## Model and room support

- `modelFromSku(sku)` shortens the sku to a family name: `i7`, `j7`, `s9`, `c7`, `x1`, `m6`, … (first
  two characters) for series starting with `j i s c x m`; `R980…` becomes `980`; anything else is
  kept as is.
- `supportsRoomCleaning(model, cap)` follows decision D5 in [[architecture]]: if the reply has `cap` with a
  `maps` key, `maps === 1` means rooms are supported. Without `cap`, fall back to the model: `s` and
  `j` above 4, `i` above 2 and `m6`.
- `disableMultiRoom` in the config overrides the result for every robot ([[platform]]).

## Known limits

- Discovery runs once per Homebridge start. A robot that is off at that moment gets no new
  accessory until the next restart (its cached accessory stays, see decision D9 in
  [[architecture]]).
