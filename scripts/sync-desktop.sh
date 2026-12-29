#!/bin/bash
# Takes over the blocks of the desktop client without changes: its screens and the
# scripts for the servers' pages. `scripts/sync-desktop.sh [path to sharkord-client-desktop]`
set -euo pipefail
cd "$(dirname "$0")/.."

source=${1:-../sharkord-client-desktop}

rm -rf desktop
mkdir -p desktop
git -C "$source" archive HEAD app/inject ui LICENSE | tar -x -C desktop
rm -f desktop/ui/package-lock.json
git -C "$source" rev-parse HEAD > desktop/REF
echo "the desktop client at $(cat desktop/REF)"
node scripts/check-packages.js
