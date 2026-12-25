# Python JIT handover

Only explicit decoration opts in. The dispatcher lowers Python (including preparsed Sage) to typed SSA and
specializes by argument types. Refusals and failed guards call the original function. A deopt restores stores
and MT19937 first. Set `NUMBA_DISABLE_JIT=1` before decoration or `SAGEBRUSH_NJIT=0` before startup to disable.

The CLI links the compiler. In the web worker the first enabled positional call with matching arity loads
the compiler synchronously. The worker checks the chunk's SHA-256 before evaluating it with its own runtime
bindings. A failed load prints one warning on stderr and the session continues interpreted. Restart the worker
to try again. The offline download for Other Python modules includes the compiler.

## Checks

Build with `pnpm run build` and `node scripts/build-cli.mjs`. Run the fast tier with
`node --test --test-concurrency=2 dist/test/jit-*.test.js dist/test/njit.test.js`.
Run `JIT_LONG=1 node --test dist/test/jit-differential.test.js` for 10,000 generated cases.
The summary counts successful specializations, refused signatures and deopts separately.
Each generated case checks both the result and the expected execution path.

| Requirement | Evidence |
| --- | --- |
| Lazy worker compiler, disabled calls, reuse, missing and corrupt chunks | After the web build, run `node web/test-jit-chunk.mjs`. The offline inventory and app frontend tests check inclusion and integrity. |
| Scalar, tuple and array signatures, joins and guards | jit-ir, jit-emit and njit tests, including rebinding a nested callee |
| Loops, branches, indexing, stores, views, reductions and random draws | njit tests and the NumPy suite's test_njit and test_resample_fast |
| Refusal, store log, random stream and Stop | njit tests and the differential gate's rollback reasons, including a nested call across the snapshot threshold |
| njit, jit, jit_module and config | optional numba tests test_api, test_jit and test_module |
| Checked integers, floor, modulo, power and canonical boxing | njit overflow test and differential edge cases. The small loop records zero wide operations. The crossing loop requires wide operations and zero deopts. |
| Result bits, representations, output, errors, arrays, RNG and shared arrays | jit-differential compares both executions and writes through every returned element. Includes a tail view and two overlapping views of a private copy. |
| Wide integers and NumPy promotion | njit and jit-differential cover division after a join, changing exponents, wide comparisons, shifts, pairwise means and boolean sums. |
| Array identity and nested arrays | jit-differential compares which arrays are one object, within the return and back to the inputs. Generated tuple arguments exercise array ranks 0 through 3. |
| Helpers that return tuples | jit-differential generates 300 functions (6,000 with `JIT_LONG=1`) that unpack, swap and keep what one or two compiled helpers return, always compiled and as ordinary calls. |
| Dispatcher lifetime and fallback | njit counts weakly held captures after five collections and checks shadowing, recursion, changed bindings, range registration and decoration after import. |
| Without a mark, in the browser | After the web build, run `node web/test-jit-auto.mjs` (Chromium): off, on, and a wrong result found and kept in the browser only. |
| Random programs and prototype cases | jit-differential reuses the NumPy corpus and generates 300 programs by default, seeded with `0x1a51`. |

## What compiles

`node dist/src/cli.js bench/njit/coverage.py` runs 63 ordinary functions unmarked and marked and prints
[coverage.md](coverage.md): compiled or refused, the reason, and the two times. Update the table with every change to
what compiles. `test/njit-coverage.test.ts` runs the same functions and fails if a result differs, if one that
compiled no longer does, or if a marked function is slower than the unmarked one beyond the noise.

`_njit.report()` (`numba._sagebrush_report()` with the package) lists each marked function: its compiled calls, the calls
run as ordinary Python, and for each signature the line that was refused and why.

`bench/njit/array_ops.py` does the same for single operations on whole arrays, on rows of 3, 100 and 10,000 elements:
[array_ops.md](array_ops.md). The same test runs it.

Without a mark, behind the switch of [design/jit-auto.md](../../design/jit-auto.md) that is off: `auto_speed.py` compares each of
these functions, and some that never compile, with the switch off and on (the same test runs it with `--check`), and
`auto_cost.py` shows what the switch costs at worst.

Operations on whole arrays that use each other's results are merged into one loop with no arrays in between:
`(a[:-2] + a[1:-1] + a[2:]) / 3` reads each element once. A result that is not finite, or an integer past `2**53`, rolls
the call back, as NumPy can warn there. Stores into slices, rows, columns and masks keep what a rollback needs: nothing
if no later instruction can roll back, else the part stored over or a copy of the array. A function that only does
single array operations is as fast interpreted, so its calls go there: all of them if it has no loop, else those with
more than 1,000 elements in a row. The report says so.

What the lowering takes beyond plain loops: `enumerate`, `zip`, `reversed`, `a.flat`, loops over a tuple or list written
out (the body is repeated for each item), `assert`, default and keyword arguments, global arrays, `max`, `min`, `argmax`,
`any`, `std` and other reductions of a whole array, arrays made by `zeros_like`, `full`, `arange`, `linspace`, `eye` or
`np.array([x, y])`, and draws from NumPy's normal, uniform and exponential distributions. A variable that some path leaves
without a value carries a flag, and the call is rolled back if it is read then. If a global or a called function is
rebound, the signature is compiled again.

Arrays and numbers of float32 and int32 keep their type, as in NumPy: a Python number beside a float32 becomes one, an
int32 beside a float32 gives a float64, and each float32 result is rounded once. A result past float32's or int32's
range rolls the call back, as NumPy warns, raises or wraps there. Refused: `//` and `%` of float32, and a number that
is Python's on one path and NumPy's on another beside an array of these types.

What a compiled function promises is equal values of the same types. It does not promise that two equal numbers, or
tuples, are one object: `y = x + 1.0; return y, y` can give two equal floats, and `return x` a float equal to the
argument. Only `is` and `id()` show this, and an `np.float64` NaN, which is found by `in` only as the same object:
`r[0] in [r[1]]` can be False where the interpreter says True. (`_njit.exact(f, True)` rolls such a call back
instead. It is for functions compiled without a marker, which this release does not do.) An array is always the
array itself.

Rules that keep marking free of cost:

- Integers past $2^{53}$ are as fast in the interpreter as in compiled code; the rest of the loop may gain. So it is
  measured (`src/jit/wide.ts`): where most of a call's time goes to such integers, a call is now and then undone and
  repeated by the interpreter, and the faster of the two is kept for the next calls with these argument types. Until
  that is known, the first calls of a long loop of only such integers can take about 1.4 times as long as unmarked.
- `math` and scalar NumPy functions call the runtime's own kernels on plain numbers. If the result is not finite (for
  NumPy also zero or subnormal), the ordinary function is called instead, which raises or warns.
- A refusal is kept per signature, and found again without making the argument types when all are Python scalars.
- A function may call itself with arguments of the same types. Recursion through a second function is refused.
- After eight rollbacks in a row a signature is tried only once in 2, 4, ... 1024 calls. While the interpreter
  repeats a call that was rolled back, the calls the function makes of itself are interpreted too.
- `a[i][j]` of a 2-D array is `a[i, j]` when the row has no other use.
- In `(a * x + c) & mask` and `% 2**k`, up to 32 bits, the inner operations are done in 32-bit arithmetic.

## Sage integers

`node dist/src/cli.js --sage bench/njit/sage_integers.py` times loops over integers as a Sage user writes them. In Sage
mode `/` of two integers is a Rational. A whole one is compiled, as are the functions and methods of integers listed in
`src/jit/sage.ts`, and loops over `[a..b]`, `srange`, `prime_range` and `divisors`. A quotient that is not whole rolls
the call back, and so does a negative power. `test/jit-sage.test.ts` compares both ways on about 8,000 fixed cases and
600 random programs (20,000 with `JIT_LONG=1`) whose helpers take integers and return tuples.

| function | argument | unmarked, ms | marked, ms | times faster |
| --- | --- | ---: | ---: | ---: |
| `sum_of_gcds` | 20000 | 265.473 | 1.142 | 232.4 |
| `collatz` | 300 | 164.972 | 1.109 | 148.8 |
| `collatz_floor` | 3000 | 9.129 | 1.214 | 7.5 |
| `euclid` | 20000 | 5.137 | 1.861 | 2.8 |
| `triples` | 200 | 9.823 | 0.205 | 47.8 |
| `twin_primes` | 10000 | 22.970 | 0.658 | 34.9 |
| `binomial_row` | 50 | 0.843 | 0.006 | 145.2 |
| `collatz_wide` | $2^{400}-1$ | 1.452 | 1.410 | 1.0 |
| `power_sum` | 2000 | 0.472 | 0.415 | 1.1 |

The same machine as below. The large factors are Sage's own functions and `/`, which cost microseconds a call in
ordinary code. A loop of plain `//`, `%` and `*` gains 3 to 8 times. Past $2^{53}$ the time goes into BigInts, and
marking gains nothing.

## Paired resampling benchmark

Build both CLI bundles and a numba package set for each. Pass the two pairs of files to
`node bench/njit/run.mjs PROTOTYPE_CLI PROTOTYPE_SET CANDIDATE_CLI CANDIDATE_SET`.
The runner alternates order, checks each pair's checksum and reports the median of seven processes per build.
Each process warms up for 200 iterations and takes the best of three runs of 20,000 iterations.

Linux, 8 vCPUs, Xeon at 2.80 GHz, Node 24.21.0. Times in microseconds per iteration.

| Variant | Prototype 6a799ec52 | Typed IR |
| --- | ---: | ---: |
| jit-loop | 3.78 | 3.09 |
| jit-loop-sort | 11.34 | 9.97 |

`node dist/src/cli.js bench/njit/small_calls.py` times functions that are over in no time. A compiled call costs about
0.1 microseconds more than one of ordinary Python, for its checks. So a function of numbers that has no loop and does not
call itself runs as ordinary Python; it is compiled only into the compiled functions that call it. A loop earns the
0.1 microseconds back after about ten rounds: a function that only ever does three is slower marked, by that much.
`_njit.always(True)` compiles everything that can be, for the tests.

## `fastmath=True`

Off by default. With it a compiled function calls the browser's `exp`, `log`, `sin`, `cos`, `tan`, their inverses, the
hyperbolic functions and `**` instead of Sagebrush's own, whose results are those of ordinary Python. The browser's can
differ in the last digits. A small difference can grow where terms cancel, and it can turn a comparison the other way.
Errors and warnings are those of the unmarked function. Sums are not reordered.

Milliseconds for 20,000 rounds of a loop, the same machine:

| loop | unmarked | `@njit` | `@njit(fastmath=True)` |
| --- | ---: | ---: | ---: |
| Simpson's rule for `exp(-x) * sin(x)` | 14.1 | 10.9 | 0.54 |
| `np.sin(a[i]) * np.cos(a[i]) + np.exp(-a[i])` | 177 | 23.2 | 1.5 |
| `atan2`, `tanh` and `log10` | 20.9 | 15.0 | 1.3 |
| `(1/r)**12 - (1/r)**6` | 8.2 | 5.1 | 1.3 |
| `(i*0.001)**1.5` | 3.2 | 2.6 | 0.72 |
| Black-Scholes (`math.log`, `math.erf`) | 13.2 | 5.5 | 4.6 |

The relative difference of these results from the unmarked ones is $2 \cdot 10^{-16}$ for the first and 0 for the others.
