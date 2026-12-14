---
id: custom-ui
type: module-design
title: Custom UI — the Homebridge settings page
status: draft
parent: architecture
references: [config]
tags: [homebridge-ui]
---

# Custom UI

## Responsibility

`homebridge-ui/` replaces the plain settings form (`customUi: true` in the schema) with a page that
shows the robots the plugin has found and helps the user fill in the config. `public/index.html` is
the page; `server.js` is its small backend, built on `@homebridge/plugin-ui-utils`.

## Contracts

- The backend answers one request, `/getCachedAccessories`: it reads Homebridge's
  `accessories/cachedAccessories` file and returns the entries of this plugin. It is the fallback for
  Homebridge UI versions older than 4.37, which have the call built in; any error returns an empty
  list.
- The page reads and writes the plugin config through the Homebridge UI API
  (`getPluginConfig`, `updatePluginConfig`, `savePluginConfig`), shows a spinner during work, and
  reports failures as an error toast.
- The page shows the shipped schema form when the user wants to edit options; it does not duplicate
  option definitions ([[config]]).

## Boundary

The UI never talks to a robot; it only works with the config and the cached accessories.
(The login flow in `index.html` is not described here yet; unconfirmed.)
