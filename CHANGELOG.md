### Unreleased (15)
- **Breaking:** Node.js 20 is no longer supported (it reached its end of life in April 2026). The plugin needs Node.js 22.13, 24 or 26, the lines the Homebridge team supports. CI tests exactly these.
- **Verified by Homebridge:** checked the plugin against the current requirements and fixed the gaps: the `supports-hap` keyword is added, the settings form and the custom UI no longer load a picture from another site (the logo is part of the package), and `test/verifiedByHomebridge.test.ts` keeps the automatable requirements true.
- Tests: the end-to-end suites also run against the Homebridge `beta` image (an early warning, it does not block a pull request) and fail when Homebridge logs "illegal value" or "deprecated" about the plugin. The plugin passed on Homebridge 2.5.1 and 2.6.0-beta.22.

### Unreleased (14)
- Mock Roomba: it now acts like a real robot when two clients want its one connection: the client that is connected stays and the newcomer is cut off (before, the newest client won). `POST /app-session` and `POST /app-session-end` play the iRobot app holding the connection. New environment variable `MOCK_ROOMBA_SLOT` (`first` or `newest`).
- Mock iRobot cloud (`tools/mock-roomba/cloud.mjs`): a fake Gigya login and iRobot robot list, started with `MOCK_CLOUD_PORT`. It can answer well or badly (wrong or locked account, a service that is down, slow, or answering nonsense, an empty account). The control routes are `POST /cloud` and `GET /cloud-status`.
- Tests: new end-to-end suite `npm run test:e2e:cloud`, and two new scenarios in `test:e2e:faults` for the iRobot app taking the connection. In Docker the plugin's real login code runs against the mock cloud: the three iRobot host names lead to the mock and its certificate is trusted. These checks found no plugin bug; the mock was the part that was wrong.

### Unreleased (13)
- **Fixed:** a setting of the wrong kind in a hand-written `config.json` (for example `"status": 42` or `"fanSpeed": "yes"`) made every state update fail silently, so HomeKit never changed. Such values now fall back to the default.
- **Fixed:** the same `blid` twice in `roombas` created two connections that kept taking the robot from each other. Only the first entry is used; the second is logged as an error.
- **Fixed:** bin sensors, the stuck sensor and room switches stayed in the Home app after you turned them off (`bin`, `ignoreMultiRoomBin`, `hideStuckSensor`, `disableMultiRoom`). They are removed at the next start.
- Tests: new end-to-end suites `npm run test:e2e:faults` (network loss, a silent connection, broken and odd messages, missions that end by themselves, low battery, a Homebridge restart) and `npm run test:e2e:config` (wrong password, missing fields, wrong address, every option, wrong value types), with a scenario runner that reports every failure. `npm run test:e2e:all` runs all four. The scenarios are listed in `specs/e2e-scenarios.md`.
- Mock Roomba: `POST /freeze` (a connection that goes silent without closing); the `/raw` routes no longer get a normal state message after them.

### Unreleased (12)
- **Fixed:** the bin filter tile showed an empty "%" in the Homebridge UI. It now reports a filter life of 100 % (room in the bin) or 0 % (bin full).
- **Fixed:** with manual configuration, a robot removed from `roombas` stayed in the Homebridge cache and in the Home app as a dead tile. It is now removed at the next start. A robot that is still configured but offline is kept. With a cloud login nothing is removed, because a failed login must never wipe your HomeKit setup.
- **Changed:** shorter service names so they truncate less: `<robot> Battery`, `<robot> Bin Filter`, `<robot> Bin Contact`, `<robot> Bin Motion` (no "'s", no "Sensor"). Existing services are renamed at the next start.
- Mock Roomba: the control API no longer returns the raw error text (a CodeQL finding); it logs it instead.
- Tooling: the spec graph check skips the generated `docs/` folder (Typedoc copies the specs there, which made every id look duplicated).

### Unreleased (11)
- **Fixed:** the *Robots* list in the plugin settings was empty since the form layout change (no entries, no *Add robot* button), so robots could not be added or edited in the Homebridge UI. The layout now describes one robot explicitly.
- **Fixed:** a command to a robot that is not connected is refused (the Home app shows "No Response") instead of being accepted and dropped, which left the tile on although the robot never started. This also covers the cleaning power slider.
- **Fixed:** turning the robot on again within 5 seconds of turning it off no longer sends it back to the dock.
- **Fixed:** after a reconnect storm (for example a router restart) the plugin waited a flat 5 minutes. It now waits 30 seconds, then 1, 2 and 5 minutes, and starts over once a connection works.
- **Fixed:** a battery level that is missing, not a number or outside 0 to 100 no longer reaches HomeKit (it caused warnings in the Homebridge log); the last known level stays.
- **Changed:** room switches are called `<robot name> Room <id>` (`Zone` for zones, `Map <n>` when there is more than one map) instead of `Map 0 Room 1 rid`, and entries that are not rooms no longer become switches called "undefined". Existing switches are renamed at the next start.
- Mock Roomba: a control API (errors, stuck, battery, bin, drop, offline, broken messages), `MOCK_ROOMBA_NAME`, and a Docker `fleet` profile with all six models. New `npm run test:e2e:fleet`, `npm run docker:up:fleet` and `npm run screenshots`; `npm run test:e2e` covers many more scenarios.

### Unreleased (10)
- Settings form: options are grouped into Account, Display, Behavior and Advanced (collapsed). Titles and descriptions are short sentences, typos are fixed ("defualt", "Homekit"), and `roombas[].multiRoom` defaults to `false`. No option was renamed or removed, so existing `config.json` files keep working.
- Tooling: `npm run lint` now checks `test/`, `tools/` and `scripts/` too, with one code style (4 spaces, semicolons) and naming rules. The `watch` script and `nodemon.json` are removed; use the Docker setup (`npm run docker:up`) to try the plugin in Homebridge.
- The `.idea/` folder is no longer in the repository.

### Unreleased (9)
- **Breaking:** Homebridge 2.0 or newer is required (`engines.homebridge` is `^2.0.0`). The code is now type-checked against Homebridge 2.5, which has stricter types. Users on Homebridge 1.x should stay on the previous plugin version.
- Packaging: `package.json` has a `files` allowlist (`dist`, `config.schema.json`, `homebridge-ui`, `README.md`, `CHANGELOG.md`, `LICENSE`) and `.npmignore` is gone. The package contains 114 files. Tests import `@homebridge/hap-nodejs` (the HAP library of Homebridge 2), which is a dev dependency.

### Unreleased (8)
- **Breaking (internal):** the robot details in the accessory cache moved from `context.device` to `context.robot`. The plugin renames it at the first start; the settings page reads both names.
- The settings page no longer has a backend (`homebridge-ui/server.js`) and the dependency `@homebridge/plugin-ui-utils` is removed. The page uses `homebridge.getCachedAccessories()` from the Homebridge UI.

### Unreleased (7)
- **Breaking (internal):** discovery runs inside the plugin process. The cloud login uses the built-in `fetch` and the address lookup uses a UDP socket (`src/discovery/`). The two helper scripts in `src/scripts/` are gone, together with the build step that made them executable. The old address script restarted itself, which did not work on Windows; discovery now works on every platform that runs Homebridge.
- Login errors are typed (`CloudLoginError`) and show a safe message. The iRobot password is sent in the request body, never in a URL or process argument.
- Renamed: `getRoombas` is `discoverRobots`, `getModel` is `modelFromSku`, `getMultiRoom` is `supportsRoomCleaning`.
- Tests: the cloud login runs against a fake `fetch`, the address lookup against a fake robot on `127.0.0.1`.

### Unreleased (6)
- Refactor: `src/platformAccessory.ts` (942 lines) is split into `src/accessory/`: `roombaAccessory.ts`, `robotConnection.ts`, `roomSwitches.ts`, `homekitState.ts`, `activeStatus.ts`, `binSensors.ts`, `ciphers.ts`, `serviceHelpers.ts` and `robotLog.ts`. Classes are renamed `RoombaPlatform` and `RoombaAccessory`. The `platform` value in `config.json` (`iRobotPlatform`) does not change.
- Fixed: closing a robot connection (cipher change, retry after a reconnect storm, shutdown) now removes the old client's listeners and always calls `end()`, so no second client keeps running. The retry timer is cancelled on shutdown.
- HomeKit values use the HAP constants (`CurrentFanState.BLOWING_AIR` and so on) instead of numbers. Ten near-identical read handlers became one helper.
- Log messages start with `[robot name]`, are normal sentences, and use `warn` for things the user can fix.
- Tests: the prototype hack is gone. Tests now build a real accessory with a fake robot client (`test/helpers/`).

### Unreleased (5)
- Types: `noImplicitAny` is on. The robot state (`RobotState`), the saved maps and `accessory.context` (`RoombaContext`) are typed, and `src/dorita980.ts` is now `src/types/dorita980.d.ts`.
- All settings and their defaults are read in one place, `resolveConfig` in `src/config.ts`. A test checks that each default equals the one in `config.schema.json`.
- `bin: "none"` now means an empty list of sensors instead of an unknown sensor name.
- Linting uses type information and fails on promises nobody awaits (`no-floating-promises`).
- Discovery no longer changes the robot objects in your config.

### Unreleased (4)
- **Security:** the iRobot e-mail and password are no longer passed as command line arguments to the login script. They go through its stdin, so other users on the same machine cannot read them with `ps`.
- **Security (breaking):** the robot password is no longer saved in Homebridge's accessory cache (`context.device.password`). The old value is removed from disk the next time the plugin starts. The Devices tab of the settings page no longer shows the password or an online/offline state.
- Fixed: the connection state (`connected`) is kept in memory only. It was saved to disk, so the settings page could show "Online" for a robot that had been gone for hours.
- The settings page writes cached values with `textContent`, not `innerHTML`.

### Unreleased (3)
- Fixed: room switches no longer lose their HomeKit change listener (`removeAllListeners()` removed), so other devices and automations see room changes again.
- Fixed: room switches are found by subtype and removed when the room leaves the saved map.
- Fixed: a map update no longer clears the selected rooms while the switches still show them as on.
- Fixed: Identify uses the `identify` accessory event and logs failures. Fixed typo "Seting" in log messages.

### Unreleased (2)
- Docs: marked the 960, 985, j7 Combo and j9+ as working in the README and removed the outdated `Supported Devices.md`.
- Added a cleaning power slider on the fan: Eco, Automatic and Performance on Roombas with carpet boost, and pad wetness (1-3) on a Braava. New option `fanSpeed` (default `true`) hides it. The new logic lives in `src/cleaningPower.ts`.

### Unreleased
- **Changed (breaking):** `status` and `eveStatus` default to `auto`: the Roomba is on while any cleaning cycle (`clean`, `quick`, `spot`) runs. Before, only `clean` counted, so 600 and 900 series never showed as on.
- Robot errors are logged once with the iRobot app text (new `src/errors.ts`).
- Fixed error 32 on room-by-room cleaning (#39): the saved `user_pmapv_id` is refreshed from the robot's `pmaps` on every update.
- Added `accessoryType` (`fan` or `switch`) so Siri "turn on the fan" no longer starts the Roomba (#44).
- Room-by-room support is read from the robot's capabilities (`cap.maps`), so newer models work without a code change; `c`, `x` and `m` model names are recognised.
- Mock Roomba: model profiles, error codes, mission completion and the err32 scenario.


### 3.2.5-alpha.6 
- Added extra logging on extra step after stop + Adjusted how it is executed


### 3.2.5-alpha.5 
- Add zone type to the activerooms checks 


### 3.2.5-alpha.3 
* Implemented cypher rotation to enable connections to Roombas using non-default cyphers


### 3.2.5-alpha.2 
* Updated Roomba library


### 3.2.5-alpha.1 
Fix script execution on Windows.


### 3.2.5-alpha.0 
- Add zone type checks


### 3.2.4 
- Conduct account checks only when needed.
- Introduced sanity checks to avoid complete app failure when configuration files are incomplete.


### 3.2.4-alpha.2 
- Add checks to the manual config that can cause a fatal crash


### 3.2.4-alpha.0 
- Update email and password check to not run when doing manual config


### 3.2.3 
- Added a fallback mechanism to the iRobot login system to first check authentication URL 1, and if it fails, fall back to URL 2


### 3.2.2
- Catch error when logging in to iRobot to prevent full crash


### 3.2.1 
- Remove preinstall script (unnecessary global install)


### 3.2.0 
* Bugfixes
* Code cleanup
* Prepare for Homebridge v2
* Update user_pmapv_id when a change has been detected (usually when a map update suggestion was accepted, or a re-mapping has happened)
* Preserve region parameters if present to prevent unusable room switches
* When smart map is updated, update region information so that the switches in Homekit keep working



### 3.2.0-alpha.8 
- Cleanup of the code


### 3.2.0-alpha.7 
* No changes


### 3.2.0-alpha.5 
* Update user_pmapv_id when a change has been detected (usually when a map update suggestion was accepted, or a re-mapping has happened)


### 3.2.0-alpha.4 
* Minor bugfix + less logging


### 3.2.0-alpha.3 
* Preserve region parameters if present to prevent unusable room switches


### 3.2.0-alpha.2 
* Update dependencies to fix ID error


### 3.2.0-alpha.1 
* When smart map is updated, update region information (fix attempt 1) so that the switches in Homekit keep working


### 3.1.0 
Release 3.1.0


### 3.1.0-alpha.13 
* Check for presence of bin on Roomba update messages as models such as M6 don't have a bin.


### 3.1.0-alpha.8 
* Improve logging


### 3.1.0-alpha.7 
* Added extra logging for status updates from Roombo
* Code cleanup


### 3.1.0-alpha.6 
* Rework info logging


### 3.1.0-alpha.5 
* Remove unnecessary INFO logging when HomeKit asks for the latest status of the accessory.


### 3.1.0-alpha.4 
* Battery percentage information wrong on M6 investigation


### 3.1.0-alpha.3 
* Experiment: Rework MQTT to prevent spams in the logs (when offline no longer force disconnect and reconnect)


### 3.1.0-alpha.2 
* Add multiroom support for m6


### 3.1.0-alpha.1 
- No longer add m6 as a bad roomba by default


### 3.0.1 
* Update package information for Homebridge verification


### 3.0.0 
* Release of 3.0.0


### 3.0.0-alpha.14 
* Refactor getRoombaCredentials to no longer require a third-party deprecated library


### 3.0.0-alpha.13 
* Add security checks to prevent multiple start events from triggering the Roombo, causing it to not start at all (saving smart map)


### 3.0.0-alpha.10 
* Rework the front UI to redirect to the correct GitHub repo


### 3.0.0-alpha.9 
* Prevent duplicate change of mode on main Accessory (fan)


### 3.0.0-alpha.7 
* Re-introduce scripts


### 3.0.0-alpha.6 
* Automatically update fan mode based on room selection.


### 3.0.0-alpha.05
* Refactoring of the code
* Updating libraries

### 3.0.0-alpha.04
* Attempt 1 to fix room by room starting by adding missing "room" context

### 3.0.0-alpha.03
* Added extra logging for room-by-room debugging

### 3.0.0-alpha.02
* Refactoring of the code
* Updating documentation

### 3.0.0-alpha.01
* Refactoring of the code for own usage
* Added extra logging

### 2.1.17
* Correctly rename everything to V2

### 2.1.16
* Accepted pull request for i3 room support

### 2.1.15 
* Set program to resume robot if job is already active
* Set program to stop Roomba if room-by-room request received
* Added j7 support (hopefully 🤞)


### 2.1.14 
* Added the ability to manually configure Roomba's instead of using your iRobot credentials


### 2.1.14 Beta 4 
* Improved logging when using manual configuration
* Fixed logic when determining if device supports room-by-room cleaning


### 2.1.14 Beta 3 
* Fixed homebridge crash due to logic error when configuring Roomba's


### 2.1.14 Beta 2 
* Fixed homebridge crash when reading variable ver


### 2.1.14 Beta 1 
* Added support for manually configuring Roomba's instead of entering your Roomba credentials


### 2.1.13 
* Fixed how getRoombas.ts handles unconfigured Roombas to address issues #23 and #34 


### 2.1.12 
* Added software version to custom ui


### 2.1.11 
* Fixed Stuck Sensor, Thanks @Ghost108
* Changed on/off logs from debug to info


### 2.1.10 
* Fixed crash when starting second IP sweep
* Removed devices if it fails to find IP


### 2.1.9 
* Fixed homebridge crash on offline


### 2.1.8 
* Fixed typo during Roomba IP discovery. Thanks @rcoletti116 


### 2.1.7 
* Set Accessory to not responding in HomeKit when Roomba disconnects
* Added Log for when Roomba is stuck
* Made IP search run again after 5 seconds for up to 5 attempts
* Prevented plugin from adding m6's


### 2.1.6 
* Removed Log Spam When Reconnecting After Connection Drop
* Made Low Battery Warnings Not Appear If Roomba Is Charging


### 2.1.5 
* Removed Broken Status From Device Table In Custom UI


### 2.1.4
* Removed Status From Table Since It Always Says Online

### 2.1.3
* Changed Logic For Identifying If Region Is Already Saved
* Added 5 Second Delay Before Reconnecting If The Connection Drops

### 2.1.2
* Added Support Page In Custom UI
* (Wiki Links Don't Work Yet)

### 2.1.1
* Re-arranged table
* fixed rooms section in table

### 2.1.0
* Added custom UI

### 2.1.0-beta.3
* Removed Mac Address from devices table

### 2.1.0-beta.2
* hid spinner while looking for devices in custom UI

### 2.1.0-beta.1
* Fixed menuHome custom UI error

### 2.1.0-beta.0
* Started To Work On Custom UI

### 2.0.5
* Set log added in version [2.0.2](#202) to debug 
* Set on/off logs to info
* Added log for when roomba is stuck

### 2.0.4
* fixed typo in room sync functions when adding new room to existing map

### 2.0.3
* Fixed error where it wouldn't add new regions

### 2.0.2
* Added Log When Updating Homekit Rooms

### 2.0.1
* Made disableMultiRoom default to false in config

### 2.0.0
* Became A Homebridge Vertified Plugin
* Set Password format to password in Schema

### 1.3.2
* Made Roomba execute off action 2 after 5 seconds if state dosent change

### 1.3.1
* Prevented plugin from initilizing if it dosent have an email/password

### 1.3.0
* Added support for Multiple Rooms
* Made Roomba wait 1 second for scenes when it is turned on

### 1.2.0
* Added Room-By-Room Abilities On Models That Support It

### 1.1.0
* Added More Configuation options
