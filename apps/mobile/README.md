# HummyTummy for iOS and Android

The panel (`frontend/`) inside a [Capacitor](https://capacitorjs.com) shell. One codebase:
a change to the panel is a change to the app, from its next build on.

```
npm ci --prefix ../../frontend && npm ci   # Node 24
npm run build                              # panel -> www/, then into android/ and ios/
npx cap open android                       # or: npx cap open ios (Xcode 27)
```

`APP_API=http://10.0.2.2:50080 npm run build` builds one that talks to a server on this computer.

## What is ours in the shell

- `Hummy` plugin (`HummyPlugin.kt`, `Hummy.swift`): session in the Keystore / Keychain, colours of
  the system bars, receipt printers over Wi-Fi and (Android) Bluetooth, screen stays on.
- `frontend/src/lib/native`, `frontend/src/features/nativeApp`: everything the panel does differently
  in the app.
- Prices, packages, the store and Google sign-in are left out on purpose (store rules, see
  `appPages.ts`). New pages that sell something belong in that list.

## Building for the stores

`.github/workflows/mobile-app.yml` builds both, starts them on an emulator and keeps pictures of the
screens. The secrets it needs for the stores are listed at its top. The store version is `version` in
`package.json` (Android) and `MARKETING_VERSION` in the Xcode project; the build number counts by itself.
Notifications additionally need `APNS_*` and `FCM_SERVICE_ACCOUNT_JSON` on the server (`backend/.env.example`).
