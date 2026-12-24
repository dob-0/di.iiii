#!/usr/bin/env bash
# Build the iiii.id Android app (Trusted Web Activity for the whole di at https://diiii.xyz/) from twa-manifest.json.
# Regenerates the git-ignored Android project, builds, signs with the app's own key and checks the result.
# The key password is read from its file here and handed to bubblewrap by environment only: never printed, never on a command line.
# Usage: android-twa/build.sh   (another machine: put the key where signingKey.path says, password file beside it)
# Undo: delete everything in android-twa/ except twa-manifest.json and build.sh
# Docs: docs/deploy/STUDIO_CHAT_APK.md
set -euo pipefail
cd "$(dirname "$0")"
SDK=${ANDROID_SDK:-$HOME/tools/android-sdk}
# The key and its password file sit together; the key path comes from twa-manifest.json (signingKey.path).
KEY=$(python3 -c 'import json;print(json.load(open("twa-manifest.json"))["signingKey"]["path"])')
KEYDIR=$(dirname "$KEY")
[ -r "$KEY" ] || { echo "the signing key named in twa-manifest.json is not here: $KEY" >&2; exit 1; }
BW=@bubblewrap/cli@1.28.1
export JAVA_HOME=$SDK/jdk PATH=$SDK/jdk/bin:$PATH
[ -r "$KEYDIR/dii-studio-chat.password" ] || { echo "no key password file in $KEYDIR" >&2; exit 1; }
BUBBLEWRAP_KEYSTORE_PASSWORD=$(<"$KEYDIR/dii-studio-chat.password"); export BUBBLEWRAP_KEYSTORE_PASSWORD
export BUBBLEWRAP_KEY_PASSWORD=$BUBBLEWRAP_KEYSTORE_PASSWORD
npx -y "$BW" update --skipVersionUpgrade --manifest=./twa-manifest.json </dev/null
# Play needs target level 36 or more (support.google.com/googleplay/android-developer/answer/11926878)
want=36
have=$(grep -Eo 'targetSdkVersion[ =]+[0-9]+' app/build.gradle | grep -Eo '[0-9]+$' | head -1 || true)
if [ "${have:-0}" -lt "$want" ]; then sed -i -E "s/(targetSdkVersion[ =]+)[0-9]+/\1$want/; s/(compileSdkVersion[ =]+)[0-9]+/\1$want/" app/build.gradle; echo "target level raised from ${have:-none} to $want"; fi
npx -y "$BW" build --skipPwaValidation </dev/null
B=$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)
"$B/apksigner" verify --print-certs app-release-signed.apk | grep -m1 'SHA-256' | sed 's/.*digest: /signed with key sha256 /'
"$B/aapt2" dump badging app-release-signed.apk | grep -E "^(package|targetSdkVersion|application-label):"
