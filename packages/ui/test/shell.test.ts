import { describe, expect, it } from 'vitest'
import { formatEndpoint, isBluetooth, isFlightController, parseEndpoint, portName, rate } from '../src/connection/format.ts'
import { configuredModes, movedPin, switchPlaces, toolbarModes } from '../src/shell/modes.ts'
import { matches } from '../src/shell/shortcuts.ts'
import { comings } from '../src/theme/motion.ts'

const modes = [{ id: 0, name: 'Stabilize' }, { id: 3, name: 'Auto' }, { id: 5, name: 'Loiter' }, { id: 6, name: 'RTL' }, { id: 9, name: 'Land' }]
const params = (...values: number[]) => new Map(values.map((value, i) => [`FLTMODE${i + 1}`, { value }]))

describe('modes', () => {
  it('lists the switch once each, in order', () => expect(configuredModes(params(5, 3, 5, 6, 99, 0), modes, 'ArduCopter2')).toEqual(['Loiter', 'Auto', 'RTL', 'Stabilize']))
  it('says where each is on the switch, a mode that is there twice at both', () => expect([...switchPlaces(params(5, 3, 5, 6, 99, 0), modes, 'ArduCopter2')]).toEqual([['Loiter', [1, 3]], ['Auto', [2]], ['RTL', [4]], ['Stabilize', [6]]]))
  it('reads MODE1 on a rover', () => expect(configuredModes(new Map([['MODE1', { value: 3 }], ['FLTMODE1', { value: 5 }]]), modes, 'ArduRover')).toEqual(['Auto']))
  it('puts a docked mode before another, or last, by a drag', () => {
    const docked = ['Land', 'Drift', 'Circle']
    expect(movedPin(docked, 'Circle', 'Land')).toEqual(['Circle', 'Land', 'Drift'])
    expect(movedPin(docked, 'Land', 'Circle')).toEqual(['Drift', 'Land', 'Circle'])
    expect(movedPin(docked, 'Land', undefined)).toEqual(['Drift', 'Circle', 'Land'])
    // before itself, or one that is not docked: as it was
    expect(movedPin(docked, 'Drift', 'Drift')).toEqual(docked)
    expect(movedPin(docked, 'Auto', 'Land')).toEqual(docked)
  })
  it('leaves those that go from the bar in their places while they close, and says which are new', () => {
    const bar = ['Stabilize', 'AltHold', 'Loiter', '|', 'Drift'].map((name) => ({ name }))
    const marks = (row: ReturnType<typeof comings>) => row.map((x) => x.name + (x.is ? ` ${x.is}` : ''))
    const off = comings(bar, ['Loiter', 'Drift'])
    expect(marks(off)).toEqual(['Stabilize gone', 'AltHold gone', 'Loiter', '| gone', 'Drift'])
    // and back before they are out of sight, with one more
    expect(marks(comings(off, ['Stabilize', 'AltHold', 'Loiter', 'Auto', '|', 'Drift']))).toEqual(['Stabilize new', 'AltHold new', 'Loiter', 'Auto new', '| new', 'Drift'])
    // in another order, and none
    expect(marks(comings(bar, ['Drift', 'Loiter']))).toEqual(['Stabilize gone', 'AltHold gone', 'Drift', 'Loiter', '| gone'])
    expect(marks(comings(bar, []))).toEqual(['Stabilize gone', 'AltHold gone', 'Loiter gone', '| gone', 'Drift gone'])
  })
  it('has the configured modes, then the pins, and only what the vehicle has', () => {
    expect(toolbarModes(['Loiter', 'Auto'], ['Auto', 'Land', 'QHOVER'], modes)).toEqual({ configured: ['Loiter', 'Auto'], own: ['Land'] })
    expect(toolbarModes([], ['Auto', 'Land', 'QHOVER'], modes)).toEqual({ configured: [], own: ['Auto', 'Land'] })
    // the configured ones turned off: the docked ones alone, a configured one that is docked too
    expect(toolbarModes(['Loiter', 'Auto'], ['Auto', 'Land', 'QHOVER'], modes, false)).toEqual({ configured: [], own: ['Auto', 'Land'] })
  })
})

describe('connection', () => {
  it('reads a host and a port', () => {
    expect(parseEndpoint('127.0.0.1:5763', 5760)).toEqual({ host: '127.0.0.1', port: 5763 })
    expect(parseEndpoint(' sim.local ', 5760)).toEqual({ host: 'sim.local', port: 5760 })
    expect(parseEndpoint('[::1]:5762', 5760)).toEqual({ host: '::1', port: 5762 })
    for (const bad of ['', 'a b', 'host:0', 'host:70000', 'host:', '::1']) expect(parseEndpoint(bad, 5760), bad).toBeUndefined()
    expect(formatEndpoint('::1', 5760)).toBe('[::1]:5760')
  })
  it('knows a flight controller by its USB ids, as TP does', () => {
    const port = (vendorId: string, productId = '') => ({ path: 'COM7', description: 'x', vendorId, productId })
    expect(isFlightController(port('2dae', '1058'))).toBe(true)
    expect(isFlightController(port('0483', '5740'))).toBe(true)
    expect(isFlightController(port('0483', 'df11'))).toBe(false)
    expect(isFlightController(port('0403'))).toBe(false)
  })
  it('knows a serial port over Bluetooth, on each system', () => {
    expect(isBluetooth({ path: 'COM3', description: 'Standard Serial over Bluetooth link (COM3)' })).toBe(true)
    expect(isBluetooth({ path: '/dev/cu.Bluetooth-Incoming-Port', description: '' })).toBe(true)
    expect(isBluetooth({ path: '/dev/rfcomm0', description: '' })).toBe(true)
    expect(isBluetooth({ path: 'COM11', description: 'SiK radio (COM11)' })).toBe(false)
    expect(isBluetooth({ path: '/dev/cu.debug-console', description: '' })).toBe(false)
  })
  it('names a port without repeating its path', () => {
    expect(portName({ path: 'COM7', description: 'CubeOrange+ (COM7)' })).toBe('CubeOrange+')
    expect(portName({ path: '/dev/ttyUSB0', description: '' })).toBe('ttyUSB0')
    expect(portName({ path: '/dev/cu.usbmodem1101', description: '/dev/cu.usbmodem1101' })).toBe('usbmodem1101')
  })
  it('shows rates', () => expect([rate(612), rate(18862)]).toEqual(['612B/s', '18.42KB/s']))
})

describe('shortcuts', () => {
  const key = (k: string, held: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>> = {}, code = '') => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, code, ...held })
  it('wants exactly the keys named', () => {
    expect(matches('F2', key('F2'), false)).toBe(true)
    expect(matches('F2', key('F2', { altKey: true }), false)).toBe(false)
    expect(matches('Ctrl+K', key('k', { ctrlKey: true }), false)).toBe(true)
    expect(matches('Ctrl+Shift+L', key('L', { ctrlKey: true }), false)).toBe(false)
  })
  it('takes Cmd for Ctrl on macOS', () => {
    expect(matches('Ctrl+K', key('k', { metaKey: true }), true)).toBe(true)
    expect(matches('Ctrl+K', key('k', { ctrlKey: true }), true)).toBe(false)
  })
})
