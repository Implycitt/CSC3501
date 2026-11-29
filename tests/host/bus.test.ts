import { describe, expect, test } from 'bun:test'
import { HostBus } from '../../src/host/bus.ts'

describe('host bus', () => {
  test('round-trips 8, 16 and 32-bit values little-endian', () => {
    const bus = new HostBus()

    bus.write8(0x100, 0xab)
    expect(bus.read8(0x100)).toBe(0xab)

    bus.write16(0x200, 0xbeef)
    expect(bus.read16(0x200)).toBe(0xbeef)
    expect(bus.read8(0x200)).toBe(0xef)
    expect(bus.read8(0x201)).toBe(0xbe)

    bus.write32(0x300, 0xdeadbeef)
    expect(bus.read32(0x300)).toBe(0xdeadbeef)
    expect(bus.read8(0x303)).toBe(0xde)
  })

  test('a window read zero-extends the controller word', () => {
    const controller = new Uint16Array(256)
    controller[0x50] = 0xabcd
    const bus = new HostBus(controller)

    expect(bus.read32(0xe050)).toBe(0x0000abcd)
    expect(bus.read16(0xe050)).toBe(0xabcd)
  })

  test('a window write truncates to 16 bits', () => {
    const controller = new Uint16Array(256)
    const bus = new HostBus(controller)

    bus.write32(0xe070, 0x12345678)
    expect(controller[0x70]).toBe(0x5678)

    bus.write16(0xe070, 0xffff)
    expect(controller[0x70]).toBe(0xffff)
  })

  test('writes outside the writable window are refused and change nothing', () => {
    const controller = new Uint16Array(256)
    controller[0x10] = 7
    const bus = new HostBus(controller)

    expect(() => bus.write16(0xe010, 9)).toThrow(/read-only/)
    expect(controller[0x10]).toBe(7)

    expect(() => bus.write16(0xe0a0, 9)).toThrow(/read-only/)
  })

  test('reads below the writable window return controller working memory', () => {
    const controller = new Uint16Array(256)
    controller[0x10] = 0x1234
    const bus = new HostBus(controller)

    expect(bus.read16(0xe010)).toBe(0x1234)
  })

  test('RAM accesses cost two cycles and window accesses cost six', () => {
    const ram = new HostBus()
    ram.read32(0x100)
    expect(ram.cycles).toBe(2)

    const window = new HostBus()
    window.read32(0xe050)
    expect(window.cycles).toBe(6)
  })

  test('the trace records direction, address, index, value and cycles', () => {
    const bus = new HostBus()

    bus.read16(0xe041)
    bus.write16(0xe042, 0x1234)

    expect(bus.trace).toHaveLength(2)
    expect(bus.trace[0]).toMatchObject({
      direction: 'read',
      address: 0xe041,
      index: 0x41,
      value: 0,
    })
    expect(bus.trace[1]).toMatchObject({
      direction: 'write',
      address: 0xe042,
      index: 0x42,
      value: 0x1234,
    })
    expect(bus.trace[1].cycles).toBeGreaterThan(bus.trace[0].cycles)
  })

  test('RAM traffic is not part of the bus trace', () => {
    const bus = new HostBus()
    bus.read32(0x100)
    bus.write32(0x200, 1)

    expect(bus.trace).toHaveLength(0)
  })

  test('the trace drops the oldest entries past two hundred', () => {
    const bus = new HostBus()
    for (let index = 0; index < 205; index++) bus.read16(0xe020)

    expect(bus.trace).toHaveLength(200)
    expect(bus.trace.at(-1)?.address).toBe(0xe020)
  })

  test('byte access to the window is refused', () => {
    const bus = new HostBus()
    expect(() => bus.read8(0xe020)).toThrow(/word-addressed/)
    expect(() => bus.write8(0xe020, 1)).toThrow(/word-addressed/)
  })

  test('an access may not cross into the window', () => {
    const bus = new HostBus()
    expect(() => bus.read32(0xdffe)).toThrow(/cross into the device window/)
  })
})
