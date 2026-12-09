# Build & release (Android APK / AAB)

SQLCipher, biometrics and SecureStore are native modules, so Mizan **does not run in Expo Go**. Use one of the options below.

## Option A — GitHub Actions (no computer needed)

Every push to `main` runs `.github/workflows/android.yml`:

1. `npm ci`, type check, all Jest tests (the build stops if any financial/security test fails)
2. `expo prebuild` → native Android project with `expo.sqlite.useSQLCipher=true` (verified)
3. `./gradlew assembleRelease bundleRelease`
4. Uploads `Mizan-vX.Y.Z.apk`, `.aab` and `SHA256SUMS.txt` as the **mizan-android** artifact

Pushing a tag like `v1.0.0` also publishes them to a GitHub Release.

### Signing

Without secrets, the release build is signed with the template debug key — fine for installing on your own phone.
For a permanent key (required for Play Store, and so future updates install over old ones without uninstalling):

```bash
keytool -genkeypair -v -keystore mizan-release.keystore -alias mizan -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 mizan-release.keystore   # copy output
```

Add repository secrets: `MIZAN_KEYSTORE_BASE64`, `MIZAN_KEYSTORE_PASSWORD`, `MIZAN_KEY_ALIAS`, `MIZAN_KEY_PASSWORD`.
Keep the keystore safe — losing it means you can't ship updates under the same signature.

> Switching from the debug key to your own key changes the signature: uninstall the old build first **after exporting a backup**.

## Option B — Local build

Requirements: Node 22, JDK 17, Android SDK (Android Studio), `ANDROID_HOME` set.

```bash
npm ci
npm test
npx expo prebuild --platform android --clean
cd android
./gradlew assembleRelease      # APK: android/app/build/outputs/apk/release/app-release.apk
./gradlew bundleRelease        # AAB: android/app/build/outputs/bundle/release/app-release.aab
```

Development build on a connected device: `npx expo run:android`.

## Option C — EAS Build

```bash
npx eas-cli@latest build --platform android --profile production
```

## iOS

`npx expo prebuild --platform ios && npx expo run:ios` on macOS with Xcode, or EAS Build. Face ID usage text is already configured.

## Versioning

Bump `expo.version` and `expo.android.versionCode` in `app.json`. Database migrations run automatically on first unlock after an update.
