import { describe, expect, test } from 'bun:test'
import { assemble } from '../../src/host/asm.ts'
import { createHost } from '../../src/host/cpu.ts'
import { STACK_TOP } from '../../src/host/isa.ts'

const machine = (source: string, stepLimit?: number) =>
  createHost(assemble(source), stepLimit === undefined ? {} : { stepLimit })

describe('host cpu', () => {
  test('add sets zero and carry when the sum wraps past 32 bits', () => {
    const host = machine('add r0, r0, r1\nhlt')
    host.regs[0] = 0xffffffff
    host.regs[1] = 1
    host.run()

    expect(host.regs[0]).toBe(0)
    expect(host.flags.zero).toBe(true)
    expect(host.flags.carry).toBe(true)
  })

  test('sub borrows and records a negative result', () => {
    const host = machine('sub r0, r0, r1\nhlt')
    host.regs[0] = 5
    host.regs[1] = 7
    host.run()

    expect(host.regs[0]).toBe(0xfffffffe)
    expect(host.flags.sign).toBe(true)
    expect(host.flags.zero).toBe(false)
    expect(host.flags.carry).toBe(true)
  })

  test('add sets overflow when signed operands cross the sign boundary', () => {
    const host = machine('add r0, r0, r1\nhlt')
    host.regs[0] = 0x7fffffff
    host.regs[1] = 1
    host.run()

    expect(host.regs[0]).toBe(0x80000000)
    expect(host.flags.overflow).toBe(true)
    expect(host.flags.sign).toBe(true)
    expect(host.flags.carry).toBe(false)
  })

  test('and, or and xor each clear carry and overflow', () => {
    const expected = { and: 0x0f, or: 0xff, xor: 0xf0 } as const

    for (const op of ['and', 'or', 'xor'] as const) {
      const host = machine(`add r0, r0, r1\n${op} r2, r2, r3\nhlt`)
      host.regs[0] = 0xffffffff
      host.regs[1] = 1
      host.regs[2] = 0xff
      host.regs[3] = 0x0f
      host.run()

      expect(host.flags.carry).toBe(false)
      expect(host.flags.overflow).toBe(false)
      expect(host.regs[2]).toBe(expected[op])
    }
  })

  test('mul truncates to 32 bits', () => {
    const host = machine('mul r0, r0, r1\nhlt')
    host.regs[0] = 0x10000
    host.regs[1] = 0x10000
    host.run()

    expect(host.regs[0]).toBe(0)
    expect(host.flags.zero).toBe(true)
  })

  test('div truncates toward zero', () => {
    const host = machine('div r0, r0, r1\nhlt')
    host.regs[0] = (-7) >>> 0
    host.regs[1] = 2
    host.run()

    expect(host.regs[0]).toBe((-3) >>> 0)
  })

  test('mod takes the sign of the dividend', () => {
    const host = machine('mod r0, r0, r1\nhlt')
    host.regs[0] = (-7) >>> 0
    host.regs[1] = 2
    host.run()

    expect(host.regs[0]).toBe((-1) >>> 0)
  })

  test('division by zero raises with the instruction line', () => {
    const host = machine('div r0, r0, r1\nhlt')
    host.regs[1] = 0

    expect(() => host.run()).toThrow(/Line 1: Division by zero/)
  })

  test('shifts mask the count to five bits', () => {
    const left = machine('shl r0, r0, r1\nhlt')
    left.regs[0] = 1
    left.regs[1] = 32
    left.run()
    expect(left.regs[0]).toBe(1)

    const right = machine('shr r0, r0, r1\nhlt')
    right.regs[0] = 0x80000000
    right.regs[1] = 31
    right.run()
    expect(right.regs[0]).toBe(1)
  })

  test('cmp sets flags without writing a register', () => {
    const host = machine('cmp r0, r1\nhlt')
    host.regs[0] = 1
    host.regs[1] = 2
    host.run()

    expect(host.regs[0]).toBe(1)
    expect(host.regs[1]).toBe(2)
    expect(host.flags.sign).toBe(true)
    expect(host.flags.carry).toBe(true)
  })

  test('signed and unsigned branches disagree on the same comparison', () => {
    const branch = (op: string) =>
      assemble(`cmp r0, r1\n${op} label\nmov r2, 1\njmp done\nlabel:\nmov r2, 2\ndone:\nhlt`)

    const signed = createHost(branch('blt'))
    signed.regs[0] = 0xffffffff
    signed.regs[1] = 1
    signed.run()
    expect(signed.regs[2]).toBe(2)

    const unsigned = createHost(branch('blo'))
    unsigned.regs[0] = 0xffffffff
    unsigned.regs[1] = 1
    unsigned.run()
    expect(unsigned.regs[2]).toBe(1)
  })

  test('call returns to the instruction after the call', () => {
    const host = machine('call work\nmov r0, 7\nhlt\nwork:\nmov r1, 9\nret')
    host.run()

    expect(host.regs[0]).toBe(7)
    expect(host.regs[1]).toBe(9)
  })

  test('nested calls preserve the stack pointer and both returns', () => {
    const host = machine('call a\nhlt\na:\npush r5\ncall b\npop r5\nret\nb:\nmov r6, 1\nret')
    host.run()

    expect(host.regs[6]).toBe(1)
    expect(host.sp).toBe(STACK_TOP)
  })

  test('push and pop are last in, first out', () => {
    const host = machine('push r0\npush r1\npop r2\npop r3\nhlt')
    host.regs[0] = 1
    host.regs[1] = 2
    host.run()

    expect(host.regs[2]).toBe(2)
    expect(host.regs[3]).toBe(1)
  })

  test('lea computes an address without touching memory', () => {
    const host = machine('lea r0, [r1 + 16]\nhlt')
    host.regs[1] = 0x100
    host.run()

    expect(host.regs[0]).toBe(0x110)
    expect(host.bus.trace).toHaveLength(0)
  })

  test('hlt stops before later instructions', () => {
    const host = machine('hlt\nmov r0, 1')
    host.run()

    expect(host.halted).toBe(true)
    expect(host.regs[0]).toBe(0)
  })

  test('running off the end halts cleanly', () => {
    const host = machine('mov r0, 1')
    host.run()

    expect(host.halted).toBe(true)
    expect(host.regs[0]).toBe(1)
  })

  test('a runaway program hits the step limit', () => {
    const host = machine('loop:\njmp loop')
    expect(() => host.run({ stepLimit: 100 })).toThrow(/ran past 100 instructions/)
  })

  test('cycles add execution and memory costs', () => {
    const host = machine('mov r0, 4\nld r1, [r0]\nhlt')
    host.run()

    expect(host.cycles).toBe(4)
  })
})
