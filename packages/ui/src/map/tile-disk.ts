/** A satellite's tiles on the disk: NASA's say that nothing is to keep them, though the one of a given time never changes. */
const NAME = 'weather-tiles'
/** an older frame isn't asked for again, in ms */
const KEEP = 3_600_000
const timeOf = (url: string) => Date.parse(/\/default\/(\d{4}-[^/]+Z)\//.exec(url)?.[1] ?? '')
let cleaned = -Infinity

const open = async (): Promise<Cache | undefined> => { try { return await caches.open(NAME) } catch { return undefined } }

export async function fromDisk(url: string): Promise<Response | undefined> {
  try { return await (await open())?.match(url) } catch { return undefined }
}

export async function toDisk(url: string, response: () => Response, now = Date.now()): Promise<void> {
  try {
    const disk = await open()
    if (!disk) return
    await disk.put(url, response())
    if (now - cleaned < KEEP / 6) return
    cleaned = now
    for (const { url: old } of await disk.keys()) if (!(now - timeOf(old) < KEEP * 2)) await disk.delete(old)
  } catch { /* a full disk: it is asked for again */ }
}
