#!/bin/sh
# Bundle the built Tycoon Table web app into the Android wrapper so the APK plays fully offline
# (instead of opening https://tycoon-table.vercel.app). Copy this file and capacitor.config.json into
# the wrapper folder android-wrappers/tycoon-table, add an empty .keep-native file there, then run it from that folder:
#   TYCOON_SRC=/path/to/tycoon-table ./sync-web.sh
# Release build afterwards: ../build-release.sh tycoon-table <android-signing-keys dir>
set -e
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ANDROID_HOME="$HOME/Library/Android/sdk"
cd "$(dirname "$0")"
SRC=${TYCOON_SRC:?set TYCOON_SRC to a tycoon-table checkout}
(cd "$SRC" && npm ci && npm run build)
rsync -a --delete "$SRC/dist/" www/
cp "$SRC/android/capacitor.config.json" capacitor.config.json
touch .keep-native
npx cap sync android
(cd android && ./gradlew --no-daemon --init-script ../../maven-mirror.gradle -q assembleDebug)
cp android/app/build/outputs/apk/debug/app-debug.apk tycoon-table.apk
echo "APK: $(pwd)/tycoon-table.apk"
