import { describe, expect, test } from 'bun:test'
import { AssemblyError, assemble } from '../../src/host/asm.ts'

function failure(source: string): AssemblyError {
  try {
    assemble(source)
  } catch (error) {
    if (error instanceof AssemblyError) return error
    throw error
  }
  throw new Error('expected assembly to fail')
}

describe('host assembler', () => {
  test('assembles register and immediate moves', () => {
    const program = assemble('mov r0, 1\nmov r1, r0\nhlt')

    expect(program.instructions).toHaveLength(3)
    expect(program.instructions[0].operands).toEqual([
      { kind: 'reg', index: 0 },
      { kind: 'imm', value: 1 },
    ])
    expect(program.instructions[1].operands).toEqual([
      { kind: 'reg', index: 1 },
      { kind: 'reg', index: 0 },
    ])
  })

  test('assembles loads, stores and addresses with base plus offset', () => {
    expect(assemble('ld r0, [r1 + 4]').instructions[0].operands[1]).toEqual({
      kind: 'mem',
      base: 1,
      offset: 4,
    })
    expect(assemble('ld r0, [r1 - 8]').instructions[0].operands[1]).toEqual({
      kind: 'mem',
      base: 1,
      offset: -8,
    })
    expect(assemble('ld r0, [r1]').instructions[0].operands[1]).toEqual({
      kind: 'mem',
      base: 1,
      offset: 0,
    })

    for (const source of ['st [r2 + 2], r3', 'ldb r0, [r1]', 'stb [r2], r3', 'lea r0, [r1 + 16]']) {
      const instruction = assemble(source).instructions[0]
      expect(instruction.operands).toHaveLength(2)
      expect(instruction.op).toBe(source.split(' ')[0])
    }
  })

  test('assembles every three-register ALU form', () => {
    for (const op of ['add', 'sub', 'and', 'or', 'xor', 'mul', 'div', 'mod', 'shl', 'shr']) {
      const instruction = assemble(`${op} r0, r1, r2`).instructions[0]
      expect(instruction.op).toBe(op)
      expect(instruction.operands).toEqual([
        { kind: 'reg', index: 0 },
        { kind: 'reg', index: 1 },
        { kind: 'reg', index: 2 },
      ])
    }
  })

  test('resolves forward and backward labels for every branch', () => {
    const branches = ['beq', 'bne', 'blt', 'ble', 'bgt', 'bge', 'blo', 'bls', 'bhi', 'bhs']

    for (const op of branches) {
      const program = assemble(`start:\n${op} later\njmp start\nlater:\nhlt`)
      expect(program.labels).toEqual({ start: 0, later: 2 })
      expect(program.instructions[0].target).toBe('later')
      expect(program.instructions[1].target).toBe('start')
    }
  })

  test('resolves call targets', () => {
    const program = assemble('call work\nhlt\nwork:\nret')
    expect(program.labels['work']).toBe(2)
    expect(program.instructions[0].target).toBe('work')
  })

  test('strips comments and blank lines, ignoring case', () => {
    const program = assemble('; header\n\n  MOV R0, #0x10  ; load\nHLT')

    expect(program.instructions).toHaveLength(2)
    expect(program.instructions[0].op).toBe('mov')
    expect(program.instructions[0].operands[1]).toEqual({ kind: 'imm', value: 0x10 })
    expect(program.instructions[1].op).toBe('hlt')
  })

  test('rejects an unknown mnemonic, naming the line', () => {
    const error = failure('mov r0, 1\nmvo r0, r1')
    expect(error.message).toMatch(/Unknown instruction "mvo"/)
    expect(error.line).toBe(2)
  })

  test('rejects r8 with a usable message', () => {
    expect(failure('mov r8, 1').message).toMatch(/There is no register r8/)
  })

  test('rejects a missing or extra operand', () => {
    expect(failure('mov r0').message).toMatch(/MOV takes two operands/)
    expect(failure('mov r0, r1, r2').message).toMatch(/MOV takes two operands/)
    expect(failure('ld r0').message).toMatch(/LD takes two operands/)
  })

  test('rejects an unknown label', () => {
    expect(failure('jmp missing').message).toMatch(/Unknown label "missing"/)
  })

  test('rejects a duplicate label', () => {
    expect(failure('loop:\nhlt\nloop:\nhlt').message).toMatch(/already defined/)
  })

  test('rejects malformed memory operands', () => {
    expect(failure('ld r0, [r1').message).toMatch(/closing bracket/)
    expect(failure('ld r0, [r1 + r2]').message).toMatch(/must look like \[r1 \+ 4\]/)
  })
})
