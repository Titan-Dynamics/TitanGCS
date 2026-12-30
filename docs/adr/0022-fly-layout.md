# 0022. The FLY screen's layout

Status: accepted, 2026-12-30.

The panels of the FLY screen can be put anywhere: docked beside each other, or floating over the others. The layout is edited on the screen itself, from the button in the top bar.

**What a layout is:** a tree of splits, each of two sides and the share the first one has, and a list of floating panels, each kept by the corner it is nearest to. A panel is the map, the HUD, one of the two strips of tabs, a tab of its own, or a single dashboard value. `packages/ui/src/fly/layout/model.ts` has all of it, without React, and works out each panel's box from it.

**Why the panels are not nested in the page as they are in the tree:** a panel that gets another parent is made anew, and the map would load again and the video stop. Each one is a box placed by its numbers, always in the same order in the page, so that moving it changes numbers alone.

**While it is edited** the panels can't be used, so that nothing meant for the layout reaches the vehicle. Every change is kept as it is made, and can be undone.

**While it is not edited** a video that floats can still be moved, by dragging it anywhere on it, and made another size by its edges. It is not docked that way, nor taken to any line.

**What floats over the map** is said to the map (`fly/map/edges.ts`), and the map's own parts go out of its way (`fly/map/clearance.ts`): the wind, the position and the credit go over it, the radar over it or, where the person put it at the top, under it, and the controls, the mission's strip and the zoom's bar take the room beside it.

**The video of Widgets** is as wide as the map's controls, from the button that brings the map back to its settings, whatever is among them, until it is given a size of its own.

**A layout without tabs** has those that Search opens in a window of the page, which can be moved out to one of its own (`fly/TabWindow.tsx`).

**No library:** the HUD's shape sets the size of its side, and the strip under the map closes to its own height, which are rules of this screen. No layout library was compared for it.

**Kept** in `FlightData_Layout`, those with a name in `FlightData_Layouts`, and the order of the tabs where there is one strip in `FlightData_OneStripTabs`. Without one, the screen is Titan Planner's two columns, from the sizes that were kept before (`split_MainH`, `split_SubMainLeft`, `split_MapBottom`, `HudSwap`).

The dashboard's columns and rows are the layout's too, so that it can be one row along the bottom in one and fill its tab in another. Its tiles are the same in all. A ready layout with columns and rows of its own takes nothing from the person's: they are kept beside it (`own`), and come back with one that has none.

On a phone and a tablet FLY has a layout of its own (`fly/touch`), which this doesn't change.
