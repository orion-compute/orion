#!/usr/bin/env bash
# From the dev machine: build the site and install ORION (site + owner panel + compute node + settler) on the SNI-router VPS.
#   DOMAIN=orionagents.cloud HOSTIP=<server ip> SSH_KEY=<path to your ssh key> bash deploy/vps-push.sh   (GET_CERT=1 once DNS points there)
set -euo pipefail
: "${DOMAIN:?set DOMAIN}"; : "${HOSTIP:?set HOSTIP}"; SSH_KEY=${SSH_KEY:-$HOME/.ssh/id_ed25519}
cd "$(dirname "$0")/.."
ORION_GITHUB_LIVE=${ORION_GITHUB_LIVE:-1} ORION_NPM_LIVE=${ORION_NPM_LIVE:-0} node web/build.mjs
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
tar --exclude=node_modules --exclude=data --exclude=site/data -czf "$TMP/orion.tgz" server src bin web/index.html web/assets site/server.mjs site/token.mjs site/extras.mjs site/proof.mjs site/settler.mjs site/panel.html site/wallet.js site/vault-artifact.json site/package.json package.json README.md LICENSE
O=(-i "$SSH_KEY" -o BatchMode=yes -o LogLevel=ERROR)
scp -q "${O[@]}" "$TMP/orion.tgz" deploy/vps-remote.sh "root@$HOSTIP:/tmp/"
ssh "${O[@]}" "root@$HOSTIP" "DOMAIN=$DOMAIN GET_CERT=${GET_CERT:-0} GITHUB_URL=${GITHUB_URL:-} X_HANDLE=${X_HANDLE:-} bash /tmp/vps-remote.sh; rm -f /tmp/orion.tgz /tmp/vps-remote.sh"
