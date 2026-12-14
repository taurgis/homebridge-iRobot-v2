---
id: e2e-scenarios
type: module-design
title: End-to-end scenarios — what the Docker suites check
status: active
parent: delivery
references: [mock-roomba, accessory, config, discovery, rooms, errors]
tags: [scripts/e2e-docker.mjs, scripts/e2e-faults.mjs, scripts/e2e-config.mjs, scripts/e2e-cloud.mjs, scripts/e2e-fleet.mjs, scripts/lib/e2e.mjs, .github/workflows/e2e.yml]
---

# End-to-end scenarios

## Responsibility

Unit tests use fake robots and fake HomeKit objects. They cannot show what only a real Homebridge shows: what
is in the cache between runs, what HomeKit really displays, how restarts and real timing behave. The end-to-end
suites run the packed plugin in a real Homebridge 2 container next to mock robots ([[mock-roomba]]) and check the
result through the Homebridge UI API, the same way the Home app would. Every bug found this way gets a unit test
as well, and a scenario here when only the full stack can show it.

## How a suite works

- Helpers live in `scripts/lib/e2e.mjs`: `value` and `setValue` read and write a HomeKit characteristic,
  `mock` calls the control API of a mock robot, `setPlatform` and `useDefaultRobot` write a config and restart
  Homebridge, `waitFor` and `expectStays` poll, `logSince` reads the Homebridge log, `expectNoCrash` scans it.
- `scenario(title, fn)` registers a scenario and `runScenarios(suite)` runs them. A failing scenario does not stop
  the others; the exit code is 1 when any failed. `E2E_ONLY=text` runs only matching titles.
- Each scenario starts from a known state (robot docked, full battery, default config), so it can run alone.
- Homebridge's "no response" answer (status -70402) is how the UI API shows that a robot cannot be reached.

## Suites and scenarios

**`e2e-docker.mjs` (one robot, normal use).** Start and stop; turning on again before the second off action
arrives; 20 quick toggles; stuck and errors (known and unknown codes); battery; broken messages; cleaning power
levels; a dropped connection and a robot that is offline for 20 seconds.

**`e2e-faults.mjs` (things going wrong).**

| Scenario | What must hold |
| --- | --- |
| Robot container stops for 40 seconds | HomeKit answers "no response"; the plugin finds the robot again by itself |
| Connection goes silent without closing | The plugin notices after the keep-alive (about 2 minutes), answers "no response", then recovers |
| Commands while the connection drops | Nothing hangs or crashes |
| 19 broken messages and 8 broken states | The battery keeps its last value, no crash, the plugin still obeys HomeKit |
| Odd valid values | Battery 150, -20 and 55.6 show as 100, 0 and 56; unknown phase and error texts do not break anything; HomeKit rejects nothing |
| Burst of 300 messages | The last value arrives |
| Mission ends by itself | HomeKit shows not active and charging without a command |
| Battery runs low while cleaning | Warning shows, the robot docks itself, the warning goes away while charging |
| Stuck plus a second error plus a full bin | Stuck sensor follows, clears after the error is cleared |
| 15 error codes in a row | Each is explained in the log, no crash |
| Identify | No crash |
| Homebridge restarts | The plugin disconnects ("disconnecting") and the robot is found again |
| Robot reboots | HomeKit follows the robot after a dropped connection |
| The iRobot app takes the connection for 40 seconds | HomeKit answers "no response"; a start from HomeKit does not reach the robot; the plugin takes the connection back |
| The app holds it for 3 minutes | The plugin backs off (about 18 attempts, no flood) and follows the robot again by itself |

**`e2e-config.mjs` (settings and start-up).**

| Scenario | What must hold |
| --- | --- |
| Wrong robot password | Logged, no cipher loop, recovers when fixed |
| Entry without name, BLID or password | Skipped with a log line; other robots work |
| Robot that does not answer on the network | No accessory; other robots are not held back |
| Address and model in the config | No discovery needed; model from `info.sku` also works |
| Wrong address in the config | "No response", no crash, recovers after a fix |
| Same BLID twice | One accessory ([[discovery]]) |
| No robots, no login | A warning; an empty list shows no robot |
| Cloud login that fails | Reported; the cached robot stays |
| `accessoryType` switch and back | No duplicate tile ([[accessory]]) |
| `fanSpeed`, `hideStuckSensor`, `bin`, `ignoreMultiRoomBin` | Services appear and disappear with the setting, also from the cache |
| `lowBattery` | A charging robot never warns; 0 never warns |
| `offAction` (`stop:none`, `pause:none`, `stop:find`, nonsense) | The robot does what the setting says; nonsense falls back to `pause:dock` |
| `status` (`false`, `true`, inverted pattern) | HomeKit shows what the setting says |
| Wrong value types | Defaults are used ([[config]]) |
| `disableMultiRoom` | Room switches go away, bin sensors come ([[rooms]]) |
| Plain restart | One tile, state refreshed, cache restored |

**`e2e-cloud.mjs` (the cloud login).** In the Docker stack the three host names the plugin logs in to
(`accounts.us1.gigya.com`, `unauth1.prod.iot.irobotapi.com`, `unauth2.prod.iot.irobotapi.com`) lead to the mock
cloud ([[mock-roomba]]), and Node trusts its certificate, so the plugin's own login code runs unchanged. The
scenarios set the mock cloud's answers through its control API. The robot itself still comes from the mock robot
on the network, found by BLID.

| Scenario | What must hold |
| --- | --- |
| Good login | The robot and its password come from the cloud; the robot works; no password in the log |
| Wrong account password | "Failed to login to iRobot" and "Authentication error"; the cached robot stays; recovers when fixed |
| Account locked | Reported; the cached robot stays; recovers |
| Gigya down, nonsense, or an answer without the proof | Reported each time; no crash; the cached robot stays; recovers |
| First iRobot server down | The second server is used and the login works |
| Both iRobot servers fail | Reported; no password in the log; the cached robot stays; recovers |
| Slow cloud (8 seconds) | The robot is still found |
| Account with no robots, or with a robot not on the network | No crash; the reachable robot is not held back |
| Login runs again at every start | A robot that shows up in the account later is picked up |

**`e2e-fleet.mjs` (six robots).** Every model has the right services; all six clean at once; a problem on one
robot stays there; one robot goes away and comes back; rooms on two robots; a map change (error 32) is repaired;
a robot removed from the config disappears and returns when added again; no crash in the log.

## Bugs these suites found

Wrong value types in the config silently stopped all state updates ([[config]]); two entries with the same BLID
fought over the connection ([[discovery]]); bin and stuck sensors and room switches stayed in the cache after the
setting was turned off ([[accessory]], [[rooms]]).

## Known limits

- The mock cloud follows the public sources for the two login services. The exact wording of real error answers
  (for example the code of a locked account) is partly a guess, marked in `cloud.mjs`. The real servers are never
  contacted by the suites.
- The robot refusing a second client is simulated by cutting the connection without an MQTT answer. That the real
  firmware does exactly this is a guess ([[mock-roomba]]).
- After a long takeover the plugin waits up to 5 minutes before it tries again (the reconnect backoff in
  [[accessory]]), so a user who closes the app may wait that long. This is by design, to spare the robot.
- Time-bound scenarios (the keep-alive, the reconnect storm wait, a 3-minute takeover) make the full run long, about
  45 minutes.
