# Phone and tablet

The mobile interface, made for touch. A phone or tablet has the aircraft either by itself, through a TitanLRS TX module on USB or over the network
([the Android app](adr/0016-android.md)), or through a computer that it joins ([joined devices](adr/0017-joined-devices.md)).

The frame is in `packages/ui/src/shell/touch`, FLY in `fly/touch`, PLAN in `plan/TouchPlan.tsx`. SETUP, CONFIG and TOOLS are the desktop's own pages: the
shared parts (`components`) take another shape under them. Nothing of it may change the desktop's interface.

## Which layout

One value for the whole interface, `full`, `phone` or `tablet`, from `packages/ui/src/stores/form.ts`, and as `data-form` on the root. Components ask the store; styles
go by `data-mobile`, `data-finger` and `data-upright`.

- `phone` where the main pointer is a finger and the screen's shorter side is under 600. All else is `full`, a tablet too.
- **Interface** in SETTINGS overrides it: Auto, Full, Mobile. Mobile is `phone`, or `tablet` from 600 on.
- A phone's page is drawn at three quarters of its size (`PHONE`), so the sizes in the styles are larger than what is seen. The full
  interface is drawn smaller on a touch screen narrower than 800.
- A phone has five screens at its foot: FLY, PLAN, SETUP, TOOLS and MORE, which has the rest. A tablet has them all.

`?fake=1` in Chrome's device mode shows all of it without a device.

## The rules of touch

**Sizes**, in CSS px: 60 to 72 for map buttons and number keys, 56 for commands and what is in sheets, 48 for the rest, 44 at the least, for Close and
tabs. 8 between targets. Text is 13 or more, and 12 for the names on buttons. Nothing to press lies under the camera, the rounded corners or the
system's bars (`env(safe-area-inset-*)`). `apps/web/tests/touch.spec.ts` goes over every screen in five sizes and fails on a target under 44 or anything past the edge.

**What it takes to send something**

| | |
|---|---|
| One tap | Loiter, and what doesn't move the aircraft: Follow, a picture, the map |
| A slide | Every other mode, Go here, altitude, speed, Resume Mission, Go to Waypoint |
| A red slide | Arm, disarm |

- **The slide** is sent when the knob is let go at 90% of its way or more. Sooner, it springs back and nothing is sent; a canceled pointer sends nothing
  either. One short vibration as it is sent. Enter or Space on the knob does the same, for a keyboard or a screen reader.
- It stands in place of the question that the desktop asks. The questions after a refusal (Force Arm) and in a failsafe stay. See [safety](safety.md).
- **Loiter acts as the finger leaves it, not on `click`**: Chrome drops a click that comes soon after another touch. A press that slid off the button does nothing.
- **Press and hold** the map for 450 ms opens the ring of commands at that point, with one vibration. Moving 12 px first is a drag of the map. Its commands
  are those of the map's right-click menu.
- **A tap on the map is a left click**: in FLY it opens the few things done most at that point, in PLAN it adds there. What it opens sends nothing by itself.

**What replaces what**

| Desktop | Touch |
|---|---|
| Right-click | Press and hold, and the same commands somewhere that can be seen |
| Double-click | A button |
| Tooltip | The name is on the button |
| Menu, list, popover, window | A sheet from the foot, with whole rows and its button at the thumb |
| Number field | A stepper, and the number opens a pad |
| Window of its own | A page, with Back |

## The link of a TitanLRS TX

| Module | On USB it is | |
|---|---|---|
| ESP32 | A serial port, through a UART chip or its own CDC | Speed `uart_baud`, 460800 unless changed |
| STM32 | A serial port and a network adapter (CDC-NCM) | Module 10.73.1.1:14555, host 10.73.1.2:14550, MAVLink over UDP |

- A module without a handset stays silent until a MAVLink packet comes in, so only listening doesn't find it. `packages/ui/src/connection/native.ts` sends heartbeats at
  460800 first, then at the other speeds, and remembers the one that answered. It does so only on a port whose USB ids are a module's.
- The module is heard first and the aircraft behind it later: FLY opens, and its parameters load, once the aircraft is heard. Parameters load in the background
  (`Params_BG`, on by default here).
- When the cable is back, the same link is opened again by itself.

## When something drops

| Shown when | Says |
|---|---|
| The module or the link is gone | That it can't see or command the aircraft, and what the aircraft does next |
| The link is there and the aircraft is not heard | Where it was last heard, and which way to turn |
| The joined computer doesn't answer | That the computer still has the link |

What the aircraft does next comes from its own `FS_*` parameters (`whatHappens` in `packages/core/src/setup/failsafe.ts`); without them it says that it isn't known.

**The heartbeats stop when the app stops.** That is what the aircraft's ground station failsafe is for: nothing native may send them in the app's place.
