# 0012. Python scripts run in Pyodide, in a thread of the link process

Status: accepted, 2026-12-18.

`pyodide` 314.0.8 (MPL-2.0, Python 3.14) runs scripts in a Node worker thread of the link process: `packages/outputs/src/scripts.ts` and `scripts-worker.ts`. Six files, 13.5 MB, come with the app, so it works without the internet. No other Python package is bundled.

- `Script.Sleep`, `ChangeParam` and the rest really block: the thread posts a message and waits with `Atomics.wait`. In a window that would need cross-origin isolation headers on every page. In a Node thread it needs none.
- Abort ends the thread, so a busy loop stops too. Every run starts a fresh Python, which takes 1 to 1.5 seconds. One script runs at a time.
- A script written for IronPython expects .NET, which is not there. `clr.AddReference` is accepted, the usual names of a ground station's scripts and a small part of `System` are provided, and any other .NET import stops the script with an error that says so.
- A script is trusted: it can command the vehicle and use the network.
