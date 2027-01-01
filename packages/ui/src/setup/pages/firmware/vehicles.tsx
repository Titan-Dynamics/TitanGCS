/** The vehicles ArduPilot has a firmware for, as TP's tiles. */
import type { ReactNode } from 'react'
import { copterPicture, heliPicture, planePicture, roverPicture, subPicture } from '../../../theme/vehicle-pictures.tsx'

export interface VehicleKind { /** the manifest's mav-type */ type: string; title: string; text: string; icon: ReactNode }
export const vehicleKinds: readonly VehicleKind[] = [
  { type: 'FIXED_WING', title: 'Plane', text: 'Fixed wing and VTOL', icon: planePicture },
  { type: 'Copter', title: 'Copter', text: 'Tri, quad, Y6, hexa, octa', icon: copterPicture },
  { type: 'HELICOPTER', title: 'Heli', text: 'Traditional', icon: heliPicture },
  { type: 'GROUND_ROVER', title: 'Rover', text: 'Cars and boats', icon: roverPicture },
  { type: 'SUBMARINE', title: 'Sub', text: 'Underwater vehicles', icon: subPicture },
  { type: 'ANTENNA_TRACKER', title: 'Antenna Tracker', text: 'Points at the vehicle', icon: <><g transform="translate(28 28) rotate(48)"><path d="M-19 0C-18 8 -9 11 0 11S18 8 19 0z" /><path d="M-11.8 0L0-12 11.8 0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" /><circle cy="-13" r="3.2" /></g><path d="M24 36v21M12 57l12-12 12 12" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" /><path d="M40 9a9 9 0 0 1 9 9M40 3a15 15 0 0 1 15 15" fill="none" stroke="currentColor" opacity=".5" strokeWidth="3" strokeLinecap="round" /></> },
]
