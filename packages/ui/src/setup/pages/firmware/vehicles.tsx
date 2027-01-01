/** The vehicles ArduPilot has a firmware for, as TP's tiles. */
import type { ReactNode } from 'react'
import { heliPicture, roverPicture, subPicture } from '../../../theme/vehicle-pictures.tsx'

const quad = [[46.1, 17.9], [46.1, 46.1], [17.9, 46.1], [17.9, 17.9]] as const
export interface VehicleKind { /** the manifest's mav-type */ type: string; title: string; text: string; icon: ReactNode }
export const vehicleKinds: readonly VehicleKind[] = [
  { type: 'FIXED_WING', title: 'Plane', text: 'Fixed wing and VTOL', icon: <path d="M32 8c2 0 3 3 3 6v8l20 11v5l-20-6v10l6 5v4l-9-3-9 3v-4l6-5V32L9 38v-5l20-11v-8c0-3 1-6 3-6z" /> },
  { type: 'Copter', title: 'Copter', text: 'Tri, quad, Y6, hexa, octa', icon: <>{quad.map(([x, y]) => <g key={`${x}${y}`}><line x1="32" y1="32" x2={x} y2={y} stroke="currentColor" opacity=".5" strokeWidth="3" /><circle cx={x} cy={y} r="8" fill="none" stroke="currentColor" strokeWidth="3" /></g>)}<rect x="27" y="27" width="10" height="10" rx="2" /></> },
  { type: 'HELICOPTER', title: 'Heli', text: 'Traditional', icon: heliPicture },
  { type: 'GROUND_ROVER', title: 'Rover', text: 'Cars and boats', icon: roverPicture },
  { type: 'SUBMARINE', title: 'Sub', text: 'Underwater vehicles', icon: subPicture },
  { type: 'ANTENNA_TRACKER', title: 'Antenna Tracker', text: 'Points at the vehicle', icon: <><g transform="translate(28 28) rotate(48)"><path d="M-19 0C-18 8 -9 11 0 11S18 8 19 0z" /><path d="M-11.8 0L0-12 11.8 0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" /><circle cy="-13" r="3.2" /></g><path d="M24 36v21M12 57l12-12 12 12" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" /><path d="M40 9a9 9 0 0 1 9 9M40 3a15 15 0 0 1 15 15" fill="none" stroke="currentColor" opacity=".5" strokeWidth="3" strokeLinecap="round" /></> },
]
