# 0001. Stack and versions

Status: accepted, 2026-12-17.

The versions, and what was checked (npm registry, the package's licence file and its typings).

| Package | Version | Licence | Used for |
|---|---|---|---|
| electron | 45.8.1 | MIT | Shell |
| react, react-dom | 19.3 | MIT | Interface |
| vite, @vitejs/plugin-react | 8.4, 6.3 | MIT | Renderer build |
| esbuild | 0.28 | MIT | Main, preload and utility process builds |
| typescript | ~6.0 | Apache-2.0 | 7.x is out, but typescript-eslint 8.76 supports up to 6.0 |
| zustand | 5.1 | MIT | Renderer state |
| zod | 4.6 | MIT | Checks every call that crosses a process |
| maplibre-gl | 6.22 | BSD-3-Clause | The map, in 2D and 3D |
| three | 0.187 | MIT | What is drawn over the map: models, sky, weather (0009) |
| uplot | 1.6 | MIT | Plots |
| @tanstack/react-virtual | 3.15 | MIT | Long tables |
| serialport | 13 | MIT | Serial ports; N-API prebuilds, so no rebuild per Electron version |
| ws | 8.23 | MIT | WebSocket links |
| bonjour-service | 1.4 | MIT | mDNS discovery |
| fflate | 0.8 | MIT | Zip |
| fast-xml-parser | 5.12 | MIT | XML |
| vitest, @playwright/test | 5.1, 1.66 | MIT, Apache-2.0 | Tests |
| eslint-plugin-react-hooks | 7.1.1 | MIT | Lint: the rules of hooks |
| electron-builder | 26.18 | MIT | Installers |

All are compatible with GPL-3.0.

Node 24 runs `.ts` files itself, so the build scripts and generators have no build step. That is why `erasableSyntaxOnly` is on.

## Lint

Added 2026-12-27.

- `eslint-plugin-react-hooks` 7.1.1, React's own (facebook/react, last published 2026-12-22), pinned. Only `react-hooks/rules-of-hooks` is on, as an error, in `packages/ui` and `apps/*/src`. `exhaustive-deps` is off: many effects list what they react to on purpose; the React Compiler rules are off too. A function that is not a hook does not start with `use`.
- typescript-eslint's `no-floating-promises`, which needs the types (`projectService`), in `packages/ui/src`, `packages/core/src`, `apps/desktop/src` and `apps/web/src` only. A promise left to run on purpose is marked `void`. Over the whole repository with the types, `eslint .` ran out of memory (4 GB) after 54 s; with these four folders it takes 33 s, against 11 s before.
