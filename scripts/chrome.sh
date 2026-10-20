#!/bin/zsh
# Builds the extension and opens Chrome's extensions page. Chrome only installs an unpacked
# extension through "Load unpacked", so that step is manual the first time. After that,
# rerun this and press the reload arrow on the Productivo card.
# Works for any Chromium browser: CHROME_APP="Brave Browser" npm run chrome
set -euo pipefail
cd "$(dirname "$0")/.."
APP="${CHROME_APP:-Google Chrome}"
DIST="$PWD/extension/dist"

node build.mjs
printf %s "$DIST" | pbcopy
osascript -e "tell application \"$APP\"" -e 'activate' -e 'open location "chrome://extensions"' -e 'end tell'

echo "Built $DIST (path copied to the clipboard)"
echo "First time: turn on Developer mode, click Load unpacked, press ⌘⇧G, paste and open."
echo "After that: press the reload arrow on the Productivo card."
