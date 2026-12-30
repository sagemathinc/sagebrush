# scipy.special.pbdv, pbvv, pbwa, pbdv_seq, pbvv_seq, pbdn_seq (engine/algo-parabolic-parabolic-cylinder).  Up to the line
# "beyond SciPy" the output is that of SciPy 1.18.1; after it, where SciPy's values are wrong or nan, the values here are
# mpmath's (DLMF 12.2, 40 digits) and each row says whether they are met.
import numpy as np
from scipy.special import pbdv, pbvv, pbwa, pbdv_seq, pbvv_seq, pbdn_seq

_print = print


def print(*what):  # (no blanks at the ends of lines)
    _print("\n".join(line.rstrip() for line in " ".join(map(str, what)).split("\n")))



def show(tag, got):
    for y in got:
        flat = np.asarray(y).ravel().tolist()
        digits = "%.4g" if np.asarray(y).dtype == np.float32 else "%.10g"
        print(tag, type(y).__name__, np.asarray(y).dtype, np.shape(y),
              [digits % t if type(t) is float else (digits % t.real, digits % (t.imag + 0.0)) for t in flat])


def raises(tag, f, *a, **k):
    try:
        print(tag, "no error", f(*a, **k))
    except Exception as e:
        print(tag, type(e).__name__, e)


v, x = np.array([0.3, -1.7, 2.5, 4.0, -3.2]), np.array([1.1, 0.4, 2.2, -0.6, 3.1])
fixed = x.copy()
fixed.flags.writeable = False
for f in (pbdv, pbvv, pbwa):
    n = f.__name__
    show(n + " arrays", f(v, x))
    show(n + " scalars", f(1.5, 2.0))
    show(n + " integers", f(2, 3))
    show(n + " a column and a row", f(v[:2, None], x[:3]))
    show(n + " every second, read-only", f(np.repeat(v, 2)[::2], fixed))
    show(n + " lists", f([0.5, 1.5], [[1, 2], [3, 4]]))
    show(n + " float32", f(np.float32([0.5, 2.5]), np.float32(1.5)))
    show(n + " int8 and a Python float", f(np.int8([2, 3]), 1.0))
    show(n + " nan", f([np.nan, 1.5], [1.0, np.nan]))
    show(n + " empty", f(np.zeros((0, 3)), 1.0))
    raises(n, f, 1.0)
    raises(n, f, 1j, 1.0)
    raises(n, f, "a", 1.0)
    raises(n, f, [1, 2], [1, 2, 3])
show("small integers", pbdv(np.int8([1, 2]), 1))
show("booleans and a Python integer", pbdv(np.array([True, False]), 1))
for f in (pbdv_seq, pbvv_seq):
    n = f.__name__
    for a in ((3.3, 2.1), (0, 1.5), (0.25, 1.5), (4, -0.5), (np.float32(2.5), 1), (2, np.nan)):
        show(n + " %r" % (tuple(map(float, a)),), f(*a))
    for a in ((np.nan, 1.0), (np.inf, 1.0), ([1], 1.0), (1, None), ("a", 1.0), (1, "a"), (1, 1j)):
        raises(n, f, *a)
for a in ((4, 2.1), (0, 1.5), (3, np.nan)):
    show("pbdn_seq", pbdn_seq(*a))
for a in ((1.5, 1.0), (np.inf, 1.0), ([1], 1.0), (2, "a")):
    raises("pbdn_seq", pbdn_seq, *a)

print("beyond SciPy")


def met(tag, got, want):
    got, want = (np.asarray(t).reshape(-1) for t in (got, want))
    print(tag, got.shape == want.shape and bool(np.all((got == want) | (np.abs(got - want) <= 4e-16 * np.abs(want)))))


met("pbdv where SciPy is wrong", np.transpose(pbdv([40.5, 25.5, 1e-17, 23.94, -120.5], [-12.0, -8.0, -30.0, -9.89, -6.0])), [
    (4.935418471773063e+23, 2.750308379515421e+24),
    (3201694130963.712, 9487465007205.537),
    (-4.3522216492849975e+79, 6.51379264915878e+80),
    (402120065648.3891, 255811847927.8667),
    (3.360965818732601e-71, -3.8153812123227695e-70)])
met("pbvv where SciPy is wrong", np.transpose(pbvv([0.5, -3.5, 60.2, 1.3], [-12.0, -12.0, 9.0, -7.0])), [
    (-9.074417427744898e-16, -5.406969892772695e-15),
    (3.887917003627164e-20, 2.4428293279348946e-19),
    (7.318360912764537e-43, -1.5687041863325349e-41),
    (1214.1241241922517, -3818.2136245471143)])
met("pbwa where SciPy is wrong", np.transpose(pbwa([6.0, 1.0, -20.0, 5.5], [2.0, 30.0, -8.0, -5.5])), [
    (0.004107778873024066, -0.008934954468359754),
    (-0.015647234984392567, -0.5178014299368431),
    (-0.014876877553600329, 2.4474561199179528),
    (6454.190102373974, 844.5437503403289)])
met("pbdv_seq down to a negative order", pbdv_seq(-3.3, 2.1), [
    (0.2570026861898172, 0.10050130648003784, 0.035346109678259775, 0.011423685285083612),
    (-0.3000032124433194, -0.15147631438577744, -0.06338789131786507, -0.023351240128921986)])
met("pbvv_seq down to a negative order", pbvv_seq(-3.3, 2.1), [
    (1.6940897374630248, 2.9058337961434795, 6.610477893140215, 17.659587510580973),
    (1.1270395718073034, 3.559352407189561, 10.718585722783748, 33.746666040332514)])
met("pbdn_seq off the real axis", pbdn_seq(4, 0.5 - 2j), [
    ((2.240985578623112+1.2242560013058337j), (3.569004791923223-3.8698431565933067j), (-8.196169495848114-10.297187163448934j), (-31.83046865866837+18.983431723158375j), (46.640137604526906+104.04421466926273j)),
    ((-1.7845023959616115+1.9349215782966533j), (5.218577537235613+5.760721582377383j), (19.484239121257406-13.361559018172494j), (-35.61432304603562-67.46788807980477j), (-243.02612370506793+96.56281082984474j))])
met("pbdn_seq to a negative order", pbdn_seq(-3, 2.0), [
    (0.36787944117144233, 0.15501307659733082, 0.05785328797678067, 0.019653250321884745),
    (-0.36787944117144233, -0.21286636457411148, -0.09715978862055016, -0.03820003765489592)])
met("D_2(1) = 0", pbdv(2.0, 1.0)[0], 0.0)
met("infinite x", [pbdv(1.5, np.inf), pbvv(1.5, np.inf), pbdv(-1.5, -np.inf)], [(0, 0), (np.inf, np.inf), (np.inf, -np.inf)])
print("W at infinity", pbwa(1.0, np.inf))
met("from 0 to 1 the next order too, exactly", pbdv_seq(1e-17, -30.0)[0][0], pbdv(1e-17, -30.0)[0])
f, d = pbdn_seq(60, -3.7)
met("on the real axis the complex sequence is the real one", f.real, pbdv_seq(60, -3.7)[0])
print("negative orders", [len(t(-3.3, 2.1)[0]) for t in (pbdv_seq, pbvv_seq)], len(pbdv_seq(-0.5, 1.0)[0]), len(pbdn_seq(-3, 2.0)[0]))
raises("an order out of range", pbdv, [1.0, 2e15], 1.0)
raises("an argument out of range", pbwa, 1.0, 1e200)
raises("a negative order at a complex argument", pbdn_seq, -3, 1j)
raises("a complex argument out of range", pbdn_seq, 3, 1e10 + 1j)
raises("keywords", pbdv, 1.0, 1.0, out=None)

# a call that starts is not refused for memory halfway: such a refusal leaves a failed instance behind
import _algos, _skltree

lost, done, refused = _algos._state()[1], 0, 0
shapes = [lambda n=n, f=f: f(np.full(n, 0.5), np.full(n, 2e9)) for n in (3, 40000, 90000) for f in (pbdv, pbvv)]
shapes += [lambda n=n: pbvv_seq(-n, 2e9) for n in (10, 60000, 130000)]
shapes += [lambda: pbdv(np.float64([[1e14], [-3e9]]), [3.0, 2e5]), lambda: pbdn_seq(700, 50 + 0.1j)]
for bound in (2.25e6, 3e6, 4.5e6, 8e6):
    _skltree._test_bound(int(bound))
    for call in shapes:
        try:
            call()
            done += 1
        except MemoryError:
            refused += 1
_skltree._test_bound(None)
print("refused after the start:", _algos._state()[1] - lost, "of", done + refused, "calls, some of each kind:", done > 5 and refused > 5)

print("no limit on the orders", len(pbdv_seq(1200000.5, 1e300)[0]), len(pbdn_seq(10001, 0.01 + 0.01j)[0]))
