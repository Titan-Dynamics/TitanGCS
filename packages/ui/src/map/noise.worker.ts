/** Makes the clouds' noise (made-clouds.ts) away from the interface, which it would stop for a fifth of a second. */
import { noisePicture } from '../sitl/camera/noise.ts'

const picture = noisePicture()
self.postMessage(picture, { transfer: [picture.buffer] })
