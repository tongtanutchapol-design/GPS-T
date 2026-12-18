#!/usr/bin/env bash
# Builds the Android app (APK): it opens the live site and records GPS with the screen off.
#   MT_SERVER_URL=https://mileage.example.com bash scripts/android-build.sh
# Needs Node 20+, JDK 21 (JAVA_HOME) and the Android SDK (ANDROID_HOME). See docs/ANDROID.md.
set -euo pipefail
: "${MT_SERVER_URL:?Set MT_SERVER_URL to the site address, e.g. https://mileage.example.com}"
: "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK folder}"
cd "$(dirname "$0")/../frontend"

# Gradle (Java) needs C:/... paths on Windows; elsewhere cygpath does not exist and paths pass through.
native_path() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else echo "$1"; fi; }

signing="${MT_ANDROID_SIGNING:-$HOME/.mileage-android/keystore.properties}"
if [ ! -f "$signing" ]; then
  # First build only. Every later APK must be signed with this same key to install as an update: back the folder up.
  dir="$(dirname "$signing")"
  mkdir -p "$dir"
  pass="$(openssl rand -hex 24)"
  keytool -genkeypair -keystore "$dir/release.jks" -storetype PKCS12 -alias mileage -keyalg RSA -keysize 4096 \
    -validity 10000 -storepass "$pass" -keypass "$pass" -dname "CN=Mileage Tracker"
  printf 'storeFile=%s\nstorePassword=%s\nkeyAlias=mileage\nkeyPassword=%s\n' "$(native_path "$dir/release.jks")" "$pass" "$pass" > "$signing"
  chmod 600 "$signing" "$dir/release.jks"
  echo "Created the signing key in $dir: back this folder up."
fi
export MT_ANDROID_SIGNING
MT_ANDROID_SIGNING="$(native_path "$signing")"

npm run build
npx cap sync android
(cd android && ./gradlew --no-daemon assembleRelease)
echo "APK: $(pwd)/android/app/build/outputs/apk/release/app-release.apk"
