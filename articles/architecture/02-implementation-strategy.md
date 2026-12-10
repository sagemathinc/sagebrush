<!-- description: Why Sagebrush is a JavaScript system that implements parts of Python, Magma, MATLAB and R, and how it decides what runs as JavaScript, what runs as Rust compiled to WebAssembly, and what stays in Python, with the measurements behind each choice. -->
<!-- disclosure: Written by Claude Opus 5.5, an AI model made by Anthropic, from the code, pull requests and measurements of the Sagebrush project, led by William Stein (SageMath, Inc.). -->
# Implementation strategy

> Written Dec 6, 2026, at sagebrush [`2fc4941b`](https://github.com/sagemathinc/sagebrush/tree/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d). Every number below is a Sagebrush measurement, with its source. Other systems appear only as references measured the same way.

## Sagebrush is "of" the JavaScript ecosystem

William Stein, Dec 6, 2026:

> Sagebrush is very clearly really "of" the JS ecosystem, and implements a part of all the other ecosystems: python/magma/matlab/R.

> The absolutely most core design constraint of sagebrush is portability without sacrificing performance, and JS is the most portable (but still fast) ecosystem there is.

The same runtime runs in a browser tab, in Node (the `npx sagebrush` command line), and in the desktop app. Python (pyjs, Python 3.14 compiled to JavaScript), Sage, Magma and MATLAB programs are all front ends to it. The math engine is Rust, compiled to WebAssembly modules that the JavaScript runtime loads.

**Sagebrush as a Python library is no longer viable, and that is settled.** In William's words:

> sagebrush-as-a-python library is really no longer viable because you need a js runtime to support a lot of functionality ... I am OK with this, but we should be clear about it. This is pretty much locked in now.

## How it got here

| When | What | Gained | Gave up |
|---|---|---|---|
| Oct 2, 2026 | The first commit is the pyjs spike: hand-written compiler output measured against CPython. The same day, `engine/py` starts: the Rust core with a CLI, CPython bindings and a wasm build. On a modular-symbols benchmark, relative to a direct Rust port, CPython was 31× slower, pyjs 18× and PyPy 2.4× ([README](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/README.md#L781-L794)). | Evidence that Python semantics on V8 could be competitive with CPython. | Nothing yet: two lines, side by side. |
| Oct 4–10 | npm package `sagebrush` (the pyjs CLI), then `pip install sagebrush` (abi3 wheels, the Rust engine under CPython). | Two ways in: JavaScript everywhere, or a CPython extension. | Two packagings to keep in step. |
| Then | When the JavaScript side was mainly a Python parser plus the standard library, a Python-only library (the Rust engine as a CPython extension) still looked viable. Since then the JavaScript side has grown its own NumPy, SciPy, pandas, matplotlib and seaborn subsets, the Sage, Magma and MATLAB modes, the notebook, sync and sharing. These run only in the JavaScript runtime. | One runtime, the same in every place it runs, and full control over its speed. | The Python wheel can no longer offer most of what Sagebrush is. It is still built, as the Rust engine for CPython: the repository is at 0.10.6 ([`engine/py/pyproject.toml`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/engine/py/pyproject.toml)), and 0.10.4 is the latest release on PyPI. |

The trade, as it stands:

- **For JavaScript:**
  - one runtime in every browser, in Node and in the desktop app;
  - a JIT that makes our own Python faster than CPython in many loops (below);
  - no install step for a student.
- **Against:**
  - the libraries Python users expect (NumPy, SciPy, pandas) have to be written again, compatibly, and checked against the real ones as oracles;
  - some operations stay slow in pyjs; for example, an `AttributeError` raised from a user `__getattr__` costs about 18 µs, against about 270 ns in CPython (#4220, comment of Dec 5);
  - BigInt speed varies by engine (point 3).

## Where the code goes

### 1. Hot loops leave the Python interpreter

The reason is Python's semantics (William, Dec 6): operator overloading, multiple inheritance and very dynamic objects.
- **Plain Python ints and floats take a fast path.** When both operands are JavaScript numbers, `a*b` is one machine multiply, plus a check that sends an int product past $2^{53}$ to BigInt and a box for a float result with an integral value ([`src/runtime/ops.ts`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/src/runtime/ops.ts#L596-L602)).
- **Every other pair goes to `mulSlow`** ([`src/runtime/ops.ts`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/src/runtime/ops.ts#L620-L638)), which still computes a few builtin cases without calling a `__mul__` or `__rmul__`: `np.float64` operands when their product is finite (since #4375; an infinite or NaN product goes on to the dispatch below), two Python ints, including `bool` and BigInt-backed big ints (`True * 3` is `3`, `2**70 * 3` one BigInt multiply), an int and a float, and the repetition of a `str`, `list`, `tuple` or `bytes` by an int. Before it repeats a `list`, `tuple` or `bytes`, it looks up `__mul__` and `__rmul__` on the sequence's type, to check that they are still the builtin's; a subclass that keeps them, such as `class L(list): pass`, repeats directly too (`L([1]) * 2`).
- **Only then the slow way:** a call of the `__mul__` or `__rmul__` found on the operands' classes, which can change at any time. That covers NumPy arrays, `Fraction`, and any user class that defines or overrides them.

So the JIT can't specialize the general case as it would a plain multiply. The same arithmetic written in TypeScript has none of that outside dynamism, and the JIT compiles it to the machine operation.

So user callbacks, errors and the shape of the API stay in Python, and behave as Python does. The arithmetic inside a hot loop moves to TypeScript by default.

- **[#4375](https://github.com/sagemathinc/sagebrush/pull/4375)** put `np.float64` arithmetic and comparisons on a fast path in the runtime. Nanoseconds per operation, best of 5:

  | Operation | before | after | CPython + NumPy 2.5.1 |
  |---|---|---|---|
  | `np.float64 * np.float64` | 1,741 | 46 | 68 |
  | `f64 + float` | 1,547 | 45 | 76 |
  | `f64 < f64` | 1,754 | 19 | 31 |
  | `f64 ** 2` | 1,294 | 152 | 94 |
  | A Lorenz right-hand side (µs) | 21.1 | 0.85 | 1.14 |

- **[#4942](https://github.com/sagemathinc/sagebrush/pull/4942)** (in review, not yet at the commit this page describes) moves SciPy's explicit Runge-Kutta arithmetic (stage combinations, error norm, interpolant) from Python loops into TypeScript (`src/runtime/rk.ts`), with the same floating-point operations in the same order.
  - JavaScript's `*` and `+` are each rounded and never fused, so the results are bit-identical to the Python loops. Its test compares a grid of problems (RK23, RK45 and DOP853, with dense output, events and fallbacks) with master's output bit for bit.
  - The user's right-hand side is still called from Python.
  - On an unloaded VM, `solve_ivp` on the Lorenz system takes 0.68× master's time with RK45 and 0.65× with RK23.
  - A delay-equation lab didn't change (0.99×). With one or two states, the arithmetic is a small share of each step: the rest is the per-call cost of crossing Python's dynamic call machinery (interpolation calls, wrappers, argument binding) on every step. This illustrates the point above: making the arithmetic native leaves the dispatch around it, and the dispatch is what costs. Moving a loop pays only where the loop is the cost, and a measurement against current master decides.

### 2. The JIT does well on loops and small integers

V8 compiles hot JavaScript, including pyjs's output, to machine code. William's earlier comparisons found carefully JIT-compiled code "much faster than cpython and not far off from native". Our own numbers point the same way, with exceptions:
- the modular-symbols spike above: pyjs 18× slower than Rust, CPython 31×;
- #4375's float64 operations, faster than CPython except `**`.

Whole notebooks are a different measure. Over 22 course notebooks, Sagebrush took 2.39× CPython's time and Pyodide 2.32× (#4220, Dec 6). Two ODE labs are the outliers, at 16.9× and 23.2×. That is work in progress (#4220): an exact port of SciPy's LSODA, then a step loop in the runtime.

### 3. Rust compiled to WebAssembly: exact arithmetic, large dense kernels, shared code

Rust goes where JavaScript can't be fast on every engine, or where the code is shared with the native targets:

- **Exact and symbolic arithmetic** (the engine, `engine/`).
- **Large dense kernels where memory layout and SIMD dominate.** [`engine/nd`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/engine/nd/src/lib.rs) does dense float64 linear algebra (GEMM, Cholesky, LU solve) as an 88 KB module ([`wasm/pins.json`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/wasm/pins.json)).
  - #612: at $n = 1000$ in a browser, 1 thread 124 ms, 8 threads 18.5–19.4 ms, bit-identical in every run.
  - #657: Cholesky against a TypeScript loop, 0.74× as fast at $n = 16$, 3.2× faster at $n = 256$ and 5.3–5.7× at $n = 1000$. Below $n \approx 50$ a call is a few microseconds slower.
- **BigInt varies by engine.**
  - In V8, BigInt is fast. Against Pyodide's CPython integers, a $10^7 \times 10^7$-digit product took 381 ms against 28,098 ms ([the performance article](/articles/performance/01-sagebrush-and-pyodide)). Native CPython took 22.1 s for that product, and Node 355 ms.
  - Against native CPython on mpmath's big-integer kernels, pyjs is 1.7–2.2× slower (`bench/mpmath/README.md`).
  - JavaScriptCore (Safari and Bun) measured 7.3× slower than V8 on `factorial(60000)` and 13.4× on a big multiply, but 11.2× faster on a 92,000-bit gcd (`design/native-desktop.md`).
  - On Android Chrome, V8's faster BigInt algorithms are off.
  - So BigInt speed is variable. Where a result must be fast on every engine, that is an argument for Rust big integers (`sagebrush-bigint`, built on dashu). One measurement so far, from Nov 10: the earlier wasm limb arithmetic lost to V8's BigInt above about 1,000 digits. That was before the switch to `sagebrush-bigint`, and it is to be re-measured (`design/bigint-plan.md`).

### 4. The boundary between JavaScript and WebAssembly

William asked whether a data structure stored on the JavaScript side can be used from wasm without a crossing cost. From the code:

- **Wasm can read only its own linear memory.** It can't see an arbitrary JavaScript `ArrayBuffer` without a copy.
- **`engine/nd`'s operands live in its own memory**, imported as one shared `WebAssembly.Memory`, so its buffer is a `SharedArrayBuffer` ([`src/runtime/nd.ts`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/src/runtime/nd.ts#L103-L114)).
  - The host lays out the operands and one arena for the results and scratch, and the module checks the layout in safe Rust before reading a pointer ([`engine/nd/src/boundary.rs`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/engine/nd/src/boundary.rs#L4-L18)).
  - Helper threads instantiate the same module on the same memory.
- **Today the data is copied in and out.** `nd.ts` copies a NumPy array's float64 data into the module's memory (`f64.set`) and the result back out (`f64.slice`). Typed-array views of wasm memory could avoid the copy out, but `nd.ts` doesn't use them yet.
  - The call itself is cheap in V8: #657 found that removing per-call lookups "changed nothing measurable". For small Cholesky factorizations it attributed most of the overhead to the unblocked kernel. Matrix multiply has its own cutoff: `nd` is used only when all three dimensions are at least 256. No measurement yet separates the copy's share.
- **Threads need a `SharedArrayBuffer`**, which a page gets only when it is cross-origin isolated (COOP `same-origin`, COEP `require-corp`, set by the web build, the desktop app and the preview worker).
  - The thread pool runs in the Node CLI today; the browser notebook uses one thread.
  - The path is chosen once per session, so the same input gives the same bits all session.

The rule: **allocate long-lived numeric arrays in wasm memory when wasm kernels will touch them.** Then a kernel call is a pointer and a length, and JavaScript reads the result through a typed-array view. Arrays that only JavaScript touches stay as JavaScript typed arrays.

### 5. Determinism

Where results are promised to be the same, they are the same in Chrome, Safari and Node, whatever the thread count:

- **No relaxed SIMD in `engine/nd`.** Relaxed SIMD's multiply-add may fuse or not on each call, so no bit-reproducible result could be claimed for it. It was dropped (#615), though relaxed FMA ran $n = 1000$ in 94–98 ms against 121.7 ms ([`engine/nd/src/micro.rs`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/engine/nd/src/micro.rs#L4-L12)).
  - The build flags enable `simd128` and not `relaxed-simd`.
  - Tests pin each result's hash, and pin 2, 3, 4, 8 and 9 threads to the 1-thread bytes.
- **One summation order on every target**, with a fixed reduction tree. Across targets the only difference allowed is FMA, with a stated error bound ([`design/numeric-track.md`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/design/numeric-track.md#L64-L90)).
- **One exception:** the runtime's elementwise `exp`/`log`/`sincos` and random fills use a relaxed-SIMD build only when a probe shows its multiply-add rounds once. Then it gives the same bits as the software FMA. `SAGEBRUSH_NO_RELAXED=1` turns it off.

### 6. What Rust and WebAssembly cost

- **Size.** Every existing bundle is checked on every change: it fails if it grows by more than both 2% and 50,000 bytes. A new bundle is listed as new and reviewed, not failed, and the examples gallery's content has its own limit of 256,000 bytes per change ([`design/size-gate.md`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/design/size-gate.md#L9-L40)). Today's modules ([`wasm/pins.json`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/wasm/pins.json)):

  | Module | Size |
  |---|---|
  | engine | 8.9 MB |
  | raster | 0.9 MB |
  | mp | 213 KB |
  | nd | 88 KB |
  | skltree | 38 KB |

  For comparison, the CLI's JavaScript bundle `cli/pyjs.cjs` is 36.9 MB (the size census, [`size-budget.json`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/size-budget.json#L9)).
- **Compile and CI time.** In the merge queue (Dec 6, runs 47672296080, 47670755378 and 47670147230):
  - `engine-rust` takes 7.9–9.8 min (with a cache), `engine-wasm` 2.7 min, and the native and CPython engine jobs 8–12 min.
  - Whole runs take about 28 min; the longest jobs are on the JavaScript and Python side, at 14–18 min.
  - Pull requests that don't change the engine fetch the pinned modules instead of building them.

### 7. Open questions

1. **Browser threads for `engine/nd`.** These need cross-origin isolation wherever Sagebrush is embedded. Go ahead, or keep the browser single-threaded?
2. **NumPy storage in wasm memory.** Should ndarray data that wasm kernels touch live in wasm memory by default, removing the copy at the boundary at the cost of a different allocator?
3. **BigInt.** Move hot big-integer paths to Rust for JavaScriptCore's sake, or accept the variation between engines?
4. **The PyPI wheel.** Keep publishing it as the Rust engine for CPython, or freeze it?
5. **The relaxed-SIMD exception.** Keep the probe-gated relaxed-SIMD build for elementwise functions, or drop it, as `engine/nd` did?
