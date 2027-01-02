# Recon

The theme `packages/core/data/themes/recon`, and the HUD that came with it and is offered under every theme (`packages/ui/src/hud/recon`).

## The rules

1. **Three colors.** Black grounds, white text and marks, and one green, `#C8F031` ("signal"; `#476000` in light, where signal can't be read on white).
2. **Green is for what is live, what is commanded, and what acts.** Armed. The link that is up. The open screen's icon. The leg being flown and the waypoint it
   goes to. Where the autopilot steers (the HUD's bugs). Writing to the vehicle. A tick, a switch that is on, a unit that can be changed, the main button of a form.
3. **Healthy is not a color**, but for the HUD's top row (the link, the heading, the battery's voltage), which is signal while nothing is wrong with it. What is
   fine is white. Amber (`#FFB224`) is a caution and red (`#FF453A`) a warning, and they appear only then.
4. **What is chosen is gray.** A selected row, the open segment, the open screen's ground in the rail: a step of gray, never the green.
5. **Flat and square.** No blur, no glow, no gradients, no outlines on dark. Depth is steps of gray on black.
6. **One face.** Barlow for the interface, its semi-condensed cut for figures and the HUD. Nothing is put in capitals for effect.
7. **The picture is calmer than what is drawn on it.** The map's imagery is toned down (`map.imagery`).

## The HUD

It is the same in dark and in light: it is an instrument. Under another theme its marks are in that theme's own HUD colors: `hud.recon.*` refers to them in the
base theme, and the Recon theme's file has its own.

**Scale.** The reference frame is 650 x 366. The corners' texts stay 16 from their own edges, and what is about the center stays about it.

**Projection.** The horizon and the ladder are marks of the world: they are projected as a camera sees them, with a field of view of 52 degrees or the
camera's own where the video says it, so they lie on a picture. The heading tape and the two scales are linear. `hud/recon/geometry.ts` has all of it, and the
measures of each mark; `packages/ui/test/hud-recon.test.ts` holds them.

**Behind it** is the video, where there is one, or sky and ground with a grid that runs to the horizon. Over a video the horizon and the ladder stay: only the fills are left out.

| Mark | |
|---|---|
| Horizon, ladder | Lines each side of the vehicle's mark, every 10 degrees; dashed under the horizon |
| Heading | A tape at the top, with a triangle at the heading that is steered for |
| Speed, altitude | At the left and the right margin, each with a scale beside it, its value and its target as triangles. Under them the ground speed and the climb |
| Bank | Ticks at the foot, and a triangle at the roll |
| Mode | At the foot, in capitals |
| Top left | The link's quality; the GPS's fix and satellites; EKF and vibration only while they are not fine |
| Top right | The battery's voltage and percent |
| Bottom left | How far off its course it is, drawn and as a number; ETA; up to three of the person's own items |
| Bottom right | The wind; the distance home |

Nothing has a box or a plate: a line and a text have a casing under them. `hud.recon.warning` must be told from that casing (`LEGIBLE` in
`packages/core/src/theme/resolve.ts`), not from the ground.

With the link lost every mark is `hud.lost`. With nothing connected the scales, the bugs and the corners are left out.
