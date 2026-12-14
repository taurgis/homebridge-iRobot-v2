#!/bin/sh
# Runs inside the Homebridge container before Homebridge starts.
#  1. Copies the test config into the data volume the first time (Homebridge rewrites config.json, so it cannot be a
#     single-file bind mount).
#  2. Installs the plugin from the tarball that `npm run docker:pack` built.
set -e
cd /homebridge
[ -f config.json ] || cp /seed/config.json config.json
npm install --no-save --no-audit --no-fund /plugin/homebridge-irobot-v2.tgz
