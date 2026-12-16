#!/bin/bash
set -eu
cd "$(dirname "$0")"
app="${OUTPUT_APP:-$PWD/dist/小盘友.app}"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp App.swift "$tmp/main.swift"
compile() {
  swiftc "$tmp/main.swift" Companions.swift OpenAI.swift -framework Security -framework UserNotifications -framework AppKit -framework WebKit -target "$1-apple-macosx13.0" -o "$tmp/$1"
}
if [[ "${1:-}" == "--universal" ]]; then
  compile arm64
  compile x86_64
  lipo -create "$tmp/arm64" "$tmp/x86_64" -output "$app/Contents/MacOS/MiaoPan"
else
  compile "$(uname -m)"
  cp "$tmp/$(uname -m)" "$app/Contents/MacOS/MiaoPan"
fi
cp Resources/* "$app/Contents/Resources/"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.dingpan.miaopan</string>
<key>CFBundleDisplayName</key><string>小盘友</string>
<key>CFBundleName</key><string>小盘友</string>
<key>CFBundleExecutable</key><string>MiaoPan</string>
<key>CFBundleIconFile</key><string>MiaoPan</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>2.6.0</string>
<key>CFBundleVersion</key><string>25</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>LSUIElement</key><true/>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
codesign --force --sign - "$app"
