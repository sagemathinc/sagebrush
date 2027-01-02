# Where exp, log, pow, log1p, sinh and their relatives come from

Some of our functions have to give the same bits on every computer. They follow
published files step by step. This folder checks it: it fetches those files, builds
them, and compares their results with ours, bit for bit. It also compares every
number in our tables with theirs. It is run by hand, not in CI.

```sh
node bench/libm-origin/run.mjs                              # 10^6 arguments a row
node bench/libm-origin/run.mjs --n 10000000 --all-floats    # and every float32 of two functions
node bench/libm-origin/run.mjs --n 60000000 --only pow,pow-engine
```

The first takes about 20 seconds, the second about 7 minutes (Node 26, AMD EPYC 7B13).

- `--n COUNT`: arguments a row, at least 10000.
- `--all-floats`: for `glibcExpf` and `glibcLog1pf`, every float32 they are written
  for (2.2 and 1.1 billion). Without it, `--n` of them at equal steps.
- `--only NAME,...`: only these rows; a wrong name prints the list. The tables are
  always checked.
- `--no-rust`: leaves out the kernels and the engine.
- `--work FOLDER`: for the fetched files and the builds. The default, `work/` in this
  folder, is ignored by git. It may be deleted at any time.

The exit code is 0 if all is as it should be, 1 if a function that should have the
same bits doesn't or a table differs, and 2 if the comparison could not start.

It needs Linux on x86-64 with fused multiply-add, GCC, `objcopy` (binutils), Node
22.18 or newer, and Rust with the target `wasm32-unknown-unknown` (unless `--no-rust`).

## What is compared with what

| Ours | Published |
|---|---|
| `src/runtime/libm.ts`: `glibcExp`, `glibcLog`, `glibcPow`, `glibcExp2`, `glibcPowf`, `glibcExpf`; tables there and in `exp_data.ts`, `log_data.ts`, `pow_data.ts` | Arm Optimized Routines, release v26.07, commit `4be260a5117480382690c6d8c300bc784e927d76`: `math/exp.c`, `log.c`, `pow.c`, `exp2.c`, `powf.c`, `expf.c` and their data files (MIT OR Apache-2.0 WITH LLVM-exception) |
| `kernels/src/libm.rs`: exp and log, with SIMD and with relaxed SIMD | the same `exp.c`, `log.c` |
| `engine/glibm`: log and pow, with their tables | the same `log.c`, `pow.c` |
| `src/runtime/libm.ts`: `glibcLog1pf`, for -1 < x <= 0 | `s_log1pf.c` of NetBSD (revision 1.9, 2024-07-16) and of OpenBSD (commit `2f2c0062`, 2016-09-12), and `sf_log1p.c` of newlib (commit `7a526cdc`, 2019-11-29), all with Sun's notice |
| `src/runtime/libm.ts` and `kernels/src/libm.rs`: `log1p` | Sun's fdlibm 5.3 from <https://www.netlib.org/fdlibm/>: `s_log1p.c` 1.3, 95/01/18 |
| `src/runtime/fdlibm.ts`: `expm1`, `sinh`, `cosh`, `tanh`, `log10` | the same: `s_expm1.c` 1.5, 04/04/22; `e_sinh.c`, `e_cosh.c`, `s_tanh.c`, `e_log10.c` 1.3, 95/01/18 |

Sun's `sinh` and `cosh` call exp, and its `log10` calls log. Ours call `glibcExp` and
`glibcLog` there, so Sun's files are linked with Arm's `exp.c` and `log.c`, each build
with the same build. Sun's `sinh`, `cosh` and `tanh` also call expm1, which is Sun's own.

`functions.mjs` has each file's address, at a fixed commit, and its SHA-256. The
published files are fetched, not kept in this repository.

Our TypeScript runs in Node as it stands. Our Rust is built as WebAssembly, with small
wrappers the Rust version that `engine/rust-toolchain.toml` names. The program with
the published functions is linked without the system's math library, so that it cannot
call it by mistake.

## Compiler and options

In a C program, `a*b + c` may be computed with one rounding (a fused multiply-add) or
with two. The source doesn't say which: the compiler's options do, and the last bit
depends on it. So each of Arm's and Sun's files is built three ways:

- `gcc -O2 -mfma`: fused wherever GCC can
- `gcc -O2`: never fused
- `gcc -O2 -mfma -ffp-contract=off`: fused only where the source asks for it by name

Ours follow the first for all functions but exp2 and expf, which follow the second. The
BSD files are built with `gcc -O2`. Sun's files also need `-fno-strict-aliasing`, because
they write to half of a double, and `-D__LITTLE_ENDIAN`, because their header is older
than x86-64.

## Results

GCC 15.2.0, Rust 1.99.1, Node 26.15.1, on 2026-12-28. The numbers count results with
other bits; the bold one is the build that ours must agree with.

| Ours | Published | Arguments | `-O2 -mfma` | `-O2` | `-O2 -mfma -ffp-contract=off` | Result |
|---|---|---|---|---|---|---|
| `glibcExp` | exp.c | 60,000,000 | **0** | 29837 | 29837 | same bits |
| exp, kernels | exp.c | 60,000,000 | **0** | 29837 | 29837 | same bits |
| exp, kernels with relaxed SIMD | exp.c | 60,000,000 | **0** | 29837 | 29837 | same bits |
| `glibcExp`, midway between two table entries | exp.c | 20,000,000 | **0** | 23786 | 23786 | same bits |
| exp, kernels, midway between two table entries | exp.c | 20,000,000 | **0** | 23786 | 23786 | same bits |
| exp, kernels with relaxed SIMD, midway between two table entries | exp.c | 20,000,000 | **0** | 23786 | 23786 | same bits |
| `glibcLog` | log.c | 60,000,000 | **0** | 4376 | 1186 | same bits |
| `glibcLog(x, false)` | log.c | 20,000,000 | 1454 | **0** | 1028 | same bits |
| log, kernels | log.c | 60,000,000 | **0** | 4376 | 1186 | same bits |
| log, kernels with relaxed SIMD | log.c | 60,000,000 | **0** | 4376 | 1186 | same bits |
| log, engine | log.c | 60,000,000 | **0** | 4376 | 1186 | same bits |
| `glibcPow` | pow.c | 60,000,000 | **0** | 30312 | 30178 | same bits |
| `glibcPow`, whole y from 2 to 16 | pow.c | 20,000,000 | **0** | 13141 | 13103 | same bits |
| `glibcPow`, results near the ends of the range | pow.c | 20,000,000 | **0** | 7461 | 7125 | same bits |
| `glibcPow`, y log(x) midway between two entries of exp's table | pow.c | 20,000,000 | **0** | 34967 | 25332 | same bits |
| pow, engine | pow.c | 60,000,000 | **0** | 30312 | 30178 | same bits |
| pow, engine, results near the ends of the range | pow.c | 20,000,000 | **0** | 7461 | 7125 | same bits |
| pow, engine, y log(x) midway between two entries of exp's table | pow.c | 20,000,000 | **0** | 34967 | 25332 | same bits |
| `glibcExp2` | exp2.c | 10,000,000 | 6724 | **0** | 0 | same bits |
| `glibcPowf` | powf.c | 60,000,000 | **0** | 8 | 8 | same bits |
| `glibcPowf`, next to where a step takes another table entry or branch | powf.c | 60,000,000 | **0** | 1 | 1 | same bits |
| `glibcExpf`, abs(x) < 88 | expf.c | 2,237,661,184 | 2 | **0** | 0 | same bits |
| `glibcLog1pf`, -1 < x <= 0 | NetBSD | 1,065,353,217 |  | **0** |  | same bits |
| `glibcLog1pf`, -1 < x <= 0 | OpenBSD | 1,065,353,217 |  | **0** |  | same bits |
| `glibcLog1pf`, -1 < x <= 0 | newlib | 1,065,353,217 |  | **0** |  | same bits |
| `log1p` | s_log1p.c | 60,000,000 | **0** | 42263 | 42263 | same bits |
| log1p, kernels | s_log1p.c | 60,000,000 | **0** | 42263 | 42263 | same bits |
| log1p, kernels with relaxed SIMD | s_log1p.c | 60,000,000 | **0** | 42263 | 42263 | same bits |
| `expm1` | s_expm1.c | 60,000,000 | **0** | 82546 | 82546 | same bits |
| `sinh` | e_sinh.c | 60,000,000 | **0** | 79139 | 79139 | same bits |
| `sinh`, at the arguments of the exp row "midway" | e_sinh.c | 60,000,000 | **0** | 82058 | 82058 | same bits |
| `cosh` | e_cosh.c | 60,000,000 | **0** | 23032 | 23032 | same bits |
| `cosh`, at the arguments of the exp row "midway" | e_cosh.c | 60,000,000 | **0** | 83280 | 83280 | same bits |
| `tanh` | s_tanh.c | 60,000,000 | **0** | 32557 | 32557 | same bits |
| `log10` | e_log10.c | 60,000,000 | **0** | 3332 | 959 | same bits |

2220 numbers in the tables were compared, and none differs.

The rows "midway" are there because random arguments don't show one kind of mistake. exp
rounds `x * 128/ln2` to a whole number, and the build does both in one fused step. Where
the product, rounded by itself, lies exactly midway between two whole numbers, plain steps
can take the other table entry, and then the last bit can differ. An earlier version of
ours did that: the row for `glibcExp` then had 314 results with other bits, and 10^7
random arguments had none. These rows try the floats around every such middle up to 745 in
size.

The arguments cover the ordinary range, the surroundings of 1, both ends of the range,
subnormal arguments and results, random bit patterns, and a list of special values. For
Sun's functions they also include the places where the files branch, the powers of 2
(log10, log1p) and the arguments whose reduction is a near thing, each with 40 floats on
both sides. The list in `check.c` also has arguments where an earlier version of ours was wrong in the
last bit, or where the builds differ. The same `--n` always gives the same arguments.

## What this does not show

- Outside the stated ranges, `glibcExpf` and `glibcLog1pf` are not compared.
- NaN counts as equal to NaN, whatever its other bits.
- Signalling NaNs are not among the listed values. For `pow(x, 0)` and `pow(1, y)`
  with a signalling NaN, Arm's `pow` and `powf` give NaN, and `glibcPow` and
  `glibcPowf` give 1.
- The rows for the kernels and the engine build our Rust from its sources. They don't
  look at the WebAssembly that the repository keeps built, such as
  `src/runtime/kernels_wasm.ts`, which may be older.
- Another version of GCC may fuse other sums, and then give other counts.
- For arguments that were not tried, equal bits are likely, not proven. Only the two
  float32 functions were tried on every argument, with `--all-floats`.

## Steps of ours that are not in the published files

- Fused multiply-adds made of ordinary products, where the machine's own can't be used.
- Where fused and unfused steps can only differ near a rounding boundary, the fused ones
  are computed only there.
- `wholePow` in `libm.ts`, a short way for whole exponents from 2 to 16. The row
  "whole y from 2 to 16" checks it.
- `zetaPow`, `zetaTail` and `numpyLogf` in `libm.ts` are not compared here.
