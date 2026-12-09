/**
 * Adds a release signing config to the generated android/app/build.gradle when
 * keystore secrets are provided. Without secrets the release build stays signed
 * with the template debug key (installable, but use your own key for real releases).
 */
const fs = require('fs');
const path = require('path');

const { MIZAN_KEYSTORE_BASE64: b64, MIZAN_KEYSTORE_PASSWORD: storePw, MIZAN_KEY_ALIAS: alias, MIZAN_KEY_PASSWORD: keyPw } = process.env;
if (!b64 || !storePw || !alias || !keyPw) {
  console.log('No signing secrets set: release build will use the debug keystore.');
  process.exit(0);
}
const appDir = path.join(__dirname, '..', 'android', 'app');
fs.writeFileSync(path.join(appDir, 'mizan-release.keystore'), Buffer.from(b64, 'base64'));
const gradlePath = path.join(appDir, 'build.gradle');
let g = fs.readFileSync(gradlePath, 'utf8');
const release = `
        release {
            storeFile file('mizan-release.keystore')
            storePassword System.getenv('MIZAN_KEYSTORE_PASSWORD')
            keyAlias System.getenv('MIZAN_KEY_ALIAS')
            keyPassword System.getenv('MIZAN_KEY_PASSWORD')
        }`;
g = g.replace(/signingConfigs\s*\{/, (m) => m + release);
g = g.replace(/(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/, '$1signingConfig signingConfigs.release');
fs.writeFileSync(gradlePath, g);
console.log('Release signing configured.');
