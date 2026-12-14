---
id: platform
type: module-design
title: Platform — registration, cached accessories and accessory lifecycle
status: active
parent: architecture
depends-on: [discovery, accessory]
tags: [src/index.ts, src/platform.ts, src/settings.ts, src/config.ts, test/platform.test.ts]
---

# Platform

## Responsibility

`index.ts` registers the platform under the alias `iRobotPlatform` (the `platform` value users put
in `config.json`). `platform.ts` (`RoombaPlatform`) is the object Homebridge creates from that
config. It decides which robots exist and gives each one an accessory. `settings.ts` holds the
platform alias and the plugin name (`homebridge-irobot-v2`); both must match `package.json` and
`config.schema.json`.

## Contracts

- **Startup order.** The constructor only waits for Homebridge's `didFinishLaunching` event, then
  runs discovery without blocking it (`discoverDevices` is asynchronous; a failure is logged). Before
  that event Homebridge calls `configureAccessory` once per cached accessory; the platform just
  remembers them.
- **Discovery gate.** Without `manualDiscovery`, an empty or missing `email` or `password` logs one
  warning ("No email or password provided") and the plugin stops without creating anything.
- **Identity.** An accessory's UUID is `uuid.generate(blid)`. A cached accessory with the same UUID
  is reused, otherwise a new one is created and registered with Homebridge.
- **Fresh robot details.** `accessory.context.robot` holds the robot as discovered in this run
  (name, blid, address, model, room support, and `info.mac`, `sw`, `ver`, `sku`, `serialNum`), made by
  `toCachedRobot`. The custom UI reads it ([[custom-ui]]), so it is written for new
  accessories and refreshed for restored ones, which are then saved with `updatePlatformAccessories`.
  **The robot password is never saved there**: Homebridge writes `context` to a file on disk, and the
  password is not needed because discovery runs on every start. Refreshing a restored accessory also
  removes a password that an older plugin version saved.
- **`disableMultiRoom`.** When set, every discovered robot is treated as having no room support.
- **Isolation.** Each robot is set up in its own `try`. An error is logged ("Could not set up
  roomba") and the next robot is set up.
- **Shutdown.** Each accessory closes its robot connection on Homebridge's `shutdown` event.

## Boundaries

- The platform does no robot I/O itself. Discovery is [[discovery]]; everything after that is
  [[accessory]].
- Cached accessories whose robot was not found in this run (offline) are left alone, by decision D9 in
  [[architecture]].
- **Removal.** With `manualDiscovery`, the config is the full list, so before discovery the platform
  unregisters every cached accessory whose UUID is not made from a configured `blid`. A configured but
  offline robot keeps its accessory. With a cloud login nothing is removed: a failed login returns no
  robots and must not wipe the HomeKit setup. Robots deleted from the iRobot account stay cached.
