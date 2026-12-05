# odeint: compiling a Python right-hand side into a register program (spec, step 5 of #4280)

Owner: ode2. Author: Codex. Target: merged by **Dec 20**, in parallel with steps 3-4 (`odeint-runtime-core.md`).
Parent: `odeint-lsoda.md` section 10, which this spec makes implementable. Source read: master c00bbff8.
Measurements: the CLI of master-now 5147cb7a on the shared 16-vCPU host (load average 15-39 during the runs), best
of 5. Prototype scripts: `bench/odeint/trace_*.{py,mjs,cjs}` (not committed).

**Decisions in brief**
1. **No user code runs while tracing.** Sagebrush has no evaluator loop: it compiles Python to JavaScript
   (`src/emit.ts`). Calls compile to direct JS calls and per-site caches, and global stores compile to plain property
   writes, so no runtime flag can see them (section 4). The tracer instead **symbolically executes the RHS's own
   syntax tree**, re-parsed from the source the runtime already keeps. It accepts an allowlisted subset and bails out
   on anything else. That is the side-effect guard, and it costs nothing when tracing is off.
2. The tracer is Python (`lib/scipy/_odetrace.py`). Constant subexpressions are computed by Python itself, so they
   are the runtime's own results. Symbolic values carry a type (Python float, `np.float64`, Python int), and each
   operation picks a typed opcode from that type.
3. The compiled form is a **register bytecode run by a TypeScript loop** (`src/runtime/odetrace.ts`). A Lorenz RHS
   evaluates in about **50 ns** (measured prototype), 20× under the 1 µs target. Every arithmetic and function
   opcode calls **the same functions** the interpreter's paths call (`glibcPow`, `glibcExp`, crmath, ...).
4. **Deopt:** on any non-finite result, or wherever Python would raise, the evaluator gives up on that call. The
   caller re-runs it with the real `f` and stays untraced for the rest of the solve. Three validation calls per
   solve compare the results bit for bit.
5. **One object, two callers:** the Python core calls it today (about 0.2-0.4 µs per call, against about 25 µs),
   and the TypeScript step loop of steps 3-4 calls `eval(t, y, out)` on Float64Arrays.

## 1. Scope

**In scope:**
- `scipy.integrate.odeint`'s `func`, including `tfirst`, through one wrapper. `solve_ivp` and `ode` can reuse it
  later, but no code for them is in this step.
- The runtime pieces: the source stamp, the syntax-tree export, the program and the evaluator.
- The Python-facing trace object, and the TypeScript interface for the step loop.

**Out of scope:**
- Jacobians by differentiating the program (parent section 10; later and opt-in).
- A wasm or `new Function` backend.
- Complex states, `vectorized`, `Dfun` (any `Dfun` disables tracing; it is user code that could change `f`'s
  globals mid-solve), and Sage-mode scripts.
- In v1 these bail out: `@`/`np.dot`/`sum` (summation order not yet pinned) and arrays over 63 elements.

**RHS forms in the course corpus** (all `odeint`/`solve_ivp`/delay-helper calls across courses A, B and C: 22
distinct right-hand sides; reproduced generically in section 11, never quoted):

| form | seen | v1 |
|---|---|---|
| state unpacked into names (`a, b, c = state`) | most | traced |
| `state[0]` with a constant index | logistic, Allee | traced |
| list return, including `return[...]` | every `odeint` RHS | traced |
| tuple or `np.array([...])` return | not in the corpus; common in textbooks | traced |
| globals read as constants (rates, a global 2-D array's `A[0, 0]`, a global equilibrium) | many | traced, re-validated |
| `args`: one to five scalars, both float and int (`args=(28,)`, `args=(n,)` with `n = 2` or `9`) | many | inputs |
| defaults: literals (`s=10`, `b=8/3`) and from a global (`w_value=w`) | 2 | constants |
| `np.float64 ** int` (`G**n`, `E**2`, `G**10`), and int/float literals mixed with `np.float64` | several | typed `NPOW` etc. |
| whole-array arithmetic on a one-element state (`X**2 / (1 + X**2) - r*X`) | 2 | array semantics |
| locals and docstrings inside the RHS | many | traced |
| conditionals on the state or `t` | none in `odeint` RHSs | bail |
| a delay-equation history lookup (calls a user object that compares `t` and interpolates) | the delay labs | bail; the helper uses `scipy.integrate.ode`, not `odeint`, in any case |
| `t`-first order with args (`solve_ivp`) | 5 | `tfirst=True` path |

## 2. Symbolic values and recorded nodes

The tracer never hands tracer objects to user code. It walks `f`'s syntax tree with an environment of **symbolic
values**:
- `Const(obj)`: any allowed Python object, such as literals, defaults, globals and module attributes.
- `Sym(reg, ty)`: a register holding a double, with `ty` one of `FLOAT` (a Python float), `F64` (`np.float64`) or
  `INT` (a Python int input, held as a double, with `|v| <= 2**53` checked at bind time).
- `SArr(items, fresh)`: a 1-D float64 array of `Sym`/`Const` elements, with at most 63 elements.
- `SSeq(kind, items, fresh)`: a list or tuple. `fresh` means it was created during this trace.

**Inputs:** `y` is `SArr` of `n` `Sym(F64)` (registers `0..n-1`); `t` is `Sym(FLOAT)` (register `n`); each scalar
arg is `Sym` of its runtime type: `float` → `FLOAT`, `int` → `INT`, `np.float64` → `F64`. Any other arg (bool,
ndarray, np.int64, object) bails. Parameters not passed take their defaults as `Const`.

**Dispatch by operand types.** When every operand is a `Const`, the tracer evaluates the operation with the real
Python operator (`a + b`, `np.exp(c)`) and gets a `Const`. If that raises, the trace bails. Otherwise:

| operation | operand types | result | opcode |
|---|---|---|---|
| `+ - *` | only `FLOAT`/`INT`, at least one `FLOAT` | `FLOAT` | `ADD SUB MUL` |
| `+ - *` | at least one `F64` | `F64` | `ADD SUB MUL` |
| `/` | only `FLOAT`/`INT` | `FLOAT` | `PDIV` (deopt on a zero divisor: `ZeroDivisionError`) |
| `/` | at least one `F64` | `F64` | `DIV` (IEEE: `inf`/`nan`, as `x / np.float64(0)`) |
| `**` | only `FLOAT`/`INT` (not both `INT`) | `FLOAT` | `PPOW` (`ops.ts` `floatPow`'s rules; deopt where it raises or goes complex) |
| `**` | at least one `F64`, scalars | `F64` | `NPOW` (`glibcPow`, as `_numpy.binary`'s scalar path) |
| `**` on array elements, exponent of size 1 | | `F64` | `APOW` (`powerExponent`'s rule at run time: −1, 0, 0.5, 1 and 2 → `1/x`, `1`, `sqrt`, `x`, `x*x`; else `glibcPow`) |
| `**` on array elements, exponent an array | | `F64` | `NPOW` |
| unary `-`, `abs()`, `np.abs` | `FLOAT`/`F64` | same | `NEG`, `ABS` |
| `np.<f>(x)` (table, 7) | any scalar or array element | `F64` | `NFN1 f` |
| `math.<f>(x)` | any scalar | `FLOAT` | `MFN1 f` (deopt on the math module's domain/range errors) |
| `np.arctan2`, `np.hypot`, `np.maximum`, `np.minimum` | | `F64` | `NFN2 f` |
| `float(x)`, `np.float64(x)` | any | `FLOAT` / `F64` | none: a type change only |
| `INT ∘ INT` with a symbolic `INT`; comparisons; `bool()`, `int()`, `round()` on a `Sym` | | | bail |

Two notes on the table:
- **`INT` operands:** a Python int meeting a float is converted exactly, because `|v| <= 2**53`, which is what both
  Python and NumPy's weak-int rule give.
- **Const operands:** their type is their Python type (`int`, `float`, `np.float64`). Int constants past `2**53`, and
  NumPy scalar types other than `float64`, bail.

**Whole-array operations** (`-k*Y`, `Y**2`, `np.exp(Y)`, `Y + Z` with equal lengths, an `SArr` with a scalar) expand
into one node per element, with the array kernels' element semantics. Those are the same as the scalar ones except
for the power rule above. Arrays have at most 63 elements, because the runtime switches exp/log/sin/cos to its wasm
kernels at 64 (`UNARY_MIN`, `src/runtime/kernels.ts`), so the untraced path always takes the JS element functions the
program calls.

**Recorded nodes are the opcodes (section 6).** There is no separate DAG type: the tracer appends
`(op, dst, a, b)` to a list as it goes, so operation order is source evaluation order by construction.

## 3. The trace procedure and bail-outs

`trace(f, n, nargs_types, tfirst) -> Program | Bail(reason)`:

1. **Get the tree.** `_odetrace.function_ast(f)` (TypeScript, section 4) returns `f`'s `FunctionDef` or `Lambda` as
   nested Python tuples, each `Name` annotated with its scope (`local`/`global`/`free`), or `None` and a reason
   ("no source", "decorated", "sage script", "not a compiled function").
2. **Check the signature.** It must have plain positional parameters (no `*args`, `**kw` or keyword-only), at least
   2 + len(args) after defaults, and the parameter names must equal `f.__code__.co_varnames`, which guards the
   source mapping.
3. **Bind the parameters** (section 2), then interpret the body statement by statement:
   - **statements:** docstring `Expr`, `Assign` (to a `Name`, to a tuple or list of names, or to a subscript of a
     fresh container with a constant index), `AugAssign` (same targets), `AnnAssign` with a value, `Return`,
     `Pass`;
   - **`If`:** the test must fold to a `Const`, and only that branch is interpreted;
   - **`For`:** over a `Const` `range` or a static sequence, unrolled;
   - **expressions:** `BinOp`, `UnaryOp`, `Name`, `Const`, `Subscript` (constant index or slice on `SArr`/`SSeq`/a
     `Const` ndarray), `Attribute` (on modules, or `.shape`, `.size`, `.ndim`, `.T` of an `SArr`), `List`, `Tuple`,
     `IfExp` (with a `Const` test), list comprehensions over static iterables, and `Call` (below).
4. **Calls.** The callee expression is evaluated to a `Const` object and matched **by identity** against the
   allowlist:
   - the `numpy` ufuncs of section 7's table, `np.array`/`np.asarray` (with `dtype=float` or none),
     `np.zeros`/`np.zeros_like`/`np.ones` (a fresh `SArr`), and `np.float64`;
   - the `math` functions of section 7's table;
   - the builtins `abs`, `float`, `len`, `range`, `list`, `tuple`, `zip`, `enumerate` and `pow` (two arguments);
   - the methods `SArr.copy`/`ravel`/`flatten`/`reshape(n)`/`tolist` and `append` on a **fresh** list.

   A compiled user function (`$src` present) is **inlined** by interpreting its own tree under the same rules, to
   depth 3. Anything else bails: `print`, `np.random.*`, `time.*`, `next`, methods of non-fresh objects, and calls of
   user objects (the delay helper's history).
5. **The return value** must be a list or tuple of `n` scalars (`Sym` or `Const`; `Const` must convert by `float()`),
   or an `SArr` of length `n` (`n = 1` also takes a bare scalar). Anything else bails, so the real path makes its own
   conversion or error (`_wrap_fun`). That includes lists holding arrays, which would warn on `float()`.
6. **Record every read** of a global, default or module attribute (section 5). Emit outputs, limits: at most 4096
   opcodes and 4096 registers.

**Bail-outs** (each with a reason string, kept in `_odetrace.status(f)` for tests and the solver's debug hook):
- any node or call outside the subset;
- `Global`, `Nonlocal`, `Delete`, `Import`, `With`, `Try`, `While`, `Raise`, `Yield`/`Await`, nested
  `def`/`lambda`/`class`, f-strings, starred arguments, `**`;
- a `free` (closure) name: compiled closures aren't reachable (no `__closure__` in Sagebrush);
- a store to a non-fresh object;
- a comparison, `bool`, `int` or `round` on a `Sym`;
- an exception while folding constants;
- disallowed types of args, globals or array dtypes;
- `np.geterr()` not at its default (section 8);
- `Dfun` given;
- size limits.

The parent spec's "an exception during the trace" bail-out cannot happen to user code here, because no user code
runs.

## 4. The side-effect guard, concretely

**What the "evaluator" is.** Compiled Python is JavaScript (`src/emit.ts`):
- a global store is `$g.name = v` (`storeName`), and a closure store is a JS variable assignment;
- an attribute store is a `siteSet` cache that writes the property inline on a hit (`src/runtime/object.ts`);
- a subscript store calls `setitem`;
- a call is `typeof t === "function" ? t(...) : callObj(t, [...])` (`plainCall`), and a method call goes through a
  four-way `siteCall` cache. Builtins are plain JS functions called directly.

So the parent spec's flag would need a check **emitted at every call site and every global and closure store in all
compiled code**, user and library alike, paid whether or not anything is being traced. It would also need a re-emit
of the precompiled library (its size rows grow).

A table of mutating builtins also can't be complete. Impure **reads** mutate nothing visible: `np.random.normal()`,
`time.time()`, `next(it)`, `input()`. A tracer that ran `f` would fold each of these into a constant and silently
give a deterministic RHS.

**The guard here is the subset of section 3.** Nothing outside it is interpreted, calls are allowed only by identity,
and the only stores allowed go to `f`'s locals or to containers created by this trace. So a traced `f` has no side
effects by construction, not by observation.

**Runtime hooks needed (all three cost nothing per operation when tracing is off):**
1. **Source stamp** (`src/emit.ts`). Next to the existing `${f}.$line = ${st.line};` for each `def`, emit
   `${f}.$src = $SRC;`. Lambdas, which get no `$line` today, are wrapped as
   `R.srcAt(defn(...), line, ordinal, $SRC)`, where the ordinal counts lambdas on that line in tree-walk order.
   `$SRC` is a module-level constant holding the script's key in `R.scripts`.
   - This is emitted **only when compiling user code**: `compile.ts` passes `recordSource` for files outside `lib/`
     and for cells. Library and precompiled code are unchanged.
   - Cost: one property store per `def` execution.
2. **Script registry** (`src/compile.ts` lines 312 and 401). Add `parseOpts: { sage, transform, mode }` beside
   `lines`, so the re-parse reproduces exactly the tree that was compiled, including IPython magics and the reactive
   notebook's renaming (`kernel.ts`'s `magicTransform`, `repl-step.ts`).
3. **`function_ast(f)`** (`src/trace-source.ts`, beside `compile.ts`, registered into the runtime as a hook, so
   `src/runtime` doesn't import the parser):
   1. look up `R.scripts.get(f.$src)`;
   2. `parse(lines.join("\n"), filename, mode, {sage})`, then `transform`;
   3. find the `FunctionDef` with `line === f.$line` and `name === f.__name__` (or the lambda by line and ordinal);
   4. resolve names with `analyze` (`src/scope.ts`);
   5. convert the node to tuples.

   A Sage script returns `None`. The parse costs about a millisecond per cell and is cached per function (section
   5).

Measured context: a guarded check per operation would compete with float arithmetic that costs **5.9 ns** per `*`
in compiled code, and with direct builtin calls at 10-40 ns.

## 5. Constants, inputs, caching, re-validation

- **Inputs** (per call): `y`, `t`. **Inputs** (per solve, bound once): the scalar `args`, so a loop over
  `for r in [10, 23, 24, 25]: odeint(f, ..., args=(r,))` reuses one program.
- **Constants:** literals, defaults, globals, module attributes, and elements of constant ndarrays read with
  constant subscripts. Folded values are stored in the constant pool. Each read is recorded as
  `(kind, holder, name, snapshot)`:
  - a global: the globals dict, the name, and the value's identity (plus its value for floats and ints, which may
    be unboxed JS numbers without identity);
  - a builtin that wasn't shadowed: "absent from globals";
  - a module attribute: the module and attribute name;
  - defaults: the identity of `f.__defaults__`;
  - an ndarray: identity, dtype, shape, and `tobytes()` (at most 4096 elements, else bail).
- **Cache:** a `weakref.WeakKeyDictionary` (checked to work on functions in Sagebrush) from the function object to
  an entry `{tree or bail reason, specializations}`. The key of a specialization is `(n, tfirst, arg types)`, and its
  value is `(program, reads)`. Function objects are the key: Sagebrush's `__code__` is made per function object
  (`f.$code ??= new FnCode(f)`), so "per code object" means per function object here. A notebook cell re-run makes
  a new function, hence a new entry.
- **Re-validation at the start of every `odeint` call:** re-read each recorded read and compare it with its snapshot
  (a few µs). Any difference **retraces once, for this call** (the tree is cached; the symbolic pass is about a
  millisecond for course RHSs). A function that keeps failing re-validation (more than 8 retraces) is left
  untraced, with the reason "unstable globals".
- **Within a solve**, nothing can change the constants: `f` has no side effects (section 4), `Dfun` is refused,
  and the solver runs only library code between calls.

## 6. The compiled form

```
Program { n, nIn, nConst, nReg, code: Int32Array /* quads op,dst,a,b */, consts: Float64Array,
          outs: Int32Array(n), inKinds: Uint8Array /* FLOAT | INT | F64 per input */ }
registers: [0, n) y | n: t | [n+1, n+1+nIn) inputs | constants | temporaries (one per node, no reuse in v1)
```

**Opcodes (v1).** `a`/`b` are registers, except where `b` is a function index:

| # | op | semantics |
|---|---|---|
| 0 | `MOV` | `R[d] = R[a]` |
| 1-3 | `ADD SUB MUL` | IEEE |
| 4 | `DIV` | IEEE |
| 5 | `PDIV` | deopt if `R[b] === 0`, else IEEE |
| 6 | `NEG` | `-R[a]` |
| 7 | `ABS` | `Math.abs` |
| 8 | `NPOW` | `glibcPow(R[a], R[b])` |
| 9 | `APOW` | `powerExponent` rule (section 2) |
| 10 | `PPOW` | `floatPowStatus(x, y)`: the refactored body of `ops.ts` `floatPow`; deopt on its raises and complex cases |
| 11 | `NFN1` | `NP_UNARY[b](R[a])` |
| 12 | `MFN1` | `MATH_UNARY[b]`: `ok(v)` check, `f(v)`, then the math module's NaN and overflow rules; deopt instead of raising |
| 13 | `NFN2` | `NP_BINARY[k](R[a], R[b])`: two quads, `(NFN2, d, a, b)` then `(k, 0, 0, 0)` |

**The evaluator:**

```ts
export const enum St { OK = 0, DEOPT = 1 }
export function evalProgram(p: Program, R: Float64Array, t: number, y: Float64Array, out: Float64Array): St {
  const n = p.n;
  for (let i = 0; i < n; i++) R[i] = y[i];
  R[n] = t;                                   // inputs and constants were written into R by bind()
  const c = p.code, L = c.length;
  for (let pc = 0; pc < L; pc += 4) {
    const d = c[pc + 1], a = c[pc + 2], b = c[pc + 3];
    let v: number;
    switch (c[pc]) {
      case Op.MOV: R[d] = R[a]; continue;
      case Op.ADD: v = R[a] + R[b]; break;
      case Op.SUB: v = R[a] - R[b]; break;
      case Op.MUL: v = R[a] * R[b]; break;
      case Op.DIV: v = R[a] / R[b]; break;
      case Op.PDIV: if (R[b] === 0) return St.DEOPT; v = R[a] / R[b]; break;
      case Op.NEG: v = -R[a]; break;
      case Op.ABS: v = Math.abs(R[a]); break;
      case Op.NPOW: v = glibcPow(R[a], R[b]); break;
      case Op.APOW: v = arrayPow(R[a], R[b]); break;
      case Op.PPOW: v = floatPowStatus(R[a], R[b]); if (v === DEOPT_NAN_SENTINEL) return St.DEOPT; break;
      case Op.NFN1: v = NP_UNARY[b](R[a]); break;
      case Op.MFN1: v = mathUnary(b, R[a]); if (v === DEOPT_NAN_SENTINEL) return St.DEOPT; break;
      default: v = NP_BINARY[c[pc + 4]](R[a], R[b]); pc += 4; break;   // NFN2: 8 words
    }
    if (v - v !== 0) return St.DEOPT;          // any non-finite result (section 8)
    R[d] = v;
  }
  const o = p.outs;
  for (let i = 0; i < n; i++) out[i] = R[o[i]];
  return St.OK;
}
```

About the deopt sentinel and checks:
- `PPOW`/`MFN1` return a status through a module-level flag or sentinel. The implementer chooses either, but it
  must not be a NaN that a legal result could produce: use a flag.
- The non-finite check follows every computing opcode. Measured cost: within noise (Lorenz 47 → 52 ns, SEIR-like
  151 → 156 ns, on a loaded host).
- A NaN or infinite **input** `y` makes the first operation that reads it deopt, so the real `f` handles it.

**No eval.** The page CSP lacks `'unsafe-eval'`, but **the runner's policy has it**
(`web/test-frame-ancestors.mjs`: the runner and frame rules list `'unsafe-eval'`). Compiled Python itself runs
through `vm`/`new Function`, and `numpy.ts` already builds kernels with `new Function`. So a codegen backend would be
allowed where Python runs. It is still not chosen:
- the bytecode measures about 50 ns per Lorenz eval, 20× under the target;
- it has no compile latency and no new code-injection surface;
- its opcodes can be tested one by one.

A codegen backend can be revisited if a profile ever shows the loop mattering.

## 7. Bit-exactness

**One implementation per operation, shared, not copied.** The PR exports tables and makes the interpreter paths use
them, so there is no second copy that could drift:
- `src/runtime/numpy.ts`: `NP_UNARY` takes each entry from `UN[name].f`, or from the array kernel's `UN_EXPR`
  function where that differs. The entries are exp, log, log2, log10, log1p, expm1, sqrt, cbrt, sin, cos, tan,
  arcsin, arccos, arctan, sinh, cosh, tanh, arcsinh, arccosh, arctanh and absolute. `NP_BINARY` takes `BIN[...].f`
  for arctan2, hypot, maximum, minimum and power (that is `glibcPow`). `arrayPow` is `POW_ONE`/`powerExponent`
  turned into one function, which `binary()` then calls too.
- `src/runtime/modules.ts`: the math module's `unary(name, f, ok, msg)` registrations become a `MATH_UNARY` table
  `{f, ok, overflows, msg}`, which both the module and `mathUnary` read.
- `src/runtime/ops.ts`: `floatPow` is split into `floatPowStatus(x, y)` (pure, no raise) and a raising wrapper.
  Both `pow` and `PPOW` use it.

**The functions behind each path, as read on master:**
- `np.float64` scalar binary ops go `float64.__op__` (`lib/numpy` `_arith`) → `_numpy.binary`, whose scalar branch
  computes `castNum(rt, BIN[op].f(a, b))`. For float64 that is plain `+ - * /` and `glibcPow`.
- `np.exp` on a scalar goes `ufunc.__call__` → `u_exp` → `UN.exp.f` = `glibcExp`.
- `math.exp` is `glibcExp` with Python's errors.
- A Python float `**` goes `floatPow` → `glibcPow`.
- `Math.pow`/`Math.exp` are never used, because the platform's differ from glibc's.

**Operation order:**
- one opcode per source operation, in Python's evaluation order (left operand first, left-associative chains as
  parsed);
- no reassociation, no algebraic identities (`x*1`, `x+0` are not removed: `-0.0 + 0` matters), and no FMA (JS has
  no implicit contraction);
- constant folding only when every operand is a `Const`, done by Python, so it gives exactly what the compiled code
  would compute;
- common-subexpression elimination is allowed but not required (same pure op on the same registers).

## 8. Floating-point state and warnings parity

**Measured on master-now:** `np.float64(1e308)*10` gives `inf` with **no RuntimeWarning**, and under
`np.errstate(all="raise")` still no `FloatingPointError`. The same holds for `np.exp(np.float64(1000.0))`, **and for
`np.array([1e308])*10`**. In `numpy.ts`, the error modes (`scalarModes`/`scalarStatus`, `invalidMode`) are
consulted only for casts and wide-int scalar paths. CPython/NumPy warns or raises in all of these cases. So today,
parity means parity with Sagebrush's untraced path, which the rules below keep. NumPy parity of float warnings is a
separate numpy issue (reported to the numeric lead).

**Rules:**
1. **Python-semantics opcodes** (`PDIV`, `PPOW`, `MFN1`) deopt exactly where Python raises (`ZeroDivisionError`,
   `OverflowError`, the math `ValueError`s, a complex power).
2. **Any non-finite opcode result deopts.** The caller re-runs **that call** with the real `f`. Any exception,
   warning or `inf`/`nan` then comes from the real code, and the rest of the solve is untraced. This is
   future-proof: when scalar ops start to warn (the #4191 B line of work), every overflow, divide or invalid
   condition already goes through the real path.
3. **At trace time and at each `odeint` call:** if `np.geterr()` isn't the default, the solve isn't traced. This
   covers `under=` (finite underflow results raise no deopt) and any `call=`/`log` modes.
4. **Warnings filters need no check:** under rules 1-3, every condition that can warn runs in the real code.

## 9. Validation calls

- **First 3 RHS calls of every solve:** call the real wrapper `g(t, y)` (whose result is returned) and the program,
  and compare the n outputs **bit for bit** with `bound.check(t, y, real) -> bool`, a TypeScript compare of float64
  bits in which `-0.0 ≠ 0.0` and NaN payloads count. A deopt during validation counts as agreement only if the real
  output is non-finite or the real call raised; the exception propagates as usual.
- **On a mismatch:** this solve continues untraced, the entry is marked `mismatch` (never traced again in the
  session), and `_odetrace.status(f)` records the first differing output. A mismatch is a bug: the test suites
  assert that none happens.
- **`SAGEBRUSH_ODE_TRACE`:** `=verify` validates every call (test mode); `=off` disables tracing (paired timing,
  A/B tests).
- **`nfe` counts are unchanged:** a traced evaluation counts as one RHS call, and a deopt re-run counts once.

## 10. Integration

**Python-visible objects** (builtin module `_odetrace`, private):
- `Program`: from `_odetrace.Program(code, consts, outs, n, in_kinds)`. Its constructor validates every register
  index and opcode, so a malformed list raises `ValueError`.
- `prog.bind(inputs) -> Bound`: `inputs` is a tuple of floats/ints. Ints must satisfy `|v| <= 2**53`, else
  `ValueError` (the wrapper then doesn't trace).
- `bound(t, y)`: `y` is a list or ndarray. It returns a new list of `n` floats, or `None` on deopt.
- `bound.check(t, y, real) -> bool`.
- `function_ast(f)`, `status(f)`.

**`lib/scipy/_odetrace.py`:** `wrap(func, g, n, args, tfirst, Dfun) -> rhs`. It returns `g` itself when it can't
trace. Otherwise it returns a callable with `g`'s signature `(t, ylist) -> list`, implementing re-validation, the 3
validation calls, deopt and fallback, with an attribute `_sb_bound` holding the `Bound`.

**Python core (works before steps 3-4 land).** In `odeint`, right after `_wrap_fun` builds `g`:
`g = _odetrace.wrap(func, g, n, args, tfirst, Dfun)`. This works for today's Dormand-Prince body and for the
Adams/BDF Python core alike: nothing else in the solver changes. Measured basis (section 12): about 0.2-0.4 µs per
traced call from Python, against 24.7 µs for the bridge and the RHS.

**TypeScript step loop (steps 3-4).** `odeint-runtime-core.md` doesn't exist yet, so this spec defines the slot.
That spec should adopt it or say why not:

```ts
// src/runtime/odetrace.ts
export interface BoundRhs { readonly n: number; eval(t: number, y: Float64Array, out: Float64Array): 0 | 1 }
export interface RhsSlot {           // what the TS core receives from the Python driver
  traced: BoundRhs | null;           // from wrapper._sb_bound when present
  python: (t: number, y: Float64Array, out: Float64Array) => void;   // the existing Python-callback path
}
export function rhsCall(s: RhsSlot, st: { calls: number; traced: boolean }, t: number, y: Float64Array, out: Float64Array): void
```

`rhsCall` implements the same rules as the Python wrapper (3 validation calls, deopt → `python` for this call and
the rest of the solve), so both cores behave alike, and the parent spec's differential test can run both cores with
a traced RHS. The TypeScript core calls `eval` with its own Float64Arrays: no allocation and no Python crossing per
call.

## 11. Tests

1. **`test/odetrace.test.ts`** (node):
   - each opcode against the interpreter path it stands for, on edge values (±0, subnormals, ±1, huge, negative
     bases, integer and non-integer exponents, inf, nan), bit for bit or deopt where the path raises;
   - `Program` validation refusals;
   - `bind` limits.
2. **Randomized differential test** (`test/odetrace-diff.test.ts`, running Python through the runtime):
   - Generate RHS **source text** with fixed seeds: 2,000 programs × 20 states in the default tier, and 20,000 in
     the full tier. The ingredients are:
     - operands: `y[i]`, unpacked names, `t`, int/float/`np.float64` args, literal ints and floats, global
       constants (including `np.float64` from a global array subscript), and defaults;
     - operations: `+ - * / **`, unary `-`, `abs`, `float()`, the `np.*` and `math.*` tables;
     - return shapes: list, tuple, `np.array`, and whole-array forms with lengths 1-5.
   - States include values that force deopts (zero divisors for Python floats, overflow, negative bases).
   - The check: the traced result equals the real call bit for bit, or it deopted and the real call raised the same
     exception type and message, or returned a non-finite value.
   - It also records the opcode mix, and asserts every opcode is covered.
3. **Course forms as generic reproductions** (`scipy-tests/test_odeint_trace.py`, oracle harness; CPython prints
   the same lines without any tracing). For each form in section 1's table, written fresh, not copied:
   - an unpacked predator-prey RHS with global rates;
   - a five-compartment epidemic RHS with five args;
   - a logistic RHS with `y[0]` and two args;
   - a cubic one-equation RHS;
   - a hormone-feedback RHS with an int exponent arg and `1.0 / (1.0 + G**n)`;
   - a Lorenz-shaped RHS with an int arg and int/float defaults (`s=10, b=8/3`), returning a list;
   - a whole-array one-element RHS;
   - a linearization reading a global 2-D array's entries;
   - a default bound from a global.

   Each prints the solution checksum and `nfe`. Under Sagebrush it additionally asserts `status(f) == "traced"`, and
   that the output array and `infodict` with `SAGEBRUSH_ODE_TRACE=off` are **identical** (bytes) to those with
   tracing on.
4. **Bail-outs and deopts** (`test/scipy-integrate.test.ts`), each asserting the reason and identical results to the
   untraced path:
   - **conditionals:** an `if` on the state or `t`; `if` on a constant global, which traces;
   - **stores and side effects:** a `global` counter; `nonlocal`; `print`; `.append` to a global list; `.append` to
     a fresh local list, which traces;
   - **impure calls:** `np.random.normal()`; `time.time()`;
   - **non-traceable functions and objects:** a call of a user object with `__call__` that consults a growing
     history (the delay-helper analogue); a closure over an outer local; a decorated function;
   - **argument and dtype refusals:** `Dfun`; ndarray and bool args; complex `y0`;
   - **not yet supported in v1:** `@`, `sum`, a `while` loop;
   - **error state:** non-default `np.errstate`;
   - **deopts:** a Python-float division by zero reached mid-solve (the same `ZeroDivisionError` text as untraced);
     `math.exp` overflow mid-solve (`OverflowError`); `np.exp` overflow (`inf`, untraced from that call on, same
     array);
   - **re-validation:** a global changed between `odeint` calls retraces (counter hook); an in-place change of a
     global ndarray constant retraces;
   - **injected faults:** a test-only hook that perturbs one constant must be caught by validation (`mismatch`).
5. **Timing** (`test/odeint-timing.test.ts`, full tier): a traced Lorenz-shaped RHS called from Python ≤ 1 µs
   (CI bound 2 µs), and `eval` from TypeScript ≤ 0.2 µs (CI bound 0.5 µs).

## 12. Cost model and micro-benchmark

**The target.** For the Lorenz lab, 2× CPython is about 2.2 s for 4 solves and about 521,000 RHS calls, so
**about 4 µs per call all-in**, or 2-3 µs if our solver takes 1.3-2× SciPy's calls. The TypeScript step loop (steps
3-4) costs about 1-3 µs per step, that is about 0.5-1.5 µs per call. That leaves the RHS **at most about 1 µs**.

**Today's per-operation paths** (`trace_ops.py`, `trace_calls.py`; ns per operation, Sagebrush against CPython):

| operation | Sagebrush | CPython |
|---|---|---|
| `float * float` | 5.9 | 18 |
| `np.float64 * np.float64` / `+` | 1,660 / 1,633 | 64 / 64 |
| `float * np.float64` / `int * np.float64` | 1,721 / 1,239 | 67 / 76 |
| `np.float64 ** 2` | 1,153 | 86 |
| `np.exp(np.float64)` | **11,025** | 155 |
| `math.exp(x)` / `exp(x)` after `from math import exp` | 247-300 / **42** | 48 / 40 |
| `ndarray[i]` / `x, y, z = ndarray` | 111 / 285 | 81 / 604 |
| `np.array(list of 3)` | 1,909 | 397 |
| Lorenz RHS, `y` an ndarray (float args) / course form (int `r`, `s`) | 20,705 / 21,629 | 1,116 / 1,179 |
| the bridge (`np.array` + course RHS + `float()` of each output) | **24,658** | 1,856 |
| a Python function call / `len(list)` | 4.1 / 10.9 | 35 / 21 |

**What tracing could save, at three levels of the Python core** (`trace_interp.py`, Lorenz, 8 ops):

| approach | Sagebrush ns per RHS | vs 24,658 |
|---|---|---|
| a list-of-ops interpreter written in Python (**the lower bound of the benefit**) | 1,279 (CPython: 807) | 19× |
| straight-line generated Python (`exec`; not chosen: typed semantics would need guards in Python) | 352 | 70× |
| the TS bytecode, called from Python: `trace_bytecode.mjs`'s list-in/list-out loop (94 ns) plus a builtin call with a list argument (`fsum(list3)` 76 ns, `exp(x)` 42 ns) | **about 150-250 (estimate)** | 100-160× |

**The TS bytecode loop by itself** (`trace_bytecode.mjs`; node, Float64Array registers, switch on Int32Array quads):

| program | ns per eval |
|---|---|
| Lorenz (8 ops) | 47-52 (with the per-op non-finite check: 52-55) |
| SEIR-like (25 ops with `PDIV`, `NPOW`, `exp`) | 151-156 |

The shared functions it calls (`trace_libm.cjs`, ns per call): `glibcExp` 38, `glibcLog` 26, **`glibcPow` 117**,
**crmath `sin` 392, `cos` 402, `atan` 493**.

**What the loop needs in order to hit about 1 µs per Lorenz RHS:**
- no Python crossing and no allocation per call: `y`, `out` and `R` are preallocated Float64Arrays;
- typed arrays for code and registers;
- one `switch` per op.

The prototype meets all three, with a 20× margin. The margin shrinks only with transcendentals: crmath's
correctly-rounded `sin`/`cos` are about 0.4 µs each, so an RHS with three of them is about 1.2 µs, and bit-exactness
forbids a cheaper `sin`. That is the main cost risk for trig-heavy RHSs (a pendulum), not for the Lorenz lab, which
has none.

**Projection** (Lorenz lab, 4 solves, about 521,000-1,000,000 calls; estimates, to be confirmed by paired runs as
in the parent's section 6.3):

| configuration | per call | 4 solves | vs CPython's 1.1 s |
|---|---|---|---|
| Python core, Python RHS (step 1 alone) | about 18 µs solver + 25 µs RHS | 22-43 s | 20-40× |
| Python core + trace (this step alone) | about 18 µs + 0.2-0.4 µs | 9.5-18 s | 9-17× |
| TS core (steps 3-4), Python RHS | 0.5-1.5 µs + 10-25 µs | 5.5-26 s | 5-24× |
| **TS core + trace** | **0.55-1.6 µs** | **0.3-1.6 s** | **0.3-1.5×** |

Tracing is necessary but not sufficient: the 2× needs steps 3-4 as well. The parent's 6.5 table assumed 1-3 µs per
step with a 10-25 µs Python RHS; at about 521,000 calls, only the traced row reaches 2×.

**Side findings** (for the numeric lead, not in this PR's scope):
- A method call on a module (`math.exp(x)`, `np.exp(x)`) misses the call-site cache and costs about 200 ns more
  than the same function bound to a name (`m.exp(f)` 265 ns, `e = math.exp; e(f)` 75 ns).
- `np.exp` on a scalar goes through `ufunc.__call__` in Python: 11 µs.

## 13. Size and Core API

**Core API:** no change. `_odetrace` is a private (underscore) builtin module, `scipy.integrate.odeint`'s signature
is unchanged, and `node scripts/core-api-surface.mjs --check` must report nothing. No `core-api-changes.json` entry
is needed.

**Size** (estimates; the PR measures with `scripts/size-measure.mjs --record`, as the parent's section 7 does, and
adds a reviewed `.growth/<date>-odeint-trace.json` marker carrying the measured bytes):
- **Runtime core** (`cli/pyjs.cjs` and the web worker bundle), about 4-6 KB gzip:
  - `src/runtime/odetrace.ts`: about 350 lines (evaluator, `Program`, `Bound`, `rhsCall`, the Python type);
  - `src/trace-source.ts`: about 120 lines;
  - emitter and compile changes: about 25 lines;
  - table exports in `numpy.ts`, `modules.ts` and `ops.ts`: about 40 lines, mostly moves.
- **`engine/lib/mod-scipy.src`** (lazy): `lib/scipy/_odetrace.py`, about 450 lines, 5-7 KB gzip, plus about 10
  lines in `integrate.py`.
- **No change to:** precompiled library code (`$src` is emitted only for user code), wasm, or the engine.
- The emitted code of user cells grows by about 20 bytes per `def` and lambda.

## 14. Risks

1. **This spec departs from parent section 10's mechanism** (an evaluator flag and tracer objects running `f`). The
   reasons are in section 4. It needs the coordinator's and the runtime owner's sign-off by **Dec 8**. If they
   refuse, the fallback is the parent's design, with a check emitted at every call site, measured before deciding.
2. **The symbolic evaluator re-implements Python semantics for the subset.** Mitigations: the constants are Python's
   own results; the typed table is small and fully tested (11.1-11.2); validation runs every solve; and a mismatch
   disables tracing rather than returning wrong numbers.
3. **The source mapping** (`$src`, line, lambda ordinal, transforms). A wrong tree is caught by the parameter-name
   check and, failing that, by validation. A dropped script, or a script compiled through a path that doesn't pass
   `recordSource`, simply bails.
4. **Drift in the scalar paths.** #4191 B (an `np.float64` fast path) may route scalar ops differently. Section 7's
   shared tables, and a differential-test case pinning each scalar path to its opcode, make such drift fail the
   tests instead of passing silently. #4191 B must use the same tables.
5. **Transcendental cost** (crmath about 0.4 µs per call) bounds trig-heavy RHSs at about 1 µs each. That isn't a
   correctness risk.
6. **Coverage.** Every course `odeint` RHS is in the v1 subset. Textbook RHSs using `dydt = np.zeros(3); dydt[0] =
   …` are covered (fresh `SArr`); those using `@`/`sum` fall back until v1.1 pins the kernels' summation order.
7. **Schedule.**
   - Dec 8: review of this spec, plus sign-off on risk 1.
   - Dec 9-13: Codex implements the runtime pieces (sections 4, 6, 7) and the Python tracer.
   - Dec 14-16: tests 11.1-11.4 and the differential test.
   - Dec 17: PR, size table and paired timings on the Python core.
   - Dec 18-20: review and merge.

   The PR doesn't depend on steps 3-4. Only the `RhsSlot` interface must match theirs: ode2 reconciles it with
   `odeint-runtime-core.md` once that exists.
8. **Memory.** `R.scripts` already keeps every script's lines; `parseOpts` adds a reference per script, and cached
   trees are held per live function only (weak keys).
