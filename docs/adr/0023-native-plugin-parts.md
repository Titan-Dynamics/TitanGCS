# 0023. A plugin may carry a native part, run in a process of its own

Status: accepted, 2026-12-31. Amends 0013.

0013 keeps a plugin in a web worker: no files, no serial ports, no sockets of its own. A plugin that is a device's own ground software (a radio link with video on a USB serial port) cannot be written that way, and giving the worker one narrow call after another for each such device does not end.

- `plugin.json` may name a `native` file. The main process runs it with `utilityProcess.fork`, through a small bootstrap (`apps/desktop/src/pluginhost`) that gives it a `plugin` global: its id, a data folder, messages to and from the plugin's worker, and a stop callback. It has Node and the user's rights. The services process cannot start it: the packaged app has Electron's `runAsNode` fuse off, so a child of a utility process cannot be Node.
- It is not isolated and cannot be. The permission `native` says that in the consent prompt, which is marked as dangerous. Nothing of the app is in its reach but the messages to its own worker.
- It brings its own dependencies. The app's `serialport` is bundled into the app's code and is not offered to plugins.
- The app does not carry a native part's streams. A plugin that has a vehicle or video serves them on a local port and offers the address (`host.link.offer`, `host.video.offer`, permission `connect`); the app connects with its own transports and video path, as it joins SITL. No new transport, no new dependency.
- Desktop only. In the browser and Android builds a plugin with a native part does not start.
- Tests: `packages/plugins/test/plugins.test.ts`, `apps/desktop/test/plugin-native.test.ts`, `apps/desktop/tests/plugins-native.spec.ts` (the built app starts a native part that is a vehicle on UDP, and connects to it).
