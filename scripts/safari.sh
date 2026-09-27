#!/bin/zsh
# Builds the extension, builds the Safari wrapper app, installs it to ~/Applications and opens it.
set -euo pipefail
cd "$(dirname "$0")/.."
node build.mjs
xcodebuild -project safari/Productivo/Productivo.xcodeproj -scheme Productivo -configuration Release \
  -derivedDataPath safari/build DEVELOPMENT_TEAM="${DEVELOPMENT_TEAM:-7B97ZT8BW2}" -allowProvisioningUpdates -quiet build
mkdir -p ~/Applications
rm -rf ~/Applications/Productivo.app
cp -R safari/build/Build/Products/Release/Productivo.app ~/Applications/
open ~/Applications/Productivo.app
echo "Installed ~/Applications/Productivo.app"
