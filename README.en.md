# Sharkord client mobile

[Русский](README.md) · English

A [Sharkord](https://github.com/Sharkord/sharkord) client for Android 10 and newer: all your servers in one
app. The version for computers is
[sharkord-client-desktop](https://github.com/ventordimi/sharkord-client-desktop).

## Features

- **Servers and channels** on the left as in Discord, the chat takes the whole screen.
- **Direct messages** of all servers in one list. Accounts of one person can be linked.
- **Notifications** with a reply from the shade. Sharkord has no push service, so the app keeps the
  connection itself and shows a permanent notification. This can be turned off in the settings.
- **Calls** go on with the screen off.
- **Plugins** and themes are the same as in the desktop app.
- **A SOCKS5 proxy for each server**, voice included.
- **Transfer** of servers and settings to a computer and back: by QR code or an encrypted file.

The token of a server is stored encrypted, the password is not stored. After 7 days you have to sign in again.

Not there yet: screen sharing, "Share" from other apps, changing the order of the servers.

## Installation

Download the APK from the [releases](https://github.com/ventordimi/sharkord-client-mobile/releases).

## Building

Node 22, JDK 21 and the Android SDK (`platforms;android-36`):

```bash
npm ci && npm run build
./gradlew assembleRelease
```

Tests: `npm test` and `./gradlew testDebugUnitTest`. GitHub Actions publishes a release for a `v*` tag if the
secrets have a signing key: `ANDROID_KEYSTORE_B64` and `ANDROID_KEYSTORE_PASSWORD`.

The `desktop/` folder holds the screens of the desktop app, `scripts/sync-desktop.sh` updates them.

## License

[MIT](LICENSE)
