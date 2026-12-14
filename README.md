<p align="center">
 <a href="https://github.com/taurgis/homebridge-iRobo-v2"><img alt="Homebridge iRobot" src="https://user-images.githubusercontent.com/75853497/143301930-e2f3bc9a-9f0d-4e03-95f8-c69769712ca5.png" width="600px"></a>
</p>
<span align="center">

# homebridge-iRobot-v2

A Homebridge plugin to integrate iRobot Roombas into HomeKit.

This plugin is based on <a href="https://github.com/bloomkd46/homebridge-iRobot">homebridge-IRobot</a>, but since this plugin has not gotten
any updates for a long time, I decided to create a new plugin based on the old one. This plugin is not compatible with the old one, so you have 
to remove the old plugin and install this one. The general idea for this new plugin is to make fix reported bugs and keep it up to date where necessary.

Once the latest iOS 18 update is released, I will update the plugin to support the new features (if possible).

 
[![downloads](https://img.shields.io/npm/dt/homebridge-irobot-v2)](https://npmcharts.com/compare/homebridge-irobot-v2?log=true&interval=1&minimal=true)

[![npm](https://img.shields.io/npm/v/homebridge-irobot-v2/latest?label=latest)](https://www.npmjs.com/package/homebridge-irobot-v2)
[![npm](https://img.shields.io/npm/v/homebridge-irobot-v2/beta?label=beta)](../../wiki/Beta-Version)  
[![npm](https://img.shields.io/npm/v/homebridge-irobot-v2/alpha?label=alpha)](../../wiki/Beta-Version)  

[![build workflow](https://github.com/taurgis/homebridge-iRobot-v2/actions/workflows/build.yml/badge.svg)](../../actions/workflows/build.yml)
[![license](https://badgen.net/github/license/taurgis/homebridge-irobot-v2)](/LICENSE) [![verified-by-homebridge](https://badgen.net/badge/homebridge/verified/purple)](https://github.com/homebridge/homebridge/wiki/Verified-Plugins)


</span>

### Plugin Information

- This plugin allows you to view and control your iRobot roombas within HomeKit. The plugin:
  - downloads a device list if your iRobot credentials are supplied
  - controls your devices locally
  - listens for real-time device updates when controlled externally

## Supported Devices
> Don't See Your Device Below?
> Let Me Know If It Worked By Filling Out [This Template](https://github.com/taurgis/homebridge-iRobot-v2/issues/new?assignees=taurgis&labels=enchancment&template=add-supported-device.yml&title=Supported+Device%3A+)

| Model     | Supported | Reported By                                       |
|-----------|-----------|---------------------------------------------------|
| e5        | No        | [mylover21](https://github.com/mylover21)         |
| i5        | Yes       | [jandrade45](https://github.com/jandrade45)       |
| i7        | Yes       | [Clouder59](https://github.com/Clouder59)         |
| 606       | No        | [PvdGulik](https://github.com/PvdGulik)           |
| 690       | No        | [gabe-calabro](https://github.com/gabe-calabro)   |
| 698       | No        | [jojoballa](https://github.com/jojoballa)         |
| Braava m6 | Yes       | [taurgis](https://github.com/taurgis)             |
| m6        | Yes       | [ginoledesma](https://github.com/ginoledesma)     |
| j5        | Yes       | [bmurphy04](https://github.com/bmurphy04)         |
| j7        | Yes       | [ginoledesma](https://github.com/ginoledesma)     |
| j7 Combo  | Yes       | [tomadimitrie](https://github.com/tomadimitrie), [monaro327](https://github.com/monaro327) |
| j8        | Yes       | [gabevf](https://github.com/gabevf)     |
| i3        | yes       | [taurgis](https://github.com/taurgis)             |
| 980       | No        | [jeanchrijaz](https://github.com/jeanchrijaz)     |
| i9        | Yes       | [douginoz](https://github.com/douginoz)           |
| s9        | Yes       | [cheese-maker](https://github.com/cheese-maker)   |
| s9+       | Yes       | [bigadron](https://github.com/bigadron).          |
| 960       | Yes       | [tylertrueg](https://github.com/tylertrueg)       |
| 965       | Yes       | [bloomkd46](https://github.com/bloomkd46)         |
| 981       | Yes       | [AustinHenley](https://github.com/AustinHenley)   |
| 985       | Yes       | [ridlerontheroof](https://github.com/ridlerontheroof)   |
| 989       | Yes       | [Silvian88](https://github.com/Silvian88)   |
| i8        | Yes       | [bloomkd46](https://github.com/bloomkd46)         |
| y0        | No        | [Oloman2A](https://github.com/Oloman2A)           |
| e6        | No        | [kd2acl](https://github.com/kd2acl)               |
| Combo Max 10x | Yes   | [TFOS-PL](https://github.com/TFOS-PL)               |
| j9+       | Yes       | [willhains](https://github.com/willhains)         |


## Features:
  - [x] Custom UI For Viewing Devices
  - [x] On/Off Control
  - [x] Room-By-Room Control On Models That Support It (Only Tested When Using One Map)
  - [x] Auto-Dicovery Of All Devices On Your Acount
  - [x] Battery Percent/Charging ifo
  - [x] Binfull Detection In The Form Of Filter/Contact/Motion Sensor
  - [x] Stuck Sensor
  - [x] Robot errors in the Homebridge log, with the text the iRobot app shows
  - [x] Show the Roomba as a fan or as a switch
  - [x] Cleaning power slider: carpet boost modes on Roombas, pad wetness on a Braava
  - [x] Verified By Homebridge
  
## Choosing how the Roomba appears in the Home app

By default the plugin shows the Roomba as a **fan**. Siri treats it like any fan, so "turn on the bedroom fan" can also start the Roomba. Set `accessoryType` to `"switch"` to avoid that:

```json
{
  "platform": "iRobotPlatform",
  "accessoryType": "switch"
}
```

A switch has no room-mode control. Turn on a room switch and the plugin cleans room by room; with no room switch on, it cleans everywhere. If you change `accessoryType`, the plugin replaces the old tile by itself. If the old tile stays visible, remove the accessory in the Homebridge settings and restart.

**Apple's robot vacuum type (iOS 18.4, issue #50) is not available.** Apple built it on Matter, a different protocol from the HomeKit Accessory Protocol (HAP) that Homebridge plugins use. iRobot has been adding Matter to newer Roombas itself, so a Matter-capable robot can show up as a vacuum without this plugin. See [MacRumors on Roomba Matter support](https://www.macrumors.com/2025/12/29/ROOMBA-VACUUMS-MATTER-INTEGRATION/).

## Cleaning power (fan speed)

When the Roomba is shown as a fan, the fan speed slider in the Home app sets how hard it cleans. The robot tells the plugin which setting it has, so the slider only appears on robots that have one:

| Robot | What the slider sets | Lower third | Middle third | Upper third |
| --- | --- | --- | --- | --- |
| Roomba with carpet boost (`cap.carpetBoost` is 1) | `carpetBoost` and `vacHigh` | Eco | Automatic | Performance |
| Braava with a pad (`padWetness` in the state) | `padWetness`, the water the pad gets | 1 (low) | 2 | 3 (high) |

The slider sits at 33, 66 or 100 to match the robot. Setting it to 0 is ignored, because HomeKit sends 0 when it turns the fan off and that must not change the cleaning power. Set `fanSpeed` to `false` to hide the slider. A robot shown as a switch has no slider. The mop behaviour of the Braava (`rankOverlap`) is not exposed.

## When Homekit shows the Roomba as on

With `status` left on `auto`, the Roomba counts as on while a cleaning cycle runs. The robot reports the cycle in `cleanMissionStatus.cycle`: `clean` on i, j, s and Braava models, `quick` on 600 and 900 series, and `spot` for spot cleaning. Older versions only looked for `clean`, so 600 and 900 series robots never showed as on unless `status` was set by hand. Pick another value in `status` or `eveStatus` to override.

## Low battery warning

HomeKit shows the low battery warning while the robot is not on its dock and its battery is below `lowBattery` percent (default 20). A robot that is charging never warns, because it is about to recover. Set `lowBattery` to `0` to turn the warning off. Versions before this fix did the opposite and warned only while charging.

## If you rename a robot

Renaming a robot in the iRobot app used to stop the plugin from starting that robot, because Homebridge refused a second service with the same id. The plugin now keeps the existing services and renames them.

## Errors in the log

When the robot reports an error, the log shows the code and the app text once, for example `reports error 2: Main brushes stuck`, and says when it clears.

Error 32 ("Smart map problem", issue #39) usually means the plugin sent an old map version for room-by-room cleaning. The robot changes the version whenever the map is edited or a whole-home clean runs. The plugin now reads the current version from the robot's `pmaps` field on every update, so the next start works. If error 32 keeps coming back, enable debug logging and open an issue with the `pmaps` and `lastCommand` lines.

## For contributors and agents

- Checks: `node scripts/spec-graph-check.mjs`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`. See `CONTRIBUTING.md`.
- Test without a robot: `npm run mock` starts a simulated Roomba. `MOCK_ROOMBA_MODEL` picks `i7`, `j7`, `s9`, `980`, `690` or `m6`. See `tools/mock-roomba/README.md`.
- The pieces: `src/discovery/` finds robots (cloud login, network lookup) and decides what they can do, `src/accessory/` turns robot state into HomeKit services (start with `roombaAccessory.ts`), `src/errors.ts` holds the error table.

## TODO: 
  
  - [ ] Braava mop behaviour (`rankOverlap`)

### Prerequisites

- To use this plugin, you will need to already have [Homebridge](https://homebridge.io) (v1.8 or newer, including v2) on Node.js 20.19 or newer installed. Refer to the link for more information and installation instructions.


### Setup

- [Installation](../../wiki/Installation)
- [Configuration](../../wiki/Configuration)
- [Beta Version](../../wiki/Beta-Version)
- [Node Version](../../wiki/Node-Version)
- [Uninstallation](../../wiki/Uninstallation)

### Help/About

- [Common Errors](../../wiki/Common-Errors)
- [Support Request](../../issues/new/choose)
- [Changelog](/CHANGELOG.md)

### Credits

- To the creators/contributors of [Homebridge](https://homebridge.io) who make this plugin possible.
- To [homebridge-Meross](https://github.com/bwp91/homebridge-meross) of which I based this readme, wiki, and homebridge-ui off of
- To [homebridge-IRobot](https://github.com/bloomkd46/homebridge-iRobot) which this plugin is based off of
- To [Dorita980](https://github.com/koalazak/dorita980) Who cracked the iRobot API

### Disclaimer

- I am in no way affiliated with iRobot and this plugin is a personal project that I maintain in my free time.
- Use this plugin entirely at your own risk - please see licence for more information.
