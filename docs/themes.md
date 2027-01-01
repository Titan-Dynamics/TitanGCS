# Themes

A theme says how the interface looks: colors, sizes, corners, times, how the side panels behave, how a dashboard tile is put together
and which HUD shows. It doesn't move what is on a screen or take anything away. Every theme has a dark and a light side; which one shows
is the person's (`ui_theme`: dark, light or system).

Seven come with the app, in `packages/core/data/themes`: **Titan Dynamics** (`td`, the standard one), **Aviator** (`aviator`), **Recon**
(`recon`, `spec/docs/12-recon-theme.md`), **Burnt Kermit** (`burnt-kermit`), which is Mission Planner's own: the colors of its
`BurntKermit.mpsystheme`, its lime buttons (`MyButton.cs`), the Legacy HUD and a tile as a number under its name; and three that are Titan
Dynamics in other colors, with its HUD and its panels: **Glacier**
(`glacier`), an electric aqua on deep teal with lime for what is being flown, and **Neon Dusk** (`neon-dusk`), magenta, cyan and violet
with a sky at dusk in the HUD, and **Dark Rouge** (`dark-rouge`), a bright red on burgundy with gold for what is being flown, whose HUD is Recon's, in its grays, and
whose map pictures are dimmed and greyed as Recon's. All three have
glows on their dark side (`theme.css`), condensed figures and their own colors for the dashboard's Reset. In Glacier and Neon Dusk, what
warns keeps its red, far from the accent round the wheel of hues; in Dark Rouge, whose accent is the red, what warns is orange, farther from
it than Titan Dynamics' red is from its orange. A test holds them to it. All extend `base`, which has a value for every token and isn't in the list. The app knows no
theme by its name.

## Adding one

SETTINGS > Appearance > **Open Folder** opens `themes` in the data folder (`Documents/TitanGCS/themes`). A theme is a
folder there:

```
themes/
  theme.schema.json     put there by the app: an editor offers every token by it
  night-shift/
    theme.json
    theme.css           optional
```

or a single file, `night-shift.json`. The name of the folder is the theme's id: small letters, digits and hyphens. It is in the Theme list
at once, and the app follows its files as they are saved. One with a mistake in it says what and where, and the last good one stays.

```json
{
  "$schema": "../theme.schema.json",
  "version": 1,
  "name": "Night Shift",
  "extends": "td",
  "tokens": {
    "palette": { "red": "#E0483A" },
    "dashboard": { "gap": "2px", "radius": "0px" },
    "map": { "route": { "line": "{palette.red}", "width": 3 } }
  },
  "dark": { "accent": { "color": "{palette.red}", "text": "#000000" } },
  "light": { "accent": { "color": "#A32A1E", "text": "#FFFFFF" } },
  "panels": { "connection": { "mode": "push" } }
}
```

## theme.json

| Key | |
|---|---|
| `version` | 1 |
| `name` | in the Theme list |
| `extends` | another theme's id. Without it, `base` |
| `order` | its place in the Theme list, the least first. Without it, after those that have one, by its name. The standard theme is always first, and a person's own themes come after the app's |
| `tokens` | for both sides |
| `dark`, `light` | for one side, over `tokens`. A theme has both, in itself or from a theme it extends other than `base` |
| `panels` | `nav`: `mode` and `reveal`; `connection`: `mode`; each with `when`. `screens`: `transition`, how one screen gives way to another while Page transitions is at Theme setting: `off`; `blink`, where the new one fades in; or with a picture of the one that leaves (`motion.css`): `swipe`, both moving along the list, `zoom`, `crossfade`, `slide` or `blur`. `true` and `false`, from before there were three, read as `swipe` and `blink` |
| `tile` | `align`: `start`, `center`; `unit`: beside the `number` or the `label`; `range`: a tile's `bar`, or `none`; `numbers`: `alike` in all tiles, or each as large as it `fit`s; `level`: past a level the whole `tile` has its color, or the `number` alone; `columns`: the most in a row, 0 for as many as fit best; `trend`: the last minute's line `behind` the number, or a small one `beside` it. Which tiles there are is the person's, the same in every theme |
| `dashboard` | `resetColors`: the colors the dashboard's Reset gives its tiles, by the tile's value (`wp_dist`), `default` for the rest: a color, a color's token, or `""` for the text's. Without it, the ones the dashboard starts with. No theme changes the color of a tile that is there |
| `hud` | `view`: `titan`, `aviator`, `recon`, `legacy` |
| `hidden` | not in the list: only for others to extend |

**Tokens** are colors, lengths (`"6px"`), times (`"0.2s"`), numbers and shadows. `packages/core/data/themes/base/theme.json` has them all with
their values. A value can be another token, `"{accent.color}"`, or its color at an opacity, `"{accent.color / 40%}"`. `palette` is the
theme's own: put any color there under a name of yours. Its colors are for the tokens to refer to and are no variables in `theme.css`:
name a token that has the color there. What refers to a token you change changes with it, so `accent.color` alone goes a long way.

**Some that do more than color.** `font.figures`: the dashboard's numbers and Recon's HUD. The fonts there are: Open Sans, Barlow and Barlow
Semi Condensed. `map.imagery`: the pictures of the 2D maps and of the 3D map's ground toned down (`saturation` and `contrast` -1 to 1, `brightness` 0 to 1), and nothing that is drawn
on them. `map.sky3d`: the 3D map's sky, half way to white, and the haze over what is far; with a Time of day in Map Settings the sky is the sun's, tinted under a high sun by how these colors differ from the standard theme's, and the same in every theme under a low one and by night. `map.space`: what is around the globe, its stars and the air at its edge, the same in every theme here. `map.waypoint.radius`: the corners of waypoints, wherever one is shown. `map.route.active`: the dashed line from the vehicle to the waypoint it flies to, in Auto. `map.vehicle.primary` and `map.vehicle.secondary`: a vehicle's model and its details; a theme that gives none has the base theme's, its accent and black. `map.traffic.corners`: 1 has the aircraft around as the four corners of a square in Chase and FPV, `map.traffic.rounded` as round as it says (0 to 1), with `map.traffic.brackets` 1 joined on the left and the right, as [ ], and with `map.traffic.dot` 1 round a dot; 0 as circles, of which `map.traffic.gaps` is how much their four gaps take, 0 for whole ones; `map.radar`: the ADSB radar, black in dark and white in light with gray lines, the same in every theme here, with its own colors for them, and with `neon` 1 those between them as bright and pure as they are; `map.traffic.away`: the colors of the aircraft and of these by how far they are from the vehicle, in every view; `map.traffic.plane`, with none connected. `map.route.done` and `map.route.flown`: the legs before that waypoint's, and
what is behind the vehicle of its own leg. `dashboard.numberMax`: the largest a number gets.

**Panels.** The person's Auto hide left panel when connected in SETTINGS goes before `nav` until another theme is chosen. `mode` is `push`, where the page makes room, or `overlay`, where the panel lies over it. `reveal` is `always`, or `hover`: hidden
until the mouse or the keyboard asks for it. `when` has other values for while something is so: `connected`, `armed`, `narrow` (a window under
1200 px). Where several are so, the later in that order wins. A window under 900 px has the screens along its foot whatever the theme says.

**The HUD.** Choosing a theme sets the HUD's style to its `view`. A style chosen afterwards in the HUD's menu stays until a theme is chosen again; so does the one that
was set, when `view` is changed in the theme's file.

## theme.css

For what no token has. It goes over the app's own styles without having to be more particular than they are. Use the parts' names,
which stay as they are; class names are the app's own and can change.

```css
[data-part="tile"][data-level="warning"] { border-radius: 0 }
[data-part="app"][data-armed] [data-part="topbar"] { background: var(--tk-status-warning) }
```

Parts: `app` (with `data-connected`, `data-armed`), `topbar`, `nav`, `nav-item`, `connection`, `panel`, `panel-title`, `card`, `row`, `button`
(with `data-variant`), `icon-button`, `map-button`, `chip`, `pill`, `tag`, `field`, `select`, `checkbox`, `segmented`, `tabs`, `menu`, `menu-item`,
`popover`, `tooltip`, `dialog`, `dialog-title`, `toast` (with `data-tone`), `dashboard`, `tile` (with `data-level`), `tile-label`, `tile-value`,
`tile-bar`, `tile-trend`, `hud`, `waypoint` (with `data-state`: `active`, `done`), `mission-strip`, `mission-line`, `mission-mark` (with `data-state`: `done`,
`next`, `ahead`), `mission-vehicle`, `map-zoom`, `map-zoom-knob`. A token is `--tk-` and its path with hyphens: `map.route.line` is `var(--tk-map-route-line)`.

## What a theme can't do

- Hide whether the vehicle is armed, or a caution or an error. A theme whose styles do is not applied.
- Load anything: no `@import`, no address. A picture is written into the file, `url("data:…")`. No scripts.

Its colors are its own: a theme is applied with any there are, also where a text can't be read on them. Those that come with the app are held
to a least contrast by a test (`LEGIBLE` in `core/src/theme/resolve.ts`).

## In the code

| | |
|---|---|
| `packages/core/src/theme` | the format and its checks (`format.ts`), putting a theme together (`resolve.ts`), the schema (`schema.ts`) |
| `packages/ui/src/theme/tokens.ts` | a token in TypeScript: `token()`, `css()`, `amount()`, and `useTokens` to draw again with another theme |
| `packages/ui/src/theme/tokens.css` | the short names the styles use (`--cy`, `--p1`) |
| `packages/ui/src/theme/theme.ts` | applies one. The app's styles are in the layer `app`, a theme's over them in `theme` (`apps/desktop/scripts/build.ts`), and `guard.css` over both |
| `packages/ui/src/fly/hud/views.ts` | what the HUD's place can show |
| `apps/desktop/src/main/themes.ts` | reads and watches the folder |

- A new color or measure is a token: add it to `base/theme.json`, run `node tools/themes/schema.ts`, and use it by its name.
  `packages/ui/test/theme-names.test.ts` fails on a color written into the interface, and on code that asks which theme it is.
- A map layer names a token with `slot('map.route.line')`; `GeoLayer` puts the color in, and again when the theme changes.
- A new HUD is an entry in `hudViews`. One that isn't drawn on the HUD's canvas has its own `View`, which gets the vehicle's data and fills the space.
