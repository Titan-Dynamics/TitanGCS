import { sleep } from '@tgcs/core/util/time.ts'

/** How long the splash screen stays, from its first picture on, and how long it takes to go (splash.css), in ms; and how much faster by a press. */
const STAYS = 3500, LEAVES = 1600, HURRY = 3

/** Takes the splash screen away into the interface, once it has stayed its time and that is there (`ready`); a press does at once. */
export async function endSplash(ready: Promise<unknown>): Promise<void> {
  const splash = document.getElementById('splash')
  if (!splash) return
  // a window without one: a pop-out, a page that was loaded again, a test
  if (location.hash !== '#splash') return splash.remove()
  let hurried = false
  const pressed = new Promise<void>((done) => {
    addEventListener('pointerdown', () => {
      hurried = true
      done()
    }, { once: true })
  })
  // often not there yet as this starts
  const first = new Promise<number>((done) => {
    new PerformanceObserver((list, self) => {
      self.disconnect()
      done(list.getEntries()[0]?.startTime ?? performance.now())
    }).observe({ type: 'paint', buffered: true })
  })
  await Promise.race([pressed, Promise.all([ready.catch(() => undefined), first.then((at) => sleep(Math.max(0, at + STAYS - performance.now())))])])
  // main hears it, and gives the window its own colors (windows.ts)
  history.replaceState(null, '', location.pathname + location.search)
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    splash.classList.add('leaves')
    if (hurried) for (const a of splash.getAnimations({ subtree: true })) a.updatePlaybackRate(HURRY)
    await sleep(hurried ? LEAVES / HURRY : LEAVES)
  }
  splash.remove()
}
