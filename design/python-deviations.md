# Python deviations

The places where Sagebrush's Python knowingly differs from CPython (the reference is the newest 3.14 patch release
CI pins), each by a ruling, with the reason and the test that pins Sagebrush's behaviour.  Anything else that
differs from CPython is a bug.

## Every NaN is one object

A float is a JavaScript number, which has no identity of its own, so `x is y` is true for any two NaNs, and the
containers' identity shortcut (CPython's `PyObject_RichCompareBool`) follows `is`.  The common cases share one NaN
object in CPython too (`math.nan`, `np.nan`, a NaN stored in a variable), and they match: `[x] == [x]`,
`math.nan in [math.nan]`, `x in {x}`, a shared NaN in tuple ordering.  The cases that differ are NaNs computed apart:

| Input | CPython | Sagebrush |
|---|---|---|
| `x, y = float("nan"), float("nan"); x is y` | `False` | `True` |
| `[float("nan")] == [float("nan")]` | `False` | `True` |
| `len({float("nan"), float("nan")})` | `2` | `1` |
| `hash(float("nan"))` | the object's identity hash | `0` |

Ruling: November 29, 2026 (boxing NaNs, so that each has its own identity, stays a possible later project if a real
workload needs it).  Pinned by `test/python-deviations.test.ts`.
