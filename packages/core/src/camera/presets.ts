/** The streams known by name: under Video's Presets, and in Connection Options, where one that is ticked begins by itself once it is there. */
import { cameraUrl } from '../api/services-camera.ts'
import { hereLinkUrl } from './stream.ts'

export interface VideoPreset { label: string; url: string }
/** `sitl`: the port of the simulator's camera. `hereLink`: the ground unit's address, where it isn't its own hotspot's. */
export const videoPresets = ({ sitl, hereLink }: { sitl: number; hereLink: string }): readonly VideoPreset[] => [
  { label: 'SITL', url: cameraUrl(sitl) },
  { label: 'HereLink Wifi', url: hereLinkUrl(hereLink) },
  { label: 'HereLink GCS', url: 'rtsp://192.168.0.10:8554/H264Video' },
]
