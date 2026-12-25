# NumPy differential fuzzer

The [design](../design/numpy-fuzz.md) describes how a seed and an index select a short Python program. The same program runs under NumPy 2.5.1 and the Sagebrush CLI at master. An optional second CLI named `head` checks a candidate revision for regressions on each observed field.

Version 0 draws constructors, ufuncs and operators. The observer records array values and layout, shared storage, mutations, scalar types, warnings and exceptions. The runner compares the observations, the shrinker reduces failures to standalone scripts, and triage groups them by signature and writes issue drafts.

## Files

| File | Role | Data owner |
| --- | --- | --- |
| `gen.py` | Registry, generator, census, AST rendering and shrink candidates | |
| `observe.py` | Shared observer and batch execution | |
| `run.py` | Provenance check, generation, execution and comparison | |
| `shrink.py` | Reduce cases while preserving the class and first unexplained operation | |
| `triage.py` | Classify and group results, write reports and drafts | |
| `tolerance.json` | Per-operation and dtype ULP bounds | Numeric lead |
| `noise.json` | Explained differences and referee rules | Numeric lead |
| `nan_sign_probe.py` | Black-box NumPy probe behind the `nan-sign-unspecified` table | |
| `KNOWN.json` | Known signatures and expected observations | Numeric lead |
| `nightly.sh` | Run all three phases locally or provision a spot VM | |
| `teardown-watch.sh` | Independent VM deletion timer | |

## NaN signs

The observer keeps the sign of every NaN. The comparator counts a NaN-sign difference only where NumPy defines that sign. Every other NaN-sign difference is counted under the `nan-sign-unspecified` noise rule. It is never dropped, so the noise-jump alarm still sees it. The `head` gate applies the same rule: such a field matches NumPy, and the gate counts `head`'s under `noise` instead of failing it.

The sign is **defined** for:

- the sign-bit operations: `negative` and `-x`, `positive` and `+x`, `absolute` and `abs` (always +), `copysign` (the sign of the second operand) and `conjugate`;
- `sign` on real dtypes;
- operations that pass an input NaN through unchanged: `maximum` and `minimum` (with two NaNs, the first), `array`, `asarray`, `asanyarray`, `astype`, `full`, `full_like`, `fromiter`, the layout builders and views, and the elements that `where=`, `out=` and assignment leave alone;
- NaN literals the program wrote.

The sign is **unspecified** for a NaN that an invalid operation makes fresh. For example, NumPy 2.5.1 gives `nan` for `log10(-1.)` and `-nan` for `log1p(-3.)`. It is also unspecified for a NaN carried through any other operation, such as arithmetic, `floor`, `exp`, `fmax` or `linspace`. IEEE 754 leaves that sign open, and NumPy's own results vary. For example, `exp` and `sin` clear the sign for float32 but keep it for float64. `add(nan, -nan)` returns the second NaN for float16 and the first for float32. `fmax` of two NaNs varies with the layout.

The rule works on the element model, one result element at a time. If an op is in the `defined` table of `noise.json`, each element takes the taint of the operand elements it gets its sign from: all of them, the first (`x1`), the second (`x2`, for `copysign` and the fill value of `full` and `full_like`, positional or `fill_value=`), or none (`absolute`). `maximum` and `minimum` take the first operand's element where NumPy shows it is a NaN or cannot tell, and the second's elsewhere. Operands are followed through nested expressions: a literal is untainted, and a nested unlisted op takes the taint of what it reads (element by element when it is a ufunc or operator), but none where its result cannot be a NaN: `fmax` and `fmin` of an element that is a number, and ufuncs that give a bool, such as `isnan`. Operand elements are broadcast to the result by NumPy's rules, so each result element reads only the operand elements it is computed from. Views (`x.T`, `x[::-1]`, strides, `swapaxes`, `moveaxis`, `broadcast_to`, nested) are followed element by element through gen's element keys. An operand that cannot be mapped onto the result is not excused. An element NumPy shows to be finite carries no taint, and neither does a written element that holds a number in both engines. `sign` is real-only by its computation dtype, not by its `out=` storage. Any other op taints the elements that hold a NaN in either engine after it. A statement that raised in either engine still counts as the writer of its elements, so it takes the taint of everything it reads or writes.

An element a statement writes takes that statement's taint and drops its old one, and an element that `where=` leaves alone keeps its taint. For a mask the AST does not fix, NumPy's values decide: an element that changed was written, and a fresh element has no other writer. An element that stays unresolved is tainted only when both candidate writers are, because a missed sign bug costs more than noise. This loses only sign checks, never value checks.

TODO: v0's registry draws no data-movement op beyond those listed. When it gains `where`, `concatenate`, `take`, `copy` or indexing, add each to the `defined` table with `"from": "all"` after probing it with `nan_sign_probe.py`. NumPy 2.5.1 keeps the NaN sign through all of them, so until they are listed their sign bugs are counted as noise.

The table lives only in `noise.json`. `nan_sign_probe.py` derives the evidence from NumPy as a black box. It covers scalars, 0-d arrays, contiguous, strided and vector-loop arrays, every floating dtype, both signs and several quiet payloads. Run it in the oracle environment:

```bash
"$PY" numpy-fuzz/nan_sign_probe.py --check
```

The check fails if a listed ufunc makes a fresh NaN or has more than one sign relation on any dtype it covers. It also fails if a copy changes the sign.

## Run by hand

From the repository root, use an x86-64 machine with AVX2, a built CLI and a CPython 3.14 oracle environment with NumPy 2.5.1, threadpoolctl and mpmath 1.3.0. Set `PY` to that environment's Python. Use a fresh output directory for each seed and engine pair.

```bash
export NPY_DISABLE_CPU_FEATURES="X86_V4 AVX512_ICL AVX512_SPR"
export OPENBLAS_CORETYPE=Haswell OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
export LC_ALL=C.UTF-8 TZ=UTC PYTHONHASHSEED=0
OUT=fuzz-out/example
CLI="node dist/src/cli.js"
mkdir -p "$OUT"

python3 numpy-fuzz/gen.py --registry
python3 numpy-fuzz/gen.py --census --sagebrush "$CLI"
python3 numpy-fuzz/gen.py --seed 42 --count 100 --out "$OUT/programs"
python3 numpy-fuzz/gen.py --render "$OUT/programs/42-0.ast.json" --standalone > prog.py

python3 numpy-fuzz/run.py --seed 42 --count 100 --out "$OUT" --numpy-python "$PY" \
  --sagebrush "master=$CLI" --sagebrush-commit "master=$(git rev-parse HEAD)" -j 2 &&
python3 numpy-fuzz/shrink.py --out "$OUT" --numpy-python "$PY" --sagebrush "master=$CLI" \
  -j 2 --max-cases 200 --budget 300 &&
python3 numpy-fuzz/triage.py --out "$OUT" --cost 0.00
```

`--registry` prints the registry summary as JSON. Generation is optional for a full run. The runner reuses a complete `programs/` directory or generates it, then writes `provenance.json`, `results.jsonl` and `run-stats.json`. Exit 2 means provenance failed. Stop there. Both run and shrink accept `--deadline` in epoch seconds. To compare two builds, append `--sagebrush "head=$HEAD_CLI"` to both and `--sagebrush-commit "head=$HEAD_SHA"` to run only. The first engine always defines the baseline.

### Reproduce a finding

Open `$OUT/issues/<sig>.md` from `report.md` or `signatures.json`. Copy its standalone Python block to `prog.py`, or use the corresponding `shrunk/<id>.py`. Activate the pinned oracle environment, keep the exports above, and build the CLI at the commit in the draft. Run both from the repository root.

```bash
python3 prog.py
node dist/src/cli.js prog.py
```

Compare the two `NPFUZZ-OBS` lines at the first differing field in the draft.

## Nightly

On an already prepared machine, the driver sets the oracle environment and runs all three phases.

```bash
numpy-fuzz/nightly.sh run --out fuzz-out/nightly --seed 42 --count 20000 \
  --numpy-python "$PY" --sagebrush "master=$CLI" --sagebrush-commit "master=$(git rev-parse HEAD)" \
  -j 14 --minutes 60 --dollars-per-hour 0.20
```

The run and shrink deadlines are 70% and 95% of the available time from the same start. Triage receives the elapsed cost through shrinking, rounded to cents. The hourly price defaults to zero. `nightly.json` records epoch start and end, phase seconds, arguments and cost. The last line is `summary.txt`. On provenance failure the driver prints `ABORT provenance`, exits 2 and skips shrinking and reporting.

For the **60-minute hard deadline** and a target **under $0.25** per night, run the host command with a fresh VM name, the helper directory and an image set in the variables below. Configure noninteractive SSH access and refresh local Git refs first. The driver archives the local `origin/master` commit (which must include the fuzzer) and optionally the commit resolved by `--track`.

```bash
NPFUZZ_OUT=fuzz-out/nightly-vm numpy-fuzz/nightly.sh vm \
  --name "$VM" --gcp-dir "$GCP_DIR" --image "$IMAGE" --max 0.20 --minutes 60 \
  --track origin/track/numeric
```

The defaults are 20,000 programs, the UTC date as seed (YYYYMMDD), 14 workers, and a $0.20/hour ceiling. Omit `--image` for the provisioner's default or `--track` for master alone. The image supplies the build tools and oracle at `~/venv-ci/bin/python` (override with `NPFUZZ_NUMPY_PYTHON` on the image). Setup time counts toward the budget. Reduce `--count` if needed.

Before the first SSH connection the host detaches `teardown-watch.sh VM GCP_DIR MINUTES`. It logs to `teardown.log` and retries deletion at the deadline even if the driver dies. The driver builds each CLI, runs the nightly with the quoted rate, copies the output back to a new `NPFUZZ_OUT` directory (default `numpy-fuzz-$VM`) and deletes the VM on exit. A successful delete cancels the watcher. Report upload is pending.

Run `python3 numpy-fuzz/tests/driver-stubs/test_driver.py` for the local driver tests. These use `NPFUZZ_BIN_DIR` for temporary phase stubs and simulate provisioning, SSH, builds and copy-back.
