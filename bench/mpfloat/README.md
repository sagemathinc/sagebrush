# bench/mpfloat: the CR tier's oracle and benchmark harness

The P0 harness of [design/mpfloat.md](../../design/mpfloat.md): Sage's correctly rounded `RealField`, measured and checked against MPFR (through native Sage, as a black box) and against the multiprecision core (`engine/mp`).

| file | what it does |
|---|---|
| `corpus.py` | Runs in Sagebrush's Python package and in `sage -python` alike. Covers 11 operations × 6 precisions × 5 rounding modes × 22 operand cases, hard-to-round ones included. Every result is written exactly, one JSON line each. |
| `compare.py A.jsonl B.jsonl` | Diffs two corpus runs. Exits 1 on any difference. |
| `profile_sage_real.py` | Times today's `lib/_sage_real.py` at 53–10,000 bits, then profiles where it spends its time (cProfile). |
| `time_mpfr.sage` | Times the same operations in native Sage (MPFR). Each call includes Sage's Python call overhead. |
| `../../engine/mp/examples/mpfloat_p0.rs` | Times the same operations in the core's Rust kernels, native: `cargo run --release -p sagebrush-mp --example mpfloat_p0` from `engine/`. |
| `results/` | The outputs these produced for design/mpfloat.md §2: Sagebrush 0.10.4, Sage 10.10, `engine/mp` at this commit, all on one machine. |

Reproduce the corpus comparison:

```sh
python -m venv /tmp/v && /tmp/v/bin/pip install sagebrush
/tmp/v/bin/python bench/mpfloat/corpus.py > /tmp/sagebrush.jsonl
sage -python bench/mpfloat/corpus.py > /tmp/mpfr.jsonl
python bench/mpfloat/compare.py /tmp/sagebrush.jsonl /tmp/mpfr.jsonl
```

MPFR is LGPL, so it is used only as a black box, never by reading its source. The same goes for Arb and FLINT.
