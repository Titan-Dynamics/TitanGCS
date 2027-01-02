# 0020. Rain radar from RainViewer

Status: in the app since 0.7.0 (2026-12-30). The terms of use are still to be settled by the maintainer.

The weather overlay shows rain as radars measure it, in steps of color as the Bureau of Meteorology's radar has. It is asked for only while Weather and its Rain are on.

**The service:** RainViewer's Weather Maps API (https://www.rainviewer.com/api/weather-maps-api.html). It puts the radars of many countries together, needs no key, and has a frame every 10 minutes. Its limits since 2026: past frames only, zoom 7 at most, one color scheme, 100 requests a minute for each address. The app reads the newest frame at 600 m a pixel around the map's middle, coarser for the region and the world, some 70 tiles for all three, and keeps them for 5 minutes. It counts what it asks for and stops short of the limit (`weather-limits.ts`). A frame older than 45 minutes isn't shown.

**Open:** it is free for personal, educational and small community use, and nothing is guaranteed. Whether TitanGCS, a company's product, is that must be asked (support@rainviewer.com).

**What else there is:**

- The Bureau of Meteorology's own radar: its default terms allow no passing on and no commercial use without a licence, and it is Australia alone.
- NASA IMERG: the whole world, but hours late.
- Open-Meteo's rain: a forecast on a coarse grid, not a measurement. It stands in where no radar covers a place.

`packages/ui/src/map/radar.ts` is all that knows the service: another one takes its place there, and in the content policy (`apps/desktop/src/main/protocols.ts`).
