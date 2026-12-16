#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p release
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
app="$stage/小盘友.app"
OUTPUT_APP="$app" ./build.sh --universal
lipo "$app/Contents/MacOS/MiaoPan" -verify_arch x86_64 arm64
codesign --verify --deep --strict "$app"
version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")
ln -s /Applications "$stage/Applications"
out="release/PanPal-${version}-macOS-universal.dmg"
hdiutil create -ov -volname "小盘友 PanPal" -srcfolder "$stage" -format UDZO -fs HFS+ "$out"
hdiutil verify "$out"
