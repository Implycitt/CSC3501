# ISV Meridian — C Software Tier

**Design spec · 2026-11-22 · approved in conversation, pending written review**

## 1. Purpose

The campaign currently teaches two layers of one machine: circuit bays show how gates compose into functional blocks, and firmware terminals show how 16-bit assembly drives those blocks through memory-mapped latches. Both layers live on the same controller, and both are graded by the same idea — declare the expected behavior, then simulate.

The C tier adds the layer above: the ship's main computer, running software that composes the controller's firmware into something that does a job on the ship. The point is not to teach C syntax. Every student who reaches it has already written C. The point is to make the vertical stack visible:

> a line of C becomes a handful of instructions, an instruction sets a bit, that bit moves a valve.

Each of the seven capstones therefore sits directly on its deck's hardware. It reads the same latches the asm stage wrote, and its test cases seed the device with states produced by that deck's circuit truth table. The connection is mechanical, not thematic.

## 2. What the player should be able to say afterwards

- "The controller is 16 bits and has no stack. The main computer is 32 bits and does. That difference is why the window truncates."
- "`volatile` is not decoration. Without it the compiler may remember a hardware value, and hardware does not hold still."
- "A function call is a frame on a stack, and a pointer is just a number that happens to be an address."
- "`p + 1` moved four bytes because the thing it points at is four bytes."
- "My total wrapped because I narrowed it before I checked it."
- "Correct is not the same as fast enough. The compiler will not save me, because this compiler does exactly what I said."

## 3. Non-goals

- No preprocessor, `#include`, `#define`, or multi-file builds. Every task is one source file.
- No `malloc`, libc, `printf`, or file I/O. The only external surface is the device window.
- No structs, unions, bitfields, function pointers, or variadic calls in v1.
- No interrupts, DMA, threads, or a second controller.
- No floating point. The machines are integer machines.
- No source-level grading. Like every other tier, any program that produces the required behavior is accepted.

## 4. The two machines

### 4.1 Device controller — unchanged

`src/terminal/x86.ts` keeps its six registers, 256×16-bit words, absolute addressing, and lack of a stack. The fourteen firmware tasks and their tests are not modified. The C tier links to this machine; it does not alter it.

### 4.2 Ship computer — new

- 32-bit registers: eight general (`r0`–`r7`), plus `sp`, `pc`, and flags.
- 64 KiB byte-addressed memory.
- 32-bit native `int`. `long` is an alias. `long long` does not exist, because the machine has no wider type.
- Fixed-width types are real storage widths: `uint8_t` and `uint16_t` truncate on store and zero-extend on load.

### 4.3 Memory map

| Range | Use |
| --- | --- |
| `0x0000–0x7FFF` | program image and globals |
| `0x8000–0xDFFF` | stack, growing down from `0xDFFF` |
| `0xE000–0xE0FF` | device window (the controller's 256 words) |
| `0xF000–0xFFFF` | reserved |

There is no heap. The absence is deliberate: buffer sizes become a design decision the player has to make.

### 4.4 Instruction set

The assembler produces structured instructions, not encoded bytes — the same approach `x86.ts` already takes. There is no binary format to design or document.

```
ld   rd, [rs + imm]      st   [rs + imm], rs2
ldb  rd, [rs + imm]      stb  [rs + imm], rs2
lea  rd, [rs + imm]      mov  rd, rs | mov rd, imm
add  rd, rs1, rs2        sub  rd, rs1, rs2
and  rd, rs1, rs2        or   rd, rs1, rs2
xor  rd, rs1, rs2        mul  rd, rs1, rs2
div  rd, rs1, rs2        mod  rd, rs1, rs2
shl  rd, rs1, rs2        shr  rd, rs1, rs2
cmp  rs1, rs2
jmp / beq / bne / blt / ble / bgt / bge / blo / bls / bhi / bhs  label
call label               ret
push rs                  pop  rd
hlt
```

Signed and unsigned branches are separate families, mirroring the `jl`/`jb` split students already met on the controller.

### 4.5 Calling convention

- First four arguments in `r0`–`r3`; further arguments on the stack.
- Return value in `r0`.
- `call` pushes the return address; the callee builds a frame for locals; `ret` unwinds it.
- Recursion works, because the stack is real. No capstone requires it; it is not forbidden.

### 4.6 Cycle costs

| Operation | Cycles |
| --- | --- |
| ALU instruction | 1 |
| load / store | 2 |
| `push` / `pop` | 2 |
| `mul` | 3 |
| `div` / `mod` | 12 |
| bus transaction (any access inside the window) | +4 |

These numbers exist to make trade-offs visible. Division costs twelve times a shift, and a device read costs six times a register move. The optimize capstones are built on exactly that gap.

## 5. The bus contract

The host sees the controller's memory at `0xE000 + device address`.

> The whole 256-word controller memory is readable from `0xE000–0xE0FF`. Only the peripheral page, `0xE020–0xE09F`, is writable from the host.

Access rules:

- A read of a controller word zero-extends into a host 32-bit word.
- A write truncates the host value to 16 bits.
- Every window access is a bus transaction and costs the 4-cycle premium.
- Host RAM and the window are different address spaces. `&ring[0]` and `dev + 0x00` answer different questions, and Deck 04 is built on that distinction.

### 5.1 Ship latch map

Each deck owns a 16-word block. Life Support owns `0x40` because its bridge mirror already lives there, so the blocks are in deck order with that one exception.

| Block | Deck | Latches |
| --- | --- | --- |
| `0x20–0x3F` | Core Memory | `0x20` boot word · `0x21` ring head · `0x22` ring tail · `0x30` latch · `0x31` flag/high byte |
| `0x40–0x4F` | Life Support | `0x40` bridge mirror · `0x41` pressure · `0x42` vent · `0x43` arm · `0x44` fault |
| `0x50–0x5F` | Navigation | `0x50` gyro A · `0x51` gyro B · `0x52` helm enable · `0x53` helm out |
| `0x60–0x6F` | Comms | `0x60` payload · `0x61` length · `0x62` transmit · `0x63` status |
| `0x70–0x7F` | Power | `0x70` total · `0x71` carry · `0x72` permit |
| `0x80–0x8F` | Sensors | `0x80–0x87` contacts · `0x88` count · `0x89` result · `0x8A` parity |
| `0x90–0x9F` | Shields | `0x90` alignment a · `0x91` alignment b · `0x92` route · `0x93` hazard · `0x94` word |

All existing firmware addresses (`0x20`, `0x30`, `0x31`, `0x40`) keep their meaning.

## 6. The C subset

### 6.1 Types

`uint8_t`, `int8_t`, `uint16_t`, `int16_t`, `uint32_t`, `int32_t`, `int` (alias for `int32_t`), `long` (alias for `int32_t`), `void`, pointers, fixed-size arrays.

`sizeof` is real: `sizeof(int) == 4`, `sizeof(uint16_t) == 2`, `sizeof(uint8_t) == 1`, a pointer is 4.

### 6.2 Declarations and statements

Declarations with optional initializers; assignment and compound assignment; `if`/`else`; `while`; `for`; `break`; `continue`; `return`; blocks; expression statements.

### 6.3 Expressions

Arithmetic, bitwise, comparison, short-circuit `&&`/`||`, unary `!`/`~`/`-`, ternary, casts, `sizeof`, address-of `&`, dereference `*`, indexing `[]`. Standard C precedence and associativity.

### 6.4 Functions

Parameters, locals, return values, recursion. No varargs, no function pointers, no `static`.

### 6.5 Qualifiers

`volatile` is a real qualifier with real semantics. `const` is parsed and ignored, so tasks may write `uint16_t *const` without the type checker needing to model constness.

### 6.6 The one built-in

```c
uint16_t dev[256];  // maps to 0xE000..0xE0FF
```

Indexing matches the latch map exactly: `dev[0x41]` is the Life Support pressure latch. Reads below `0x20` return controller working memory; writes below `0x20` or above `0x9F` are rejected by the window.

`dev` is deliberately **not** volatile. The window is hardware; the array declaration is ordinary memory. A program that wants a guaranteed fresh read must declare its own volatile pointer:

```c
volatile uint16_t *press = &dev[0x41];
```

This is a trap the hardware sets, and the manual says so plainly.

## 7. The compiler

### 7.1 Pipeline

1. **Lexer** — tokens with line and column.
2. **Parser** — recursive-descent AST.
3. **Semantic pass** — symbol tables, types, lvalue checks, constant array sizes, `volatile` propagation, narrowing conversions made explicit.
4. **Codegen** — host assembly text, with a `lineMap` recording the source line of every emitted instruction.
5. **Assembler + VM** — structured instructions, execution, instrumented bus trace, cycle counting.

Emitting text rather than bytes is load-bearing: the lowering view has something to show, the manual can quote it, and codegen can be tested against golden files by hand.

### 7.2 The compiler is deliberately naive

No constant folding beyond array sizes, no strength reduction, no common-subexpression elimination, no dead-code removal, no inlining, no register allocation beyond a simple linear scheme. It emits what you wrote, one construct at a time.

There is exactly one exception, and it is a semantic rule rather than an optimization:

> A load from a compile-time-constant address through a non-volatile pointer is emitted once, before the enclosing loop. A load through a volatile-qualified pointer is emitted at every occurrence, in order.

That rule is correct for RAM and wrong for the window. It is the fault in Deck 01 and the cost in Deck 06, and the manual states it in those words.

### 7.3 Diagnostics

Compile errors carry a line, a column, and a sentence in the ship's voice: not "unexpected token" but "this expression has type `uint32_t`; the window only accepts 16 bits." A failed compile never completes a stage.

## 8. Device models

Each capstone ships a small TypeScript model of its hardware — roughly twenty lines — with four operations:

```ts
interface DeviceModel {
  id: string
  init(setup: Record<number, number>): DeviceState
  read(addr: number, state: DeviceState): number
  write(addr: number, value: number, state: DeviceState): void
  snapshot(state: DeviceState): Record<number, number>
}
```

The model is the deck's physics, shared by every case of that capstone. It is where "opening the valve drops the pressure" and "the sensor advances one sample per read" live. Models are pure functions of state, so cases are reproducible and the bus trace is deterministic.

## 9. Grading

### 9.1 Case shape

```ts
interface HostCase {
  name: string
  setup?: {
    globals?: Record<string, number>   // keyed by global symbol name
    device?: Record<number, number>    // keyed by controller address
  }
  expect: {
    globals?: Record<string, number>
    device?: Record<number, number>
  }
  maxCycles?: number
}
```

The shape mirrors the firmware `TestCase`, so the existing case rail renders it without modification.

`device` is the important field: it seeds the controller with a state the deck's circuit truth table can produce. A case is literally "the panel is in this configuration; your program must respond."

### 9.2 Budgets

A case may carry `maxCycles`. The VM reports total cycles including bus premiums. A run passes only when behavior **and** budget pass. Budgets are per case, which lets a puzzle tighten its own difficulty: the first cases are generous, the last is exact.

### 9.3 Invariants, enforced by tests

- Every task's starter compiles.
- Every debug and author starter fails at least one case.
- Every `reference` solution passes every case and every budget.
- Every optimize task also ships a `baseline`: functionally correct, but over budget. If the baseline passes, the puzzle has no lesson and the test fails.
- Every case seeds only addresses inside its deck's block, plus the shared boot word where the puzzle owns it.
- No task's starter contains the string `FIX` or any other visible instruction to the player.

## 10. The seven capstones

| Code | ID | Verb | Program |
| --- | --- | --- | --- |
| LSS-07 | `lss-vent-cycle` | debug | pressure sampler that cycles the vent |
| NAV-05 | `nav-steer-axis` | debug | per-axis helm steering routine |
| COM-05 | `com-frame-packet` | debug | frame builder with length and checksum |
| MEM-05 | `mem-ring-buffer` | author | ring buffer mirrored into the core |
| PWR-07 | `pwr-load-total` | author | 32-bit load total with carry |
| SNS-07 | `sns-contact-filter` | optimize | contact sweep inside a tick budget |
| SHD-08 | `shd-certify-word` | optimize | uplink command word before discharge |

### 10.1 LSS-07 · Vent cycle · debug

The scrubber runs a twelve-tick loop. Each tick reads pressure at `0x41`, and commands the vent at `0x42` open when the bay is armed and clear.

The starter reads the latch inside the loop, so it looks correct:

```c
for (int tick = 0; tick < 12; tick++) {
    uint16_t press = dev[0x41];
    if ((press & PRESS_HIGH) && !(press & FAULT)) dev[0x42] = VENT_OPEN;
    else dev[0x42] = VENT_CLOSED;
}
```

But `dev` is not volatile, the address is constant, and the compiler's one semantic rule hoists the load. The vent opens on the first sample, pressure falls, the program never notices, and it holds the valve open until the bay bottoms out.

- **Fault:** one missing qualifier, invisible in the source.
- **Symptom:** the deck's pressure gauge falls to zero and stays there.
- **Lesson:** memory-mapped I/O is not memory; `volatile` is the promise you make about hardware.
- **Lowering:** the single hoisted `ld` before the loop, then twelve iterations with no bus access.
- **Fix:** declare a volatile pointer and read through it.

| Case | Device state | Expected |
| --- | --- | --- |
| calm bay | sensor steady high | vent closed, 12 samples |
| rising pressure | high, high, low, low, … | vent opened then closed |
| fault asserted | `0x44` set | vent closed every tick |
| arm low | `0x43` clear | vent closed every tick |

The pressure model advances one sample per read, which is why the bus trace is the teaching surface: a stale program shows one read for twelve ticks.

### 10.2 NAV-05 · Steer by axis · debug

`steer_axis(bus, enable)` returns `bus & enable`. `main` calls it twice, and the pitch call passes `(enable, bus)`.

- **Fault:** argument order at one call site. Both parameters are `uint16_t`, so the compiler is satisfied.
- **Symptom:** yaw answers the helm; pitch follows the enable mask itself, so the ship holds pitch and drifts whenever the helm is enabled.
- **Lesson:** a signature is a promise the compiler cannot keep. The bug lives at the boundary, not in the routine.
- **Lowering:** the swapped `mov r0` / `mov r1` pair, and the frame the call builds.
- **Cases:** both axes enabled · enable low · yaw only · pitch only.

### 10.3 COM-05 · Frame the packet · debug

Builds a frame in `uint8_t out[16]`: start byte, length, payload, checksum. The copy loop uses `FRAME_MAX` instead of `len`, and the checksum covers the padded region.

- **Fault:** the frame is self-consistent, so the mast accepts it and retransmits stale bytes from the previous packet.
- **Symptom:** ghost telemetry — the deck's receive log repeats an old contact.
- **Lesson:** a length is a parameter you thread through every consumer, and a checksum only protects the bytes you chose to cover.
- **Cases:** short frame · exact fit · empty payload · buffer pre-seeded with old bytes, where the bytes past the declared length must remain untouched.

### 10.4 MEM-05 · Ring buffer · author

Implement `ring_push` and `ring_pop` over a 16-word ring in host RAM, mirroring head and tail into `0x21` and `0x22` so the controller can see queue depth. The boot word at `0x20` must never change.

- **Starter:** signatures and TODOs, no body.
- **Failure mode:** computing the base as `dev + n` walks into the window and overwrites the boot word; the core resets mid-puzzle.
- **Lesson:** `&ring[0]` and `dev + 0x00` are different address spaces; `p + 1` moves four bytes; modulo by a power of two is a mask.
- **Cases:** push three · pop empty · push past capacity · interleaved · wrap-around · boot-word integrity.

### 10.5 PWR-07 · Load total · author

Sum four 16-bit feeds into a `uint32_t`, publish the low sixteen bits to `0x70` and a carry flag to `0x71`, and withhold the permit at `0x72` when the 32-bit total exceeds `0xFFFF`.

- **Failure mode:** narrowing before checking. The total wraps small, the interlock reads cold, the core trips.
- **Lesson:** C's `+` is the adder they wired, carry and all — but narrowing to sixteen bits throws the carry away.
- **Cases:** no carry · exactly `0xFFFF` · carry by one · max plus max · exactly `0x10000`.

### 10.6 SNS-07 · Contact filter · optimize

Correct and roughly 900 cycles: sweeps eight contact slots every tick, recomputes a 16-bit parity per slot with `% 2` inside a loop, calls a helper per slot, and re-reads the count each iteration. Budget: 400.

- **Symptom:** the sweep misses its tick and contacts drop off the plot.
- **Four independent wins:** read the count once · skip empty slots · replace `% 2` and `% 8` with `& 1` and `& 7` · fold the parity loop.
- **Feedback:** the cycle meter falls after each win, so partial progress is visible before the case passes.
- **Cases:** eight valid contacts · three contacts · empty ring · alternating parity. Every case carries the same budget.

### 10.7 SHD-08 · Certify the word · optimize

The uplink word: add the two alignment pairs, route one of four feeds by the sum, gate with odd parity and a clear carry. Recomputed from scratch each poll, four volatile reads per poll, `/` and `%` in the hot path.

- **Symptom:** the deflector ring's charge window closes before the word certifies. The budget is drawn on screen as a closing bar.
- **Wins:** latch reads once into locals · precomputed route table · parity as a single XOR fold · shifts instead of division.
- **Budgets tighten per case:** 400, 360, 320, 280, 240. The puzzle ramps inside itself.
- **Payoff:** the certified word opens the final authority screen. The last thing the player writes is the command that ends the story.

| Case | Condition | Expected word |
| --- | --- | --- |
| clean | odd parity, no carry, no hazard | routed feed |
| hazard | `0x93` set | zero |
| even parity | two odd bits | zero |
| carry | sum overflows | zero |
| full alignment | max inputs | route three |

## 11. Narrative

### 11.1 Placement

Each capstone is appended to its system's `stages` array, so deck completion, chapter turns, and record recovery shift to it automatically through the existing `stagesComplete` and `chapterComplete` logic. No new progression code; only a new list in the campaign save.

### 11.2 Records move

`recoveredAtStageId` for all seven records moves to the capstone id. The record is recovered when the software finally runs, not when the last wire is soldered. `LOG_FRAGMENTS` bodies are unchanged.

### 11.3 Beats

Every capstone gets an open, a first-fail, and a complete beat. `first-fail` stops being firmware-only; the narrative test's assertion becomes "every non-circuit stage has one."

Draft copy (each under the 220-character limit, none containing fix instructions):

| Stage | Open | Complete |
| --- | --- | --- |
| `lss-vent-cycle` | "The scrubber is holding the vent open. It was told to, once, and it has never checked again. That is not a valve problem." | "The vent opens and closes on its own reading. The deck holds pressure. That is the first program on this ship that watches something." |
| `nav-steer-axis` | "Yaw answers the helm. Pitch does not. Both axes run the same routine, so the routine is not what is wrong with us." | "Both axes answer the helm, and they answer with the same function. The drift is gone." |
| `com-frame-packet` | "The mast is repeating a packet we sent six hours ago. The checksum is valid. That is the part I do not like." | "The frame is exactly as long as it says it is. The ghost packet is gone." |
| `mem-ring-buffer` | "The core keeps waking with the boot word missing. Something is writing past where it thinks the ring ends." | "Push and pop agree on where the ring starts and stops. The core is holding its boot word." |
| `pwr-load-total` | "The reactor sees a cold core when the load total rolls over. The total is not cold. It is just small." | "The total carries instead of wraps. The interlock can trust it." |
| `sns-contact-filter` | "The array sweeps every contact every tick and finishes late. Contacts are falling off the plot while it thinks." | "The sweep finishes inside its tick. Every contact holds. You made it cheap, not just correct." |
| `shd-certify-word` | "The ring charges in two hundred and forty cycles. The uplink takes longer than that. It has never once certified." | "The word certifies inside the charge window. Whatever you say next, the ship can hear it." |

First-fail lines, one sentence each, pointing at the class of mistake without naming the fix:

| Stage | First fail |
| --- | --- |
| `lss-vent-cycle` | "You changed the read and the pressure still falls. Something is still being remembered instead of measured." |
| `nav-steer-axis` | "Pitch is still following the enable line. Look at what the second call actually handed over." |
| `com-frame-packet` | "The frame is still carrying old bytes. Whatever you changed, the length did not reach it." |
| `mem-ring-buffer` | "The boot word moved again. Your pointer and the core's pointer are not the same kind of address." |
| `pwr-load-total` | "The carry is still being lost. The value is right until it is too large, and then it is wrong quietly." |
| `sns-contact-filter` | "Faster, but not fast enough. Count what the sweep costs, not what it does." |
| `shd-certify-word` | "The window is still closing on you. The word is right; the schedule is not." |

### 11.4 Intro handoff

`missionIntroLines` currently branches on `stage.kind === 'firmware'`. It gains a software branch: the opening beat, then "The controller is already holding. Bring up the main computer and read the work order."

## 12. UI

One new component, `SoftwareConsole.tsx`, inside the existing terminal bezel, labelled `MAIN COMPUTER / 01` where the firmware terminal says `MIRA CRT / 01`.

- **Left pane, tabbed:** `Source` and `Lowering`. Same space, switch views; no split-screen squeeze.
- **Right rail:** the existing case-rail markup and styles, plus a cycle meter when the puzzle has a budget.
- **Under the editor:** a collapsible bus trace — six visible rows, direction, address, value, cycles, capped at 200 entries.
- **Header:** deck telemetry derived from the device model's snapshot.

`Lowering` shows generated assembly with the current instruction highlighted, the source line that produced it, the register file, and the gutter mapping in words. Clicking a source line highlights its instruction range; stepping highlights the source line.

New stylesheet `software.css`, imported in `main.tsx` after `workbench.css`.

## 13. Data model

```ts
type SoftwareVerb = 'debug' | 'author' | 'optimize'

interface SoftwareTask {
  id: string
  systemId: string
  code: string
  title: string
  verb: SoftwareVerb
  summary: string
  objective: string
  contract: string[]
  starter: string
  reference: string        // known-good, used by tests and walkthrough
  baseline?: string        // optimize tasks: correct but over budget
  conceptHint: string
  hint: string
  walkthrough?: string[]
  device: string           // DeviceModel id
  cases: HostCase[]
}
```

`reference` and `baseline` ship in the bundle. The existing game already ships `walkthrough` text with full solutions, so this is consistent with the project's spoiler posture.

## 14. Integration

### 14.1 New files

- `src/host/asm.ts`, `src/host/cpu.ts`, `src/host/device.ts`
- `src/host/compiler/{lexer,parser,types,codegen,index}.ts`
- `src/software/tasks.ts`, `src/software/devices.ts`
- `src/sections/game/SoftwareConsole.tsx`
- `src/software.css`
- `tests/host/*.test.ts`, `tests/software/tasks.test.ts`

### 14.2 Modified files

| File | Change |
| --- | --- |
| `src/game/ship.ts` | `StageKind` gains `'software'`; `SystemStage` gains `softwareTaskId?`; seven stages appended |
| `src/game/campaign.ts` | `software: string[]` in progress; `stageComplete` handles the kind; `phaseFor` and `Objective.phase` gain `'software'`; `parseCampaign` defaults `software` to `[]` so old saves survive |
| `src/game/narrative.ts` | seven `STAGE_COPY` entries; `recoveredAtStageId` updates; software intro handoff |
| `src/sections/game/LevelView.tsx` | third unit branch keyed on `stage.softwareTaskId` |
| `src/sections/game/Game.tsx` | `markSoftwareStage` wiring; no change to the phase call site beyond the widened type |
| `src/sections/game/FieldManual.tsx` | `ManualTab` gains `'software'` |
| `src/sections/manualLinks.ts` | maps the new tab |
| `src/main.tsx` | imports `software.css` |
| `tests/game/narrative.test.ts` | 37 → 44 stages and beats; 14 → 21 first-fail; record ids |
| `tests/ui/manualLinks.test.ts` | third tab |
| `WALKTHROUGH.md` | seven new sections; relay count 37 → 44 |

`LevelSelect.tsx` and `ShipBlueprint.tsx` branch on stage fields (`taskId`, `sectionId`) rather than `kind`, so they need no change beyond showing the new relay in existing lists.

## 15. Testing

### 15.1 Host machine

- Assembler: labels, immediates, all addressing modes, error cases.
- CPU: each opcode, signed vs unsigned branches, flags.
- Window: reads zero-extend, writes truncate, out-of-range writes rejected, bus cycles charged.

### 15.2 Compiler

- Golden assembly for each construct: arithmetic, comparisons, `if`, `while`, `for`, calls, arrays, pointers, casts, `volatile`.
- Diagnostic quality: a bad program produces a line and a sentence, never a stack trace.
- The hoisting rule: a constant-address non-volatile load appears once; the same load through a volatile pointer appears every iteration.

### 15.3 Content

The invariants in §9.3, plus:

- Every `baseline` is functionally correct (all cases pass ignoring budget) and fails at least one budget.
- Every `reference` passes every case within budget.
- Every case's device seeding stays inside the deck's block.
- `parseCampaign` loads a pre-software save, a software save, and a corrupt save without throwing.

### 15.4 Project checks

`bun test`, `bunx tsc -b`, `bun run lint`, `bun run build`.

## 16. Build order

| Phase | Delivers | Judged by |
| --- | --- | --- |
| P0 | Host CPU, assembler, device window, widen/truncate | `tests/host/*` pass |
| P1 | Lexer, parser, types, codegen, line map | Golden assembly tests pass |
| P2 | `LSS-07` end to end: console, stage kind, campaign, story, manual tab | The puzzle is playable |
| P3 | `NAV-05`, `COM-05`, `MEM-05`, `PWR-07` | Four more playable |
| P4 | `SNS-07`, `SHD-08`, budgets, telemetry, countdown | The finale is playable |
| P5 | Walkthrough, manual copy, polish | All project checks pass |

Each phase leaves the game shippable. P2 is the earliest point at which the idea can be judged by playing it.

## 17. Risks

| Risk | Mitigation |
| --- | --- |
| The compiler is the largest new subsystem and can absorb the whole schedule | Naive codegen, no structs, no preprocessor; P1 is scoped to the constructs the seven puzzles use |
| Two machines confuse rather than clarify | The manual opens with a one-page comparison; the window is the only link, and it is stated as one formula |
| Puzzle content rots as the compiler changes | Reference and baseline images are tested on every run |
| The C tier lengthens a finished campaign | Capstones are appended, not interleaved; old saves load unchanged |
| Narrative counts and records break existing tests | Counts and record ids are part of P2, not P5 |

## 18. Success criteria

- A student can complete all seven capstones using only the in-game manual.
- Every capstone's failure is visible on the ship before the code is read.
- The lowering view shows real generated instructions for the program the player wrote, never a canned example.
- The optimize capstones cannot be passed by guessing: the naive-but-correct baseline is measured and fails.
- The existing 37 relays, their tests, and their saved progress are untouched.
