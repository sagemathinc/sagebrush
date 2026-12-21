# NumPy 2.5.1 on x86-64 Linux, glibc 2.39. Print the exact result even
# for float32, where the output dtype is part of the check.
import sys
import numpy as np

sys.tracebacklimit = 0
rows = [(3.1622776601683795, 2.0), (-1.0, 3.0), (0.0, 0.0), (-0.0, 0.0), (3.0, 4.0), (1.0, 1.0),
        (float("inf"), float("nan")), (float("nan"), float("-inf")), (float("nan"), 1.0),
        (5e-324, 5e-324), (2.2250738585072014e-308, 1e-310), (1.7976931348623157e308, 1.7976931348623157e308),
        (2.0 ** 511, 2.0 ** 500), (2.0 ** 512, 1.5 * 2.0 ** 490), (2.0 ** -459, 2.0 ** -459), (2.0 ** -460, 3.0 * 2.0 ** -470),
        (1.0, 2.0 ** -54), (1.0, 2.0 ** -53), (1e300, 1e300), (1e-300, 3e-300)]
s = 0x2389
for _ in range(80):
    s = (s * 6364136223846793005 + 1442695040888963407) % 2 ** 64
    x = ((s >> 11) / 2 ** 53 - 0.5) * 20
    s = (s * 6364136223846793005 + 1442695040888963407) % 2 ** 64
    y = ((s >> 11) / 2 ** 53 - 0.5) * 20
    rows.append((x, y))

# Both branches of the correction, including the first pair rescaled.
rows.append((98.0, 43.0))
for scale in (2.0 ** 510, 2.0 ** -462):
    rows.append((rows[0][0] * scale, rows[0][1] * scale))

# Immediately below, at and above each scaling boundary.
for edge in (2.0 ** 511, 2.0 ** -459):
    for v in (edge * (1 - 2.0 ** -53), edge, edge * (1 + 2.0 ** -52)):
        rows.append((v, edge * (0.75 if edge > 1 else 1.5)))
inf, nan = float("inf"), float("nan")
rows.extend([(0.0, -0.0), (-0.0, -0.0), (1.0, nan), (nan, nan), (-inf, 1.0), (1.0, inf),
             (-5e-324, 1e-323), (2.225073858507201e-308, 5e-324), (2.0 ** -1022, 2.0 ** -1022)])


def show(a):
    print(" ".join(float(v).hex() for v in a))


with np.errstate(over="ignore"):
    for x, y in rows:
        try:
            print(float(np.hypot(np.float64(x), np.float64(y))).hex())
        except Exception as e:
            print(type(e).__name__, str(e))

try:
    a = np.array([r[0] for r in rows[:6]])
    b = np.array([r[1] for r in rows[:6]])
    show(np.hypot(a, b))
    out = np.full(6, -1.0)
    np.hypot(b, a, out=out, where=np.array([True, False, True, False, True, False]))
    show(out)
    np.hypot(a, 2.0, out=out)
    show(out)
except Exception as e:
    print(type(e).__name__, str(e))

# The first pair differs by one float32 ulp if the squares are rounded to float32.
single = [(0.9144440293312073, 0.23176217079162598), (1e30, 1e30), (2.0 ** -149, 2.0 ** -149),
          (-0.0, -0.0), (nan, inf), (nan, 1.0)]
for x, y in single:
    try:
        r = np.hypot(np.float32(x), np.float32(y))
        print(r.dtype, float(r).hex())
    except Exception as e:
        print(type(e).__name__, str(e))
try:
    a = np.array([r[0] for r in single], dtype=np.float32)
    b = np.array([r[1] for r in single], dtype=np.float32)
    r = np.hypot(a, b)
    print(r.dtype)
    show(r)
    # A wider output still gets the float32 loop's rounded result.
    show(np.hypot(a, b, out=np.empty(6, dtype=np.float64)))
except Exception as e:
    print(type(e).__name__, str(e))
