---
id: platform
type: module-design
title: Platform — registration, cached accessories and accessory lifecycle
status: draft
parent: architecture
depends-on: [discovery, accessory]
tags: [src/index.ts, src/platform.ts, src/settings.ts]
---

# Platform

## Responsibility

`index.ts` registers the platform under the alias `iRobotPlatform` (the `platform` value users put
in `config.json`). `platform.ts` (`iRobotPlatform`) is the object Homebridge creates from that
config. It decides which robots exist and gives each one an accessory. `settings.ts` holds the
platform alias and the plugin name (`homebridge-irobot-v2`); both must match `package.json` and
`config.schema.json`.

## Contracts

- **Startup order.** The constructor only waits for Homebridge's `didFinishLaunching` event. Before
  that event Homebridge calls `configureAccessory` once per cached accessory; the platform just
  remembers them.
- **Discovery gate.** Without `manualDiscovery`, a missing `email` or `password` logs one warning
  ("No email or password provided") and the plugin stops without creating anything.
- **Identity.** An accessory's UUID is `uuid.generate(blid)`. A cached accessory with the same UUID
  is reused (restored), otherwise a new one is created and registered with Homebridge.
- **`disableMultiRoom`.** When set, every discovered robot is treated as having no room support.
- **Shutdown.** Each accessory closes its robot connection on Homebridge's `shutdown` event.

## Boundaries

- The platform does no robot I/O itself. Discovery is [[discovery]]; everything after that is
  [[accessory]].
- Cached accessories whose robot is no longer configured are not removed or unregistered. (Observed
  behaviour; no decision recorded.)

## Known deviations

- When a robot has no address (`device.ip === 'undefined'`, a string), the loop `return`s, which
  also skips every robot after it. Unreachable robots are filtered out earlier, so this is a
  leftover guard that cannot normally be reached.
