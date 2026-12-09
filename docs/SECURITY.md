# Security model

## Threats addressed

| Threat | Mitigation |
|---|---|
| Someone picks up the unlocked/lost phone | App lock (PIN/password/biometric), auto-lock on background, privacy cover in app switcher |
| Database file copied off the device (backup, root, forensic) | SQLCipher AES-256 full-database encryption with a random 256-bit key; Android `allowBackup=false` |
| Key extraction | Key never stored in plaintext: wrapped by PIN/password (PBKDF2-SHA256, 120k iterations + AES-GCM) and by the recovery code; biometric copy kept in Android Keystore / iOS Keychain behind OS biometric auth (`WHEN_PASSCODE_SET_THIS_DEVICE_ONLY`) |
| Guessing the PIN in the app | Failure counter stored in secure storage (survives restarts); delays 30 s, 1 m, 2 m … max 1 h after 5 failures. **No wipe, no permanent lockout.** |
| Screenshots / screen recording | Blocked on lock screens always; in the app by default (setting) |
| Data leaving the phone | No backend, no SDKs for analytics/ads/crash reporting. A test fails the build if any file except `platform/onlineRates.ts` uses `fetch`/XHR/WebSocket, or if a tracking/cloud SDK is added |
| Tampered or wrong backup | AES-GCM authentication over header + data, SHA-256 checksum, Zod schema validation, integrity check after restore, atomic rollback |
| Spreadsheet formula injection in exports | CSV cells starting with `= + - @` are neutralised |

## Key hierarchy

```
DEK (32 random bytes, expo-crypto CSPRNG) ──► SQLCipher raw key:  PRAGMA key = "x'<hex>'"
  ├─ wrapped by KEK_secret   = PBKDF2-SHA256(PIN or password, 16-byte salt, 120 000) → AES-256-GCM   (SecureStore)
  ├─ wrapped by KEK_recovery = PBKDF2-SHA256(recovery code, salt, 120 000)           → AES-256-GCM   (SecureStore)
  └─ biometric copy in SecureStore with requireAuthentication (Keystore/Keychain, OS biometric prompt)
```

- The PIN/password is **never stored**, not even as a hash: successful AES-GCM decryption of the wrapped DEK is the check.
- On open, the app checks `PRAGMA cipher_version` and **refuses to run** if SQLCipher is missing (otherwise `PRAGMA key` would silently do nothing).
- Biometrics: Mizan never receives fingerprint or face data — it only asks the OS to release a key. If the user adds a fingerprint or changes face data, the OS invalidates the key; Mizan detects this, disables biometrics and falls back to PIN/password.

## Recovery

At setup the user gets a 25-character recovery code (125 bits, Crockford base32), shown once and confirmed by typing
its last group. If the PIN/password is forgotten, the code unlocks the DEK; the user must immediately set a new
PIN/password, and a **new** recovery code is issued (the old one is retired). If both the PIN/password and the recovery
code are lost, the data can only be recovered from an exported backup (with its backup password) — this is the price of
having no server.

## Backups

- Password-protected: PBKDF2-SHA256 150 000 iterations → AES-256-GCM. Minimum 8 characters.
- Scheduled backups: the user sets a backup password once; the *derived key* (not the password) is kept in SecureStore so backups can run unattended, and remain restorable anywhere with the password.
- Exports (PDF/XLSX/CSV) are **not** encrypted — the UI warns the user. Temporary export files are deleted on next launch.

## Network

The only network code is the optional exchange-rate updater (`src/platform/onlineRates.ts`): off by default, runs only
when the user enables it **and** taps "Update now", sends only a currency code in the URL to `open.er-api.com`, and
writes nothing but rates. Disable it and the app makes no network requests at all.

## Known limitations

- A 6-digit PIN has 10⁶ combinations. An attacker who can extract SecureStore contents (rooted device + Keystore compromise) could brute-force it offline. Users wanting stronger protection should choose a password.
- JS memory cannot be reliably zeroed; key buffers are filled with zeros after use and the DB/cache are dropped on lock, which limits exposure.
