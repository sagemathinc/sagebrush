# odeint: compiling a Python right-hand side into a register program (spec, step 5 of #4280)

Status: spec for review, **revision 2** (Dec 6, 2026). Owner: ode2. Author: Codex. Target: merged by **Dec 20**, in
parallel with steps 3-4 (`odeint-runtime-core.md`, "RC" below). Parent: `odeint-lsoda.md` (revision 4), section 10.
Source read: master c00bbff8. Revision 1's measurements were taken on the CLI of master-now 5147cb7a, on the shared
16-vCPU host (load average 15-39), best of 5. Prototype scripts: `bench/odeint/trace_*.{py,mjs,cjs}`.

## Revision 2

| review item | what changed | where |
|---|---|---|
| engine review: APPROVED the `$src` stamp, with 6 conditions | Folded in as requirements R1-R6: `jsName` allocated before compiling in `loader.exec`; `recordSource` never on cached or precompiled paths; `transform` is a module-level function; no source text in bail reasons; one shared lambda-ordinal walker, with tests; a test that `$src` is invisible from Python | 4, 11 |
| numeric review HOLD: in-place changes leave stale constants | **Every folded read is snapshotted by value along its access path**: dict keys, list and tuple items, lengths, ndarray contents (by value, not by version) and defaults. Mutable containers stay allowed but are re-read at each `odeint` call. Containers of any other type bail. | 5 |
| Codex 1: dispatch by dtype and kernel | Each operation is lowered in two steps. First the runtime's own resolver reports the loop dtype, result dtype and kernel. Then an opcode is chosen, and a pair outside the table bails. `np.maximum(k, 1)` with an int `k` resolves to an int64 loop and bails. | 2 |
| Codex 2: a hook-free allowlist | Constants must be of exact types, and folding happens only on exact numeric types. Module attributes are read through `__dict__` only (`__getattr__` is never called). Each allowlisted callable has an exact signature: `out` is refused both positionally and by keyword, as are other keywords not listed. | 3 |
| Codex 3: rebound builtins | Each resolved builtin binding (the builtins namespace, the name, the object's identity) is recorded and re-validated, along with the name's absence from the globals | 5 |
| Codex 4: warnings with a finite result | Only float64 loops and Python-float semantics are lowered. Each opcode lists its warning and exception conditions, all of which have non-finite results under the default error state. Integer loops, which warn on finite wraparound, are never lowered. Every non-finite intermediate deopts (`arctan(1/0)`). A **replay contract** is tested: the value, the warning or exception, one real evaluation, then the real callback for the rest of the solve. | 2, 8, 11 |
| Codex: reconcile the slot with RC section 4 | The object passed to RC's `solve` as `f` is a `Trace`, with `eval(t, y, args, out)`, `fn` and `__call__`. It asks RC for one amendment: `args` is a per-solve Float64Array from `trace.bindArgs`. | 10 |
| #4191 B (PR #4375): `np.float64` scalars about 40× faster | Section 12 is rebuilt. The course Lorenz RHS is now 0.85 µs (CPython 1.14). With B and steps 3-4, F18 projects to **0.65-1.4×** CPython without tracing, and **0.07-0.77×** with it. **Tracing becomes a margin for the Lorenz lab, not a requirement.** It still decides RHSs that use NumPy functions, `np.array` returns or whole-array forms. | 12, 14 |

## 0. Decisions in brief

1. **No user code runs while tracing.** Sagebrush compiles Python to JavaScript (`src/emit.ts`). Calls are direct
   JS calls or per-site caches, and global stores are plain property writes, so no runtime flag can observe them
   (section 4). The tracer **symbolically executes the RHS's syntax tree**, which it gets by re-parsing the source the
   runtime keeps. It accepts a hook-free, allowlisted subset; anything else bails.
2. **The tracer is Python** (`lib/scipy/_odetrace.py`). It folds constants with Python's own operators, and only on
   exact numeric types. For each operation on symbolic values, the **runtime's resolver** reports the dtype and
   kernel, and the tracer picks a typed opcode from that.
3. **The compiled form is a register bytecode run by a TypeScript loop** (`src/runtime/odetrace.ts`). Its opcodes
   call the same functions as the untraced paths.
4. **Deopt:** wherever Python would raise, and on any non-finite intermediate, the call is replayed with the real
   `f`, and the rest of the solve stays untraced. Three validation calls per solve compare the results bit for bit.
5. **One object, two callers:** the Python core, through `Trace.__call__`, and RC's TypeScript loop, through
   `Trace.eval`.

## 1. Scope

**In scope:** `odeint`'s `func`, including `tfirst`, through one wrapper; the runtime pieces; the `Trace` object.

**Out of scope:**
- Jacobians by differentiating the program.
- A wasm or `new Function` backend.
- `solve_ivp` and `ode` (the wrapper is reusable later).
- Complex states and `vectorized`.
- `Dfun`: when it is given, nothing is traced. Revision 4 of the parent accepts `Dfun`, but it is user code that
  could change `f`'s inputs mid-solve.
- Sage-mode scripts.
- In v1 these bail: `@`, `np.dot`, `sum` (their summation order isn't pinned yet), and arrays of more than 63
  elements.

**RHS forms in the course corpus** (every `odeint`, `solve_ivp` and delay-helper call across courses A, B and C: 22
distinct right-hand sides, reproduced generically in 11.3):

| form | v1 |
|---|---|
| the state unpacked into names; `state[0]` with a constant index | traced |
| list returns (every `odeint` RHS); tuple or `np.array([...])` returns (textbook style) | traced |
| globals read as constants (rates, a global 2-D array's `A[0, 0]`, a global equilibrium) | traced; re-validated by value |
| `args`: one to five scalars, floats and ints (`args=(28,)`, `args=(n,)` with `n = 2` or `9`) | inputs |
| defaults: literals (`s=10`, `b=8/3`) and from a global (`w_value=w`) | constants |
| `np.float64 ** int` (`G**n`, `E**2`, `G**10`), int and float literals mixed with `np.float64` | float64 loops |
| whole-array arithmetic on a one-element state (`X**2 / (1 + X**2) - r*X`) | array kernels |
| conditionals on the state or `t` | none in the corpus; bail |
| a delay-equation history lookup (a user object that compares `t` and interpolates) | bail; that helper uses `scipy.integrate.ode` in any case |
| NumPy functions (`np.exp`, `np.sin`) on scalars | **none in any course `odeint` RHS** (this matters for 12) |

## 2. Symbolic values, resolution and lowering

The tracer never hands tracer objects to user code. It walks `f`'s tree with an environment of:
- `Const(obj)`: an object of an **allowed exact type** (section 3);
- `Sym(reg, ty)`: a double register, with `ty` one of `FLOAT` (a Python float), `F64` (an `np.float64`) or `INT` (a
  Python int input, held exactly as a double; `bindArgs` checks `|v| <= 2**53`);
- `SArr(items, fresh)`: a 1-D float64 array of at most 63 elements;
- `SSeq(kind, items, fresh)`: a list or tuple. `fresh` means it was created by this trace.

**Inputs:** `y` is an `SArr` of `n` `Sym(F64)`, `t` is a `Sym(FLOAT)`, and each scalar arg is a `Sym`, by exact
type: `float` → `FLOAT`, `int` → `INT`, `np.float64` → `F64`. Any other arg type bails, including `bool`, ndarray,
`np.int64` and subclasses.

**When every operand is a `Const`:** if all are of exact types in {`int`, `float`, `np.float64`}, the tracer
evaluates the operation with the real operator or function. That yields a `Const`; if it raises, the trace bails. If
any operand is another type, the trace bails: no folding ever reaches a user `__dunder__`.

**When any operand is a `Sym` or `SArr`, the operation is lowered in two steps.**

1. **Resolve.** Python operators on Python-only operands (`FLOAT`/`INT` with `float`/`int` constants) follow
   `ops.ts`'s float rules. Every other operation goes through `_np.resolve(op, descs)`, a new private runtime function.
   - Each descriptor gives the operand's exact Python type, or its NumPy dtype and size, and whether it is weak (a
     Python scalar).
   - It returns `(loop dtype, result dtype, kernel)`, where the kernel is `add`, `power 2`, `power`, `exp`, ...
   - It is **factored out of the code the untraced path runs**: `binary()`'s type and kernel selection (`resultType`,
     `floatLoop`, `powerExponent`, the int8 and imul cases), `unary()`'s, the `_numpy.binary` scalar branch, and
     #4191 B's fast path in `ops.ts` (PR #4375). The untraced path then calls the same function, so the two can't
     disagree.
2. **Lower.** The tracer maps `(loop, result, kernel)` to an opcode with the table below. **Any pair not in the table
   bails:** int64, int32, bool, float32 and complex loops, `multiply imul`, the wide-integer checks, and an object
   dtype. For example, `np.maximum(k, 1)` with an `INT` `k` resolves to an int64 loop and bails. That is Codex's
   case: its later `**2` wraps, and `*4096` warns with a finite result.

**The opcode table.** Warning and exception conditions are listed under NumPy's default error state:

| semantics (resolved) | opcode | function called | warning/exception conditions | result then |
|---|---|---|---|---|
| float64 loop `add`/`subtract`/`multiply` | `ADD SUB MUL` | IEEE | overflow | `±inf` |
| float64 loop `true_divide` | `DIV` | IEEE | divide by zero, invalid | `±inf`, `nan` |
| float64 loop `power` (scalar, or array with an array exponent) | `NPOW` | `glibcPow` | overflow, divide, invalid | non-finite |
| float64 loop, array `power`, exponent of size 1 | `APOW` | `arrayPow` (`powerExponent` at run time) | as `NPOW` | non-finite |
| float64 `negative`/`absolute` | `NEG`, `ABS` | `-x`, `Math.abs` | none | finite |
| float64 unary function `f` (exp, log, log2, log10, log1p, expm1, sqrt, cbrt, trigonometric, hyperbolic and their inverses) | `NFN1 f` | `NP_UNARY[f]` (`UN[f].f`, or the kernel's `UN_EXPR` where that is what runs) | overflow, divide, invalid | non-finite |
| float64 `arctan2`, `hypot`, `maximum`, `minimum` | `NFN2 f` | `NP_BINARY[f]` | invalid (NaN input) | `nan` |
| Python float `+ - *` (`FLOAT`/`INT`) | `ADD SUB MUL` | IEEE | none raised; inf possible | non-finite |
| Python float `/` | `PDIV` | deopt if the divisor is 0 | `ZeroDivisionError` | deopt |
| Python float `**` | `PPOW` | `floatPowStatus` (`ops.ts`) | `ZeroDivisionError`, `OverflowError`, complex result | deopt |
| `math.f` | `MFN1 f` | `MATH_UNARY[f]` | `ValueError`, `OverflowError` | deopt |
| `float(x)`, `np.float64(x)` | none | type change | none | |

Every NumPy warning condition in the table ends in a non-finite value, and section 8's per-operation check deopts on
it. Underflow is the one condition with a finite result, and it is `ignore` by default; tracing is refused unless
`np.geterr()` is the default (section 8). A new opcode can join the table only with its conditions line and a test.

**Whole-array forms** (`-k*Y`, `Y**2`, `np.exp(Y)`, `Y + Z`) are resolved once as array operations, then expanded
into one opcode per element. Arrays are limited to 63 elements because the runtime switches exp/log/sin/cos to its
wasm kernels at 64 (`UNARY_MIN`).

**Operation order:** opcodes are appended as the tree is evaluated (Python's order, left-associative). There is no
reassociation, no identity removal, and no FMA.

## 3. The trace procedure, the hook-free allowlist, and bail-outs

1. **Get the tree.** `_odetrace.function_ast(f)` returns the `FunctionDef` or `Lambda` as tuples, with each `Name`
   annotated with its scope. If it can't, it returns `None` with a reason.
2. **Check the signature.** `f` takes positional parameters only, and their names must equal
   `f.__code__.co_varnames`.
3. **Statements:** docstring, `Assign` (to a name, to a tuple or list of names, or to a subscript of a fresh
   container with a constant index), `AugAssign` (same targets), `AnnAssign` with a value, `Return` and `Pass`.
   - `If` and `IfExp` are allowed only when their test folds to a `Const`.
   - `For` is allowed over a `Const` `range` or a static sequence, unrolled.
   - Up to 4096 opcodes.
4. **Allowed `Const` types are exact** (`type(x) is T`, never `isinstance`):
   - `int`, `float`, `bool` (control flow only), `np.float64`, `None`;
   - `tuple`, `list` and `dict`, whose keys are all exact `str` or `int`, so no user `__hash__` or `__eq__` runs
     during a lookup;
   - ndarray (exact type, float64 or int64 dtype, at most 4096 elements);
   - module objects (exact `ModuleType`);
   - allowlisted callables.

   Anything else bails when it is read.
5. **Hook-free reads:**
   - **Module attributes** are read only from `m.__dict__`. A name that is absent bails, even if the module defines
     `__getattr__`, which is never called.
   - **Subscripts:** an exact list or tuple with an exact int index; an exact dict as above; an ndarray with int or
     tuple-of-int indices, which gives an `np.float64` or `np.int64` `Const`.
   - **Attributes on `SArr`:** `.shape`, `.size`, `.ndim` and `.T` only.
   - No other attribute read happens, so no property or descriptor ever runs.
6. **Calls are matched by identity against the allowlist, each with an exact signature:**
   - **ufuncs** (section 2's table, and `np.power`, `np.absolute`): exactly `nin` positional arguments, so a
     positional `out` is refused, and **no keywords at all** (`out=`, `where=`, `dtype=`, `casting=` bail).
   - `np.array` and `np.asarray`: one positional argument; `dtype` absent or one of `float`, `np.float64`,
     `"float64"`.
   - `np.zeros`, `np.ones`, `np.zeros_like`: one positional argument, no keywords; the result is a fresh `SArr`.
   - `np.float64(x)`.
   - `math.<f>`: one positional argument.
   - **builtins:** `abs`, `float`, `len`, `range`, `list`, `tuple`, `zip`, `enumerate`, and `pow` with two
     arguments, each with its exact positional arity.
   - **methods:** `SArr.copy`, `ravel`, `flatten`, `reshape(n)` and `tolist`; `append` on a **fresh** list.
   - **Compiled user functions** (with `$src`) are inlined under the same rules, to depth 3.
   - **Anything else bails**, including `print`, `np.random.*`, `time.*`, `next`, user objects (the delay helper's
     history) and methods of non-fresh objects.
7. **The return value** must be a list or tuple of `n` scalars, or an `SArr` of length `n` (a bare scalar when
   `n = 1`). Anything else bails, so the real path converts it or raises.
8. **Every read is recorded** (section 5).

**The bail-outs:**
- any node or call outside the subset;
- `Global`, `Nonlocal`, `Delete`, `Import`, `With`, `Try`, `While`, `Raise`, `Yield`/`Await`, nested
  `def`/`lambda`/`class`, f-strings, starred arguments;
- closure (`free`) names;
- a store to a non-fresh object;
- a comparison, `bool()`, `int()` or `round()` on a `Sym`;
- a non-exact type;
- an unresolved or unlowerable operation;
- `np.geterr()` not at its default;
- `Dfun`;
- the size limits.

Bail reasons are fixed strings plus a node kind and a line number. **They carry no source text** (R4).

## 4. The side-effect guard and the runtime hooks

**Why no runtime flag.**
- Compiled code stores globals with `$g.name = v`, closures with JS assignments, and attributes through inline
  `siteSet` caches.
- Calls are `typeof t === "function" ? t(...) : callObj(...)`, and method calls go through `siteCall` caches.
- So a flag would need checks emitted at every call site and every store, in all code.
- A table of mutating builtins also misses impure reads (`np.random.normal()`, `time.time()`, `next(it)`), which
  would be folded silently.

**The guard is the subset of section 3:** no user code executes during tracing.

**Hooks**, approved by the engine review with conditions R1-R6. None costs anything per operation when tracing is
off.

1. **Source stamp** (`src/emit.ts`). Beside each `def`'s `${f}.$line = …`, emit `${f}.$src = $SRC`. Lambdas are
   wrapped as `R.srcAt(defn(...), line, ordinal, $SRC)`. `$SRC` is the script's key in `R.scripts`, which is already
   its sourceURL (`py:<exec-N>` or `py:<path>`). Emitted only under `recordSource`.
   - **R1:** `R.loader.exec` allocates `jsName` **before** `compile` (today it is allocated after, near compile.ts
     line 400), so `$SRC` names the right entry.
   - **R2:** `recordSource` never reaches `compileCached`'s precompiled or disk-cache branches, because cached code
     is keyed by source, not by script. The PR states that the precompiled size rows are unchanged.
2. **Script registry** (`compile.ts`). Each entry gets `parseOpts: {sage, transform, mode}` beside `lines`.
   - **R3:** `transform` must be a **module-level function** (`magicTransform` returns one per mode, from a fixed
     table), never a closure over kernel or notebook state, because `R.scripts` is never pruned.
3. **`function_ast(f)`** (`src/trace-source.ts`, registered into the runtime as a hook):
   1. look up `R.scripts.get(f.$src)`;
   2. parse with `parseOpts`, then apply `transform`;
   3. find the `FunctionDef` with `line === f.$line` and `name === f.__name__`, or the lambda by line and ordinal;
   4. resolve names with `analyze`;
   5. convert to tuples.
   - **R5:** the emitter and the finder count lambda ordinals with **one shared walker** (`lambdaOrdinals(tree)` in
     `src/trace-source.ts`, imported by `emit.ts`).
   - **R6:** `$src` is invisible from Python: `getattr(f, "$src")` raises `AttributeError`, and it appears in
     neither `dir(f)` nor `f.__dict__`. Both are tested (11.4).
   - **R4:** see section 3: bail reasons carry no source text.

The engine review measured the stamp at 9.87 ns per def creation against 9.85 ns without it: within noise.

## 5. Constants, inputs, caching, re-validation

**Inputs:** `y` and `t` per call. The scalar `args` are bound once per solve by `bindArgs`.

**Constants are recorded as access paths and re-read by value.** Every folded read is recorded as a path from a
root, followed by the value it produced:
- **roots:** `f.__globals__`; the builtins namespace (when the name is absent from the globals); `f.__defaults__`;
  a module's `__dict__`;
- **steps:** a dict key, a list or tuple index, an ndarray index, `len()` of a container, and iteration over a
  container (which records its length and every item read).

The snapshot is the **exact type and value** at every node of the path: for an object, its identity; for a scalar,
its type and value (float bits; ints exactly); for a container, its identity and the length that was read.
Re-validation at the start of each `odeint` call re-walks every path with the same hook-free reads, and compares.

**What this covers:**
- **in-place changes:** `params["a"] = 3`, `coef[0] = 2`, a mutated mutable default (`def f(y, t, p={"a": 1})`),
  and `A[0, 0] = 2` on a global ndarray. Each changes the value at the end of a recorded path.
- **rebinding:** of a global, of a default tuple, or of `builtins.abs` (Codex 3: the builtins root records the
  identity of `abs`, and the globals root records that `abs` is absent from the globals);
- **module attributes:** `np.pi`, `math.e`, and allowlisted functions, by identity.

**Ndarrays are compared by value, not by version.** For each array read, the tracer stores a copy of the elements
it read (at most 4096 per array), and re-validation compares their bits. A version counter was rejected for two
reasons: Sagebrush's `NDArray` has none, and a per-object counter would miss writes through another view of the same
buffer.

**Mutable non-ndarray containers** (`dict`, `list`) are **allowed and re-read by value** rather than refused: course
code keeps parameters in globals, and refusing them gains nothing once paths are re-read. Containers of any other
type bail when read (section 3.4).

**Failure and cost.**
- Any difference **retraces once, for this call**. A function that retraces more than 8 times in a session is left
  untraced, with the reason "unstable inputs".
- Cost: a few µs for course RHSs. The worst case is about 50 µs, for many reads of large arrays.

**The cache:** a `weakref.WeakKeyDictionary` from the function object (Sagebrush makes `__code__` per function
object) to `{tree or bail reason, specializations}`. A specialization is keyed by `(n, tfirst, arg types)`, and
holds the program and its paths.

**Within a solve,** `f` has no side effects, `Dfun` isn't traced, and the solver runs only library code between
calls. So no recorded value can change mid-solve.

## 6. The compiled form

```
Program { n, nIn, nConst, nReg, code: Int32Array /* quads op,dst,a,b */, consts: Float64Array,
          outs: Int32Array(n), inKinds: Uint8Array /* FLOAT | INT | F64 per input */ }
registers: [0, n) y | n: t | [n+1, n+1+nIn) inputs | constants | temporaries (one per node in v1)
```

**Opcodes:**

| op | quad |
|---|---|
| `MOV` | `(MOV, d, a, 0)` |
| `ADD SUB MUL DIV PDIV NPOW APOW PPOW` | `(op, d, a, b)` |
| `NEG ABS` | `(op, d, a, 0)` |
| `NFN1` / `MFN1` | `(op, d, a, k)`, with `k` an index into the shared table |
| `NFN2` | two quads: `(NFN2, d, a, b)` then `(k, 0, 0, 0)` |

`Program`'s constructor validates every opcode, register and table index.

**The evaluator.** As in revision 1: a `switch` over quads, after which every computing opcode checks
`if (v - v !== 0) return DEOPT`. `PDIV`, `PPOW` and `MFN1` set a module-level deopt flag rather than return a NaN
sentinel. Outputs are copied to `out`.

**No eval.** The runner's CSP does allow `'unsafe-eval'`, but the bytecode is chosen for three reasons: it has no
compile latency, its opcodes can be tested one by one, and it is fast enough (section 12).

## 7. Bit-exactness

Every opcode calls the function the untraced path calls, through tables the PR exports, and the interpreter paths are
changed to use those same tables:
- `NP_UNARY` and `NP_BINARY`, from `numpy.ts`'s `UN` and `BIN`;
- `arrayPow`, from `POW_ONE` and `powerExponent`;
- `MATH_UNARY`, from `modules.ts`'s math registrations;
- `floatPowStatus`, from `ops.ts`'s `floatPow`;
- **`_np.resolve`** (section 2), from the dtype and kernel selection that both `binary()` and #4191 B's fast path
  use.

#4191 B computes `+ - * /` in IEEE and `**` with `glibcPow`, the same functions as before. Its non-finite, subnormal
and zero-divisor cases go back to the ufunc path with the same values. The scalar-path test of 11.2 pins B's fast path,
the ufunc path and the opcodes to each other.

Order: one opcode per source operation, in Python's order. Constants are folded only by Python, on exact numeric
types.

## 8. Floating-point state, warnings, and the replay contract

**Measured on master-now:** neither `np.float64` arithmetic nor float64 array arithmetic warns or honours
`np.errstate`. #4375 keeps that (tracked debt).

Integer scalar paths do warn: `np.maximum(2**52, 1) * 4096` gives `0` with an overflow `RuntimeWarning` in both NumPy
and Sagebrush, a **finite** result. That is why integer loops are never lowered (section 2).

**Rules:**
1. **Python-semantics opcodes** deopt exactly where Python raises.
2. **Any non-finite result of any opcode deopts, intermediates included.** `np.arctan(1.0 / y[0])` at `y[0] = 0`
   deopts on the `inf` from `1.0 / y[0]`, even though the final result `π/2` is finite. NumPy warns "divide by zero"
   there, so the replay is what keeps parity once Sagebrush warns too.
3. **Only float64 loops and Python float semantics are lowered.** By section 2's table, every warning condition of a
   lowered operation produces a non-finite value under the default error state. Any finite-result warning (integer
   wraparound, float-to-int casts) belongs to a loop that isn't lowered.
4. **The error state:** at trace time and at each `odeint` call, if `np.geterr()` isn't the default, nothing is traced
   for that solve. This covers `under=`, the one finite-result float64 warning.
5. **Warnings filters need no check:** under rules 1-4, every warning-capable evaluation runs in real code.

**The replay contract** (Python core and TS core alike):
- **On a deopt,** the program's partial results are discarded. It has no side effects, so discarding is safe.
- **The real `f` is called exactly once for that evaluation.** Its value, warning or exception is what the solver
  sees, as if no trace existed.
- **Every later evaluation in the solve** uses the real callback.
- **`nfe` counts the evaluation once.**

## 9. Validation calls

- **First 3 evaluations of every solve:** the real `f` (whose result is used) and the program run side by side, and
  are compared bit for bit (`-0.0 ≠ 0.0`; NaN payloads count).
- **A deopt during validation is not a mismatch.** The real result is used, and the replay contract applies.
- **A mismatch** leaves this solve untraced and marks the entry `mismatch` for the session, with the index of the
  first differing output. Test suites assert that no mismatch happens.
- **`SAGEBRUSH_ODE_TRACE`:** `=verify` checks every evaluation; `=off` disables tracing.

## 10. Integration, and the slot of RC section 4

**`Trace`** (a builtin type of the private module `_odetrace`) is what `lib/scipy/_odetrace.wrap(func, n, args,
tfirst, Dfun)` returns. If it can't trace, `wrap` returns `func` unchanged.
- `trace.fn`: the real `func`. RC's Python adapter (its 2.5) calls it, and so do validation and replay.
- `trace.bindArgs(args) -> Float64Array | None`: called **once per solve**. It returns `None` (do not trace this solve)
  when an arg's type differs from the specialization or `|int| > 2**53`.
- `trace.eval(t: number, y: Float64Array, args: Float64Array, out: Float64Array): 0 | 1`: 1 means deopt, and `out`
  is then unspecified.
- `trace(t, y)` (Python `__call__`, `tfirst` order as the Python core's `g`): returns a list of `n` floats, or `None`
  on deopt.
- `trace.check(t, y, real) -> bool`: the bitwise comparison.

**RC section 4 alignment.** RC chooses `rhs` at entry: `f instanceof Trace` → `trace.eval(t, y, args, out)`, with
RC's 3-call validation, its non-finite → "adapter for that evaluation, then adapter for the rest of the solve" rule,
and `nfe` counted once. This spec asks for **one amendment**: `args` is the Float64Array from `trace.bindArgs`,
obtained once at solve entry, not the Python tuple. A `None` means RC uses the adapter on `trace.fn` for the whole
solve. RC's "non-finite" is read as "`eval` returned 1", which also covers the Python-semantics deopts. Everything
else in RC section 4 is adopted as written, including the optional `jac` slot, which stays `null`.

**Python core (works before steps 3-4).** `odeint` validates (re-reading paths, section 5), then routes either
`Trace` or `func`:
- the Python core uses `trace(t, ylist)` behind the same 3-call validation and replay rules (one helper, shared with
  the test of 11.4);
- RC's core uses `trace.eval`.

## 11. Tests

1. **`test/odetrace.test.ts`:**
   - each opcode against the path it stands for, on edge values;
   - `Program` validation;
   - `bindArgs` limits;
   - every row of section 2's table, with the conditions it lists.
2. **The differential test** (seeded generator of RHS source text; 2,000 × 20 in the default tier, 20,000 in the
   full tier).
   - **Operands:** `y[i]`, unpacked names, `t`, int/float/`np.float64` args, literals, globals, defaults, and dict,
     list and ndarray reads.
   - **Operations:** `+ - * / **`, unary `-`, `abs`, `float()`, the `np.*` and `math.*` tables, `np.maximum`/
     `np.minimum` with int operands (which must **bail**), and whole-array forms.
   - **Acceptance:** the traced evaluation equals the real one bit for bit, **or** it deopted, in which case the
     replay's value, warning or exception equals the untraced path's. Revision 1 wrongly required the real result to
     be non-finite.
   - **Pinning:** each scalar path (B's fast path, the ufunc path, the opcode) is compared on the same grid.
3. **Course forms, reproduced generically** (`scipy-tests/test_odeint_trace.py`, oracle harness): the nine forms of
   revision 1, unchanged. Under Sagebrush, each asserts `status(f) == "traced"` and identical bytes with
   `SAGEBRUSH_ODE_TRACE=off`.
4. **Reviews' regressions** (`test/scipy-integrate.test.ts`). Each asserts the untraced result, and a counter where
   one is named.
   - **Codex 1:** `[1.0 + t**30 * np.maximum(k, 1)**2]` with `k = 2**32` bails (int64 loop), and the solve equals
     the untraced one, `1.0`.
   - **Codex 2:**
     - `module.rate` through a module `__getattr__` bails, and the hook-call counter stays 0 during tracing;
     - `np.exp(0.0, buf)` and `np.exp(0.0, out=buf)` both bail, and `buf` stays `[-123.0]`;
     - a constant of a user class bails without calling its dunders (counter 0).
   - **Codex 3:** `return [-abs(y[0])]`, then `builtins.abs` rebound to a counting wrapper. The second solve
     re-validates, fails, retraces, and bails (the wrapper isn't allowlisted). The wrapper's count equals the
     untraced path's.
   - **Codex 4:**
     - `np.maximum(k, 1) * 4096` with `k = 2**52` bails: value `0.0`, and the same `RuntimeWarning` as untraced;
     - `np.arctan(1.0 / y[0])` reaching `y[0] = 0` deopts. The replay returns `π/2` with the untraced path's warnings
       (none today); the real `f` runs once for that evaluation (counter); every later evaluation goes to the real
       callback (counter); and `nfe` is unchanged.
     - The same replay checks run for a Python-float `ZeroDivisionError` and a `math.exp` `OverflowError` raised
       mid-solve (same exception text).
   - **The numeric review:** between two `odeint` calls, mutate `params["a"]`, `coef[0]`, a mutable default dict,
     and a global ndarray element in place. Each second solve equals the untraced one, and the retrace counter
     increments.
   - **Engine R5:** `[lambda y, t: -y, lambda y, t: y]` on one line, lambdas in default arguments, and lambdas in
     comprehensions each trace to their own body.
   - **Engine R6:** `getattr(f, "$src")` raises `AttributeError`, and `$src` is absent from `dir(f)` and
     `f.__dict__`.
   - **Engine R4:** no bail reason contains source text. The test greps the reasons for the function's tokens.
   - **Revision 1's bail-out list** (conditionals, `global`, `nonlocal`, `print`, appends, `np.random`, `time`, user
     objects, closures, decorators, `Dfun`, ndarray and bool args, complex `y0`, `@`, `sum`, `while`, non-default
     `errstate`).
5. **Timing** (full tier): a traced Lorenz-shaped `eval` ≤ 0.2 µs (CI 0.5 µs); `trace(t, y)` from Python ≤ 1 µs
   (CI 2 µs).

## 12. Cost model, after #4191 B

**Inputs:**
- **F18:** 521,029 calls and 255,384 steps, exactly SciPy's (parent, revision 4); CPython takes 1.10-1.15 s. 2× is
  therefore about 2.2 s.
- **RHS body with B** (PR #4375, measured there): course Lorenz **0.85 µs** (CPython 1.14 µs; master 21.1 µs). B
  makes `f64 ** 2` 152 ns.
- **RC's bridge** (fresh ndarray, call, read-back): **0.47-0.62 µs** per call.
- **RC's per-step core work:** ≤ 3 µs budget; the mock measures 0.20-0.63 µs.
- **The traced `eval`:** revision 1's prototype measures 47-55 ns for Lorenz (Codex re-measured 55 ns). The 21-quad
  mixed program takes 151-162 ns, or **557 ns** with the pinned math routines and per-operation checks (Codex). The
  shared functions: `glibcExp` 38 ns, `glibcPow` 117 ns, crmath `sin`/`cos` about 0.4 µs.

**F18 projections** (estimates; paired runs as in the parent's section 6.3):

| configuration | per call | per step | F18 | vs CPython |
|---|---|---|---|---|
| Python core + B (steps 1-2) | 0.85 µs + Python bridge 3 µs | 55-80 µs (parent, measured) | 16-22 s | 14-20× |
| Python core + B + trace | about 0.3 µs | 55-80 µs | 14-21 s | 13-19× |
| **B + RC steps 3-4** (Python RHS) | 1.32-1.47 µs | 0.2-3 µs | **0.74-1.53 s** | **0.65-1.4×** |
| **B + RC + trace** | 0.05-0.16 µs | 0.2-3 µs | **0.08-0.85 s** | **0.07-0.77×** |

**What tracing adds, plainly:**
- **For the Lorenz lab: a margin, not the 2×.** With B and steps 3-4, F18 is projected at 0.65-1.4× without tracing.
  Tracing then removes about 0.65-0.75 s of the 0.74-1.53 s, roughly halving it again. If RC's per-step cost lands
  at its 3 µs budget, tracing is what keeps F18 well under 1× (0.77× against 1.4×). The parent's "only step 5
  crosses 2×" (revision 3) no longer holds after B.
- **Without steps 3-4, tracing is negligible** (14-20× either way). The Python core's step cost dominates.
- **Where tracing still decides**, B (as it stands in #4375) leaves these paths slow, and tracing removes them:
  - scalar ufunc calls (`np.exp(x)`: 11 µs each);
  - `np.array([...])` returns: about +2 µs per call (RC 2.5);
  - whole-array forms (`-k*y`: 2.2 µs);
  - `math.f` called through the module: about 0.25 µs.

  An RHS with three `np.sin` calls costs about 33 µs per call untraced, against about 1.3 µs traced. **No course
  `odeint` RHS uses these forms today** (section 1). Textbook and student-written RHSs commonly do.
- **Recommendation to the coordinator:** keep step 5 for Dec 20, but re-label it in the parent's section 6.5 as
  "margin for F18; required for RHSs with NumPy functions". If steps 3-4 or 5 slip, F18's 2× depends on step 4
  only.

**Side findings** (unchanged): method calls on a module miss the call-site cache by about 200 ns, and `np.exp` on a
scalar takes 11 µs (B continues on this).

## 13. Size and Core API

- **Core API: no change.** `_odetrace` and `_np.resolve` are private. `scripts/core-api-surface.mjs --check` must
  add nothing from this PR. Codex's pinned run of the check passed, with four additions that came from outside this
  change.
- **Size** (estimates, measured by the current size gate in `design/size-gate.md`: `scripts/size-measure.mjs
  --record` against the merge base; the backstop of `max(2%, 50,000 bytes)` per bundle; the merger reads every row):
  - **Runtime core:** about 5-7 KB gzip in `cli/pyjs.cjs` and the worker bundle. That is `odetrace.ts` (about 380
    lines), `trace-source.ts` (about 140, with the shared walker), the emitter and compile changes (about 30), and
    the table and `resolve` refactor (about 80, mostly moves).
  - **`mod-scipy`:** about 6-8 KB gzip (the path snapshots add about 80 lines to `_odetrace.py`).
  - **Unchanged:** the precompiled rows (R2), wasm and the engine.
  - **Growth marker:** a `.growth/<date>-odeint-trace.json` with the measured bytes.

## 14. Risks

1. **The `resolve` refactor touches `numpy.ts` hot paths**, as #4375 does. It must land after #4375 and keep #4375's
   case grid passing line for line, and the untraced path must call `resolve` itself.
2. **The symbolic evaluator re-implements the subset's semantics.** Mitigations: exact types only, the runtime's own
   resolver, the differential test, and per-solve validation.
3. **The source mapping:** covered by R1-R6, the `co_varnames` check and validation.
4. **Re-validation cost** grows with the number of paths. It is bounded by the 4096-element cap; the worst case is
   about 50 µs per `odeint` call.
5. **Priority:** after #4375 the Lorenz lab's 2× rests on steps 3-4 (section 12). The value of step 5 is margin, and
   RHSs B doesn't cover.
6. **Schedule:**
   - Dec 7: review of revision 2;
   - Dec 8-13: implementation (the runtime hooks with R1-R6, `resolve`, the evaluator, the tracer);
   - Dec 14-16: tests 11.1-11.4;
   - Dec 17: PR with the size table and paired timings;
   - Dec 18-20: review and merge.

   It doesn't depend on steps 3-4, apart from RC adopting the `bindArgs` amendment.
