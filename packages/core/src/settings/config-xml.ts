/**
 * The settings a build comes with, from its config.xml: an element for each setting, named by its key, with "/" in the
 * key written "____". Entities (named, decimal and hex) are read; an empty element is an empty setting.
 */
export function parseConfigXml(xml: string): Record<string, string> {
  const entity: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' }
  const text = (s: string) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex?: string, dec?: string, name?: string) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : (entity[name ?? ''] ?? whole))
  return Object.fromEntries([...xml.matchAll(/<([^\s<>/!?]+)(?:\s*\/>|>([^<]*)<\/\1>)/g)].map(([, k, v]) => [k!.replaceAll('____', '/'), text(v ?? '')]))
}
