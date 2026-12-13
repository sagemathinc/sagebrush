# NumPy differential fuzzing (Sagebrush vs NumPy 2.5.1): design

Owner: numeric lead. Status: design for review (Dec 13 2026). No code yet.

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
- the exception class and message;
- the warnings, in order;
- the state of every live array after the program ends. In-place writes, `out=` and writes through views are therefore compared, not just return values.

Anything that differs is a *case*. As in R's design, each case is **shrunk** (§5), **classified** (§6), **de-duplicated by signature**, then filed, counted or matched to a known record.

**One difference from R: programs run in batches.** In R's design every program gets a fresh process. Here, starting a process costs too much for that: about 0.8 s for Sagebrush with `import numpy`, against 0.26 s for CPython (measured Dec 13). R's Codex run found its own per-program estimate about 2.5x too low for the same reason. So:

- One process runs a **batch of 64 programs**, each in a fresh namespace.
- A per-program prelude resets `np.seterr`, `np.set_printoptions` and the warning filters.
- A **canary program** at the start and end of each batch checks that no state leaked between programs.
- A batch that crashes or times out is re-run one program per process, so each crash is pinned to one program.
- A nightly **shuffle pass** (the mpmath fuzzer's `--shuffle` idea, `bench/mpmath/fuzz.py`) re-runs 5% of batches in another order. A program whose result depends on its neighbours is filed as a crash-class bug (§6.3).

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

The registry gives one entry per drawable operation, with an area, argument generators, a weight and an **exotic tag set** (§6.3). Each entry names its function in `catalog/python/numpy*.json`. A census check fails on two things:

- a registry name the catalog doesn't have;
- a catalog function marked `supported`/`partial` in a phase's areas that the registry never draws.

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
- 1-d, lengths 0 to 9, plus occasional 17 and 33 to cross SIMD and pairwise-sum block edges;
- 2-d and 3-d, each axis 0 to 5;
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
| Constructors | `array`/`asarray` (`dtype=`, `order=`, `copy=`, `ndmin=`) from lists, nested lists, scalars and other arrays; `zeros`/`ones`/`full`/`empty` and their `*_like` forms (`order=`, `dtype=`); `arange` (int and float steps, negative steps, empty ranges); `linspace` (`endpoint=`, `retstep=`, `num=0/1`); `logspace`; `eye`/`identity`; `mgrid`/`ogrid` (slices with real and complex steps); `fromiter`; `astype` (all `casting=` values, `copy=`) | v0 |
| Ufuncs, arithmetic | `add subtract multiply divide true_divide floor_divide remainder fmod divmod power float_power negative positive absolute sign reciprocal` | v0 |
| Ufuncs, comparison and logic | `equal not_equal less less_equal greater greater_equal maximum minimum fmax fmin logical_and/or/xor/not isnan isinf isfinite signbit` | v0 |
| Ufuncs, bits and ints | `bitwise_and/or/xor/invert left_shift right_shift gcd lcm` | v0 |
| Ufuncs, float math | `sqrt cbrt square exp exp2 expm1 log log2 log10 log1p sin cos tan arcsin arccos arctan arctan2 hypot sinh cosh tanh arcsinh arccosh arctanh deg2rad rad2deg floor ceil trunc rint copysign nextafter spacing ldexp frexp modf logaddexp logaddexp2 heaviside conjugate` | v0 |
| Ufunc keywords | Every ufunc call draws a subset of: `out=` (fresh, an existing array, a view, the input itself for in-place, a tuple for two-output ufuncs, the wrong shape or dtype); `where=` (a bool mask, broadcast, with `out=` and without, where unwritten elements are compared only when `out=` was given); `order=` (`C F A K`); `casting=` (`no equiv safe same_kind unsafe`); `dtype=`/`signature=`; and Python and NumPy scalar operands (NEP 50 weak scalars) | v0 |
| Operators | `+ - * / // % ** @ & \| ^ ~ << >>`, comparisons, unary `-`/`+`/`abs`, and the in-place forms `+=` and so on (same-kind casting errors) | v0 |
| Reductions | `sum prod min max mean std var argmin argmax cumsum cumprod any all ptp nansum nanmean nanmax median percentile quantile average count_nonzero`, with `axis=` (None, int, negative, tuple), `keepdims=`, `dtype=`, `out=`, `where=`, `initial=` and `ddof=`; ufunc methods `reduce accumulate reduceat outer at` | v1 |
| Printing | `repr`, `str`, `print` of arrays and scalars of every dtype; `np.array2string`; `np.set_printoptions`/`np.printoptions` (`precision suppress threshold edgeitems linewidth floatmode sign legacy`); `format(np.float32(x))` | v1 |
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
- total: about 0.16 CPU-seconds, or about 0.9 CPU-hours a night.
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
- It passes when there are 0 cases where NumPy == master and head ≠ NumPy, that is, no regression against master.

## 5. Shrinking

Shrinking reduces a case's program to a smaller one that still shows the same bug.

- It is AST delta debugging, run to a fixpoint, as in R's design.
- The **predicate** is "same class as before, and the same first differing operation". Requiring the same operation too stops a shrink from sliding onto a different bug, which R's class-only predicate allows.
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

`numpy-fuzz/observe.py` runs unchanged under both engines, as `numpy-002`'s `observe.py` does. It encodes each statement's result, and at the end every live array, as canonical JSON:

- **Arrays:** dtype string (`str(a.dtype)` and `a.dtype.str`), shape, strides, and the flags `C_CONTIGUOUS F_CONTIGUOUS WRITEABLE ALIGNED`.
  - Also `np.shares_memory` with each input. This catches a copy where NumPy returns a view, and the reverse.
  - The values are the raw bits of each element (`a.view(uint)` in hex for numbers, UTF-32/bytes for strings), in C order.
  - Object elements are encoded recursively by type and value.
- **Scalars:** the exact type name (`numpy.float32` vs `float`), so Python-float-vs-`float64` differences show (numpy-002 K01).
- **Exceptions:** the class, its MRO up to `Exception`, and the message.
- **Warnings:** category and message, in order. `np.errstate` flags are included.
- **Printing ops:** the exact text.
- **Canonicalization:**
  - NaN payloads and NaN signs are canonicalized (lesson `rill-numerics-python-raises`: never rely on NaN payloads);
  - object addresses in reprs are masked;
  - `np.empty` and unwritten `out=`/`where=` elements: only dtype, shape and strides are recorded, never values.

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

- negative or zero strides, broadcast arrays;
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
| **Refusal** | Sagebrush's documented `NotImplementedError(... not supported ...)` | Not filed. Counted per operation and dtype as a coverage gap |
| **Known** | The signature is in `numpy-fuzz/KNOWN.json` | Recorded, with a "seen again" count. Not filed |
| **Noise** | A §6.4 rule matches | Counted per rule. Not filed |

**Signature:** sha1 of:

- the class;
- the sorted op set of the shrunk program;
- the sorted exotic-tag set;
- the first differing field path (for example `s3.result.dtype`, `final.a.bits[2]`, `s1.exc.type`);
- that field's two values with digits masked.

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
2. **BLAS kernel order** (the Nov 24 ruling). If a linalg or `matmul` difference disappears when the oracle runs under another `OPENBLAS_CORETYPE` (Sandybridge, without FMA), it is noise. `optional/pandas/known.json` has the FMA examples.
3. **SIMD-dependent transcendentals** within the calibrated bounds of §6.2.
4. **Values never defined:** `np.empty` contents, unwritten `out=` under `where=`, and object reprs' addresses.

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
| `observe.py` | §6.1, shared unchanged by both engines |
| `run.py` | Batches programs and runs NumPy and each Sagebrush CLI (`--sagebrush NAME=CMD`, repeatable). Checks provenance, isolates crashes, runs the shuffle pass, compares (§6.2) and writes `results.jsonl` |
| `shrink.py` | §5 |
| `triage.py` | §6.3 and §6.4. Computes signatures, applies KNOWN and noise, runs the referee, writes the reports and issue drafts |
| `tolerance.json`, `noise.json`, `KNOWN.json` | owned by the numeric lead |
| `nightly.sh` | VM via `sbvm.py`, separate teardown watcher, oracle venv staging (pinned wheel hashes), build of both CLIs, run, shrink, triage, upload |
| `README.md` | usage and the registry summary |

`test/numpy-fuzz.test.ts` runs in CI with Sagebrush only, no NumPy, as `test/rill-fuzz.test.ts` does. It checks four things:

- 50 fixed seeds give byte-identical programs;
- every registry op is drawn over 2,000 seeds;
- those 50 programs run without an internal error;
- shrinking works on a planted toy predicate.

## 8. Plan and phases

**Phases.** Each phase adds registry areas (§3.2), their tolerance rows and a calibration run, and starts in PR-gate mode before it joins the nightly run.

- **v0: ufuncs and constructors.** This includes all of §3.1's builder (every dtype, layout and value pool), the ufunc keywords, the operators and `astype`. It also includes the whole pipeline:
  - observer, comparator, shrinker and triage;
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
  - `gen.py`: registry from §3.2 v0 rows, typed environment, value builder, AST round-trip;
  - `observe.py`;
  - `test/numpy-fuzz.test.ts`.

  Verification: determinism, the coverage census against the catalog, and 2,000 programs under Sagebrush only, reported by outcome.
- **Brief B, runner, comparator, shrinker and triage:**
  - `run.py`: batching, crash isolation, shuffle pass, provenance abort;
  - the §6.2 comparator over `tolerance.json`;
  - `shrink.py`, `triage.py` and the mpmath referee;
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
2. **"Ordinary" via exotic tags.** Is the tag list in §6.3 the right line for the blocker rule? In particular, does an empty array or a 0-d array count as ordinary? This design says yes.
3. **Printing differences on ordinary arrays.** They are user-visible. Should they be silent-wrong blockers rather than backlog?
4. **Sagebrush raising a NumPy exception where NumPy returns, on ordinary input.** This design files it as backlog, because it is not a crash. Should it be raised to a blocker?
5. **"More accurate" scope.** Only rule-listed ops (complex `power` now) are adjudicated by the referee. Should other ops be added, or should every accuracy difference stay a finding?
6. **float16 weight.** Today every float16 draw is a refusal. Keep full weight (it measures the gap), or lower it until float16 lands?
7. **Track gate.** Should the PR gate be required for track/numeric PRs, or only advisory?
8. **Batch isolation.** 64 programs per process, plus canaries and the shuffle pass. Is that enough isolation, or should crash-class findings always be confirmed in a fresh process before filing? This design does confirm them.
