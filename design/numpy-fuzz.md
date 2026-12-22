# NumPy differential fuzzing (Sagebrush vs NumPy 2.5.1): design

Owner: numeric lead. Status: design for review, revised after design review round 1 (Dec 13 2026; see "Changes after design review" at the end). No code yet.

This design follows the R differential fuzzer: the R lead's design `r-differential-fuzz-design.md` (approved Dec 13 2026) and the implementation brief built from it. Its code (`rill-fuzz/gen.py`, `run.py`, `shrink.py`, `triage.py`, `nightly.sh` and `test/rill-fuzz.test.ts`) is in review and not yet on master. The sections here use the same numbers as R's, so the two can be read side by side:

| § | R design | Here |
|---|---|---|
| 1 | what runs | what runs |
| 2 | reference pins | reference pins |
| 3 | operation registry | value builder and operation registry |
| 4 | run size and cost | run size and cost |
| 5 | shrinking | shrinking |
| 6 | classification and filing | comparison, classification and filing |
| 6a | reporting and regression rows | same |
| 7 | code layout | same |
| 8 | plan | plan and phases |

Sections 3, 6 and 8 add NumPy-only material: memory layouts, the bit-level comparator with ulp rules, known noise, and phases.

This design also reuses three things already on master:

- `numpy-tests/run.py`: the oracle env (`NPY_DISABLE_CPU_FEATURES`, `OPENBLAS_CORETYPE=Haswell`) and the "real NumPy vs Sagebrush, same program" model;
- `test/conformance/numpy-002/`: its `observe.py`/`record.py` split, its provenance record and its `KNOWN.json` format with drift checks;
- `rill-tests/oracle.py`: a prelude that pins the output options and writes provenance from inside the reference run.

**Clean room.** NumPy is a black box. As in R's design and the conformance corpora, no NumPy source is read, copied or paraphrased. Only outputs are compared.

## 1. What runs

Each night, a seeded generator writes N short Python programs over `numpy`. Each program runs under three engines:

- **NumPy 2.5.1** under CPython, the reference;
- **Sagebrush at master** (`node dist/src/cli.js`, the engine Sagebrush ships);
- **Sagebrush at track/numeric head**, so a difference shows up before it reaches master.

Every observable result goes through one **observer** (§6.1), the same file on both sides. The observer records:

- dtype, shape, strides, the flags, and the value bits of every array;
- which arrays share memory, from a write probe that needs no engine primitive (§6.1.2);
- the type and exact value of every scalar and tuple result;
- the exception class and message;
- the warnings, in order;
- the state of every live array after the program ends. In-place writes, `out=` and writes through views are therefore compared, not just return values. Every element of every array is defined, because storage NumPy leaves uninitialized is filled with a fixed sentinel right after it is created, on both sides (§6.1.3).

Each statement runs in its own `try`, so an exception in statement 3 doesn't stop statements 4 to 15 from being observed. A statement that needs a value an earlier statement failed to produce is recorded as `skipped` (with the failed statement's number) instead of run.

Anything that differs is a *case*. As in R's design, each case is **shrunk** (§5), **classified** (§6), **de-duplicated by signature**, then filed, counted or matched to a known record.

**One difference from R: programs run in batches.** In R's design every program gets a fresh process. Here, starting a process costs too much for that: about 0.8 s for Sagebrush with `import numpy`, against 0.26 s for CPython (measured Dec 13). R's Codex run found its own per-program estimate about 2.5x too low for the same reason. So:

- One process runs a **batch of 64 programs**, each in a fresh namespace.
- A per-program prelude resets `np.seterr`, `np.set_printoptions` and the warning filters.
- A **canary program** at the start and end of each batch checks that no state leaked between programs.
- A batch that crashes or times out is re-run one program per process, so each crash is pinned to one program.
- A nightly **shuffle pass** (the mpmath fuzzer's `--shuffle` idea, `bench/mpmath/fuzz.py`) re-runs 5% of batches in another order. A program whose result depends on its neighbours is filed as a crash-class bug (§6.3). This is only sound because no program reads uninitialized storage: in NumPy, `np.equal(np.empty(5, dtype=np.int64), 42)` can be all True or all False depending on what an earlier, freed array held. The sentinel fill of §6.1.3 removes that source of order dependence on both sides. A statement the registry marks `undefined` that somehow escapes the fill is excluded from shuffle classification, and the escape is reported as a generator bug.

## 2. Reference pins (black box only)

| Item | Pin |
|---|---|
| NumPy | 2.5.1, the wheel CI installs (`.github/workflows/ci.yml`) and `catalog/python/numpy.json` names |
| BLAS/LAPACK | scipy-openblas 0.3.33.112.0, bundled with that wheel |
| CPython | 3.14.x, the version `test/conformance/numpy-002/provenance.json` records |
| NumPy dispatch | `NPY_DISABLE_CPU_FEATURES="X86_V4 AVX512_ICL AVX512_SPR"`, as in `numpy-tests/run.py`. NumPy's AVX-512 loops sum in another order and differ in power/arctan2 reductions |
| OpenBLAS kernel | `OPENBLAS_CORETYPE=Haswell`, as in `numpy-tests/run.py`, PR #12958 and PR #12961 |
| Threads | `OPENBLAS_NUM_THREADS=1`, `OMP_NUM_THREADS=1` |
| Host | x86-64 with AVX2. ARM spot images are rejected |
| Locale and time zone | `LC_ALL=C.UTF-8`, `TZ=UTC`, `PYTHONHASHSEED=0` |

**Why the OpenBLAS pin is enforced, not just set.** OpenBLAS picks its kernel at run time. On GCP n2 (SkylakeX) a scaled Hilbert solve was finite, while Haswell kernels and Sagebrush gave `inf` (lessons `openblas-coretype-oracle` and `numpy-openblas-runtime-kernel`). That host dependence was just fixed in this repo. `NPY_DISABLE_CPU_FEATURES` does not pin OpenBLAS.

**Provenance check.** At startup the oracle process checks three things:

- `np.show_runtime()` reports `found == ["X86_V3"]` (AVX-512 not found);
- threadpoolctl reports OpenBLAS `architecture == "Haswell"` and `num_threads == 1`;
- `np.__version__ == "2.5.1"`.

If any check fails, the oracle **aborts the run**, as R's `/proc/self/maps` check does. A run that doesn't match its provenance is never reported.

**Provenance record.** It is written beside the results in `numpy-002`'s `provenance.json` shape:

- versions and `show_config(mode="dicts")["Build Dependencies"]`;
- the CPU model, with raw CPU flags hashed;
- active dispatch and the OpenBLAS core;
- the seed range and both Sagebrush commits.

## 3. Values and operations the generator can draw

Like R's, a program is an AST of **3 to 15 top-level statements** over a typed environment of live values. Each statement draws an operation whose argument types fit values that already exist. Every value has a type with these fields:

- `kind`: ndarray, NumPy scalar, Python scalar, tuple, dtype or slice;
- `dtype`, `ndim`, `shape` and `layout` (below);
- `writeable`;
- `base`: the value it is a view of, if any. This lets the generator write through views and then observe the base.

The registry gives one entry per drawable operation, with an area, argument generators, a weight, an **exotic tag set** (§6.3) and, where it applies, an **`undefined`** field naming which outputs or elements NumPy leaves uninitialized (§6.1.3).

**Catalog mapping.** Every entry has a `catalog` field, which takes exactly one of four forms:

| Form | Meaning | Example |
|---|---|---|
| `"numpy.add"` | the function's entry in `catalog/python/numpy*.json` | `add`, `linspace` |
| `{"via": "numpy.add"}` | an operator or `ndarray` method that stands for a function. The catalog has no `numpy.ndarray.*` entries, so methods and operators are mapped explicitly, and the target may itself be any of the other three forms | `a + b` and `a += b` via `numpy.add`, `-a` via `numpy.negative`, `a.sum()` via `numpy.sum`; `a.astype`, `a.view`, `a.tobytes` via `numpy.ndarray` (itself `uncataloged`) |
| `{"uncataloged": "numpy.equal"}` | present in Sagebrush but listed in `catalog/python/missing.txt` (a name with no catalog entry yet) | `equal`, `negative`, `empty_like`, `signbit`, `nextafter` |
| `{"absent": "numpy.fmod"}` | not in Sagebrush at all. Drawn anyway at normal weight; Sagebrush's `AttributeError(... is not in Sagebrush yet ...)` counts as a refusal (§6.3) | `fmod`, `mgrid`, `ldexp` |

**Census.** A check fails on four things:

- a `"numpy.X"` name the catalogs don't have;
- an `uncataloged` name that `missing.txt` doesn't list (it has been cataloged since, so the entry must move to the first form), or an `absent` name Sagebrush now exports;
- a catalog function with status `full` or `partial` (the two values the catalogs use; there is no `supported`) in a phase's areas that the registry never draws;
- a `via` whose target fails the rule for its own form;
- an entry that can leave storage uninitialized without an `undefined` field (§6.1.3).

**State on master (checked Dec 13 against `origin/master`).** Of the 104 `numpy.*` functions v0 draws (the v0 rows of §3.2 and the layout builders of §3.1), 60 have catalog entries (all `partial`), 35 are present in Sagebrush and listed in `missing.txt`, and 9 are absent: `mgrid ogrid fmod divmod spacing ldexp frexp modf logaddexp2` (`np.divmod` only; the builtin `divmod` on arrays works). The 35 are `empty_like true_divide remainder float_power negative positive absolute reciprocal equal not_equal less less_equal greater greater_equal fmin logical_or logical_xor signbit bitwise_and bitwise_or bitwise_xor invert left_shift right_shift exp2 arcsinh arccosh arctanh deg2rad rad2deg copysign nextafter logaddexp conjugate asfortranarray`. With the four forms the mapping rules pass over all 104 as they stand, so it is enforced from v0 and needs no catalog work first. Writing the 35 catalog entries is ordinary catalog work (`missing.txt` "may only shrink"); each one moves its registry entry from `uncataloged` to the first form, which the census then requires.

### 3.1 Arrays: dtype × shape × layout × values

**Dtypes:**

- `bool`;
- `int8`, `int16`, `int32`, `int64`;
- `uint8`, `uint16`, `uint32`, `uint64`;
- `float16`, `float32`, `float64`;
- `complex64`, `complex128`;
- `str` (`<U n`), `bytes` (`S n`);
- `object`.

Non-native byte order (`>f8`) is added in v4 (exotic).

**Shapes:**

- 0-d `()`;
- 1-d, lengths 0 to 9, plus occasional 17 and 33 to cross SIMD block edges;
- 1-d, lengths **127, 128 and 129** (and, at lower weight, 255, 256 and 257), to cross the pairwise-summation boundary. Lengths up to 33 can't reach it. Black-box evidence, identical in NumPy 2.5.1 and Sagebrush: with `a = np.zeros(129); a[0] = 2.**54; a[64] = -2.**54; a[-1] = 1`, `a.sum()` is `0.0` while `a[:-1].sum() + a[-1]` is `1.0`;
- 2-d, each axis 0 to 5, plus `(2, 129)` and `(129, 2)` at low weight, so `axis=` reductions cross the same boundary along a contiguous and a strided axis;
- 3-d, each axis 0 to 5;
- an empty array is any shape with a 0 axis: `(0,)`, `(3, 0)`, `(0, 0, 2)`.

**Layouts.** Each layout is built the way a user would build it. The observer records the resulting strides and flags.

| Layout | Built as |
|---|---|
| C | `np.array(values, dtype=...).reshape(shape)` |
| F | `np.asfortranarray(c)` |
| reversed | `base[::-1]`, or `base[:, ::-1]` per axis (negative strides) |
| strided | `base[::2]`, `base[1::3, ::2]` (non-unit positive strides) |
| transposed | `c.T`, `np.moveaxis(c, 0, -1)`, `c.swapaxes(0, 1)` |
| broadcast | `np.broadcast_to(c, bigger)`: zero strides, read-only. A write must raise `ValueError` |
| 0-d | `np.array(x, dtype=...)` and NumPy scalars `np.float32(x)` |
| empty | any of the above with a 0 axis |

**Values.** Values are drawn from pools per dtype and written into the program bit-exactly: floats through `float.fromhex`, complex from two such parts. Text-to-float conversion therefore can't hide a difference.

- **Ordinary values:** small integers, halves and quarters, and `0.1`-style decimals.
- **Floats:** NaN, ±inf, ±0.0, the largest and smallest normal, subnormals (`0x1p-1074` and others), and `max - 1 ulp`.
- **Integers:** the dtype's min and max, ±1 around them, and values past 2**53 in `int64` and `uint64`.
- **Cancellation patterns** for lengths 65 and up: `±2**54` (or the dtype's equivalent, `±2**25` for float32) at two positions on opposite sides of a power-of-two split, a small value elsewhere, zeros around them. These make a change of summation order change the result, rather than only its last bit.
- **Complex:** mixes of the float values in each part (`complex(nan, inf)`, `complex(-0.0, 0.0)`).
- **Strings:** empty, ASCII, non-BMP, trailing NULs in `bytes`, and lengths at the dtype's width.
- **Mixed object arrays:**
  - Python `int` (including bignums), `float`, `complex`, `bool` and `None`;
  - `str`, and nested lists;
  - NumPy scalars of other dtypes.

**Refusals are drawn on purpose.** Sagebrush refuses some inputs today with `NotImplementedError("... not supported ...")`. Examples are float16 (`lib/numpy/__init__.py`) and some `int64` values past 2**53. The generator still draws them at their normal weight, and the refusal counts in §6 measure the gap. The weights are kept in one table, so the owner can lower one without code changes.

### 3.2 Operations

| Area | Operations | Phase |
|---|---|---|
| Constructors | `array`/`asarray` (`dtype=`, `order=`, `copy=`, `ndmin=`) from lists, nested lists, scalars and other arrays; `zeros`/`ones`/`full`/`empty` and their `*_like` forms (`order=`, `dtype=`; `empty` and `empty_like` are `undefined` for every element, except with `dtype=object`, whose elements NumPy defines as `None` and which are compared like any other value); `arange` (int and float steps, negative steps, empty ranges); `linspace` (`endpoint=`, `retstep=`, `num=0/1`); `logspace`; `eye`/`identity`; `mgrid`/`ogrid` (slices with real and complex steps); `fromiter`; `astype` (all `casting=` values, `copy=`) | v0 |
| Ufuncs, arithmetic | `add subtract multiply divide true_divide floor_divide remainder fmod divmod power float_power negative positive absolute sign reciprocal` | v0 |
| Ufuncs, comparison and logic | `equal not_equal less less_equal greater greater_equal maximum minimum fmax fmin logical_and/or/xor/not isnan isinf isfinite signbit` | v0 |
| Ufuncs, bits and ints | `bitwise_and/or/xor/invert left_shift right_shift gcd lcm` | v0 |
| Ufuncs, float math | `sqrt cbrt square exp exp2 expm1 log log2 log10 log1p sin cos tan arcsin arccos arctan arctan2 hypot sinh cosh tanh arcsinh arccosh arctanh deg2rad rad2deg floor ceil trunc rint copysign nextafter spacing ldexp frexp modf logaddexp logaddexp2 heaviside conjugate` | v0 |
| Ufunc keywords | Every ufunc call draws a subset of: `out=` (fresh, an existing array, a view, the input itself for in-place, a tuple for two-output ufuncs, the wrong shape or dtype); `where=` (a bool mask, broadcast, with `out=` and without). With `out=`, the elements the mask leaves unwritten keep their earlier values, which are defined, and they are compared like every other element: `a = np.array([7, 9]); np.add([1, 2], 1, out=a, where=[True, False])` must leave `[2, 9]`, and a regression writing `[2, 3]` is data loss. Without `out=`, the unwritten elements of the fresh result are `undefined` and get the §6.1.3 sentinel; `order=` (`C F A K`); `casting=` (`no equiv safe same_kind unsafe`); `dtype=`/`signature=`; and Python and NumPy scalar operands (NEP 50 weak scalars) | v0 |
| Operators | `+ - * / // % ** @ & \| ^ ~ << >>`, comparisons, unary `-`/`+`/`abs`, and the in-place forms `+=` and so on (same-kind casting errors) | v0 |
| Reductions | `sum prod min max mean std var argmin argmax cumsum cumprod any all ptp nansum nanmean nanmax median percentile quantile average count_nonzero`, with `axis=` (None, int, negative, tuple), `keepdims=`, `dtype=`, `out=`, `where=`, `initial=` and `ddof=`; ufunc methods `reduce accumulate reduceat outer at` | v1 |
| Printing | `repr`, `str`, `print` of arrays and scalars of every dtype; `np.array2string`; `np.set_printoptions`/`np.printoptions` (`precision suppress threshold edgeitems linewidth floatmode sign legacy`); `format(np.float32(x))` | v1 |
| Memory | `np.shares_memory`, `np.may_share_memory` (both `absent` in Sagebrush today, so refusals until they land). These are user API and drawn as operations; the observer does not use them (§6.1.2) | v2 |
| Indexing and assignment | basic slicing (negative steps, out-of-range bounds), integer, boolean and mixed advanced indexing, `...` and `None`, 0-d indexing, `x[i] = v` with broadcasting and casting, writes through views (the base is observed afterwards), `take put place putmask copyto choose compress where nonzero argwhere`, `np.ix_`, and the out-of-bounds and wrong-shape errors | v2 |
| Shape and order | `reshape (order=) ravel flatten transpose swapaxes moveaxis expand_dims squeeze concatenate stack hstack vstack split array_split tile repeat flip roll broadcast_arrays`; `sort argsort (kind=stable) unique (return_*) searchsorted lexsort partition` | v2 |
| Linalg | `matmul dot vdot inner outer tensordot einsum`; `linalg.solve inv det slogdet lstsq eig eigh eigvals svd qr cholesky norm pinv matrix_rank matrix_power cond`, over float32/64 and complex64/128, including singular, nearly singular, scaled, empty and stacked (`(..., n, n)`) inputs | v3 |
| Strings, random, FFT | `np.strings`/`np.char` (`catalog/python/numpy-strings.json`); `np.random.default_rng(seed)` streams and `Generator` methods (bit-exact streams); `np.fft` | v4 |

**Widening rule (R's §3).** Some bugs found by review, a user or another tool are ones the generator *could* have drawn but didn't. Each such bug becomes a new drawer or a new argument shape, with a regression seed, in the same PR as the fix. As in R's #13680 lesson, an operation counts as covered only when its arguments vary too. For example, `out=` counts only once it has been drawn both aliased and non-aliased.

## 4. Run size and cost

These are estimates. The first VM run measures the real numbers and they replace these. R's estimate turned out about 2.5x low.

**Nightly volume:** 20,000 programs, about 9 statements each on average, under all three engines.

**Per program, once batched:**

- NumPy: about 5 ms of work, plus a 4 ms share of process start;
- each Sagebrush engine: about 60 ms, plus a 13 ms share of process start;
- the observer's write probe (§6.1.2): about 2 × owners × live arrays encodings per probed statement, plus the fine probe for aliased families. Not measured yet. If it doubles Sagebrush's time, the per-statement probe is cut to view-returning operations (the registry marks them), and the end-of-program probe is kept;
- total: about 0.16 CPU-seconds, or about 0.9 CPU-hours a night, before the probe.
- Shrinking adds at most 300 runs per case under each engine, with the number of cases shrunk capped per night (§5).

**VM:**

- one 16-vCPU spot VM, the cheapest available through `cheapest.py`/`sbvm.py`, as for R;
- 14 workers;
- about 5 minutes for the main run and up to about 25 for shrinking.
- A hard **60-minute deadline** is enforced by a separate teardown watcher, started before the run (lessons `paid-probe-independent-teardown` and `paid-instance-teardown-outside-driver`).
- If the measured rate can't meet the deadline, N drops before the deadline moves. R's Codex run (20,000 programs, about 137 minutes) shows this can happen.

**Cost:** under $0.25 a night, far inside the $100/day guard. The one-line summary includes the night's cost.

**PR gate mode:**

- 2,000 programs on one VM, about 3 minutes, on request for track/numeric PRs.
- **It compares per observation field, not per program.** A field is one leaf of the observation JSON, addressed by its path: `s3.result.dtype`, `s3.result.bits[2]`, `s5.exc.type`, `final.a.bits[1]`, `final.alias[a,b]`. For each field the gate looks at three values: NumPy's (N), master's (M) and head's (H). A field that one engine doesn't produce (a statement it skipped, an array it doesn't have) has the value `<absent>`.
- **A program fails the gate if any field has M == N and H ≠ N**, whatever the other fields do. Comparison never stops at the first difference: every statement is observed (each runs in its own `try`, §1), and every field after a known difference is still compared. Example: `x, s = np.linspace(-3, 5, 5, retstep=True)` followed by the masked write of §3.2. NumPy's step is a `numpy.float64` and Sagebrush's is a `float`, a difference master already has. If head wrote `[2, 3]` into `a`, the field `final.a.bits[1]` has M == N == `9` and H == `3`, so the gate fails. A whole-program "master already differs" check would have passed it.
- **A field with M ≠ N and H ≠ M is reported** as a changed difference and needs a reviewer's ack. A changed difference can be a partial fix, or a new bug on top of an old one.
- A field with M ≠ N and H == N is a fix, listed in the gate's report. A field with M ≠ N and H == M is not reported.
- Fields under a §6.2 tolerance are equal when they are within it. The rule is otherwise the same.

## 5. Shrinking

Shrinking reduces a case's program to a smaller one that still shows the same bug.

- It is AST delta debugging, run to a fixpoint, as in R's design.
- The **predicate** is "same class as before, and the same first *unexplained* differing operation". A differing field is explained when a KNOWN entry or a noise rule (§6.4) covers it. Shrinking works on the first field that isn't explained, so a known difference earlier in the program can't mask the new one. Requiring the same operation too stops a shrink from sliding onto a different bug, which R's class-only predicate allows.
- Each candidate re-runs NumPy and the Sagebrush engine that differed.

The steps, in order. Steps 3 to 6 are new for NumPy, and step 3 is what makes a reproducer *ordinary* when it can be:

1. Drop whole statements, largest chunks first.
2. Inline or remove unused variables.
3. **Make it ordinary.** Replace each value's layout with C-contiguous. Replace exotic values (subnormals, extremes, NaN payloads, ±0) with ordinary ones. Replace `float16`, `object` and `uint64` with `float64` or `int64`. Each replacement is kept only if the predicate still holds.
4. Shrink shapes: drop axes, cut axis lengths toward 1, and try 0-d.
5. Replace values with the simplest of the same dtype (`0`, `1`, `-1`, `0.5`), then shrink magnitudes.
6. Drop optional keywords (`out=`, `where=`, `order=`, `casting=`, `dtype=`, `axis=`).

**Cap:** 300 oracle runs per case, then the smallest program found so far is filed. At most 200 cases are shrunk a night, chosen by class priority (§6.3). The rest are grouped by their un-shrunk signature and wait for the next night.

**Output:** the shrunk program is a **standalone script**. It prints the observer's output, needs nothing from the fuzzer, and gives the same result under `python3` with NumPy 2.5.1 and under `node dist/src/cli.js`.

## 6. Comparison, classification and filing

### 6.1 The observer

`numpy-fuzz/observe.py` runs unchanged under both engines, as `numpy-002`'s `observe.py` does. It encodes each statement's result, and at the end every live array, as canonical JSON.

**It uses only primitives that work the same on both engines today.** Checked Dec 13 with NumPy 2.5.1 and a Sagebrush CLI built Dec 10 from track/numeric, and against `lib/numpy/__init__.py` and `src/runtime/numpy.ts` on `origin/master`:

| Primitive | NumPy 2.5.1 | Sagebrush | Observer |
|---|---|---|---|
| `np.shares_memory`, `np.may_share_memory` | work | `AttributeError` (not exported) | not used |
| `a.view(np.uint64)` | works, except where the itemsize changes on a 0-d array (0-d complex128) | `TypeError: view() takes no arguments` (`M("view", ...)` in `numpy.ts` takes no dtype) | not used |
| `a.__array_interface__` | works | `AttributeError` (no such attribute) | not used |
| `a.tobytes()` (C order) for bool, int ≤ 2**53, float32/64, complex64/128, 0-d, reversed views | works | works, the same bytes (`_tobytes` in `numpy.ts`, `_m_tobytes` in `__init__.py`) | used for floats and complex |
| `a.tobytes()` for `<U` arrays, or int64/uint64 past 2**53 | works | `NotImplementedError` | not used: `tolist()` instead |
| `a.base`, `a.flags.owndata`, `a.setflags(write=True)` on an owner, `a.copy()`, `a[idx] = v`, `a[...] = b` | work | work, the same results (`base` of a reversed view, of `broadcast_to` and of `c.real` is the owner on both) | used |

#### 6.1.1 Encoding values

- **Arrays:** dtype string (`str(a.dtype)` and `a.dtype.str`), shape, strides, and the flags `C_CONTIGUOUS F_CONTIGUOUS OWNDATA WRITEABLE ALIGNED`. Values in C order:
  - float and complex dtypes: the C-order `a.tobytes()` in hex, split per element (and per part for complex). This keeps ±0 and works for 0-d arrays, including 0-d complex128, where `view(uint64)` fails even in NumPy;
  - bool and integer dtypes: `a.tolist()`, exact Python ints (equal to the bits, and it avoids Sagebrush's refusal of `tobytes` past 2**53);
  - `<U` arrays: `a.tolist()`, each str encoded as code points; `S` arrays: `a.tolist()`, each as bytes in hex;
  - object elements: encoded recursively by type and value, as scalars are.
- **Scalars and other results:** every result is encoded recursively, with its exact type name *and* its value. The type alone is not enough: `np.argmax([1, 2])` and `np.argmax([2, 1])` both return a `numpy.int64`, but the values are `1` and `0`.
  - NumPy scalars (`numpy.int64`, `numpy.float32`, `numpy.complex128`, ...): type name and value. Integers and bools via `int(x)`; floats via `float(x).hex()`, exact for float16/32/64 and keeping −0; complex via both parts' `float.hex()`.
  - Python `int`, `bool`, `float`, `complex`, `str`, `bytes`, `None`: the same, with the Python type name. So `float` vs `numpy.float64` shows (numpy-002 K01), and so does its value.
  - `tuple` and `list`: the type name, then each item encoded recursively. `linspace(..., retstep=True)` and two-output ufuncs are tuples. `dtype`: `str` and `.str`. `slice`: its three fields.
  - 0-d arrays are arrays, not scalars, so `np.add(np.array(1), 2)` returning an `ndarray` instead of a `numpy.int64` shows as a type difference.
- **Exceptions:** the class, its MRO up to `Exception`, and the message.
- **Warnings:** category and message, in order. `np.errstate` flags are included.
- **Printing ops:** the exact text.
- **Canonicalization:** NaN payloads and NaN signs are canonicalized (lesson `rill-numerics-python-raises`: never rely on NaN payloads), and object addresses in reprs are masked. Nothing else is masked: every element is defined (§6.1.3), so every element is compared.

#### 6.1.2 Memory sharing: the write probe

The observer needs to know which arrays share memory, to catch a copy where NumPy returns a view and the reverse. Neither `np.shares_memory` nor a data pointer (`__array_interface__`) exists in Sagebrush. So the observer finds sharing by writing, which works identically on both engines:

1. **Owners.** Collect every array that owns its memory (`flags.owndata`) among the live arrays and along their `.base` chains.
2. **Coarse probe, per owner R.** Save `R.copy()` and R's writeable flag, and set R writeable (owners allow it on both engines). Write the constant `c1` to all of R, then `c2` (for example `1` then `2`, `1+1j` then `2+2j`, `"a"` then `"b"`, two distinct sentinel objects). Every element of R differs from at least one of the two, in both parts for complex. After each write, re-encode each live array with §6.1.1. An array whose encoding changed shares memory with R. Restore R with `R[...] = saved` and restore the flag. Then check that R's encoding equals the one recorded before the probe. A failed restore is an observer error, filed as a crash on the engine where it happened.
3. **Fine probe, only where 2 or more arrays share an owner.** Write each element of R in turn (both parts in turn for complex) and record which elements of which arrays change. This gives each element an address `(owner, k, part)`. Two arrays share memory when their address sets intersect. It also tells apart `R[:1]` and `R[1:]`, which share an owner but not memory, and `c.real` and `c.imag`, which share elements but not parts. Owners have at most 257 elements, so this costs at most a few hundred writes.
4. **What is recorded.** For each pair of live arrays, `final.alias[a,b]`: shared or not. For each statement result, whether it shares memory with each array input. An array not reached from any owner (none in v0: the generator draws no `frombuffer`) is recorded as `unresolved` on both sides.

The probe runs after the statement's values are encoded, and leaves the state as it found it. Both engines therefore run the rest of the program on the same state. A prototype of steps 1 to 3 (`a`, `a[::-1]`, `np.broadcast_to(a, (2, 3))`, `c.real`, `c.imag`, `c.T`, a strided view of an F-ordered owner) printed byte-identical address maps under NumPy 2.5.1 and Sagebrush on Dec 13.

**Why a fallback, not a phase-0 primitive PR.** Adding `np.shares_memory` or `__array_interface__` to Sagebrush first was considered and rejected for the observer, for three reasons:

- The probe needs nothing new, so v0 isn't held behind another PR.
- An observer that called `np.shares_memory` on Sagebrush would be trusting the code under test to grade itself. The probe sees only what a user's writes would see.
- The fine probe is stronger than a boolean overlap: it gives the exact element map of every view.

`shares_memory` and `may_share_memory` are still drawn as operations (§3.2, v2), so the gap shows as refusals until they land.

#### 6.1.3 Uninitialized storage: the sentinel fill

NumPy leaves some storage uninitialized. Any value there is correct NumPy behaviour, so comparing it means nothing, and reading it can make a program depend on its neighbours (§1). The first design stopped recording those elements. That hid real writes: the elements a `where=` mask leaves unwritten in an existing `out=` keep defined values and must be compared, and nothing tracked a value through aliases and later operations.

This design removes uninitialized storage instead of tracking it. Right after a statement whose registry entry has an `undefined` field, the renderer emits a call to `_obs.define(...)`. On both engines it writes a fixed sentinel into exactly the storage NumPy left uninitialized:

| Source (v0) | Uninitialized | Sentinel written |
|---|---|---|
| `np.empty`, `np.empty_like` with any non-object dtype | every element | the dtype's sentinel, below |
| `np.empty`/`np.empty_like` with `dtype=object` | nothing: NumPy fills `None` | nothing. The `None`s are compared (Sagebrush's `empty_like(..., dtype=object)` gives `[0, 0]`, a bug this catches) |
| a ufunc with `where=` and no `out=` | the elements where the broadcast mask is False | the dtype's sentinel at those elements |
| a ufunc with `where=` and `out=` | nothing: unwritten elements keep `out`'s defined values | nothing. They are compared |

The sentinels are a fixed table per dtype, one value for each, chosen to be unlikely as a result: for example `-7` for signed integers, the dtype's max−6 for unsigned ones, `-7.25` for floats, `-7.25-7.25j` for complex, `False` for bool and `"?"` for str. The fill is done element by element with `x[idx] = s`, the same primitive as the probe.

Writing the sentinel is a legal NumPy execution: those elements could have held anything, including the sentinel. So after the fill, the program is deterministic on both engines, every element of every live array is defined, and no later statement can read uninitialized storage, through a view, an alias or a later operation. Nothing has to be tracked.

- **Not hidden.** A wrong write into storage that was defined, through any alias, is compared.
- **Hidden, correctly.** A Sagebrush result that writes past the `where=` mask into a fresh output is overwritten by the sentinel. NumPy leaves those elements undefined, so that is not a bug.
- **A 0-d result with `where=` and no `out=`** may come back as a NumPy scalar, which can't be written. Its value is undefined. Only its type is recorded, and the generator removes it from the environment, so nothing reads it.
- The registry census (§3) checks that every v0 entry that can produce uninitialized storage has an `undefined` field. Later phases add sources as they come: `np.ndarray(shape)`, `ndarray.resize` and others.

### 6.2 The comparator

**Exact by default.** Bits, dtype, shape, strides, flags, exception class and warnings must all match. Bits are exact for:

- `+ - * /`, `sqrt`, `fma`-free arithmetic, comparisons, all integer and bool operations, and casts;
- rounding, `floor_divide`/`remainder`/`divmod`;
- `nextafter`/`spacing`/`copysign`/`ldexp`/`frexp`/`modf`;
- min/max, constructors, indexing, sorting and printing.

In all of these NumPy's results don't depend on the platform, and Sagebrush must match them.

**ulp tolerance** applies only to fields marked platform-dependent in `numpy-fuzz/tolerance.json`. Each row names the ufunc or function, the dtype, the bound and the reason.

- **Starting rows:**
  - float64 transcendentals (`exp log sin cos tan arc* *h log1p expm1 cbrt power arctan2 hypot`): 1 ulp;
  - float32 transcendentals: 2 ulp;
  - complex transcendentals: 2 ulp per part.

  NumPy's SIMD loops for these vary by dispatch target.
- **Calibration:** v0 replaces these bounds with measured ones. The calibration runs the same seeds under NumPy itself with `X86_V3` and with baseline dispatch, and records the largest difference NumPy shows between its own targets.
- **Rules:**
  1. A tolerance never applies to the class of a value. NaN vs number, ±inf vs finite, +0 vs −0, and subnormal vs zero (flush) must match exactly.
  2. A tolerance never applies to dtype, shape, strides, exceptions or warnings.
  3. ulps are counted in the result dtype, on each part separately for complex.
  4. Reductions are exact. Sagebrush reproduces NumPy's pairwise summation order, so a sum that differs is a finding. A known order difference goes in KNOWN with a reason.
- **Linalg (v3)** has no elementwise tolerance. It uses residual and backward-error checks:
  - `‖Ax − b‖` within a stated multiple of `ε‖A‖‖x‖`;
  - eigenpairs canonicalized and compared as in `numpy-002` (rtol 1e-12, atol 2e-14 on well-conditioned inputs);
  - beyond that, both sides' backward errors must be within the bound.

  This is the Nov 24 BLAS-order ruling: a difference that BLAS kernel order explains is not a bug.

### 6.3 Classification (the Dec 11 blocker rule)

Every drawn value and operation carries **exotic tags**. These are the blocker rule's "unusual memory layouts, extreme magnitudes, rare combinations":

- negative or zero strides on an axis of length 2 or more, and broadcast arrays. A stride on an axis of length 0 or 1 is never used to reach a second element, so it is not exotic: `np.zeros((3, 0)).strides` is `(0, 0)` in both engines, and that array is an ordinary empty array;
- non-native byte order, float16, object arrays;
- subnormals, values within 1 ulp of overflow, integers past 2**53;
- `casting="unsafe"`, aliased `out=` that partly overlaps its input;
- 3 or more exotic features in one statement.

A case is **ordinary** when its *shrunk* program carries no exotic tag. Shrinking step 3 has already tried to remove each one.

| Class | Rule | Action |
|---|---|---|
| **Crash / hang** | Sagebrush exits with an internal error, a JS exception, a wasm trap, a traceback from inside `lib/numpy` that isn't a NumPy exception class, or a 20 s per-program timeout, where NumPy doesn't. Also a shuffle-order dependence | **Blocker** if ordinary, else filed backlog |
| **Data loss** | A live array's final state differs while both sides succeed: an `out=`/in-place/view write that was lost, misplaced or written past a `where=` mask | **Blocker** if ordinary, else filed backlog |
| **Silent wrong** | Both succeed, and a value (beyond §6.2 tolerance), a dtype or a shape differs | **Blocker** if ordinary, else filed backlog |
| **Printing** | Both succeed, values equal, printed text differs | Filed, backlog. See open question 3 |
| **Error vs value** | One raises, the other returns. Sagebrush raising where NumPy returns is filed. NumPy raising where Sagebrush returns is backlog | Filed, backlog (not a crash under the rule) |
| **Exception / warning** | Both raise but class or message differs, or warnings differ | Backlog (the rule names exception-type differences) |
| **Metadata** | Only strides, flags or view-vs-copy differ | Backlog |
| **Refusal** | Sagebrush's documented `NotImplementedError(... not supported ...)`, or its `AttributeError(... is not in Sagebrush yet ...)` for a name it doesn't export (the registry's `absent` entries) | Not filed. Counted per operation and dtype as a coverage gap |
| **Known** | The signature is in `numpy-fuzz/KNOWN.json` | Recorded, with a "seen again" count. Not filed |
| **Noise** | A §6.4 rule matches | Counted per rule. Not filed |

**Signature:** sha1 of:

- the class;
- the sorted op set of the shrunk program;
- the sorted exotic-tag set;
- the first *unexplained* differing field path (for example `s3.result.dtype`, `final.a.bits[2]`, `s1.exc.type`). Fields a KNOWN entry or noise rule covers are skipped, as in the PR gate (§4);
- that field's two values with digits masked.

A program is **Known** or **Noise** only when every differing field is explained. One unexplained field makes it a case, whatever comes before or after it.

Each new signature is one GitHub issue, labelled `fuzz-numpy`, with its class and `blocker` or `backlog`. The issue contains:

- the shrunk standalone script;
- both observer outputs and the first difference;
- the seed, both Sagebrush commits and the provenance.

A signature seen again adds a "seen again (seed …)" count to its issue instead of opening a new one. Blockers are also sent to the numeric lead at once. Everything else is in the nightly report.

### 6.4 Known divergences and known noise

**`numpy-fuzz/KNOWN.json`** uses the conformance format (`test/conformance/numpy-002/KNOWN.json`), keyed by signature. Each entry has:

- `owner`;
- `backlog` (the issue);
- `reason`;
- the exact `observed` output.

As in the conformance README, each KNOWN entry must still reproduce. A KNOWN signature that stops appearing for 7 nights in a row, or now produces a different observation, is listed as **drift** in the report. Then either the fix is confirmed and the entry becomes a regression row (§6a), or it is re-triaged.

**`numpy-fuzz/noise.json`** holds rules, not signatures, for differences that are deliberate or platform noise:

1. **Sagebrush more accurate (complex power and similar).** Sagebrush is deliberately more accurate than NumPy in some complex `power` cases. A rule lists the ufunc and dtypes it covers. For those, a difference beyond tolerance goes to a **referee**: mpmath 1.3.0 at 256 bits evaluates the exact result from the same input bits, on the oracle side. If Sagebrush's error in ulps is at most NumPy's, and the value classes match (rule 1 of §6.2), the case is noise "sagebrush-more-accurate". Otherwise it is a finding. The referee only runs for ops listed in a rule. It never makes "more accurate" a general excuse.

   **Branch cuts and signed zeros.** mpmath has no −0: `mpmath.mpc(complex(-2.0, -0.0))` is `-2+0j`. So a referee that hands the input to mpmath as it is evaluates the wrong side of the principal log's cut. `np.power(np.array([complex(-2., -0.)]), 1j)` is about `17.800721+14.786006j` in both engines, while `mpmath.power` at 256 bits gives `0.033242+0.027612j`, the result for `-2+0j`. Such a referee would call a regression that drops the −0 "more accurate". So:
   - The referee never passes a complex input to an mpmath function that has a branch cut. For `power`, it computes `exp(w · L)` itself, where `L = log|z| + i·θ`. The argument θ is `copysign(π, z.imag)` when `z.real < 0` and `z.imag` is ±0, and `atan2(z.imag, z.real)` in mpmath otherwise. The sign of a zero part is read from the input bits, never from an mpmath value. Checked Dec 13: this gives `17.800720977640488+14.786006499422168j` for `complex(-2., -0.)` (within 2 ulp of both engines) and `0.033242...+0.027612...j` for `complex(-2., +0.)`.
   - Each op in the rule has a **branch table** that says which zero parts select a branch (for `power`: the base on the negative real axis). Inputs not in the table with a ±0, ±inf or NaN part, a zero base, and any output part that is zero, inf or NaN are **not adjudicated**. They stay findings, under rule 1 of §6.2.
   - The referee has fixtures: the input above, with each sign of zero, must give the matching value above. They run in the oracle environment at the start of every nightly and PR-gate run, next to the provenance check. A failure aborts the run, so a referee that loses the sign never adjudicates.
2. **BLAS kernel order** (the Nov 24 ruling). If a linalg or `matmul` difference disappears when the oracle runs under another `OPENBLAS_CORETYPE` (Sandybridge, without FMA), it is noise. `optional/pandas/known.json` has the FMA examples.
3. **SIMD-dependent transcendentals** within the calibrated bounds of §6.2.
4. **Object reprs' addresses**, masked by the observer. There is no noise rule for undefined values any more: uninitialized storage gets a sentinel before anything can read it (§6.1.3), so every element is compared. That includes the elements `where=` leaves unwritten in an existing `out=`, and `np.empty(..., dtype=object)`'s `None`s.

Every noise rule has a counter in the nightly summary. A rule whose count jumps (more than 3x its 7-night median) is flagged, because it may be hiding a real regression.

## 6a. Reporting and regression rows

These rules are as R's §6a.

**Nightly summary to the coordinator, one line:**

- programs run;
- new signatures by class, with the blocker count first;
- known and noise counts;
- operations never drawn;
- the top 3 refusals;
- the night's cost in $.

**First week:** the counts by class go to William.

**Where results go:**

- `results.jsonl` holds one record per program;
- `report.md` and `summary.txt`;
- `issues/<sig>.md` holds the drafts;
- the provenance.

These are uploaded to the same report location as R's nightly (the `nightly.sh` TODO) and kept for 30 days. Issues are the only thing that lasts.

**Regression rows.** When a signature is fixed, the fix PR adds its shrunk script as a row in `numpy-tests/fuzz/`. A small `test_fuzz_rows.py` program prints the observer output of each row, and `numpy-tests/run.py` runs it against live NumPy 2.5.1 in CI, as it does today. This way the fuzzer's finds become permanent differential tests, with the existing expected-pass ratchet (`numpy-tests/expected-pass.json`). The fixed signature's KNOWN entry, if any, is deleted in the same PR.

## 7. Code and where it lives

All new files, under `numpy-fuzz/`, the same layout as `rill-fuzz/`:

| File | What it does |
|---|---|
| `gen.py` | Seeded generator. Uses `random.Random(seed)` only, never the global RNG or NumPy's. Holds the registry, typed environment, value builder, AST with JSON round-trip, and the renderer to Python source. `--seed S --count N --out DIR` writes `<seed>-<i>.py`, `.ast.json` and `.ops.json`. `--registry` prints the registry |
| `observe.py` | §6.1, shared unchanged by both engines: value encoding, the write probe, `define` (the sentinel fill) |
| `run.py` | Batches programs and runs NumPy and each Sagebrush CLI (`--sagebrush NAME=CMD`, repeatable). Checks provenance, isolates crashes, runs the shuffle pass, compares (§6.2) and writes `results.jsonl` |
| `shrink.py` | §5 |
| `triage.py` | §6.3 and §6.4. Computes signatures, applies KNOWN and noise, runs the referee, writes the reports and issue drafts |
| `tolerance.json`, `noise.json`, `KNOWN.json` | owned by the numeric lead |
| `nightly.sh` | VM via `sbvm.py`, separate teardown watcher, oracle venv staging (pinned wheel hashes), build of both CLIs, run, shrink, triage, upload |
| `README.md` | usage and the registry summary |

`test/numpy-fuzz.test.ts` runs in CI with Sagebrush only, no NumPy, as `test/rill-fuzz.test.ts` does. It checks four things:

- 50 fixed seeds give byte-identical programs;
- every registry op is drawn over 2,000 seeds, and the census (§3) passes;
- those 50 programs run without an internal error;
- shrinking works on a planted toy predicate;
- the observer's own fixtures, under Sagebrush: the write probe's address map for the §6.1.2 prototype's arrays, the masked write with `out=` (`[2, 9]`), `argmax` values, and a restore check after every probe.

The gate's per-field rule (§4) is tested on synthetic observation triples in brief B. One fixture is the `linspace` step plus a masked write that turns `[2, 9]` into `[2, 3]`, which must fail the gate.

## 8. Plan and phases

**Phases.** Each phase adds registry areas (§3.2), their tolerance rows and a calibration run, and starts in PR-gate mode before it joins the nightly run.

**No phase-0 prerequisite PR.** The observer uses only primitives that already work on both engines (§6.1), and the census accepts the catalog as it is on master (§3). Neither the missing `shares_memory`/`__array_interface__`/`view(dtype)` nor the 35 uncataloged functions block v0. Both are tracked as normal work: the 35 catalog entries as catalog PRs, and `shares_memory`/`may_share_memory` as v2 refusals until they land.

- **v0: ufuncs and constructors.** This includes all of §3.1's builder (every dtype, layout and value pool), the ufunc keywords, the operators and `astype`. It also includes the whole pipeline:
  - observer (value encoding, write probe, sentinel fill), the per-field comparator and gate, shrinker and triage;
  - KNOWN and noise;
  - the nightly VM run and regression rows.
- **v1:** reductions, ufunc methods and printing.
- **v2:** indexing and assignment, and shape and order operations. This is the main data-loss surface.
- **v3:** linalg, with residual comparators and the BLAS-order noise rule.
- **v4:** `np.strings`/`np.char`, `random.Generator` streams, `fft`, and non-native byte order.

**Dates:**

| Date | Step |
|---|---|
| Sun Dec 13 | this design, for review |
| Mon Dec 14 | Codex briefs A and B (below) launched. Tolerance and noise rows and the exotic-tag table drafted by the numeric lead in parallel |
| Tue Dec 15 to Wed Dec 16 | v0 PR, with a first 2,000-program VM run and its calibration in the PR body. Nightly on once it merges |
| Weekly after that | one phase per week, with measured counts, and the registry widened after every miss |

### Work split

William's Dec 12 rule allows Codex to write Sagebrush code through `cx-task.sh`, with Opus managing it. As for R, Codex jobs get written briefs that paste the approved design. The numeric lead reviews every patch, and the briefs fix the interfaces between jobs: the AST JSON schema and the observation JSON schema.

**Suits Codex (`cx-task.sh`, one brief each):**

- **Brief A, generator and observer:**
  - `gen.py`: registry from §3.2 v0 rows with the four catalog forms and `undefined` fields, typed environment, value builder (including lengths 127 to 129 and the cancellation patterns), per-statement `try` rendering, AST round-trip;
  - `observe.py`: §6.1.1 to §6.1.3;
  - `test/numpy-fuzz.test.ts`.

  Verification: determinism, the coverage census against the catalog, and 2,000 programs under Sagebrush only, reported by outcome.
- **Brief B, runner, comparator, shrinker and triage:**
  - `run.py`: batching, crash isolation, shuffle pass, provenance abort;
  - the §6.2 comparator over `tolerance.json`, field by field, and the §4 gate rule;
  - `shrink.py`, `triage.py` (all differing fields explained before a program counts as Known or Noise) and the mpmath referee with its branch table and fixtures;
  - verified on synthetic fixtures, with mutants caught, as R's Codex run did.
- **Brief C, after v0 merges:**
  - `nightly.sh` and the teardown watcher;
  - the `numpy-tests/fuzz/` regression-row harness;
  - each later phase's registry rows (v1 to v4), one brief per phase.

**Stays with the numeric lead:**

- the design;
- `tolerance.json` and the calibration;
- `noise.json` (each rule needs a reason a reviewer can check);
- the exotic-tag table, which decides blocker vs backlog;
- `KNOWN.json` entries;
- triage of the first week's findings, and routing.

## Open questions

1. **Oracle version.** CI, the catalog and `numpy-002` pin NumPy 2.5.1. A Nov 29 lesson calls 2.5.5 the "project oracle". This design uses 2.5.1, to match CI and the regression rows. Is that right?
2. **"Ordinary" via exotic tags.** Is the tag list in §6.3 the right line for the blocker rule? In particular, does an empty array or a 0-d array count as ordinary? This design says yes. (Round 1 settled one part: a zero stride on an axis of length 0 or 1 is not exotic, so `np.zeros((3, 0))` is ordinary, as intended.)
3. **Printing differences on ordinary arrays.** They are user-visible. Should they be silent-wrong blockers rather than backlog?
4. **Sagebrush raising a NumPy exception where NumPy returns, on ordinary input.** This design files it as backlog, because it is not a crash. Should it be raised to a blocker?
5. **"More accurate" scope.** Only rule-listed ops (complex `power` now) are adjudicated by the referee. Should other ops be added, or should every accuracy difference stay a finding?
6. **float16 weight.** Today every float16 draw is a refusal. Keep full weight (it measures the gap), or lower it until float16 lands?
7. **Track gate.** Should the PR gate be required for track/numeric PRs, or only advisory?
8. **Batch isolation.** 64 programs per process, plus canaries and the shuffle pass. Is that enough isolation, or should crash-class findings always be confirmed in a fresh process before filing? This design does confirm them. (Round 1 removed one source of false shuffle alarms: no program reads uninitialized storage, §6.1.3.)
9. **Probe cost.** The write probe (§6.1.2) is unmeasured on Sagebrush. Is the fallback in §4 (probe only view-returning statements, plus the end of the program) acceptable if it is needed? Or should `np.shares_memory` be added to Sagebrush as an optimization, with the observer still checking it against the probe?
10. **Changed differences in the gate.** §4 asks a reviewer to acknowledge a field where master and head both differ from NumPy, and differ from each other. Should that block the gate instead?

## Changes after design review

Round 1 (Codex, HOLD at `ab107a6ba7`). Each defect, and the section that fixes it:

| # | Defect | Fix | Section |
|---|---|---|---|
| 1 | The observer used `np.shares_memory` and `view(uint64)`, which Sagebrush lacks (and `view(uint64)` fails in NumPy for 0-d complex128) | Values via C-order `tobytes()` (floats, complex) and `tolist()` (ints, bools, strings). Memory sharing found by a write probe through owners, which needs no new primitive. `__array_interface__` is absent in Sagebrush too, so a pointer-and-extent route would have needed a prerequisite PR. The probe was chosen instead, with the reasons given. Prototype gave identical address maps on both engines | §6.1 table, §6.1.1, §6.1.2, §8 |
| 2 | The census would reject required ops such as `equal`, `negative`, `empty_like`, `signbit`, `nextafter`, and it used `supported` where the catalogs say `full` | Four catalog forms (cataloged, `via`, `uncataloged` from `missing.txt`, `absent`), the census rules restated, and master's state counted: 60 cataloged, 35 uncataloged, 9 absent | §3 |
| 3 | Unwritten-element rules hid wrong `where=` writes, and object `empty` is defined | Uninitialized storage gets a sentinel at creation, on both engines, so nothing is masked. Unwritten `out=` elements under `where=` are compared, and object `empty`'s `None`s too. The undefined-values noise rule is removed | §3.2 (constructors, ufunc keywords), §6.1.3, §6.4 rule 4 |
| 4 | The mpmath referee dropped −0 and rewarded the wrong branch | The referee builds `log z` itself, with the sign of a zero part taken from the input bits. A branch table per op, inputs outside it not adjudicated, and fixtures for both signs of zero | §6.4 rule 1 |
| 5 | Scalars were recorded by type only | Every result encoded recursively by type and exact value: scalars, tuples, dtypes, slices | §6.1.1 |
| 6 | The gate compared whole programs | Per-field gate (M == N and H ≠ N fails), every statement observed via per-statement `try`, changed differences reported. Triage and shrinking also skip only explained fields | §1, §4, §5, §6.3 |
| 7 | Lengths up to 33 miss the pairwise-sum boundary | Lengths 127, 128 and 129 (and 255 to 257), shapes `(2, 129)` and `(129, 2)`, and cancellation value patterns | §3.1 |

Two backlog notes about this design were also taken up:

- the zero-stride tag now ignores axes of length 0 or 1 (§6.3);
- shuffle classification can't be fooled by undefined storage, because none is read (§1, §6.1.3).
