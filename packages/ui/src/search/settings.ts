import { can, inBrowser } from '../stores/browser.ts'
import { isMobile } from '../stores/form.ts'

const full = () => !isMobile(), installed = () => !inBrowser
/** The planner's own settings, by the names its page has: Search opens the page they are on. `shown`: where the page has it. */
export const plannerSettings: readonly { name: string; words: string; shown?: () => boolean }[] = [
  { name: 'Default display units', words: 'distance speed altitude meters feet knots mph' }, { name: 'Theme', words: 'dark light appearance colors' }, { name: 'HUD shape', words: 'aspect 16:9 4:3', shown: full },
  { name: 'Show splash screen', words: 'start logo animation', shown: installed },
  { name: 'Telemetry rates', words: 'stream attitude position sensors RC Hz' }, { name: 'Load waypoints on connect', words: 'mission read' },
  { name: 'Params in background', words: 'parameters connect download load' }, { name: 'Reboot board on serial connect (DTR)', words: 'reset USB', shown: () => can.ports }, { name: 'GCS ID', words: 'system id sysid 255 ground station' }, { name: 'Track length (points)', words: 'trail path map' },
  { name: 'Speech', words: 'voice audio call-outs warnings battery mode waypoint', shown: () => can.speech }, { name: 'Message severity', words: 'messages warning error info' }, { name: 'No RC receiver', words: 'radio failsafe' },
  { name: 'Vario', words: 'tone climb beep' }, { name: 'Storage', words: 'disk space free up delete clear clean files terrain srtm map tiles cache logs recordings videos' }, { name: 'Ask before changing mode', words: 'confirm' }, { name: 'Show altitude above sea level (AMSL)', words: 'height asl home' }, { name: 'Password protect setup and settings', words: 'lock' },
  { name: 'Profile', words: 'save reset configuration settings' }, { name: 'Page transitions', words: 'motion screen animations animate main navigation blink swipe theme', shown: full }, { name: 'Dev (beta) updates', words: 'beta channel version', shown: installed },
]
