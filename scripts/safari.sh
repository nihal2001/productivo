#!/bin/zsh
# Builds the extension, regenerates the Safari wrapper project (so every file in
# extension/dist is included), builds and signs the app, installs it to ~/Applications and opens it.
set -euo pipefail
cd "$(dirname "$0")/.."
TEAM="${DEVELOPMENT_TEAM:-7B97ZT8BW2}"
BUNDLE_ID="com.nihalmitta.productivo"

node build.mjs
xcrun safari-web-extension-converter extension/dist --project-location safari --app-name Productivo \
  --bundle-identifier "$BUNDLE_ID" --macos-only --swift --copy-resources --no-open --no-prompt --force >/dev/null
# The converter capitalises the app's bundle ID; the extension's must be prefixed by it.
# Xcode 27+ writes project.xcproj; older versions write project.pbxproj.
for f in safari/Productivo/Productivo.xcodeproj/project.{pbxproj,xcproj}(N); do
  sed -i '' -E "s/com\.nihalmitta\.Productivo([;\"])/$BUNDLE_ID\1/g" "$f"
done

xcodebuild -project safari/Productivo/Productivo.xcodeproj -scheme Productivo -configuration Release \
  -derivedDataPath safari/build DEVELOPMENT_TEAM="$TEAM" -allowProvisioningUpdates -quiet build 2>&1 \
  | grep -v "^20..-\|WARNING: Using the first\|platform:macOS" || true
test -d safari/build/Build/Products/Release/Productivo.app

mkdir -p ~/Applications
osascript -e 'quit app "Productivo"' 2>/dev/null && sleep 1 || true
# Update the installed app in place. Deleting it first, even briefly, can make Safari treat
# the extension as uninstalled and erase its saved settings.
rsync -a --delete safari/build/Build/Products/Release/Productivo.app/ ~/Applications/Productivo.app/
open ~/Applications/Productivo.app
echo "Installed ~/Applications/Productivo.app"
