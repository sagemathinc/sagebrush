# Signed integer arithmetic below the NTT crossover

On a dedicated Linux x86-64 machine with CPU 1 available, gcc, Rust and
the python-flint 0.9.0 binary wheel installed, run from the repository root

```sh
python3 bench/bigint/mid/run.py --check
python3 bench/bigint/mid/run.py > timings.tsv
```

The C driver calls the wheel's FLINT 3.6.0 fmpz API directly. The Rust
driver uses signed BigInt and borrowed operators, square and Integer::div_rem.
The inputs are fixed-seed random integers with the high bit set. The first
operand is negative except in unbalanced products, where the second is
negative. Both are negative in the last 64/64 division. The first 64/64
division is part of the n/64 sweep. The second belongs to the small group,
where equal widths have the larger magnitude first. Division truncates
toward zero. The word case includes construction from i64, multiplication
and conversion back to i64, as used at the boundaries of ZMat's word paths.

Both drivers run on CPU 1 and take the minimum ns/op over three loops
of at least 0.3 seconds each. The clock is read every 1024 operations
through 5000 dividend or first-operand bits and every 8 above that.
Parsing and formatting are outside the loop. Rust returns a fresh value
and drops the previous result inside the loop. FLINT reuses initialized
destinations. This measures the cost to callers of the respective APIs,
including allocation and sign handling. Ratios divide engine by fmpz time.
The timed results (both outputs for division) must agree exactly with
Python integers. The untimed --check grid also covers exact divisions,
near multiples, signs, powers of two, all ones and small leading words.
