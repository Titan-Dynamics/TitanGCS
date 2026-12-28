/**
 * The model each aircraft is drawn with, on the maps and the radar: by its ICAO type where it is one of these, else by its wake
 * category (by the maintainer).
 */
const categories = new Map<string, string>([
  ['A1', 'light'],
  ['A2', 'business_jet'],
  ['A3', 'large'],
  ['A4', 'high_vortex_large'],
  ['A5', 'heavy'],
  ['A6', 'highly_manuv'],
  ['A7', 'rotocraft'],
  ['B1', 'glider'],
  ['B2', 'balloon'],
  ['B3', 'parachute'],
  ['B4', 'hang_glider'],
  ['B6', 'uav'],
  ['B7', 'space'],
  ['C1', 'emergency_surface'],
  ['C2', 'service_surface'],
  ['C3', 'point_obstacle'],
  ['C4', 'cluster_obstacle'],
  ['C5', 'line_obstacle'],
])

const types = new Map<string, string>()
const group = (name: string, designators: string) => {
  for (const t of designators.split(' ')) types.set(t, name)
}
group('light', 'C150 C152 C162 C170 C172 C175 C177 C180 C182 C185 C206 C207 C208 C210')
group('small', 'SR20 SR22 S22T PA24 PA28 P28A P28B P28R P28T P32R P32T BE33 BE36 DA40')
group('twin_piston', 'BE55 BE56 BE58 BE60 C310 C320 C340 C402 C414 C421 DA42 DA62 PA30 PA34 PA44')
group('business_jet', 'C25A C25B C25C C25M C500 C510 C525 C550 C551 C560 C56X C650 C680 C68A C700 C750 LJ31 LJ35 LJ40 LJ45 LJ60 LJ75 GLF4 GLF5 GLF6 GLEX GL5T CL30 CL35 CL60 E50P E55P E545 E550')
group('twin_turboprop', 'BE9L BE9T BE10 BE20 BE30 B350 B190 PAY1 PAY2 PAY3 PAY4 C425 C441 MU2')
group('regional_turboprop', 'AT43 AT44 AT45 AT46 AT72 AT73 AT75 AT76 DH8A DH8B DH8C DH8D')
group('high_vortex_large', 'B752 B753')
group('widebody_twin', 'B762 B763 B764 B772 B773 B77L B77W B778 B779 B788 B789 B78X A306 A310 A332 A333 A338 A339 A359 A35K')
group('heavy', 'B741 B742 B743 B744 B748 B74S A342 A343 A345 A346 A388')
group('large', 'B732 B733 B734 B735 B736 B737 B738 B739 B37M B38M B39M B3XM A318 A319 A320 A321 A19N A20N A21N BCS1 BCS3 E170 E75L E75S E190 E195 E290 E295')
group('military_transport', 'C130 C30J')
group('chinook', 'H47 H46')
group('rotocraft', 'R22 R44 R66 B06 B407 B429 AS50 EC35 EC45 H60 UHEL')
group('airship', 'SHIP')
group('balloon', 'BALL')
group('glider', 'GLID GLIM')
group('ultralight', 'ULAC')
group('powered_parachute', 'PARA')
group('uav', 'FFLO MQ9')
group('highly_manuv', 'F15 F16 F18 F22 F35 EUFI')

const scales = new Map<string, number>([
  ['large', 1.25], ['high_vortex_large', 1.35], ['heavy', 1.5], ['widebody_twin', 1.5],
  ['regional_turboprop', 1.15], ['military_transport', 1.3], ['chinook', 1.2],
])

/** A vehicle or an obstacle on the ground is drawn as its category says; an aircraft by its type where it is known. Models are drawn at half size. */
export function sprite(category: string, type = ''): { name: string; scale: number } {
  const c = category.trim().toUpperCase()
  const fallback = categories.get(c)
  const specific = types.get(type.trim().toUpperCase())
  const name = (c.startsWith('C') ? fallback : specific ?? fallback) ?? 'unknown'
  return { name, scale: (scales.get(name) ?? 1) * 0.5 }
}
