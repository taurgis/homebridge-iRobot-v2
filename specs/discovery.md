---
id: discovery
type: module-design
title: Discovery — finding robots, their address, model and room support
status: active
parent: architecture
references: [config]
tags: [src/getRoombas.ts, src/scripts, test/getRoombas.test.ts]
---

# Discovery

## Responsibility

Turn the user's config into a list of reachable robots, each with everything the accessory needs:
`name`, `blid` (the robot's username), `password`, `ip`, `model`, `multiRoom` and an `info` object.
`getRoombas.ts` orchestrates; two Node scripts in `src/scripts/` do the network work.

## Two ways to get robots

- **Cloud login (default).** `getRoombaCredentials.js` logs in to iRobot's
  account service (Gigya, then iRobot's own API, trying a second server when the first fails) and
  prints a JSON list of the account's robots with their BLID and password on stdout. This is the
  only cloud contact, and it happens at every Homebridge start. The address in the cloud answer is
  ignored; the local lookup below provides it.
- **Manual discovery (`manualDiscovery: true`).** The robots come straight from `config.roombas`.
  No e-mail, password or cloud contact is needed.

## Running the scripts

Both scripts run with `execFile` (asynchronous, so Homebridge's event loop is never blocked) under `process.execPath` (the Node that runs Homebridge, so `node`
need not be on the PATH) with a time limit: 60 seconds for the login, 40 for an address lookup. A
script that cannot start or is stopped counts as a failure, never as a crash.

`getRoombas` is asynchronous. All robots are looked up at the same time and come back in config
order, so the startup cost of unreachable robots is about 25 seconds in total, not 25 per robot
(`test/getRoombas.test.ts` checks the overlap). Homebridge's `didFinishLaunching` handler does not
wait for it: accessories appear when discovery ends, and a failure is logged, not thrown.

- **Failure output.** The scripts report problems as text on stderr and print only the robot list
  on stdout. When the login fails, the plugin logs the stderr text (or a note that the script
  printed nothing) and goes on with no robots. An answer that is not a JSON list counts as a failure.
- **Secrets.** The iRobot e-mail and password go to the login script as one line of JSON on its
  stdin, never as command line arguments: every user on the machine can read the arguments of a
  running process (for example with `ps`). `test/getRoombas.test.ts` checks this. The robot list contains every robot's password, so it is never logged; only the
  number of robots is. The login script never prints a raw HTTP response or request, because those
  contain the iRobot password. Error output stays limited to status codes and the service's own
  error text (`test/getRoombas.test.ts` checks the first rule).

## Finding the address

A robot missing name, BLID or password is skipped with an error. For every other robot there are
two cases:

- **`autoConfig: false` with an `ip` and a `model` (or `info.sku`) in the config.** The user typed
  the details in, so no lookup runs. `model` is filled from the sku when left out, and `multiRoom`
  from the model (there is no `cap` to read) when left out.
- **Everything else, including `autoConfig: false` with no address.** `getRoombaIP.js <blid>`
  broadcasts the UDP message `irobotmcs` on port 5678 and waits for a reply whose hostname is
  `Roomba-<blid>` or `iRobot-<blid>`. It tries 5 times, waiting 5 seconds each, so a robot that is
  not there costs about 25 seconds, then prints "No Roomba Found". Each retry is the script starting
  itself again, which is why the build must keep it executable ([[architecture]], D8). The reply
  provides `ip`, `sku` (stock keeping unit, the model code), `ver`, `mac`, `sw` and, on newer
  firmware, `cap` (capabilities).

A robot that does not answer is logged as an error with a hint about the network, then dropped with
a warning. It does not stop other robots.

## Model and room support

- `getModel(sku)` shortens the sku to a family name: `i7`, `j7`, `s9`, `c7`, `x1`, `m6`, … (first
  two characters) for series starting with `j i s c x m`; `R980…` becomes `980`; anything else is
  kept as is.
- `getMultiRoom(model, cap)` follows decision D5 in [[architecture]]: if the reply has `cap` with a
  `maps` key, `maps === 1` means rooms are supported. Without `cap`, fall back to the model: `s` and
  `j` above 4, `i` above 2 and `m6`.
- `disableMultiRoom` in the config overrides the result for every robot ([[platform]]).

## Known limits

- Discovery runs once per Homebridge start. A robot that is off at that moment gets no new
  accessory until the next restart (its cached accessory stays, see decision D9 in
  [[architecture]]).
