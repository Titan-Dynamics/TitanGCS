import { create } from 'zustand'

/** PLAN on touch. A tap on the map adds there, as a click does; while `adding` the map also has a crosshair to add under, and `command` is what is added. */
export const useTouchPlan = create<{ adding: boolean; settings: boolean; command: string }>(() => ({ adding: false, settings: false, command: 'WAYPOINT' }))
