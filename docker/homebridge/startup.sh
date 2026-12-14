#!/bin/sh
# Runs inside the Homebridge container before Homebridge starts.
#  1. Copies the test config into the data volume the first time (Homebridge rewrites config.json, so it cannot be a
#     single-file bind mount).
#  2. Installs the plugin from the tarball that `npm run docker:pack` built.
set -e
cd /homebridge
[ -f config.json ] || cp /seed/config.json config.json
npm install --no-save --no-audit --no-fund /plugin/homebridge-irobot-v2.tgz
#  3. Fetches the certificate of the mock iRobot cloud, so the plugin's cloud login trusts it (NODE_EXTRA_CA_CERTS in
#     docker-compose.yml points here). The mock makes a new certificate every time it starts, so this runs every time.
curl -fsS http://172.28.0.10:8080/cloud-ca.pem -o /homebridge/mock-cloud-ca.pem || echo "Could not fetch the mock cloud certificate; the cloud login scenarios will fail"
