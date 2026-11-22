# Implementation Plan — C Software Tier

**Companion to:** `docs/superpowers/specs/2026-11-22-c-software-tier-design.md`
**Created:** 2026-11-22

The spec is the source of truth for behavior. This plan is the order of work, the files each phase touches, and the tests that prove a phase is finished. Where the plan deliberately improves on the spec, it says so.

## How to use this plan

- Work one phase at a time, top to bottom. Each phase ends green and the game still builds.
- A phase is done only when its own test list passes, plus `bunx tsc -b` and `bun run lint`. From Phase 4 onward, `bun run build` is part of done.
- Run a single file while working: `bun test tests/host/cpu.test.ts`.
- Do not modify `src/terminal/x86.ts`, `src/terminal/tasks.ts`, `src/sections/game/TerminalConsole.tsx`, or any of the 37 existing stage definitions. If a task seems to require it, stop and re-read the spec's bus contract — the tier is additive by design.
- Commit at phase boundaries, not mid-phase.

### Feature gates

The compiler grows in step with the puzzles, so each phase only needs the language features its puzzles use.

| Phase | Language surface unlocked |
| --- | --- |
| 1–2 | none (machine and front end only) |
| 3 | `int`, `uint32_t`, `void`; control flow; functions and frames; locals and globals; address-of and pointer deref; `volatile`; `sizeof` for these types |
| 5 | `uint8_t`/`uint16_t` with truncate/zero-extend; fixed arrays; variable indexing; narrowing casts |
| 6 | pointer arithmetic and comparisons; width casts; `div`/`mod` sign rules |
| 7 | no new language; cycle budgets and telemetry |

---

## Phase 1 — Host machine

**Spec phase:** P0 · **Size:** L · **Depends on:** nothing

**Goal.** A 32-bit machine that assembles, runs, and talks to the controller's 256-word memory through the window — with no compiler and no UI.

### Files

| New | Touched |
| --- | --- |
| `src/host/isa.ts` | none |
| `src/host/asm.ts` | |
| `src/host/cpu.ts` | |
| `src/host/bus.ts` | |
| `src/host/index.ts` | |
| `tests/host/asm.test.ts` | |
| `tests/host/cpu.test.ts` | |
| `tests/host/bus.test.ts` | |

### Work

1. `isa.ts` — opcode union, `Instruction` shape (`op`, `rd`, `rs1`, `rs2`, `imm`, `target`), register count, memory size, cycle table, window bounds (`0xE000–0xE0FF`, writable `0x20–0x9F`).
2. `asm.ts` — line parser: `;` comments, labels, case-insensitive mnemonics and registers, operands in the forms `rN`, `#imm`, `[rN]`, `[rN + imm]`. Structured output, mirroring `x86.ts`'s `{ instructions, labels }` so the two assemblers feel like siblings. Errors carry a line.
3. `cpu.ts` — `createHost()`, `step()`, `run(program, { stepLimit })`. Flags Z/N/C/V. `call`/`ret`, `push`/`pop`, `lea`, signed and unsigned branch families, `hlt`, step-limit error.
4. `bus.ts` — 64 KiB `Uint8Array`; little-endian 8/16/32-bit access; window hook into a supplied controller memory; write rejection; 200-entry trace ring; cycle accounting (RAM access 2, window access 6, i.e. 4-cycle premium).
5. `index.ts` — barrel exports for the phase's public surface.

### Tests

**`tests/host/asm.test.ts`**

- assembles `mov r0, 1` and `mov r0, r1`
- assembles `ld r0, [r1 + 4]`, `st [r1 + 4], r2`, `ldb`, `stb`, `lea`
- assembles all three-register ALU forms
- resolves forward and backward labels for every branch, `call`, and `jmp`
- strips comments and blank lines
- is case-insensitive for mnemonics and registers
- rejects an unknown mnemonic, naming the line
- rejects `r8`, a missing operand, and an extra operand
- rejects an unknown label
- rejects a duplicate label

**`tests/host/cpu.test.ts`**

- `add`/`sub` set Z, N, C, V correctly, including unsigned carry past `0xFFFFFFFF`
- `and`/`or`/`xor` clear C and V
- `mul` truncates to 32 bits
- `div` truncates toward zero and `mod` takes the dividend's sign
- division by zero raises a line-numbered error and does not hang
- `shl`/`shr` mask the shift count to 0–31
- `cmp` sets flags without writing a register
- `blt` and `blo` disagree on `0xFFFFFFFF` versus `-1`
- `call` returns to the instruction after the call
- nested calls preserve the caller's frame and `sp`
- `push`/`pop` preserve LIFO order
- `lea` computes an address without dereferencing it
- `hlt` stops; running off the end halts cleanly
- a runaway loop hits the step limit and raises

**`tests/host/bus.test.ts`**

- RAM round-trips 8/16/32-bit little-endian values
- a window read returns the controller word zero-extended into 32 bits
- a window write truncates to 16 bits
- a window write below `0x20` or above `0x9F` is rejected and changes nothing
- a window read below `0x20` returns controller working memory
- a RAM access costs 2 cycles and a window access costs 6
- the trace records direction, address, value and cycles
- the trace caps at 200 entries and drops the oldest

**Done when.** `bun test tests/host` passes, `bunx tsc -b` passes, `bun run lint` passes, and no file outside `src/host/` and `tests/host/` changed.

---

## Phase 2 — Compiler front end

**Spec phase:** P1a · **Size:** L · **Depends on:** Phase 1

**Goal.** Parse the whole C subset and reject bad programs with line-numbered, ship-voiced diagnostics — before a single instruction is generated.

### Files

| New | Touched |
| --- | --- |
| `src/host/compiler/lexer.ts` | `src/host/index.ts` |
| `src/host/compiler/ast.ts` | |
| `src/host/compiler/parser.ts` | |
| `src/host/compiler/types.ts` | |
| `tests/host/lexer.test.ts` | |
| `tests/host/parser.test.ts` | |
| `tests/host/types.test.ts` | |

### Work

1. `lexer.ts` — keywords, identifiers, integer literals (decimal and `0x`), char literals, punctuation, `//` and `/* */`, line/column tracking.
2. `ast.ts` — translation unit, function definition, parameter, block, declaration, `if`, `while`, `for`, `return`, `break`, `continue`, and expression nodes (literal, ident, unary, binary, assignment, call, index, cast, `sizeof`, ternary, address-of, deref).
3. `parser.ts` — precedence climbing with C's actual table (`*` over `+`, `==` over `&`, `&&` over `||`, right-associative assignment, ternary between), pointer declarators, array declarators, `volatile`, dangling-else binds to the nearest `if`.
4. `types.ts` — scope stack, type representation (`int`/pointer/array/void with width and signedness), global layout from `0x0000`, `sizeof`, and the checks below. `const` is parsed and ignored.
5. Export `analyze(ast): { diagnostics, globals, functions }`.

### Deliberate rules to encode

- **Implicit narrowing is allowed.** `uint16_t x = big;` compiles and truncates at runtime. Deck 05's whole lesson depends on C being quiet about this.
- **Dropping `volatile` is an error.** `uint16_t *q = volatile_p;` is rejected, because the manual teaches the qualifier as a promise.
- **A non-void function must return on every path.** Checked structurally; no dataflow solver.

### Tests

**`tests/host/lexer.test.ts`**

- tokenizes keywords, identifiers, and decimal/hex/char literals
- distinguishes `>>` and `>=` from `>` `>`
- skips `//` and `/* */`, tracking newlines
- reports an unterminated block comment with its starting line
- reports an invalid character with column

**`tests/host/parser.test.ts`**

- `a + b * c` groups as `a + (b * c)`
- `a & b == c` groups as `a & (b == c)`, matching C
- assignment is right-associative
- ternary is lower precedence than `||`
- parses a function with parameters, a pointer parameter, and an array local
- parses `volatile uint16_t *p`
- dangling `else` binds to the nearest `if`
- `for (int i = 0; i < 4; i++)` produces init, condition, step, and body
- reports a missing semicolon with line and column
- reports an unmatched brace with the line of the opener
- reports a missing `)` in a call

**`tests/host/types.test.ts`**

- accepts a valid program using globals, functions, pointers, loops, and `sizeof`
- lays globals out from `0x0000` with alignment; two globals do not overlap
- rejects an undeclared identifier
- rejects a duplicate declaration in one scope but allows shadowing in an inner block
- rejects a call with the wrong argument count
- rejects assigning `int *` to `uint8_t *` without a cast
- rejects an array whose length is not a constant expression
- rejects `void` as a variable type
- rejects a returned value from a `void` function
- rejects a non-void function with a path that returns nothing
- **accepts** implicit narrowing and records the declared width
- **rejects** assigning a `volatile` pointer to a non-volatile pointer

**Done when.** The three test files pass, and `analyze` returns diagnostics instead of throwing for every malformed input in the suite.

---

## Phase 3 — Code generation and the lowering map

**Spec phase:** P1b · **Size:** L · **Depends on:** Phase 2

**Goal.** Turn the AST into host assembly that actually runs, and record which source line produced every instruction.

### Files

| New | Touched |
| --- | --- |
| `src/host/compiler/codegen.ts` | `src/host/compiler/types.ts` (global layout export) |
| `src/host/compiler/compile.ts` | `src/host/index.ts` |
| `tests/host/codegen.test.ts` | |
| `tests/host/programs.test.ts` | |

### Work

1. Frame layout: four argument registers spilled to the frame when a parameter's address is taken; locals at fixed `sp` offsets; prologue and epilogue.
2. Expression codegen with a linear register scheme: `r4–r7` as temporaries, spill to the frame when exhausted. No graph coloring, no reordering.
3. Statements: `if`/`else`, `while`, `for`, `break`, `continue`, `return`.
4. Calls: first four arguments in `r0–r3`, the rest pushed; return in `r0`; `call`/`ret`.
5. Globals at their assigned addresses; `&global` materialized with `lea`.
6. Pointers: `&lvalue`, `*p` load and store, pointer assignment.
7. **The one rule:** a constant-address load through a non-volatile pointer is emitted once, before the enclosing loop; through a volatile pointer it is emitted at every occurrence, in order. Nothing else is optimized.
8. `compile(source): { ok: true, asm, program, lineMap, globals } | { ok: false, diagnostics }`, with `lineMap: { pc, sourceLine }[]` one entry per instruction.

### Tests

**`tests/host/codegen.test.ts`** (golden assembly, whitespace-normalized)

- `int f(int a, int b) { return a + b; }` emits `add r0, r0, r1` and `ret`
- a local variable addresses a frame slot, not a global address
- a global write emits a store to its fixed address
- `if`/`else` emits `cmp`, one conditional branch, and two labels
- `while` emits a loop-head label and a back edge
- `for` emits init, head, body, step, back edge in that order
- `&x` followed by `*p = 5` emits `lea` then a store through the pointer
- a constant-address non-volatile load inside a five-iteration loop appears exactly once
- the same load through a volatile pointer appears five times
- `lineMap` has one entry per instruction and every entry names a valid source line
- a malformed program returns `{ ok: false }` with diagnostics and does not throw

**`tests/host/programs.test.ts`** (compile, assemble, run, inspect state)

- `return (a * 3 + b) / 2;` matches hand-computed results for four input pairs
- a loop summing 1..10 returns 55
- recursive `factorial(5)` returns 120, proving frames and `ret`
- writing through a pointer and reading it back returns the written value
- a five-iteration loop reading a non-volatile constant address produces exactly one bus read
- the same loop through a volatile pointer produces exactly five bus reads
- a global seeded by name is observable after the run

**Done when.** Both suites pass and Phase 4's `LSS-07` can be written using only the features in the gate table.

---

## Phase 4 — First capstone end to end

**Spec phase:** P2 · **Size:** L · **Depends on:** Phase 3

**Goal.** `LSS-07` playable in the real game: stage row, console, device model, cases, story beats, manual page, save migration.

### Files

| New | Touched |
| --- | --- |
| `src/software/tasks.ts` | `src/game/ship.ts` |
| `src/software/devices.ts` | `src/game/campaign.ts` |
| `src/sections/game/SoftwareConsole.tsx` | `src/game/narrative.ts` |
| `src/software.css` | `src/sections/game/LevelView.tsx` |
| `tests/software/tasks.test.ts` | `src/sections/game/FieldManual.tsx` |
| `tests/software/devices.test.ts` | `src/sections/manualLinks.ts` |
| `tests/game/campaign.test.ts` | `src/sections/game/Game.tsx` |
| | `src/main.tsx` |
| | `tests/game/narrative.test.ts` |
| | `tests/ui/manualLinks.test.ts` |

### Work

1. `ship.ts` — `StageKind` gains `'software'`; `SystemStage` gains `softwareTaskId?`; append `lss-vent-cycle` (code `LSS-07`) after `lss-window-firmware`.
2. `campaign.ts` — `software: string[]` on progress; `stageComplete` handles the kind explicitly; `SystemPhase` and `Objective.phase` gain `'software'`; `parseCampaign` defaults `software` to `[]` and drops unknown ids.
3. `narrative.ts` — `STAGE_COPY` entry for `lss-vent-cycle` with open, first-fail, and complete; move `record-evacuation.recoveredAtStageId` to `lss-vent-cycle`; add a software branch to `missionIntroLines`.
4. **Deviation from the spec:** change `tests/game/narrative.test.ts` to derive counts from `ALL_STAGES` instead of hard-coding 37/14. Reason: phases 5–7 each add a capstone, and a magic number would fail four times. Keep the assertions that matter: every stage has an open and a complete beat, every non-circuit stage has a first-fail beat, and each record's `recoveredAtStageId` is the last stage of its system.
5. `devices.ts` — LSS model: `0x41` advances one sample per read; `0x42` writes schedule a pressure change; `0x43`/`0x44` are static masks; `snapshot()` returns the observable block.
6. `tasks.ts` — `SoftwareTask` type and the `LSS-07` entry: starter (reads inside the loop through the non-volatile `dev`), reference (volatile pointer), four cases, hints, walkthrough.
7. `SoftwareConsole.tsx` — `Source`/`Lowering` tabs, compile-and-run, case rail reusing the existing classes, collapsible 200-entry bus trace, compile diagnostics with line numbers.
8. `LevelView.tsx` — third unit branch keyed on `stage.softwareTaskId`, labelled `MAIN COMPUTER / 01`.
9. `FieldManual.tsx` + `manualLinks.ts` — `ManualTab` gains `'software'`; a `Software` page group (types, the window, `volatile`, cycles, calling convention, latch map); `manualTabFor` routes `software-*` sections.
10. `software.css` and the `main.tsx` import.
11. `Game.tsx` — `markSoftwareStage` on completion so the stage persists.

### Tests

**`tests/game/campaign.test.ts`**

- `stageComplete` is true for a software stage only when its id is in `software`
- `phaseFor` returns `'software'` when the next stage is a capstone
- `nextObjective` reports a software stage after the deck's last firmware stage
- a save without a `software` key parses with an empty list
- a save with unknown software ids drops them
- a corrupt save returns an empty campaign without throwing

**`tests/game/narrative.test.ts`** (updated)

- every stage has exactly one open and one complete beat
- every non-circuit stage has exactly one first-fail beat
- every record's `recoveredAtStageId` equals the last stage of its system
- every intro is two lines and the second line is non-empty

**`tests/software/devices.test.ts`**

- the pressure sensor advances exactly one sample per read
- a vent-open write schedules the low-pressure sample, and a close restores the high one
- `snapshot()` reports only the deck's block
- seeding an address outside the block raises

**`tests/software/tasks.test.ts`**

- the starter compiles
- the starter fails at least one case
- the reference passes every case
- the starter's twelve-tick run records exactly one bus read
- the reference's twelve-tick run records twelve
- every case name is unique
- the contract and both hint tiers are non-empty and distinct

**`tests/ui/manualLinks.test.ts`**

- `manualTabFor('software-types')` is `'software'`
- every new section has a label

**Done when.** `bun run dev` shows `LSS-07` on Deck 01 after `LSS-06`, the puzzle is completable, its record and chapter turn fire, and `bun run build` passes.

---

## Phase 5 — Navigation and Comms

**Spec phase:** P3a · **Size:** M · **Depends on:** Phase 4

**Goal.** Add the two capstones that need sub-word types and arrays, and the language work they require.

### Files

| New | Touched |
| --- | --- |
| none | `src/host/compiler/types.ts` |
| | `src/host/compiler/codegen.ts` |
| | `src/software/tasks.ts` |
| | `src/software/devices.ts` |
| | `src/game/ship.ts` |
| | `src/game/narrative.ts` |
| | `tests/host/types.test.ts` |
| | `tests/host/codegen.test.ts` |
| | `tests/host/programs.test.ts` |
| | `tests/software/tasks.test.ts` |
| | `tests/software/devices.test.ts` |

### Work

1. Sub-word types: `uint8_t`/`int8_t`/`uint16_t`/`int16_t` truncate on store and zero/sign-extend on load.
2. Fixed arrays, local and global; indexing with a variable index compiles to a scaled address plus `ld`/`ldb`.
3. `sizeof` for arrays and sub-word types.
4. Narrowing casts, `(uint16_t)expr`.
5. `NAV-05` task and device model (pass-through latches; the fault lives in the source, not the hardware).
6. `COM-05` task and device model (frame buffer with stale bytes past the declared length).

### Tests

**`tests/host/types.test.ts`** (added)

- `uint8_t` assignment records an 8-bit width
- `sizeof(uint16_t)` is 2 and `sizeof(arr)` is element size times length
- indexing a non-array is rejected

**`tests/host/codegen.test.ts`** (added)

- a `uint8_t` store emits `stb`, and a load emits `ldb`
- `uint16_t` indexing scales by 2; `uint8_t` indexing scales by 1
- a local array occupies a contiguous frame region
- a global array sits at its declared address

**`tests/host/programs.test.ts`** (added)

- writing and reading a byte buffer round-trips values above `0xFF` truncated to one byte
- summing an array with a variable index returns the expected total
- `sizeof` used in arithmetic returns the expected number

**`tests/software/tasks.test.ts`** (added)

- `NAV-05` starter fails only the pitch case, and the reference passes all four
- `COM-05` starter leaves stale bytes past the declared length; the reference does not
- every new task satisfies the standard invariants

**`tests/software/devices.test.ts`** (added)

- the navigation model reads and writes its block without side effects
- the comms model preserves bytes outside the written frame

**Done when.** Both capstones are playable, and the array/byte tests pass without touching the machine.

---

## Phase 6 — Core Memory and Power

**Spec phase:** P3b · **Size:** M · **Depends on:** Phase 5

**Goal.** The two authoring capstones, plus the pointer arithmetic and width conversions they exercise.

### Files

| New | Touched |
| --- | --- |
| none | `src/host/compiler/types.ts` |
| | `src/host/compiler/codegen.ts` |
| | `src/software/tasks.ts` |
| | `src/software/devices.ts` |
| | `src/game/ship.ts` |
| | `src/game/narrative.ts` |
| | `tests/host/*` |
| | `tests/software/tasks.test.ts` |

### Work

1. Pointer arithmetic: `p + i`, `p - i`, `p[i]`, scaled by pointee size; pointer comparison.
2. Width casts between integer types with explicit truncation; `(uint16_t)sum` is a real narrowing.
3. `div`/`mod` sign rules exposed in the language, matching the machine.
4. `MEM-05` task and model: ring of 16 words in host RAM, head/tail mirrored into `0x21`/`0x22`, boot word at `0x20` protected.
5. `PWR-07` task and model: total at `0x70`, carry at `0x71`, permit at `0x72`.

### Tests

**`tests/host/codegen.test.ts`** (added)

- `int *p; p + 1` advances four bytes; `uint8_t *q; q + 1` advances one
- `p[i]` scales by the pointee size
- `(uint16_t)x` emits a truncation to sixteen bits

**`tests/host/programs.test.ts`** (added)

- a ring of eight values wraps with a mask and returns them in order
- reading past the ring's end returns the wrapped element, not memory beyond it
- a `uint32_t` sum of two `0xFFFF` values narrows to `0xFFFE` with the carry visible separately

**`tests/software/tasks.test.ts`** (added)

- `MEM-05` reference passes all six cases including boot-word integrity
- a solution that points the ring at the window fails the boot-word case and names it
- `PWR-07` reference passes all five cases
- a solution that narrows before checking fails the carry case and passes the no-carry case

**Done when.** Both capstones are playable and the ring/carry cases fail for the intended reasons, verified by the baseline programs.

---

## Phase 7 — Sensors and Shields

**Spec phase:** P4 · **Size:** M · **Depends on:** Phase 6

**Goal.** Budgeted performance puzzles, the cycle meter, and the closing charge window.

### Files

| New | Touched |
| --- | --- |
| `src/software/run.ts` | `src/host/cpu.ts` (expose per-run cycles) |
| `tests/software/run.test.ts` | `src/software/tasks.ts` |
| | `src/software/devices.ts` |
| | `src/sections/game/SoftwareConsole.tsx` |
| | `src/software.css` |
| | `src/game/ship.ts` |
| | `src/game/narrative.ts` |
| | `tests/software/tasks.test.ts` |

### Work

1. `runHostCases(program, cases, model)` returning `{ name, passed, detail, cycles, trace }`; a case passes only when behavior and `maxCycles` both pass.
2. Budget meter in the case rail; the `SHD-08` header renders `budgetFraction(cycles, budget)` as a closing bar.
3. Telemetry per deck derived from the model snapshot, so the symptom is visible before the code is read.
4. `SNS-07` task: naive sweep, budget 400, four independent wins.
5. `SHD-08` task: correct-but-slow baseline, five cases with budgets 400/360/320/280/240.
6. Requirement: a `baseline` field on optimize tasks, used only by tests and the walkthrough.

### Tests

**`tests/software/run.test.ts`**

- a passing case reports its cycle count
- a case over budget fails with a message naming the budget and the actual count
- a case under budget passes
- `budgetFraction` clamps to 0..1 and returns 1 when cycles exceed the budget
- cycle totals include the 4-cycle bus premium

**`tests/software/tasks.test.ts`** (added)

- `SNS-07` baseline is functionally correct and over 400 cycles
- `SNS-07` reference is functionally correct and at or under 400
- each `SHD-08` case budget is stricter than the previous one
- `SHD-08` baseline passes behavior and fails at least one budget
- `SHD-08` reference passes every case within budget

**Done when.** Both puzzles are playable, the meter drops as the player optimizes, and the finale's bar visibly closes.

---

## Phase 8 — Documentation and full verification

**Spec phase:** P5 · **Size:** S · **Depends on:** Phase 7

**Goal.** Make the ship's documentation true, and prove the whole tier holds together.

### Files

| New | Touched |
| --- | --- |
| none | `WALKTHROUGH.md` |
| | `src/sections/game/FieldManual.tsx` (copy pass) |
| | `src/software/tasks.ts` (walkthrough text) |
| | any file the full test run exposes |

### Work

1. Walkthrough: seven new relay sections, updated relay count (37 → 44), updated record table, and the deck tables.
2. Manual copy pass: every software page matches the implemented behavior, especially the hoisting rule and the cycle table.
3. Confirm the seven `walkthrough` arrays describe the shipped `reference` code.
4. Run the full suite and fix anything the earlier phases deferred.

### Tests

**`tests/software/tasks.test.ts`** (final form)

- exactly seven software tasks, one per system, codes in deck order
- every task has a reference that passes all cases
- every optimize task has a baseline that is correct but over budget
- every task's hints are non-empty, distinct, and free of the string `FIX`
- every task's `walkthrough` has at least three steps

**`tests/game/narrative.test.ts`**

- 44 stages, one open and one complete beat each
- 21 first-fail beats, one per non-circuit stage
- seven records, each recovered at its system's last stage

**`tests/game/campaign.test.ts`**

- round-trips a full campaign including software ids
- loads a pre-software save unchanged apart from an empty software list

**Project checks**

- `bun test`
- `bunx tsc -b`
- `bun run lint`
- `bun run build`

**Done when.** All four commands pass, `WALKTHROUGH.md` matches the game, and a fresh save can play from `LSS-01` to `SHD-08`.

---

## Dependency and risk summary

| Phase | Blocks | If it slips |
| --- | --- | --- |
| 1 | everything | nothing else can start; keep it free of UI work |
| 2 | 3 | puzzles can still be prototyped against hand-written assembly |
| 3 | 4 | `LSS-07` can ship with a hand-written reference image as a demo, but not as content |
| 4 | 5–8 | the tier is playable but shallow; ship the slice and stop |
| 5 | 6 | `COM-05` is the only puzzle that needs bytes; `NAV-05` could ship alone |
| 6 | 7 | authoring capstones are self-contained; optimize puzzles do not depend on them |
| 7 | 8 | the finale is the last thing to land, by design |

**The one scheduling risk that matters:** the compiler (Phases 2–3) is larger than any single puzzle. If it overruns, cut language features, not puzzles — no capstone needs structs, unions, or function pointers, and the gate table above is the contract each phase is held to.
