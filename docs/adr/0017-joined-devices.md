# 0017: Phones and tablets joined to a computer

A joined device is one more window of the computer's link host (`LinkHost.attach`), over a WebSocket on port 14590. The rpc's messages go as JSON; what JSON
has no form for is tagged (`core/src/rpc/wire.ts`).

- **Off** until a person turns it on in Connection, and off again after a restart.
- **Joining.** The code on the screen has 128 random bits that are never sent. Device and computer each make the device's key from it and prove they have it. A
  code works once and for ten minutes. The key is kept (on the computer in `joined-devices.json`, readable by its user only) until Remove.
- **Each message is signed** (HMAC-SHA-256) with a key of that connection and direction, and numbered: one that is changed, repeated or left out ends the
  connection. Messages are not encrypted.
- **What a device may ask** is a list in `core/src/share/access.ts`, enforced by the computer. Files, firmware, settings, scripts, programs, SSH and the links are
  not on it, with control or without. A method that is added later is refused until it is listed.
- **The dashboard** is the computer's: its tiles (`Dashboard_Tiles`) are sent to each device, and again when they change. They are the only setting that is. Tiles changed on the
  device are its own (`Dashboard_TilesJoined`), until Reset there.
- **One in control.** The computer's person hands control over, and takes it back at any time. While a device has it, the computer's own windows may do only what
  `LAPTOP` in the same file lists: stop something, read, and send what is no order (corrections, traffic, remote ID). A method that is added later waits until it
  is listed, and `core/test/share/access.test.ts` fails until somebody has chosen. The computer's web server commands nothing meanwhile either.
- **What goes on by itself.** Control isn't handed over while a joystick, a swarm, a calibration, a script, Follow Me, Moving Base, the Support Proxy or a Mirror that
  controls runs on the computer. The link host is asked at that moment (`stillRuns`), so one that has ended by itself is in nobody's way.
- **The page.** The computer serves the app's page too, at the same port (`apps/web/scripts/pages.ts`), so a phone needs only its browser: iOS, which has no app of
  this, included. The code is an `http://` address with the secret after the `#`, which a browser does not send. A page that came by http has no service
  worker, storage, camera or clipboard: its tiles come from the computer, its files last until it is closed, and what else it lacks is in `apps/web/src/missing.ts`.
  The page itself is not signed.
- **Silence.** After 5 s without a word control is the computer's again, and nothing is sent to the aircraft for it. A device that comes back comes back to view. On the device
  a command that finds no connection fails at once, and is never sent later.
- **qr 0.7.2** (MIT or Apache-2.0, no dependencies) draws the code and reads it from the camera's picture: Android's WebView has no detector of its own.
- **Video** goes over the same connection, as an rpc of its own (`v`), still encoded. When more than 1 MB waits to be sent, pictures are left out up to the next key one, so that
  commands and telemetry don't wait behind them. A page that came by http has no WebCodecs: it packs the pictures as MP4 (`core/src/camera/fmp4.ts`) for Media Source.
