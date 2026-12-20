#!/bin/sh
# Builds the Safari extension and its wrapper app, then installs the app to ~/Applications.
# Safari can't read the signature of an app inside ~/Documents (a protected folder), so it
# never lists the extension from the build folder. From ~/Applications it does.
set -e
cd "$(dirname "$0")/.."
npx wxt build -b safari
xcodebuild -project apple/Stella/Stella.xcodeproj -scheme Stella -configuration Debug \
  -derivedDataPath apple/build CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO build -quiet
APP="$HOME/Applications/Stella.app"
mkdir -p "$HOME/Applications"
pkill -x Stella 2>/dev/null || true
rm -rf "$APP"
ditto apple/build/Build/Products/Debug/Stella.app "$APP"
LSREG=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
"$LSREG" -f -R "$APP"
# Forget the copy in the build folder, if Safari ever saw it.
pluginkit -r "apple/build/Build/Products/Debug/Stella.app/Contents/PlugIns/Stella Extension.appex" 2>/dev/null || true
pluginkit -a "$APP/Contents/PlugIns/Stella Extension.appex"
pluginkit -e use -i io.github.tsk78.stella.Extension
open "$APP"
echo "Installed $APP. In Safari: Settings > Developer > Allow unsigned extensions, then Settings > Extensions > Stella."
