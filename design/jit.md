# A cross-language JIT: one typed IR for every mode

*Status: approved by William, Dec 8 2026, 2:00 PM PST ("Yes, let's definitely do it this way up front."), with his answers to the open questions at 2:14 PM PST (§7) and "always be explicit" at 2:28 PM PST (§3.5, §3.6). Implementation starts with phase 1 (§6); the review lanes are ENGINE and Codex.*

## In plain words

The `njit-prototype` branch shows that a numba-style compiler pays off in Sagebrush. It compiles a decorated Python function to typed JavaScript, and a NumPy-heavy loop runs in 3.8 µs per iteration, against 36 µs on CPython 3.14 and 21 µs on our own runtime without the compiler (`bench/njit/README.md`). William wants that speed for every mode, not just Python, so this design does the job once for all of them:

- Each language lowers its hot code to one small **typed IR**.
- **One** type inference, **one** deoptimisation (rollback) model and **one** code generator (JavaScript now, WebAssembly later) serve all five modes.
- What differs between languages lives in two places: the lowering, and a per-language **semantic contract** that says exactly which source behaviour each IR operation stands for. The contract also says when the compiled code must give up and let the interpreter run.
- Correctness rule: compiled code either gives the interpreter's result, bit for bit, or deopts and lets the interpreter run from the call's start. It is never "close enough". Each language has a **differential harness**, and a missing contract case is a deopt, never a guess.

Compiling is always explicit, for good: the user asks for it (a decorator in Python and Sage, a marker in MATLAB and R, §3.5), and nothing ever compiles on its own. What makes the markers easy to find instead is §3.6: docs with timings, a notebook hint that explains the marker and never compiles by itself, and llms.txt for agents. The order: the IR and Python first, re-hosting the prototype. MATLAB second. R third. Sage's integer paths fourth. Magma follows once it has its own syntax tree; the front-end interface is open so it slots in then (§2.2).

The files involved today (none of them change until this design is cleared):

- **`src/njit.ts`** (prototype branch, 1857 lines): inference and JS emission straight from the Python AST, with no IR; the dispatcher; rollback.
- **`optional/numba/py/numba/__init__.py`**: the `@njit`/`@jit` shim that calls `_njit.dispatcher`.
- **`src/parse.ts`, `pyparse/src`**: the CPython 3.14 grammar in TypeScript (the Python and Sage frontends).
- **`src/matlab.ts`**: the MATLAB parser and AST (`Expr` and `Stmt` unions, l. 278-310) and the translator to Python (`matlabToPython`).
- **`src/magma.ts`**: a recursive-descent translator that writes Python text directly. It has no AST.
- **`lib/_rill/parse.py`, `eval.py`, `values.py`**: R's parser, its tree-walking evaluator and its value model.
- **`src/runtime/interrupt.ts`**: the shared interrupt word `INTR` that compiled loops poll.

## William's decision (Dec 8 2026, 2:00 PM PST, relayed by the coordinator)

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

**`callRuntime` is side-effecting unless listed pure.** A `callRuntime` reaches arbitrary interpreter code (a user function, an `opaque` method, `np.random.*`, a list `append`), which can mutate what the store log and RNG snapshots do not cover. So each contract lists its **pure targets** (e.g. `mtimes`, `QQ` construction, the NumPy reductions), and a `callRuntime` to anything else is a commit point (§3.2), or refused. The compiler never infers purity. **Purity is per call site, with conditions**, because a target's effects depend on its arguments: an entry in the table lists the conditions under which that target is pure. For the NumPy reductions those are no `out=` or `where=` argument (`np.sum(a, out=a[:1].reshape(()))` writes into `a`) and no argument that can make it warn (the warning is output). A call site that cannot be shown to meet them statically is treated as side-effecting.

**Values leaving compiled code are re-boxed.** Returns, stores into `opaque` or language containers, and the arguments of a `callRuntime` all go through one `box(t)` that restores the runtime's canonical form (§1): an `int` is a JS number up to ±(2^53−1) and a BigInt only beyond it (a BigInt that fits is converted back), and an integral or −0.0 `float` becomes a `FloatBox`. Inside compiled code any representation is allowed; at an exit only the canonical one. Two further rules hold the boundary:
- **An `int` is never −0.** JS multiplies `-3 * 0` to −0, which a later `float()` would show as `-0.0` (CPython gives `+0.0`). Every integer op normalises a zero result, and so does `box(int)`.
- **NaN payloads.** The runtime keeps a NaN's payload bits in a `FloatBox`, as CPython keeps them in a float; JS arithmetic does not. Unboxing a float whose NaN has a non-canonical payload deopts, so compiled code never holds such a value and never loses its bits. The harness compares result types and representations (§5).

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
  - `end` to the extent it means at its position: with one subscript, `numel(a)`; at the last of n > 1 subscripts, the product of the remaining dimensions; otherwise `size(a, k)`. So `A(end)` and `A(end, 1)` differ, as in MATLAB. The lowering knows each `end`'s position and its subscript count;
  - `.*` `./` `+` `-` to `broadcast`;
  - `*` on two scalars to `mul`, and on matrices to `callRuntime(mtimes)` for now.

  Name resolution is static inside function files (`matlab.ts` header), so a function body can be lowered; top-level scripts, whose names resolve dynamically, are not compiled.
- **R.** From Rill's language objects (`Lang`, `Sym`, constant `RVector`s), which `lib/_rill/parse.py` produces. The lowering runs in Python and passes the IR to the TS compiler as plain data (JSON-shaped, built on the JS side so no copy is needed). `for`, `while`, `if`, `{` and `<-` are calls in R's model, and are recognised only while `for`, `if`, `<-` and the rest are bound to the base functions (a guard, as for Python's globals). R can rebind `if`; Rill must deopt if anyone has.
- **Magma: later, after it has its own syntax tree.** `src/magma.ts` writes Python text straight from the parser and has no AST. William's ruling (Dec 8): no Magma JIT from the translated Python; Magma gets a JIT only once it has its own syntax tree and parser. So nothing in phases 1-4 lowers Magma. The design stays open for it ("design with the ability to grow"): a front end is any module that turns its language's syntax tree into IR through the `Builder`, names its contract, and lists its pure `callRuntime` targets and its explicit-compile marker. Nothing in the IR, inference, rollback or code generation is specific to the four languages lowered first, so a Magma front end needs only its lowering and its contract (§4.4).

**The front-end interface.** Each language provides:
- a lowering, from its syntax tree to `Fn`;
- a `Contract`: each op's result type, joins, pure `callRuntime` targets, box rules;
- its explicit-compile marker (§3.5);
- a harness adapter (§5).

That is the whole surface. A new language, or a new syntax tree for an existing one, plugs in there without touching the shared middle.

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

**Rollback spans the whole compiled call tree.** A direct call to another compiled function shares its caller's rollback context: the callee's store-log entries and RNG snapshots stay in the caller's log after the callee returns, and a commit point reached in the callee is a commit point for every caller up the tree. A deopt anywhere then undoes everything since the outermost compiled entry, once, and the interpreter re-runs from there.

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

*A proposal to compile hot functions without a marker, behind a switch that is off, is in `design/jit-auto.md`, with its costs. Until William decides on it, this section holds.*

**Only when asked, in every language, always.** William's ruling (Dec 8): "I'm not at all sure we should automatically compile anything... we aren't trying to build julia. It seems like the answer DEPENDS on the cost." And at 2:28 PM PST: "we should make it 'always be explicit'". So nothing compiles automatically, now or later. The user marks what to compile:

- **Python and Sage:** `@njit` / `@jit` (numba's decorators, which `optional/numba` already provides). numba stays the primary compatibility target: its decorator, its flags (`fastmath`, §4.1) and its refusal behaviour.
- **MATLAB:** a pragma comment on the function's first line, `%#jit`, in the spirit of MATLAB Coder's `%#codegen`. MATLAB ignores it, so the file still runs unchanged in MATLAB. Specialisation is per argument classes and ranks, not sizes, which would recompile per size.
- **R:** a wrapper, `f <- jit(function(x) ...)`, in the spirit of R's own `compiler::cmpfun`. Only closures whose body passes the guard check (§2.2) compile; others run as written, with the reason in the report.

Each specialisation is compiled on its first call with a new signature. A refusal is cached per signature, so it costs nothing the second time. The compile report (`_njit.report()` and its counterparts) lists what was compiled and what was refused, and why.

A cheap static cost model still declines a marked function with no loop, or whose loops are mostly `callRuntime`, and says so in the report.

### 3.6 Discoverability

Because compiling is never automatic, people (and agents) have to know the markers exist. Three things make them findable. None of them compiles anything.

1. **Docs for each language, with timings.** One page per language: how to mark a function (`@njit` in Python and Sage, `%#jit` in MATLAB, `jit()` in R), what compiles and what is refused, how to read the compile report, and `fastmath`. Each page has before/after timings of a few loops, measured as in `bench/njit/README.md` (paired runs, median of 7, machine recorded), not quoted from elsewhere. Each page ships with its language's phase.
2. **A hint in the notebook.** When a cell has run for a long time (a threshold, a few seconds, to be tuned) and its code contains a loop the compiler could take, a small clickable hint appears by the cell. A cheap static check decides "could take": a function or loop in a language with a front end, using only the ops its contract models, the same check as the cost model above. The hint explains how to mark the code. Clicking it opens the language's doc page, or offers to insert the marker as an ordinary visible edit that the user accepts or not. It never compiles anything, never edits without that acceptance, and never reruns the cell itself. The hint is a UX change, so its exact look goes to William for a quick look when it is built. It ships after phase 1's Python front end, which is the first language it can point at; MATLAB and R hints come with their phases.
3. **llms.txt and the agent docs.** `web/llms.txt` and the docs for agents explain the markers: what to mark (a hot loop over numbers and arrays), what is refused, and how to check the compile report. Then an agent writing or speeding up code uses them on hot loops. Each language's entry ships with its phase.

## 4. Per-language semantic contracts

A contract is a table, one row per IR operation per language: the exact result type, the exact value (including signed zero, NaN and overflow), the error cases, and which of those the compiled code handles and which it deopts on. It is written down first and tested by the harness (§5).

### 4.1 Python and NumPy

The prototype's rules:
- `int` overflow past 2^53 takes the BigInt slow path. That is new: today it deopts. It switches to a BigInt version of the same block, so a long-running integer loop does not lose its compiled speed.
- `//` and `%` follow Python, and division by zero deopts so the interpreter raises.
- `float64` results that are not finite deopt so NumPy's warnings appear. A Python `float` gives inf without a warning, and that path is compiled.
- **Floats are bit-identical by default.** `exp`, `log`, the trigonometric functions and the rest call the runtime's own kernels (`crmath.ts`), and arithmetic is evaluated in source order.
- **Opt-in flexible floats: `@njit(fastmath=True)`**, numba's flag and default off. With it the code may call the browser's `Math.*` and reassociate sums and products (for instance a reduction in a different order). **Results may then differ** from the interpreter's and from run to run across browsers. Usually only in the last bits, but not always. When terms cancel, a reordered sum can lose every correct digit: `(x + y) + z` with `(x, y, z) = (1e16, -1e16, 1.0)` is `1.0` in source order and `0.0` as `x + (y + z)`. The error is bounded relative to the size of the terms, not of the result, so the relative error of the result has no bound. Reordering can also overflow or underflow where source order does not (`(1e308 + 1e308) - 1e308` is inf, `1e308 + (1e308 - 1e308)` is 1e308). The documentation and the compile report say all of this, not just "the last bits". MATLAB and R get the same option through their markers (`%#jit fastmath`, `jit(f, fastmath = TRUE)`). The differential harness checks fastmath code by the rules below instead of bits, and only fastmath code. The rules are implemented in the harness (§5), with fastmath itself.
  - **Sums and products.** The compiled run records the terms tᵢ of each reassociated sum or product. The harness computes the exact sum or product of those terms, and Σ|tᵢ|, in rational arithmetic, so neither overflows. It accepts a compiled sum within γₙ₋₁·Σ|tᵢ| of the exact sum, and a compiled product within a relative γₙ₋₁ of the exact product. Here γₖ = k·u/(1 − k·u), and u is the unit roundoff of the format the arithmetic is done in: 2⁻⁵³ for float64, 2⁻²⁴ for float32. These are the error bounds of recursive summation in any order and of a product of n factors (Higham, *Accuracy and Stability of Numerical Algorithms*, §4.2 and §3.1). The reference is the exact value, not the interpreter's result. So a reordering that is more accurate than source order is accepted, for example one that is finite where source order overflows. Source order meets the same bound, so the two orders can differ by up to 2·γₙ₋₁·Σ|tᵢ|. For float64 `(1e16, -1e16, 1.0)` that is about 8.9, and the difference is 1. For float32 `(16777216, 1, 1)` it is about 4.0, and the difference is 2.
  - **Overflow and underflow.** The bounds above hold only without overflow and, for products, without underflow, so those cases deopt. A reassociated sum or product whose result is inf or NaN deopts, and the interpreter computes it in source order. An overflow in a partial result always leaves the final result inf or NaN, so checking the result is enough. A reassociated product also deopts when a partial product of nonzero factors falls below the smallest normal number (2⁻¹⁰²² for float64, 2⁻¹²⁶ for float32). Sums need no underflow check, because an addition that underflows is exact. So `x + (y + z)` with `(x, y, z) = (-1e308, 1e308, 1e308)` overflows, deopts and gives the interpreter's `1e308`. `x * (y * z)` with `(1e200, 1e-200, 1e-200)` underflows in `y * z`, deopts and gives `1e-200`.
  - **Exact uses of a reassociated value.** A comparison, a branch, a conversion to int, an index or a printed float can turn an in-bound difference into a different exact result. With `(x, y, z) = (2**53, 1.0, 1.0)`, `((x + y) + z) > x` is `False` and `(x + (y + z)) > x` is `True`. The harness records each such use of a reassociated value in both runs. If an outcome differs from the interpreter's, the harness accepts it only when the interpreter's value is within the difference the two orders may have of the compiled one: 2·γₙ₋₁·Σ|tᵢ| for a sum, and a relative 2·γₙ₋₁ for a product. The case then stops there, because the runs have taken different paths and later results are not comparable. Printed floats that come from reassociated values are compared as values within the bound, not as text. Any other difference is a JIT bug, as in §5.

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
- **Recycling.** `x + y` with lengths m and n recycles the shorter. The lowering emits `broadcast` with a modulo index only for plain vectors, without a `dim` attribute. With a `dim` on either side, R's attribute rules apply (e.g. `matrix(1L, 1, 1) + 1:2` gives `2 3` with a deprecation warning), so that is a `callRuntime` in phase 3. Any case in which R warns (lengths that do not divide, the deprecated array recycling) deopts, so the interpreter warns.
- **Promises.** R's arguments are lazy, and forcing one can raise or print. A compiled closure is specialised only on arguments that are already values when it is called (constants, or promises the caller has forced). An unforced promise is passed as `opaque`, and forcing it is `callRuntime(force)`, a commit point (§3.2) that runs at the same place the interpreter would force it. An argument the body never uses is never forced.
- **Copy on modify.** Rill's sticky "named" rule (`design/rill.md` §8.3): a value is mutable in place only if fresh and bound to one name. Compiled code receives only unshared arguments as mutable. Anything shared gets an IR `copy` at its first `store`, and the store log covers the rest.
- **1-based, `x[0]` is empty, `x[-i]` excludes.** `x[0]` and negative indices are refusals in phase 3. Plain positive scalar indices are compiled.
- **Attributes** (`names`, `dim`, `class`). A function whose arguments carry a `class` attribute is not compiled; S3 dispatch is interpretive. `dim` is read into the array's shape.

### 4.4 Sage integers (and Magma's, once it has a front end)

Sage's integers are Python ints (number or BigInt), and so are Magma's in its runtime. The rules below are written for both, so that a Magma front end (§2.2) can reuse them unchanged when it comes.

**The fast path.** `int` ops compile as `i53` with checked `addc/subc/mulc`. The check is on the double result: `Math.abs(r) <= 2^53−1` is sound for `+`, `−` and `*` of `i53` values, because IEEE rounding is monotone (a true result past the bound cannot round back inside it); no wrapped-integer check is used. On overflow, control goes to the overflow block, which **resumes at the failing operation**: it recomputes that one op in BigInt from its original operands (all defined before it, §2.1) and continues the BigInt copy of the rest of the computation from there. Nothing before the op, such as a store earlier in the same block, runs twice. It is not a deopt, because the result is exact either way, and it is what keeps integer-heavy number theory loops fast until the numbers get big.

**Integer semantics.**
- Sage's `/` on integers gives a rational: `sagediv` with two `int`s is `callRuntime` (`QQ`), never float division.
- Sage's `^` (`sagepow`) on integers compiles as integer `pow` only with a constant non-negative exponent. Otherwise it is `callRuntime(sagepow)`, because `2^(-1)` is the rational `1/2`, never the float `0.5`.
- `%` and `//` follow Python's floor rules in both modes.
- Magma's `div` and `mod` floor toward −∞, as Python does.

**As built.** The overflow block is the wide copy of the whole function that Python's ints already have (§4.1), entered at the failing operation. What Sage adds:
- *Whole Rationals.* `n/2` is in $\mathbb{Q}$ even when it is whole, and Sage loops are written with it (`n = n/2 if n % 2 == 0 else 3*n + 1`). So a whole Rational has a type of its own, `int:qq` (`src/jit/contract-sage.ts`): held as its numerator and boxed as the Rational, with $\mathbb{Q}$'s rules (`+`, `-`, `*`, `/`, `//` stay in $\mathbb{Q}$, `%` gives an int). A variable that is an int on one path and a Rational on another is a union of the two. `/` has a type for each pair of its operands' types, so where a variable is an int on one path and a float on another, `x/2` is exact on the first. A quotient that is not whole undoes the call.
- *Rounded quotients.* `floor(a/b)`, `ceil(a/b)` and `int(a/b)` of integers need no whole quotient.
- *Powers.* An exponent that is not a constant is compiled where it is not negative; a negative one undoes the call.
- *Sage's names.* `src/jit/sage.ts` lists the functions of integers (`gcd`, `is_prime`, `valuation`, ...), an integer's methods, and what a `for` loop can go through (`[a..b]`, `srange`, `prime_range`, `divisors`). Each is recognised by identity and has a result type that is checked at run time. Ten have a kernel on plain numbers. A kernel that does not take its arguments hands them to the library's function.

**Not compiled.** `IntegerMod`, `RR`/`RealField(p)` and polynomials are `opaque`. A loop over them is not worth compiling; its work is in the engines already.

## 5. Differential testing

One harness, five language adapters. For each case:
- run the function interpreted;
- run it compiled;
- compare the results exactly: values bit for bit (signed zero and NaN payloads included; fastmath code by the rules of §4.1 instead), result types, the printed output, the final state of argument arrays, and the RNG state after the call;
- compare raised errors by type and message.

Inputs come from three sources:
- **The contract table.** Each row has its edge values: overflow boundaries, NaN, −0.0, NA, empty arrays, 0-length ranges.
- **A seeded random program generator per language** over the compilable subset (loops, indexing, arithmetic). It runs thousands of programs in CI's long tier and a few hundred in the PR tier.
- **The language's existing corpus:** MATLAB examples and the numbl tests, Rill's oracle cases, the Sage doctests (and Magma's, once it has a front end). For the harness every function in a corpus file is marked for compiling. The harness forces what users would mark.

**Deopt coverage.** For every `deopt(reason)` site, the harness has a case that reaches it, and checks that the result equals the interpreter's after rollback (arrays and RNG restored).

**Oracles.** The interpreter is the oracle for the JIT. The language references (CPython/NumPy, MATLAB via its existing recorded outputs, R 4.5.3, Sage 10.10, Magma's recorded outputs) remain the oracles for the interpreter, as now. The JIT never introduces its own reference.

**Aliasing after the return.** Where the interpreter returns a view (`a[1:]`), the compiled code returns a view of the same buffer, never a copy. The harness checks it: after the call it writes into every element of each returned array, one element at a time, each time a value of the array's dtype that differs from the cell's current value (for a Boolean cell, its negation), and after each write compares every returned array and every argument array with the interpreter's after the same write. Writing every element, not a sample such as the first or the endpoints, is what reaches the cells two results share: for `b = a.copy(); return b[:2], b[1:]`, writing `9` into `x[1]` of the first result must show `9` at `y[0]` of the second, while the argument stays `[1, 2, 3]` either way; and for `b = a.copy(); return b[:2, 1:], b[1:, :2]` with `a = np.arange(1., 10.).reshape(3, 3)`, the shared cell `b[1, 1]` is interior to both results (neither one's first nor last element), and writing `9` into `x[1, 0]` must show `9` at `y[0, 1]`. Both are harness cases.

**Gate.** A compiled function that disagrees with the interpreter on any harness case is a bug in the JIT, never a "known deviation". The only exception is fastmath code, whose differences §4.1 bounds.

## 6. Phases and estimates

Estimates are in agent-days of focused work, review rounds included. They assume the review lanes stay as they are (engine, tests, Codex).

| phase | scope | estimate | exit criterion |
|---|---|---|---|
| **1. IR and Python** | The IR, inference, rollback and JS backend, then the prototype re-hosted on them. Behaviour as in the prototype, plus the BigInt slow path and slices. The Python doc page with timings, and the llms.txt entry (§3.6); then the notebook hint. | 9-14 | On the prototype's tests, results bit-identical to the interpreter's (values, types and representations). The benchmark at least as fast as the prototype in paired runs on the same host (median of 7, as `bench/njit/README.md`, which records the machine). Harness adapter for Python green over 10 000 generated programs. |
| **2. MATLAB** | Lowering from the MATLAB AST, the MATLAB contract (double, integer classes, 1-based, implicit expansion, copy on assignment), the `%#jit` marker, amortised growth (§7.3). `mtimes` via `callRuntime`. Its doc page, llms.txt entry and hint (§3.6). | 10-15 | A set of MATLAB loop benchmarks (to be chosen from the numbl corpus) at least 5× faster. Every numbl corpus function unchanged with the JIT forced on. |
| **3. R** | Lowering from Rill's language objects, the NA and recycling contract, copy-on-modify through Rill's named bits, the `jit()` wrapper for guarded closures. Its doc page, llms.txt entry and hint (§3.6). | 12-18 | R loop benchmarks at least 5× faster. Rill's oracle suite unchanged with the JIT on. |
| **4. Sage integers** | Checked `i53` with the BigInt block, Sage's `sagediv`/`sagepow`. | 5-8 | Integer loop benchmarks (e.g. a sum of `gcd`, a Collatz count) at least 5× faster below 2^53 and no slower above. Sage doctests unchanged with the JIT on. |
| **Magma** | After Magma has its own syntax tree and parser (separate work): its lowering and contract through the front-end interface (§2.2), reusing §4.4. | — | — |
| **5. Wasm backend** | Per kernel class, only where the §3.3 measurement shows it wins. | — | the measurement first |

That is about 36-55 agent-days for phases 1-4 (the notebook hint is the 1-2 days added to phase 1; each later phase's docs are in its estimate). Each phase lands as small PRs (IR, inference, codegen, rollback, then each lowering), each through the normal lanes, so the work can be paused after any phase with something useful merged.

## 7. William's answers to the open questions (Dec 8 2026, 2:14 PM PST, relayed by the coordinator)

1. **Floats.** Bit-identical by default: the runtime's own kernels, never `Math.*`. A default-off opt-in for flexible floats, `@njit(fastmath=True)` as in numba, may use the browser's `Math.*` and reassociation, and is documented to differ from the default results: usually in the last bits, by much more when terms cancel (§4.1).
2. **R's `<<-` and `assign`.** Refused: such a closure runs in the interpreter (phase 3). An environment undo log is added only if real R code shows the refusals matter.
3. **MATLAB `a(end+1) = x`.** "Probably yes": amortised growth (a capacity, doubled on overflow, trimmed at function exit) is in phase 2.
4. **Compile cost and automatic compilation.** No automatic compiling in any language: compiling is explicit, with a decorator, pragma or wrapper (§3.5). At 2:28 PM PST William made that permanent: "we should make it 'always be explicit'". Automatic compiling is not a later option. Discoverability takes its place (§3.6): docs with timings, a notebook hint that explains the marker, and llms.txt for agents. The compile report stays, for explicit compiles.
5. **Magma.** No JIT from the translated Python. Magma gets a JIT after it has its own syntax tree and parser, and the front-end interface (§2.2) is designed so it slots in then.
6. **Where the R lowering runs** (an engineering call). In Python, next to Rill's parser, because that keeps R's parse and the guards on rebound `if`/`for`/`<-` in one place, with no second R object model in TS.

## 8. Related work

- **numba** is the primary compatibility target: its decorators, flags and refusal behaviour. The prototype already sits behind `optional/numba`'s `@njit`. Python users who know numba should find the same code compiling here, with the same `fastmath` meaning.
- **Mojo** (Modular), open source with its compiler since August 2026 at https://github.com/modular/modular, under the Apache License v2.0 with LLVM Exceptions (Mojo and its compiler; part of MAX has a separate licence). It is a language with Python-like syntax plus typed `fn` functions and `struct` types, compiled ahead of time for CPUs and GPUs.
  - **What we might borrow:** the idea of explicitly typed functions as the unit of compilation (our explicit markers, with optional argument annotations as "explicit user assumptions", in William's words), and a GPU path later, through the same IR.
  - Any idea taken is credited here. Any code read is read under its licence and credited in the file, as with other permissive sources. Its language docs (mojolang.org) are the reference, not its compiler source, unless a specific need arises.
- **Julia** is the counter-example William named: automatic whole-program compilation, with compile pauses. We compile only what is marked, so there are no pauses the user did not ask for.

## 9. Not in scope

- automatic compiling of any kind, now or later (§3.5); the notebook hint (§3.6) only explains the marker

- Parallel `prange` (still runs on one thread)
- GPU targets
- numba's `vectorize`/`cfunc`/`cuda`
- caching compiled code across sessions (`cache=True` stays ignored)
- compiling code that prints or that takes Python objects other than numbers, arrays and tuples
