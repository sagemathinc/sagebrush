# np.insert, np.delete and the joins: the cases of a review, against NumPy 2.5.1
import numpy as np
def t(n, f):
    try:
        r = f(); print(n, repr(r), r.dtype, r.strides, r.ravel("K").tolist())
    except Exception as e:
        print(n, type(e).__name__, str(e)[:90])
a = np.arange(6).reshape(2, 3).T; b = np.array([[1, 2]]); c = np.array([[3, 4]]); z = np.zeros((0, 2)); f = np.asfortranarray
for q in (np.True_, np.False_, np.bool_(True), 2**63 - 1, -2**63, 2**70, 3, -4, 4): t(("del", q), lambda: np.delete(np.arange(4), q)); t(("ins", q), lambda: np.insert(np.arange(4), q, 9))
for d in (int, float, "f4", "i4", None, complex, object, "U3"):
    for n, xs in dict(e=(a[:0], b, c), ea=(a[:0], a), ae=(a, a[:0]), zb=(z, b), za=(z, a), fz=(f(z), b), ee=(a[:0], a[:0]), ez=(z, a[:0]), bb=(b, c), e1=(a[:0], b), ff=(f(a), a[:0]), t=(np.zeros((3, 0)).T, a)).items():
        t(("conc", d, n), lambda: np.concatenate(xs, dtype=d)); t(("conc1", d, n), lambda: np.concatenate([x.T for x in xs], 1, dtype=d, casting="unsafe"))
for n, xs in dict(e=(a[:0], b, c), ea=(a[:0], a), za=(z, a), ee=(a[:0], a[:0])).items(): t(("r_", n), lambda: np.r_[xs]); t(("v", n), lambda: np.vstack(xs)); t(("v", n), lambda: np.vstack(xs, dtype="f4")); t(("app", n), lambda: np.append(xs[0], xs[1], 0)); t(("st", n), lambda: np.stack([xs[0], xs[0]], 2)); t(("blk", n), lambda: np.block([[xs[0]], [xs[1]]]))
for d in ("i1", "u1", "i2", "u2", "i4", "u4", "i8", "u8"):
    for n in (4, 127, 128, 200):
        for p in ([0, 2], [0, 127], [2, 0], [1, 1, 1], [], [0, 1], [3]):
            t(("pos", d, n, p), lambda: np.flatnonzero(np.insert(np.zeros(n), np.array(p, d), 1)))
        if d[0] == "i": t(("neg", d, n), lambda: np.flatnonzero(np.insert(np.zeros(n), np.array([-1, 0, -4], d), 1)))
for p in ([True, False, True], True, False, (True, False), [None, None], ["a", "b"], [1.0, 2.0], [1j, 2], [[0, 1]], [0.5], "a", None, [None], np.array([1.5, 2]), np.array([], float), [], (), range(2), np.array([0, 1], object), np.array([True, False, True]), {1}, [2**63, 1]):
    t(("bad", p), lambda: np.insert(np.arange(3), p, 5))
for x in (["x"], ["x", "yy"], [1, 2], [1.5], [None, 1], [True], np.array([1, 2], "i1"), np.array([1j])):
    for v in (np.array([1, 2], object), ["a", "bcd"], [1.5, 2.5], 7, "q", np.array([3, 4], "i8"), [True, False], [1, 2, 3], [[1, 2]], [300, -1], [None, 2], np.nan, [np.nan, 1], [1j, 2], 2**40, []):
        if isinstance(x, list) and None in x and isinstance(v, list) and len(v) in (0, 3):
            continue  # (an error in other words)
        t(("val", x, v), lambda: np.insert(x, [0, 1], v)); isinstance(v, list) and v == [[1, 2]] or t(("val1", x, v), lambda: np.insert(x, 1, v)); t(("ax", x, v), lambda: np.insert(np.array([x, x]), [0, 1], v, 1))
w = (2**53 + 1).to_bytes(8, "little")
t("mv", lambda: np.frombuffer(np.insert(np.arange(1), [0, 1], memoryview(w * 2).cast("q")).tobytes(), "u1")); t("mv1", lambda: np.frombuffer(np.insert(np.arange(1), 0, memoryview(w * 2).cast("q")).tobytes(), "u1"))
