"""From the repository root after pnpm build, run python3 bench/numpy_complex64_dispatch.py.

Compare every complex64 component bit for bit. Each line of the generated
program's data describes three independent views as (permuted axes, signed
slice steps). Reproduce any failure with the printed seed and line.
"""
import argparse
import collections
import os
from pathlib import Path
import random
import subprocess
import sys
import tempfile

sys.tracebacklimit = 0
os.environ["NPY_DISABLE_CPU_FEATURES"] = "X86_V4 AVX512_ICL AVX512_SPR"
os.environ["OPENBLAS_NUM_THREADS"] = "1"

# The same Python program runs under both interpreters. Equal real and
# imaginary parts make the residual of a fused product visible in every lane.
PROGRAM = """
import sys
sys.tracebacklimit = 0
import numpy as np

def bits(x):
    return np.asarray(x).tobytes().hex()

def view(description, value, dtype=np.complex64):
    shape, axes, steps = ([int(i) for i in field.split(',')] for field in description.split('/'))
    sizes = [0] * len(shape)
    for i, axis in enumerate(axes):
        sizes[axis] = shape[i] * abs(steps[i])
    base = np.full(tuple(sizes), value, dtype)
    return base.transpose(tuple(axes))[tuple(slice(None, None, s) for s in steps)]

def scalars():
    s = np.complex64(4097+4097j)
    a = np.array(s)
    c = a + 0
    r = [np.square(s), np.square(s), s*s, s**2, np.multiply(s,s),
         a*a, a**2, np.square(a), c*c, c**2, np.square(s, out=np.array(s))]
    for b in (s, a):
        t = np.array(s)
        t *= b
        r.append(t)
    a **= 2
    r.append(a)
    return [bits(v) for v in r]

def arrays(row):
    x, y, o, order, variant = row.split()
    a = view(x, 0.1+0.1j)
    b = view(y, 4097+4097j)
    dst = view(o, 0j)
    r = [bits(a*a), bits(a*b), bits(b*a), bits(np.square(a)), bits(a**2), bits(np.power(a, 2)),
         bits(np.multiply(a,b,out=dst)), bits(np.square(a,out=dst)), bits(np.square(b,out=dst))]
    mask = np.ones(b.shape, dtype=bool).tolist()
    r.extend([bits(np.square(a, out=dst, where=mask)), bits(np.multiply(a, b, out=dst, where=mask)),
              bits(np.multiply(a, b, order=order)), bits(np.square(a, order=order))])
    wide = view(x, 0.1+0.1j, np.complex128)
    r.extend([bits(np.multiply(wide, b, dtype=np.complex64)), bits(np.multiply(wide, b, dtype=np.complex64, out=dst)),
              bits(np.square(wide, dtype=np.complex64, out=dst))])
    s = np.complex64(4097+4097j if variant == '0' else 0.1+0.1j)
    t = np.array(s)
    t[...] **= 2
    r.append(bits(t))
    t = np.array(s)
    t[...] *= s
    r.append(bits(t))
    a *= b
    r.append(bits(a))
    a = view(x, 0.1+0.1j)
    a **= 2
    r.append(bits(a))
    a = view(x, 0.1+0.1j)
    r.append(bits(np.square(a,out=a)))
    return r

for row in rows:
    try:
        print(' '.join(arrays(row) if row else scalars()))
    except Exception as e:
        print(type(e).__name__, str(e))
"""

SCALARS = "cold-square warm-square s*s s**2 scalar-multiply 0d*0d 0d**2 square-0d computed* computed**2 scalar-out 0d*=s 0d*=0d 0d**=2".split()
ARRAYS = "self multiply reverse-operands square **2 power multiply-out square-out broadcast-out list-square list-multiply order-multiply order-square cast cast-out cast-square-out ellipsis-power ellipsis-mul *= **=2 square-alias".split()


def generate(rng):
    shape = [rng.choice((1, 2, 2, 3, 4, 5, 8)) for _ in range(rng.randint(1, 3))]
    other = [1 if rng.random() < 0.25 else n for n in shape]
    while len(other) > 1 and other[0] == 1 and rng.random() < 0.5:
        other.pop(0)

    def layout(dims):
        axes = rng.sample(range(len(dims)), len(dims))
        steps = rng.choices([-2, -1, 1, 2], k=len(dims))
        return "/".join(",".join(map(str, part)) for part in (dims, axes, steps))

    return " ".join([layout(shape), layout(other), layout(shape)])


def run():
    import numpy as np
    from numpy._core._multiarray_umath import __cpu_features__ as features
    if np.__version__ != "2.5.1" or not features["X86_V3"] or features["X86_V4"]:
        sys.exit("Requires NumPy 2.5.1 with x86-64 v3 dispatch")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=13334)
    parser.add_argument("--views", type=int, default=20000)
    args = parser.parse_args()
    print("NumPy", np.__version__, "seed", args.seed, "views", args.views, flush=True)
    rng = random.Random(args.seed)
    # Keep the original layout sequence for a given seed.
    layouts = [generate(rng) for _ in range(args.views)]
    rows = [""] + [f"{layout} {rng.choice('CFAK')} {rng.randrange(2)}" for layout in layouts]
    failed = collections.Counter()
    with tempfile.TemporaryDirectory() as tmp:
        script = Path(tmp) / "views.py"
        script.write_text('rows = """' + "\n".join(rows) + '""".split("\\n")\n' + PROGRAM)
        with tempfile.TemporaryFile(mode="w+") as want, tempfile.TemporaryFile(mode="w+") as got:
            subprocess.run([sys.executable, script], stdout=want, check=True)
            subprocess.run(["node", "dist/src/cli.js", script], stdout=got, check=True)
            want.seek(0)
            got.seek(0)
            for i, row in enumerate(rows):
                names = ARRAYS if row else SCALARS
                ref, sb = want.readline().split(), got.readline().split()
                if len(ref) != len(names) or len(sb) != len(names):
                    sys.exit(f"Invalid result at {i} {row}: {ref[:3]} vs {sb[:3]}")
                for key, x, y in zip(names, ref, sb):
                    if x != y:
                        failed[key] += 1
                        if failed[key] <= 3:
                            print(i, row, key, "NumPy", x[:32], "Sagebrush", y[:32])
            if want.read() or got.read():
                sys.exit("Unexpected extra result lines")
    for key in SCALARS + ARRAYS:
        print(key, failed[key], "/", 1 if key in SCALARS else args.views)
    print("mismatches", sum(failed.values()), "/", len(SCALARS) + len(ARRAYS) * args.views)
    return int(bool(failed))


if __name__ == "__main__":
    sys.exit(run())
