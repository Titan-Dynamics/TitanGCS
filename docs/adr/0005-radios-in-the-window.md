# 0005. Bluetooth LE and WinUSB live in the main window

Status: accepted, 2026-12-18.

Bluetooth LE radios, and boards with the WinUSB driver, are reached with what Chromium has: Web Bluetooth and WebUSB. The main window opens the radio (`packages/ui/src/connection/radios.ts`) and passes its bytes to the link host (`packages/transports/src/radio.ts`), where everything else about a link is.

Why:

- No native part to build, sign or keep up. `@abandonware/noble`, the usual choice for Bluetooth, has a native part for each system, and on Windows needs either a special USB adapter or WinRT bindings that lag behind Node.
- The permission prompts of macOS and Windows are Chromium's work.
- Our handler for `select-bluetooth-device` shows the radios in our own panel.

Costs:

- A radio's link ends if the main window is reloaded or crashes. Serial, TCP and UDP links don't.
- Bytes take one more hop between processes.
- Web Bluetooth gives each radio an id of Chromium's own, not its address, so a radio can't be named by its address.
- WebUSB is allowed on Windows only. Elsewhere such a device is a serial port already.
