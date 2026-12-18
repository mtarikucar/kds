# HummyTummy POS for Android tills

A thin Android app for Sunmi / iMin-type Android POS terminals and any
Android tablet: it opens the HummyTummy web app full screen and adds
`window.HummyAndroid`, so receipts and kitchen tickets print **silently**
on the till's built-in printer.

- Built-in printer: the Sunmi-style virtual Bluetooth device `InnerPrinter`
  (`00:11:22:33:44:55`, ESC/POS over SPP).
- No built-in printer: a paired Bluetooth receipt printer chosen in the app
  (`setPrinter`).
- The web app sends ESC/POS bytes built by `frontend/src/lib/escposEncoder.ts`
  (CP-857 Turkish).

CI: `.github/workflows/android-pos.yml` builds the APK and publishes it to
the `android-pos-latest` GitHub release as `hummytummy-pos.apk`.

Not yet tried on real Sunmi or iMin hardware.
