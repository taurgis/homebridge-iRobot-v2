---
id: goal-homebridge-irobot
type: goal-and-requirements
title: homebridge-irobot-v2 — goal and requirements
status: active
---

# homebridge-irobot-v2 — goal and requirements

Tagline: show iRobot Roomba and Braava robots in Apple Home through Homebridge, and control them
over the local network without the iRobot cloud.

## Overview

[Homebridge](https://homebridge.io) is a small server that lets devices without native HomeKit
support appear in the Apple Home app. A Homebridge *plugin* teaches it about one kind of device.
This plugin, `homebridge-irobot-v2`, adds iRobot robots. It finds each robot on the home network,
opens a local connection to it, and shows it in Home as a fan (or a switch) together with a battery,
an optional bin-full sensor, a stuck sensor and, on robots that keep maps, one switch per room.

The plugin is a maintained continuation of `homebridge-irobot`. It has users on many robot models
and on Homebridge 1.8+ and 2.x, so compatibility matters more than new features.

## Problem statement

iRobot's own app is the only official way to control a robot, and iRobot offers no HomeKit support
for most models. People who run their home on HomeKit want to start, stop and dock the robot from
the Home app, from Siri, and from automations, and to see its battery and whether it is stuck.

## Audience

- Home users who run Homebridge (Raspberry Pi, Docker, Synology, the Homebridge appliance) and own
  an iRobot robot. Many hand-edit `config.json`; most never read the code.
- Maintainers and contributors, human or AI agent, who need to change the plugin without breaking
  robots they cannot test on.

## Capabilities

- **Discovery.** Find robots with the user's iRobot e-mail and password (a cloud login at each
  Homebridge start reads every robot's local password), or from robots typed into the config
  (manual discovery, no cloud at all). Read the robot's address, model and capabilities from the
  local network. See [[discovery]].
- **Control.** Start a cleaning, pause or stop it, send the robot back to its dock, and make it beep
  (the HomeKit *Identify* action). What the *off* switch does is configurable. See [[accessory]].
- **Status.** Report whether the robot is cleaning, its battery level and charging state, a low
  battery warning, a stuck sensor and whether the bin is full. See [[accessory]].
- **Rooms.** On robots with maps, expose each room as a switch and clean only the switched-on rooms.
  See [[rooms]].
- **Cleaning power.** On robots that have the setting, show suction (carpet boost) or pad wetness as
  the fan speed slider. See [[cleaning-power]].
- **Errors.** Tell the user in the Homebridge log what an error code means. See [[errors]].
- **Configuration and UI.** Configure everything from the Homebridge UI form, or by hand in
  `config.json`. See [[config]] and [[custom-ui]].
- **Test without a robot.** A simulated robot speaks the same protocol, so the plugin and its fixes
  can be tested and demonstrated without hardware. See [[mock-roomba]].

## Principles

- **Local first.** The only cloud contact is the login at startup that reads each robot's local
  password, and manual discovery avoids even that. All control and status use the local network. No
  telemetry, no extra cloud service.
- **Never break existing setups.** Cached HomeKit accessories, hand-written configs and older robot
  firmware keep working. A change that cannot keep them working is called out as breaking.
- **One robot never takes down the others.** A robot that cannot be found, or whose setup fails,
  is skipped with a log message; the rest keep working.
- **The robot decides.** Prefer what a robot reports about itself (capabilities, preferences) over a
  list of model numbers, so new models work without a release.
- **Evidence over guesses.** Robot behaviour comes from public sources (dorita980, Roomba980-Python,
  roombapy, Home Assistant) or from user reports; a guess is labelled as one.
- **Beginner-readable.** Documentation explains terms plainly for people who are new to Homebridge
  and to MQTT.

## Non-goals

- Controlling robots through the iRobot cloud after setup.
- Cleaning schedules, maps editing or map display; the iRobot app and Home Assistant do that.
- Robots that do not speak the local MQTT protocol that `@karlvr/dorita980` supports.
