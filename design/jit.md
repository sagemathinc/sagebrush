# A cross-language JIT: one typed IR for every mode

*Status: approved by William, Dec 8 2026, 2:00 PM PST ("Yes, let's definitely do it this way up front."). The defaults in §7 are recommendations he can override. Implementation starts with phase 1 (§6); the review lanes are ENGINE and Codex.*

## In plain words

The `njit-prototype` branch shows that a numba-style compiler pays off in Sagebrush. It compiles a decorated Python function to typed JavaScript, and a NumPy-heavy loop runs in 3.8 µs per iteration, against 36 µs on CPython 3.14 and 21 µs on our own runtime without the compiler (`bench/njit/README.md`). William wants that speed for every mode, not just Python, so this design does the job once for all of them:

- Each language lowers its hot code to one small **typed IR**.
- **One** type inference, **one** deoptimisation (rollback) model and **one** code generator (JavaScript now, WebAssembly later) serve all five modes.
- What differs between languages lives in two places: the lowering, and a per-language **semantic contract** that says exactly which source behaviour each IR operation stands for. The contract also says when the compiled code must give up and let the interpreter run.
- Correctness rule: compiled code either gives the interpreter's result, bit for bit, or deopts and lets the interpreter run from the call's start. It is never "close enough". Each language has a **differential harness**, and a missing contract case is a deopt, never a guess.

The order: the IR and Python first, re-hosting the prototype. MATLAB second, compiled automatically without a decorator. R third. The Sage and Magma integer paths fourth.

The files involved today (none of them change until this design is cleared):

- **`src/njit.ts`** (prototype branch, 1857 lines): inference and JS emission straight from the Python AST, with no IR; the dispatcher; rollback.
- **`optional/numba/py/numba/__init__.py`**: the `@njit`/`@jit` shim that calls `_njit.dispatcher`.
- **`src/parse.ts`, `pyparse/src`**: the CPython 3.14 grammar in TypeScript (the Python and Sage frontends).
- **`src/matlab.ts`**: the MATLAB parser and AST (`Expr` and `Stmt` unions, l. 278-310) and the translator to Python (`matlabToPython`).
- **`src/magma.ts`**: a recursive-descent translator that writes Python text directly. It has no AST.
- **`lib/_rill/parse.py`, `eval.py`, `values.py`**: R's parser, its tree-walking evaluator and its value model.
- **`src/runtime/interrupt.ts`**: the shared interrupt word `INTR` that compiled loops poll.

## William's decision (Dec 8 2026, 2:00 PM PST, relayed by @sagebrush)

"Yes, let's definitely do it this way up front." His reasoning: running on JS gives no automatic speedup. With an explicit decorator, or explicit assumptions from the user, we can compile to JIT-friendly JS and get potentially massive speedups, without a long compile pause (unlike Julia). On code generation: "js beats wasm for certain types of work, e.g., machine loops with machine ints. But maybe some of the more magma-style symbolic work can really benefit from JIT wasm." That is now the backend question of §3.3: chosen per kernel class, and measured before any wasm backend is built.

## 1. Where we start from

Python in Sagebrush is not CPython in wasm. *pyjs* compiles Python to JavaScript (`src/emit.ts`) on the runtime in `src/runtime/`. An `int` is a JS number up to ±(2^53−1) and a BigInt beyond that. A `float` is a JS number, or a `FloatBox` when it is integral or −0.0. That shapes everything below: the JIT's output is just more JavaScript inside the same runtime. There is no FFI boundary, and a value crosses from interpreter to compiled code by unboxing (a NumPy array's typed buffer, a number), not by copying.

The other modes all end up as Python on that same runtime:
- MATLAB translates to Python calling `lib/_matlab.py` (an operator such as `.*` becomes `_m.times`).
- Magma translates to Python calling `lib/_magma.py`.
- Sage is Python after the preparser, with `^` and `/` mapped to `sagepow` and `sagediv`.
- R is the one interpreted mode: `lib/_rill` is a tree-walking evaluator written in Python.

So the interpreter for every mode is ultimately pyjs code, and "fall back to the interpreter" always means calling the original function.

What the prototype does that this design keeps:
- **Inference runs to a fixed point.** It re-walks the function until no type changes (at most 30 rounds).
- **Guards on globals.** Each global the code uses is checked with `Object.is` before a call; `np.sum` is the real `np.sum`.
- **One specialisation per argument-type signature.**
- **Every risky operation bails.** Integer overflow past 2^53, division by zero, an index out of range and a non-finite float64 all deopt.
- **Rollback.** It restores the MT19937 state and replays the array store log in reverse, switching to whole-array snapshots after 65 536 entries.
- **Interrupt polls.** Every loop tests `INTR[0] & 17`.

What it lacks, and this design adds:
- **An IR.** The inference and JS emission walk the Python AST directly, so no other language can reuse them.
- **Another integer path.** Integers past 2^53 can only deopt; there is no BigInt fallback.
- **A home for semantics.** NumPy-promotion rules are written inline, so a MATLAB or R rule has nowhere to go.

## 2. The IR

### 2.1 Shape

SSA over a control-flow graph of basic blocks. It is not a tree, because the MATLAB and R lowerings need loops with several exits and explicit copies, and SSA makes inference and escape analysis local. A function is `Fn {params, blocks, entry, contract}`. An instruction is `%v = op(args) : type`, with an optional `deopt` edge that names the interpreter-resume point (always the call's start, §3.2).

**Types (the lattice).** These cover what the prototype handles, plus what MATLAB, R and the integer paths need:

| type | meaning | JS representation |
|---|---|---|
| `i53` | integer known to fit ±(2^53−1) | number |
| `int` | unbounded integer | number, or BigInt on the slow path |
| `i8…i64`, `u8…u64` | fixed-width integer (MATLAB classes, NumPy dtypes) | number / BigInt64 |
| `f64`, `f32` | IEEE float | number (f32 rounded with `Math.fround`) |
| `c128` | complex | pair of f64 |
| `bool` | | boolean |
| `na<t>` | `t` or R's NA (§4.3) | `t` plus a missing flag (a mask per element for arrays), as Rill keeps NA |
| `arr<t, rank, layout>` | dense array, rank 1-2 (3 later), `C` or `F` order | typed buffer, offset, strides, shape |
| `tuple<t…>`, `none` | | |
| `opaque` | anything else | the boxed runtime value |

`opaque` is what keeps the IR small. An operation the IR does not model goes through `callRuntime(f, args) : t`. It boxes its arguments, calls the interpreter's own operation and checks that the result is exactly `t`, deopting otherwise. This is the prototype's `H.op2`/`H.call`, given a name. A function that is mostly `callRuntime` is not worth compiling, and the cost model (§3.5) declines it.

**`callRuntime` is side-effecting unless listed pure.** A `callRuntime` reaches arbitrary interpreter code (a user function, an `opaque` method, `np.random.*`, a list `append`), which can mutate what the store log and RNG snapshots do not cover. So each contract lists its **pure targets** (e.g. `mtimes`, `QQ` construction, the NumPy reductions on arrays the call does not own), and a `callRuntime` to anything else is a commit point (§3.2), or refused. The compiler never infers purity.

**Values leaving compiled code are re-boxed.** Returns, stores into `opaque` or language containers, and the arguments of a `callRuntime` all go through one `box(t)` that restores the runtime's canonical form (§1): an `int` is a JS number up to ±(2^53−1) and a BigInt only beyond it (a BigInt that fits is converted back), and an integral or −0.0 `float` becomes a `FloatBox`. Inside compiled code any representation is allowed; at an exit only the canonical one. The harness compares result types and representations (§5).

**Operations.** About 60, grouped:

- **Arithmetic**
  - `add sub mul div fdiv mod pow neg abs`: each tagged with a semantic flavour from the contract, e.g. `mod.py` (sign of the divisor), `mod.matlab` (same sign as the divisor, `mod(x,0)=x`), `mod.r` (`%%`, sign of the divisor).
  - `cmp.{lt,le,eq,ne,ge,gt}`
  - `cast<t>`
  - checked integer ops `addc subc mulc`, which branch to an overflow edge.
- **Math**: a closed set of intrinsics, `sqrt exp log sin … floor ceil round.{even,away}`. Each carries the correctly-rounded or libm choice the runtime uses, so the JIT calls the same kernel (`src/runtime/crmath.ts`).
- **Arrays**
  - `alloc<t>(shape)`, `len`, `shape`, `load(a, idx…)`, `store(a, idx…, v)`
  - `slice(a, start, stop, step)`
  - `broadcast(op, a, b)`: elementwise, with an explicit result shape computed by `bshape`
  - `reduce.{sum,prod,min,max,mean}`, `gather`
  - `copy(a)`: copy-on-modify made explicit (§4.3).
- **Control**: `br`, `cbr`, `ret`, `deopt(reason)`, `poll` (the interrupt check, §3.4).
- **Calls**: `call(fnref, args)` to another compiled function (specialised by its static types, as `callJit` does now), and `callRuntime`.
- **Random**: `rng.{uniform,randint,normal}(stream)`, so rollback knows which state to snapshot.

Indexing is **0-based in the IR**. Each lowering converts the source language's base (MATLAB, R and Magma are 1-based) and emits the bounds check the language requires. A MATLAB `a(0)` is an error in MATLAB, so the IR deopts and the interpreter raises it.

### 2.2 Lowerings

Every frontend produces the same IR. Each one also produces a **refusal** with a reason for anything outside its subset; the refusal is recorded per signature, as the prototype does.

- **Python.** From the pyjs AST (`src/parse.ts`). It covers the prototype's subset: `Assign`/`AugAssign`/`If`/`While`/`For`-over-`range`, the `np.*`/`math.*` table, `a[i]`/`a[i,j]`, gathers and calls to other jitted functions. It adds slices and `for x in arr` (both IR-native).
- **Sage.** Python after the preparser. The lowering knows the names the preparser introduces: `RealNumber('1.5')` is a constant `RR` value (`opaque` with a fast path only at 53 bits), `sagepow` and `sagediv` are integer `pow` and exact division with Sage's semantics, and `ellipsis_range` is a range. Integer literals are bare (`sagepre.ts:157`), so they are already `int`.
- **MATLAB.** From the MATLAB AST in `src/matlab.ts` itself, **not** from the Python it is translated to. Every MATLAB operator becomes an opaque `_m.*` call in that Python, which would throw away the shape and class knowledge the IR needs. The lowering maps:
  - `range` in a `for` to a counted loop;
  - `index` with 1-based numeric arguments to `load`/`store` minus 1;
  - `end` to `len(a, dim)`;
  - `.*` `./` `+` `-` to `broadcast`;
  - `*` on two scalars to `mul`, and on matrices to `callRuntime(mtimes)` for now.

  Name resolution is static inside function files (`matlab.ts` header), so a function body can be lowered; top-level scripts, whose names resolve dynamically, are not compiled.
- **R.** From Rill's language objects (`Lang`, `Sym`, constant `RVector`s), which `lib/_rill/parse.py` produces. The lowering runs in Python and passes the IR to the TS compiler as plain data (JSON-shaped, built on the JS side so no copy is needed). `for`, `while`, `if`, `{` and `<-` are calls in R's model, and are recognised only while `for`, `if`, `<-` and the rest are bound to the base functions (a guard, as for Python's globals). R can rebind `if`; Rill must deopt if anyone has.
- **Magma.** There is no Magma AST: `src/magma.ts` writes Python text straight from the parser. Two options:
  1. Give the translator an AST, a refactor of about 900 lines.
  2. Lower from the Python it emits, treating `_m._to`, `_m._iter`, `_m._bool` and the sequence operations as known intrinsics.

  Option 2 is cheaper and enough for Magma's hot loops (integer `for i := a to b`, sequence indexing, `&+` reductions). This design takes it and leaves option 1 for later.

## 3. The shared middle

### 3.1 Type inference

Forward dataflow over the SSA graph to a fixed point. Scalars and their unions form a finite lattice and array ranks are capped at 3; tuples are the one way to grow (a loop doing `t = (t, x)`), so a tuple nested deeper than 4 or wider than 16 **widens to `opaque`**, as does a union of more than 8 members. With that widening the lattice has finite height and inference terminates; a round cap stays as a guard against a bug in a contract's rules (exceeding it is a refusal, never a wrong type).

**Promotion is not shared.** Each `add`, `mul` and so on asks the contract for its result type: NumPy 2's rules (Python scalars weak), MATLAB's (a double mixed with an integer class gives that integer class, saturating), R's (integer `+` integer is integer, with NA on overflow). Only the machinery is shared.

**Unions.** These stay as in the prototype: numeric unions carry a tag, and anything wider becomes `opaque`.

**Specialisation key.** The tuple of argument types, plus each array's dtype, rank and layout, plus a fingerprint of the guarded globals.

### 3.2 Deoptimisation and rollback

Deopting always resumes **at the call's start** in the interpreter, never in the middle. That keeps the model one rule wide. The rule is sound only if the compiled code had no observable effect before the deopt point, or if every such effect is undone. The prototype undoes two kinds of effect, and this design names all of them:

| effect | undo |
|---|---|
| writes into an argument array (or one reachable from a global) | store log (address, old value), replayed in reverse; a whole-array snapshot past 65 536 entries |
| RNG state (NumPy's MT19937 and PCG64, MATLAB's `rand` stream, R's `.Random.seed`) | snapshot of each stream the function's `rng.*` ops touch, taken at entry |
| allocation of new arrays | nothing to undo (garbage) |
| output (`print`, `disp`, `cat`), and any `callRuntime` not on the contract's pure table (§2.1) | not undone: the call is a commit point |
| global or environment assignment (MATLAB `global`, R's `<<-`, `assign`) | not compiled (a refusal) |

A function with a side-effecting `callRuntime` may still be compiled. The compiler inserts a **commit point** before the first one: from there on no deopt edge may follow, so the store log and RNG snapshots have no further obligations and are dropped. Everything after a commit point must be total (no checked ops that deopt); otherwise the function is refused. `poll` and Stop stay allowed after a commit point, because Stop never rolls back. This is stricter than numba, and it is what lets every deopt simply re-run.

**Stop is not a deopt.** A KeyboardInterrupt (Stop) unwinds without rollback, exactly as interrupting the interpreter does.

### 3.3 Code generation

**JS now.** The emitter walks the blocks in reverse postorder and produces one `new Function` per specialisation: structured loops recovered from the CFG, typed locals, arrays as `(buffer, offset, stride…, shape…)` tuples. It is the prototype's output, produced from the IR. Two output rules keep it honest:
- integer ops on `i53` compile to plain JS arithmetic plus the overflow check;
- `f32` gets `Math.fround` after every operation.

**Wasm later, chosen per kernel class, and only after a measurement.** The IR can lower to WebAssembly too, with the same contract: same results, same deopt points. Which backend wins depends on the kind of work, not on the language. As William put it: "js beats wasm for certain types of work, e.g., machine loops with machine ints. But maybe some of the more magma-style symbolic work can really benefit from JIT wasm." So the choice is made per **kernel class**:

| kernel class | expected backend | why |
|---|---|---|
| machine-int and float loops, indexing, small arrays | JS | V8's optimising tier already gives machine code; JS has no call boundary to the runtime |
| dense f64/i64 array kernels (elementwise, reductions over long arrays) | open: JS or wasm with SIMD | SIMD and true `i64` may win, against the copy-in/copy-out cost |
| bigint- and symbolic-heavy loops (Magma/Sage style: polynomial arithmetic, gcds, modular arithmetic over many words) | open: likely wasm | these already run in the Rust engines; a wasm JIT could fuse loop and kernel without crossing back to JS per operation |

No wasm backend is built until a benchmark settles it. For each open class we write a set of representative kernels (from the Magma, Sage and NumPy corpora), compile them by hand both ways, and measure median time and compile time in node and in Chrome. Wasm goes ahead for a class only where it wins clearly (at least 1.5× including the boundary). The IR stays backend-neutral, so the choice is per kernel class, never per language.

### 3.4 Interrupts and limits

**Poll.** Every loop back-edge gets one `poll` (`if (INTR[0] & 17) H.intr(c)`), as today. A function with no loops gets none.

**Budgets.** The runtime's memory budget (`src/runtime/heap.ts`) applies to `alloc`, and the compiled code calls the same allocator. Its allocation sequence is not the interpreter's (escape analysis removes copies, growth is amortised), so a refused allocation **before a commit point rolls back and deopts**: the interpreter then runs from the call's start and raises from its own state. After a commit point there is no rollback, so the error is raised directly.

### 3.5 When to compile

- **Python and Sage:** only functions with `@njit`/`@jit` (the decorator exists), as with numba.
- **MATLAB:** automatic. Every function in a function file is tried once it has been called N times (start at 2) with the same argument classes and ranks (not sizes, which would recompile per size). MATLAB users do not write decorators, and MATLAB's own engine JIT-compiles everything, so automatic is what they expect. The cost: a compile attempt per hot function, and refusals cached per signature so they cost nothing the second time.
- **R:** automatic, like MATLAB, but only for closures whose body passes the guard check (§2.2).
- **Magma:** automatic for `function`/`procedure` definitions.

A cheap static cost model declines functions with no loop, or whose loops are mostly `callRuntime`.

## 4. Per-language semantic contracts

A contract is a table, one row per IR operation per language: the exact result type, the exact value (including signed zero, NaN and overflow), the error cases, and which of those the compiled code handles and which it deopts on. It is written down first and tested by the harness (§5).

### 4.1 Python and NumPy

The prototype's rules:
- `int` overflow past 2^53 takes the BigInt slow path. That is new: today it deopts. It switches to a BigInt version of the same block, so a long-running integer loop does not lose its compiled speed.
- `//` and `%` follow Python, and division by zero deopts so the interpreter raises.
- `float64` results that are not finite deopt so NumPy's warnings appear. A Python `float` gives inf without a warning, and that path is compiled.

### 4.2 MATLAB

- **Default class double.** A number is `f64`. Integer classes (`int8`…`uint64`) are fixed-width with MATLAB's rules: round half away from zero, saturate, NaN converts to 0 (`lib/_matlab.py:473`). Every integer op is compiled with saturation, and nothing deopts on overflow, because MATLAB does not raise there.
- **1-based, column-major.** The runtime stores an m×n MATLAB array as a NumPy array of shape (n, m) in C order (`_matlab.py:1-22`), so element (i, j) is `buf[(j−1)·m + (i−1)]`. The lowering does that arithmetic.
- **Implicit expansion** is `broadcast`, which NumPy already implements for the reversed axes.
- **Growth on assignment** (`a(end+1) = x`) is an amortised `store` with capacity, doubled on overflow and trimmed at function exit (the §7.3 default).
- **Copy on assignment.** Assignment copies (`cp`, `_matlab.py:1770`). The lowering inserts `copy` and escape analysis removes the copies it can prove unshared.
- **Logical indexing** `a(a > 0)` is `gather` with a mask.

### 4.3 R

- **NA.** The interpreter is the oracle, so the IR models NA as Rill does (`lib/_rill/values.py`: NA is `None` in a vector's data, in every type, "not a NaN payload, which the runtime doesn't keep in every state"). An `na<t>` value is a `t` plus a missing flag, and an `na<t>` array carries a missing mask per element. NaN stays a plain float NaN, so `is.na` and `is.nan` differ exactly as in Rill. (R's `NA_integer_` is −2^31, inside int32 but excluded from valid values; the mask makes that irrelevant here.) Every arithmetic op propagates the flag per the contract. The cost is one flag test per op, and only for types that can be NA.
- **Integer overflow** gives NA with a warning. Warnings are output (§3.2), so an overflow deopts and the interpreter both warns and produces NA.
- **Recycling.** `x + y` with lengths m and n recycles the shorter. The lowering emits `broadcast` with a modulo index, and a deopt when the lengths do not divide (R warns).
- **Copy on modify.** Rill's sticky "named" rule (`design/rill.md` §8.3): a value is mutable in place only if fresh and bound to one name. Compiled code receives only unshared arguments as mutable. Anything shared gets an IR `copy` at its first `store`, and the store log covers the rest.
- **1-based, `x[0]` is empty, `x[-i]` excludes.** `x[0]` and negative indices are refusals in phase 3. Plain positive scalar indices are compiled.
- **Attributes** (`names`, `dim`, `class`). A function whose arguments carry a `class` attribute is not compiled; S3 dispatch is interpretive. `dim` is read into the array's shape.

### 4.4 Sage and Magma integers

Both use Python ints (number or BigInt).

**The fast path.** `int` ops compile as `i53` with checked `addc/subc/mulc`. The check is on the double result: `Math.abs(r) <= 2^53−1` is sound for `+`, `−` and `*` of `i53` values, because IEEE rounding is monotone (a true result past the bound cannot round back inside it); no wrapped-integer check is used. On overflow they jump to the same block compiled for BigInt. That is a second copy of the loop, entered with the current values. It is not a deopt, because the result is exact either way, and it is what keeps integer-heavy number theory loops fast until the numbers get big.

**Integer semantics.**
- Sage's `/` on integers gives a rational: `sagediv` with two `int`s is `callRuntime` (`QQ`), never float division.
- Sage's `^` is `pow`.
- `%` and `//` follow Python's floor rules in both modes.
- Magma's `div` and `mod` floor toward −∞, as Python does.

**Not compiled.** `IntegerMod`, `RR`/`RealField(p)` and polynomials are `opaque`. A loop over them is not worth compiling; its work is in the engines already.

## 5. Differential testing

One harness, five language adapters. For each case:
- run the function interpreted;
- run it compiled;
- compare the results exactly: values bit for bit (signed zero and NaN payloads included), result types, the printed output, the final state of argument arrays, and the RNG state after the call;
- compare raised errors by type and message.

Inputs come from three sources:
- **The contract table.** Each row has its edge values: overflow boundaries, NaN, −0.0, NA, empty arrays, 0-length ranges.
- **A seeded random program generator per language** over the compilable subset (loops, indexing, arithmetic). It runs thousands of programs in CI's long tier and a few hundred in the PR tier.
- **The language's existing corpus:** MATLAB examples and the numbl tests, Rill's oracle cases, the Magma and Sage doctests. Each function in a corpus file is run with the JIT forced on.

**Deopt coverage.** For every `deopt(reason)` site, the harness has a case that reaches it, and checks that the result equals the interpreter's after rollback (arrays and RNG restored).

**Oracles.** The interpreter is the oracle for the JIT. The language references (CPython/NumPy, MATLAB via its existing recorded outputs, R 4.5.3, Sage 10.10, Magma's recorded outputs) remain the oracles for the interpreter, as now. The JIT never introduces its own reference.

**Gate.** A compiled function that disagrees with the interpreter on any harness case is a bug in the JIT, never a "known deviation".

## 6. Phases and estimates

Estimates are in agent-days of focused work, review rounds included. They assume the review lanes stay as they are (engine, tests, Codex).

| phase | scope | estimate | exit criterion |
|---|---|---|---|
| **1. IR and Python** | The IR, inference, rollback and JS backend, then the prototype re-hosted on them. Behaviour as in the prototype, plus the BigInt slow path and slices. | 8-12 | On the prototype's tests, results bit-identical to the interpreter's (values, types and representations). The benchmark at least as fast as the prototype in paired runs on the same host (median of 7, as `bench/njit/README.md`, which records the machine). Harness adapter for Python green over 10 000 generated programs. |
| **2. MATLAB, automatic** | Lowering from the MATLAB AST, the MATLAB contract (double, integer classes, 1-based, implicit expansion, copy on assignment), automatic compilation of function files, amortised growth (§7.3). `mtimes` via `callRuntime`. | 10-15 | A set of MATLAB loop benchmarks (to be chosen from the numbl corpus) at least 5× faster. Every numbl corpus function unchanged with the JIT forced on. |
| **3. R** | Lowering from Rill's language objects, the NA and recycling contract, copy-on-modify through Rill's named bits, automatic compilation of guarded closures. | 12-18 | R loop benchmarks at least 5× faster. Rill's oracle suite unchanged with the JIT on. |
| **4. Sage and Magma integers** | Checked `i53` with the BigInt block, Sage's `sagediv`/`sagepow`, Magma lowered from its emitted Python. | 6-9 | Integer loop benchmarks (e.g. a sum of `gcd`, a Collatz count) at least 5× faster below 2^53 and no slower above. Sage and Magma doctests unchanged with the JIT on. |
| **5. Wasm backend** | Per kernel class, only where the §3.3 measurement shows it wins. | — | the measurement first |

That is about 36-54 agent-days for phases 1-4. Each phase lands as small PRs (IR, inference, codegen, rollback, then each lowering), each through the normal lanes, so the work can be paused after any phase with something useful merged.

## 7. Open questions, with recommended defaults

Each question has a recommended default, which applies unless William overrides it.

1. **Bit-for-bit floats.** `exp`, `log` and the trigonometric functions must call the runtime's own kernels (`crmath.ts`), never `Math.*`, which would give "close enough" answers. *Default (recommended): always the runtime's kernels; the harness compares bits.*
2. **Rollback for R environments.** R closures can modify enclosing environments (`<<-`). *Default (recommended): refuse closures that write an enclosing environment (or call `assign`) in phase 3; add an environment undo log only if the refusal rate on real R code shows it is needed.*
3. **MATLAB growth in loops** (`a(end+1) = x`) is very common in student code. *Default (recommended): include amortised growth (a capacity, doubled on overflow, trimmed at function exit) in phase 2, since without it the speed-up misses the code we most want to make faster.*
4. **Compile cost in the browser** under automatic compilation (MATLAB, R, Magma). *Default (recommended): a per-session budget of compile time (100 ms by default, configurable), with no automatic compiles past it; `_njit.report()` and a status-line count show what was compiled and refused.*
5. **Magma without an AST.** Lowering from the emitted Python ties the JIT to the translator's text. A translator change can refuse more code, but never miscompile, because of the harness. *Default (recommended): accept that for phase 4; the AST refactor stays a separate, later piece of work.*
6. **Where the R lowering runs.** *Default (recommended): build the IR in Python, next to Rill's parser, and hand it to the TS compiler as plain data. It keeps R's parse and its guards in one place.*

## 8. Not in scope

- Parallel `prange` (still runs on one thread)
- GPU targets
- numba's `vectorize`/`cfunc`/`cuda`
- caching compiled code across sessions (`cache=True` stays ignored)
- compiling code that prints or that takes Python objects other than numbers, arrays and tuples
