import numpy as np

# np.average(..., returned=True): the sum of weights has the average's shape (broadcast, as NumPy's, a writable copy)
# and the average's type, with or without weights; and an average with no elements raises ZeroDivisionError


def show(name, f):
    try:
        avg, scl = f()
        print(name, "->", repr(avg), repr(scl), scl.dtype, scl.shape, isinstance(scl, np.ndarray))
        if isinstance(scl, np.ndarray):
            print("  writeable", scl.flags.writeable)
    except (ValueError, TypeError, ZeroDivisionError) as e:
        print(name, type(e).__name__, str(e))


a = np.arange(6).reshape(2, 3)
for kw in [dict(), dict(keepdims=True), dict(axis=0), dict(axis=1), dict(axis=-1, keepdims=True), dict(axis=(0, 1)),
           dict(axis=(0, 1), keepdims=True), dict(axis=[1]), dict(axis=(1, 0))]:
    show(f"no weights {kw}", lambda: np.average(a, returned=True, **kw))
    show(f"weights {kw}", lambda: np.average(a, weights=np.ones((2, 3)), returned=True, **kw))
b = np.arange(24).reshape(2, 3, 4)
show("3-d axis=(0, 2)", lambda: np.average(b, axis=(0, 2), returned=True))
show("3-d axis=(0, 2) keepdims", lambda: np.average(b, axis=(0, 2), returned=True, keepdims=True))
show("3-d axis=1 weights", lambda: np.average(b, axis=1, weights=[1, 2, 3], returned=True))
for dt in ["f4", "f8", "c16", "i1", "u2", "bool"]:
    show(f"dtype {dt} axis=1", lambda: np.average(a.astype(dt), axis=1, returned=True))
    show(f"dtype {dt} no axis", lambda: np.average(a.astype(dt), returned=True))
show("f4 weights f4", lambda: np.average(a.astype("f4"), axis=1, weights=np.array([1, 2, 3], "f4"), returned=True))
show("int weights", lambda: np.average(a, axis=1, weights=[1, 2, 3], returned=True))
show("scalar", lambda: np.average(5, returned=True))
show("nan values", lambda: np.average([[np.nan, 1.0], [2.0, 3.0]], axis=0, returned=True))
show("negative values", lambda: np.average([[-1.0, -2.0], [-3.0, -4.0]], axis=1, returned=True))
with np.errstate(all="ignore"):
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        show("empty (0, 3) axis=0", lambda: np.average(np.zeros((0, 3)), axis=0, returned=True))
        show("empty (0,)", lambda: np.average(np.zeros(0), returned=True))
        show("empty (3, 0) axis=0", lambda: np.average(np.zeros((3, 0)), axis=0, returned=True))
        try:
            print(repr(np.average(np.zeros((3, 0)), axis=0)))
        except ZeroDivisionError as e:
            print("empty (3, 0) axis=0 not returned ZeroDivisionError", e)
r = np.average(a, axis=1, returned=True)[1]
r[0] = 7.0
print("after write", repr(r))

# returned's truth is taken once, after the average and its validation: a value whose truth changes between checks
# still gives the type the first check selected, and the check's own error comes after a refused weight sum or axis
calls = [0]


class Truth:
    def __init__(self, answers):
        self.answers = iter(answers)

    def __bool__(self):
        calls[0] += 1
        return next(self.answers)


class BadTruth:
    def __bool__(self):
        raise RuntimeError("no truth")


for answers in [(False, True), (True, False)]:
    for kw in [dict(axis=()), dict(axis=0), dict(), dict(weights=[1.0, 2.0]), dict(axis=0, weights=[1.0, 2.0])]:
        calls[0] = 0
        print("truth", answers, kw, "->", repr(np.average([1.0, 3.0], returned=Truth(answers), **kw)), "checks", calls[0])
for kw in [dict(), dict(weights=[1.0, -1.0]), dict(axis=5)]:
    try:
        print("bad truth", kw, "->", repr(np.average([1.0, 3.0], returned=BadTruth(), **kw)))
    except Exception as e:
        print("bad truth", kw, type(e).__name__, str(e))
