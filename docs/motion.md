# Motion

Motion says where something came from and where it went. The times and curves are the theme's (`motion` in its `theme.json`), the styles are in
`packages/ui/src/theme/motion.css` and the mechanics in `packages/ui/src/theme/motion.ts`. A component uses those, not its own.

| What | How |
|---|---|
| Menus, lists, popovers | Grow out of the control they hang from; fade as they close |
| Windows, Search | Come down a little into their place as they grow, never from the side; shrink and fade |
| Connection panel | Pushes the page over as it slides in, and the page follows it out; over the page where the theme says so |
| The pane under FLY's map | Pushes the map up, and the map follows it down |
| Screens | By Page transitions: Theme setting, Off, Blink, Swipe, Zoom, Crossfade, Slide or Blur. A theme's own is `panels.screens.transition` |
| SETUP and CONFIG pages, FLY tabs | The new one fades in from the side it stands at in the list or strip |
| What is chosen (rail, page list, tabs, segmented) | The mark slides to the next one |
| What changes its place (toasts, cards, tabs, tiles) | Slides there |
| What comes and goes in a panel or a card | Fades in where it will be; fades out where it was, while the rest slides to its place |
| Sections | Open and close their height |
| Buttons | Give under a press |
| Theme | The new colors spread from the press |

Rules:

- **Nothing waits for a movement.** What was closed is gone from the page at once and only its picture fades; a press goes to what is there now; focus moves at once.
- **Values never animate.** A number changes at once, and so does anything that shows the vehicle's state: the mode, arming, the HUD, level bars. Only a
  job's progress bar glides after its numbers (`useFill`), which come in bursts many times a second.
- Movement is of position and opacity. Only what pushes the page over changes sizes as it goes, and the map and the HUD then size themselves in the same frame.
- **A page opens on the frame after the press, the first time too.** Pages are loaded with `components/lazy.ts`, not React's `lazy`, whose Suspense holds back a first
  opening for 300 ms.
- Nothing bounces, and nothing repeats except what warns or waits.
- With `prefers-reduced-motion` everything is there at once.
