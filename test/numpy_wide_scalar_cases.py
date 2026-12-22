"""NumPy 2.5.1 scalar operator grid, with additional boundary and ufunc rows."""
import sys
import warnings

import numpy as np


sys.tracebacklimit = 0
wide = [
    "np.int64(2**53+1)", "np.int64(2**62+7)", "np.int64(-2**63)",
    "np.int64(2**63-1)", "np.uint64(2**63)", "np.uint64(2**64-1)",
    "np.uint64(2**53+1)", "np.uint64(2**62+7)",
]
python = ["False", "True", "0", "1", "-1"]
ops = ["+", "-", "*", "/", "//", "%", "**", "&", "|", "^", "<<", ">>",
       "==", "!=", "<", "<=", ">", ">="]

# 32 unary rows and 48 rows for ufuncs, range checks and error modes.
pinned = [op.format(x) for x in wide for op in ("~{}", "-{}", "+{}", "abs({})")]
pinned += [f"np.{op}({x}, {y})" for op in
           ("add", "subtract", "multiply", "divide", "floor_divide", "remainder", "power", "equal")
           for x, y in ((wide[2], "-1"), (wide[5], "0"), (wide[5], wide[1]))]
pinned += [f"np.{op}({x})" for op in ("invert", "negative", "absolute", "square")
           for x in (wide[2], wide[5])]
pinned += [
    "np.sum(np.array([2**53]), initial=1)",
    "np.uint64(2**62+7) // -9007199254740993",
    "np.uint64(2**62+7) % (2**64)",
    "(2**64) > np.uint64(2**62+7)",
    "True + np.uint64(2**64-1)",
    "False | np.uint64(2**64-1)",
    "np.uint64(2**64-1) / (-2**2000)",
    "np.int64(2**63-1) < np.uint64(2**63)",
    "np.int64(2**62+7) * 3",  # raise on signed overflow
    "np.uint64(2**62+7) // 0",  # raise on divide by zero
    "np.int64(-2**63) // -1",  # ignore signed division overflow
    "divmod(np.uint64(2**64-1), 0)",  # ignore unsigned divide by zero
    "np.int64(2**53+1) // -4",
    "np.int64(2**53+1) % -4",
    "np.int64(2**53+1) << -1",
    "np.int64(-2**63) >> 64",
]

rows = [(expr, {}) for expr in pinned]
for index, modes in (
    (-8, {"over": "raise"}), (-7, {"divide": "raise"}),
    (-6, {"over": "ignore"}), (-5, {"divide": "ignore"}),
):
    rows[index] = (pinned[index], modes)

if "--grid" in sys.argv:
    # Cross every ordered pair with a wide operand, including Python ints and bools.
    pairs = [(a, b) for a in wide + python for b in wide + python if a in wide or b in wide]
    # Larger Python ints test weak-scalar bounds and integer-to-float conversion.
    for a, b in zip(wide, ["2**53+1", "3", "2", "2**63", "-2**63", "2**64-1"]):
        pairs.extend(((a, b), (b, a)))
    for a, b in pairs:
        rows.extend((f"({a}) {op} ({b})", {}) for op in ops)
        rows.append((f"divmod({a}, {b})", {}))
    assert len(rows) == 3044

# A where= that computes no lane computes nothing, so nothing raises and out is left as it was.
rows += [(expr, {"divide": "raise"}) for expr in (
    "np.floor_divide(np.int64(1), np.int64(0), out=np.array(7), where=False)",
    "np.remainder(np.int64(5), np.int64(0), out=np.array(7), where=False)",
    "np.floor_divide(np.int64(1), np.int64(0), out=np.array([7]), where=[False])",
    "np.true_divide(np.int64(1), np.int64(0), out=np.array(7.0), where=False)",
)]
# A where= that computes no lane still casts its inputs to dtype's loop first, under the error modes in force.
rows += [("np.add(np.float64(np.nan), np.float64(1), dtype=np.int32, casting='unsafe', where=False, out=np.array(7))", m)
         for m in ({"invalid": "raise"}, {"invalid": "warn"})]
# A complex input's one ComplexWarning (cast once). (Lists take the array path: test/numpy-int64.test.ts.)
rows += [("np.add(np.complex128(2+3j), np.float64(1), dtype=np.int32, casting='unsafe', where=False, out=np.array(7))", {})]
# An np.bool_ on the left wraps without the overflow status (NumPy's generic loop); Python's True or a bool_ on the
# right is flagged.
rows += [(expr, {"over": "raise"}) for expr in (
    "np.True_ + np.int64(2**63-1)", "True + np.int64(2**63-1)", "np.int64(2**63-1) + np.True_",
    "np.True_ - np.int64(-2**63)", "np.True_ + np.uint64(2**64-1)", "True + np.uint64(2**64-1)",
)]

for expr, modes in rows:
    with warnings.catch_warnings(record=True) as seen, np.errstate(**modes):
        warnings.simplefilter("always")
        try:
            value = repr(eval(expr))
        except Exception as exc:
            value = f"{type(exc).__name__}: {exc}"
        print(expr, value, [(w.category.__name__, str(w.message)) for w in seen], sep=" | ")
