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

# Opposite midpoint decisions, including a change of binade. Pin the
# float32 loop before widening to out, on scalars and masked arrays.
try:
    a = np.array([8388862, 8388937, 16777724, 16777874], dtype=np.float32)
    b = np.array([2896.353271484375, 2896.3662109375, 5792.70654296875, 5792.732421875], dtype=np.float32)
    for x, y in zip(a, b):
        print(np.hypot(x, y).tobytes().hex(), np.hypot(y, x, out=np.empty(())).tobytes().hex())
    print(np.hypot(a, b).tobytes().hex())
    # Exact halfway norms, with even neighbours on opposite sides.
    k = np.array([3355445, 3355447], dtype=np.float32)
    print(np.hypot(1.5 * k, 2. * k).tobytes().hex())
    out = np.full(4, -1.0)
    print(np.hypot(b, a, where=[True, True, False, True], out=out).tobytes().hex())
except Exception as e:
    print(type(e).__name__, str(e))

# Signaling NaNs, quiet NaNs and infinity. Read the payloads directly:
# float.hex() loses the sign, quiet bit and payload of a NaN.
for dt, raw in [(np.float32, "0100807f 020080ff 0700c0ff 0800d27f"),
                (np.float64, "010000000000f07f 020000000000f0ff 070000000000f8ff 080000000034fa7f")]:
    try:
        a = np.frombuffer(bytes.fromhex(raw), dtype=dt)
        with np.errstate(invalid="ignore"):
            for x in a:
                print(np.hypot(x, inf).tobytes().hex(), np.hypot(-inf, x).tobytes().hex(),
                      np.hypot(x, a[2]).tobytes().hex(), np.hypot(a[1], x).tobytes().hex())
            print(np.hypot(a, inf).tobytes().hex(), np.hypot(-inf, a).tobytes().hex())
            print(np.hypot(a, 1.).tobytes().hex(), np.hypot(1., a).tobytes().hex())
            print(np.hypot(a, a[::-1]).tobytes().hex())
            out = np.full(4, -1., dtype=dt)
            print(np.hypot(inf, a, out=out, where=[True, True, True, False]).tobytes().hex())
            print(np.hypot(a[::-1], 1., out=np.empty(4)).tobytes().hex())
            # A wider out preserves the loop, a wider operand promotes
            # float32 (quieting signaling NaNs) before the loop.
            print(np.hypot(a, inf, out=np.empty(4)).tobytes().hex())
            print(np.hypot(a, np.float64(inf)).tobytes().hex())
    except Exception as e:
        print(type(e).__name__, str(e))
