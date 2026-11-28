# Timekeeper · 时间管理者

A minimal, phone-first scheduler. Open it and today's timeline is right there.

A personal fork of [Super Productivity](https://github.com/super-productivity/super-productivity)
(MIT — all credit to its authors), reshaped for one phone. The Android app ships as
**时间管理者 / Timekeeper** under `io.github.asdfghjkl524.timekeeper`, so it can be installed
next to the original. This fork is not affiliated with, or endorsed by, the upstream project.

## What this fork changes

- **It opens on the schedule.** Today's timeline is the home screen; the phone toolbar and the
  bottom navigation bar step aside.
- **One input.** A capture capsule sits at the bottom: type a title, pick now / morning /
  afternoon / tomorrow, and the task lands on the schedule.
- **Durations that learn.** New tasks get an estimate from keyword rules. Completed tasks
  calibrate it — median plan-vs-actual ratio, gated on 20 samples and 3 days. Drag the readout to
  set a duration, or tap the arrows to record "took longer / quicker".
- **Hourly weather.** [Open-Meteo](https://open-meteo.com) temperatures next to the time column
  (free, no key). The coordinates are asked for once, kept on the device and sent only to
  Open-Meteo; deny the permission and the row is simply empty.

Everything else — projects, tags, time tracking, sync, plugins — is upstream Super Productivity.

## Build

Requirements: Node 20+, JDK 21, Android SDK (platform 36, build-tools 35 or 36).

```bash
npm ci
npm run startFrontend        # web dev server → http://localhost:4200
```

Debug APK (sideloadable):

```bash
npm run buildFrontend:prodWeb
npx cap sync android
cd android && ./gradlew :app:assembleFdroidDebug
# → android/app/build/outputs/apk/fdroid/debug/app-fdroid-debug.apk
```

A release build needs `keystore.jks` in the repository root plus `RELEASE_KEYSTORE_PASSWORD`,
`RELEASE_KEYSTORE_ALIAS` and `RELEASE_KEY_PASSWORD` in the environment.

## License

MIT — see [LICENSE](LICENSE). Upstream's copyright and license notices are kept in the source
tree.
