#!/bin/sh
# Copies this module to a mirror over SSH and adds it to config.js.
#
#   scripts/deploy.sh user@host <latitude> <longitude> <facingAzimuth> [path to MagicMirror]
#
# The path is on the host, and is MagicMirror in the home folder if left out.
#
# Uses one connection, so a password is asked for once. Does not restart MagicMirror.
set -eu

if [ $# -lt 4 ]; then
    echo "usage: scripts/deploy.sh user@host <latitude> <longitude> <facingAzimuth> [path to MagicMirror]" >&2
    exit 1
fi
host=$1
mirror=${5:-MagicMirror}
cd "$(dirname "$0")/.."

[ -d node_modules/astronomy-engine ] || npm install --omit=dev --no-audit --no-fund

# astronomy-engine is plain JavaScript, so it can be copied along
COPYFILE_DISABLE=1 tar czf - \
    MMM-CelestialCompass.js MMM-CelestialCompass.css lib scripts test \
    package.json package-lock.json README.md LICENSE.md node_modules/astronomy-engine |
    ssh "$host" "set -eu
        cd '$mirror' || exit 1
        [ -f config/config.js ] || { echo 'No config/config.js in $mirror on this host. Nothing changed.' >&2; exit 1; }
        mkdir -p modules/MMM-CelestialCompass
        tar xzf - -C modules/MMM-CelestialCompass
        node modules/MMM-CelestialCompass/scripts/add-to-config.js '$2' '$3' '$4' ."

echo "Done. Restart MagicMirror to see it."
