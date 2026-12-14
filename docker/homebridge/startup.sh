#!/bin/sh
# Runs inside the Homebridge container before Homebridge starts: installs the plugin from the packed tarball.
set -e
cd /homebridge
npm install --no-save --no-audit --no-fund /plugin/homebridge-irobot-v2.tgz
