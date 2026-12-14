---
id: custom-ui
type: module-design
title: Custom UI — the Homebridge settings page
status: active
parent: architecture
references: [config]
tags: [homebridge-ui/server.js, homebridge-ui/public/index.html]
---

# Custom UI

## Responsibility

`homebridge-ui/` wraps the plain settings form (`customUi: true` in the schema) with a page that has
three tabs: **Settings** (the schema form), **Devices** (the robots the plugin has set up) and
**Support** (links). `public/index.html` is the page; `server.js` is its small backend, built on
`@homebridge/plugin-ui-utils`. On first use it shows a short introduction and creates a config with
only a `name`. When the plugin is disabled it shows a banner with an *Enable* button.

## Contracts

- The backend answers one request, `/getCachedAccessories`: it reads Homebridge's
  `accessories/cachedAccessories` file and returns the entries of this plugin. It is the fallback for
  Homebridge UI versions older than 4.37, which have the call built in; any error returns an empty
  list.
- The page reads and writes the plugin config through the Homebridge UI API
  (`getPluginConfig`, `updatePluginConfig`, `savePluginConfig`), shows a spinner during work, and
  reports failures as an error toast.
- The page shows the shipped schema form on the Settings tab; it does not duplicate option
  definitions ([[config]]).
- **Devices tab.** For each cached accessory it shows name, BLID, model, address, MAC,
  software version, whether rooms are supported, and the number of saved maps and rooms. It reads
  `accessory.context.device`, which the platform keeps current ([[platform]]). Missing values show
  `N/A`. The page writes cached values with `textContent`, never `innerHTML`, because the robot name
  comes from iRobot's cloud and must not be able to inject HTML.
- The tab shows neither the robot password nor an online/offline state. Neither is in the cache any more:
  the password is a secret that should not be on disk, and a saved connection state is wrong after a restart.

## Boundary

The UI never talks to a robot and never to iRobot's cloud; it only works with the config and the
cached accessories. There is no login flow in the page: the e-mail and password are ordinary
settings in the schema form.
