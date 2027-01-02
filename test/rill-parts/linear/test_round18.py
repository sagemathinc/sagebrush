"""Checks of round 18 (BASIS.md Z2h to Z2k, E4b, Q1a, D4q), apart from test_choices.py so that both can run side by side."""
import decimal, math, random
from fractions import Fraction as Fr
import rill_stub as s
from _rill.parts.linear import linear, symmetric
from rill_stub import RVector, RList, RError, NotSupported, call
from test_cases import mat, vec, solve, det, eig, T, F

done, failed, inf, U14 = 0, [], math.inf, 2. ** -52
def ok(name, truth):
    global done
    done += 1
    if not truth: failed.append(name)
def ends(kind, f, *a, **k):
    try: f(*a, **k)
    except kind: return True
    except (RError, NotSupported): return False
    return False
def near(a, b, tol=1e-12): return len(a) == len(b) and all(abs(x - y) <= tol for x, y in zip(a, b))
def text(f, *a, **k):
    try: f(*a, **k); return ""
    except (RError, NotSupported) as e: return e.message
def cx(d, n): return RVector("complex", [complex(e) for e in d], {"dim": s.int_([n, n])})
def dtm(x): r = call("determinant", x); return r.data[0].data[0], r.data[1].data[0]
nam = lambda r: r.attrs["names"].data
def qrx(d, n, p, r, aux, piv=None, **at): return RList([mat(d, n), s.int_([r]), vec(aux), s.int_(piv or range(1, p + 1))], dict({"names": s.chr_(["qr", "rank", "qraux", "pivot"]), "class": s.chr_(["qr"])}, **at))
Q1 = qrx([-4.58257569495583983, .21821789023599239, .87287156094396956, -1.09108945117996203, -2.96808419852331840, -.42811507803250748, -8.72871560943969804, -.49735464948228625, -1.24986485755947507], 3, 3, 3, [1.4364357804719847, 1.9037242278268411, 1.2498648575594604])
Q2 = qrx([-8.8317609, .1445947, .5060816, -1.2455047, -2.9066678, -.2035852, -4.5291081, .2205363, .6622260], 3, 3, 3, [1.566139, 1.920405, 0], [3, 2, 1], useLAPACK=T)

# ---- round 18 (expected results from a second way: numbers of 400 digits, not the squares of linear.py)
def by_digits(d, n):
    """Z2h to Z2k from the pages, with decimals: 'refused', True or False; None where 300 digits don't decide."""
    D = decimal.Decimal; edge = lambda x, y: 0 if x == y else None if abs(x - y) <= abs(y) * D(10) ** -300 else 1 if x > y else -1
    with decimal.localcontext(decimal.Context(prec=2400 if all(e.imag == 0 for e in d) else 400, Emin=-10 ** 6, Emax=10 ** 6)):
        size = lambda x, y: abs(x) if y == 0 else abs(y) if x == 0 else (x * x + y * y).sqrt()
        def test(pairs, t):
            pairs = [(D(p.real), D(p.imag), D(q.real), -D(q.imag)) for p, q in pairs]; pairs = [p for p in pairs if p[:2] != p[2:]]; k = len(pairs)
            if not k: return True, D(0)
            away, total = sum(size(p[0] - p[2], p[1] - p[3]) for p in pairs), sum(size(p[0], p[1]) for p in pairs); t = D(t)
            big = edge(total, t * k); e = edge(away, t * total if big == 1 else t * k); return (None if None in (big, e) else e <= 0), total
        rows = [[(complex(d[j * n + i]), complex(d[i * n + j])) for j in range(n)] for i in range(n)]
        whole, total = test([p for r in rows for p in r], 100 * U14)
        if total > D(linear.LARGEST): return "refused"
        each = [test(r, 800 * U14)[0] for r in rows]; return None if None in [whole] + each else whole and all(each)
def looks(d, n=2):
    try: return symmetric.looks_symmetric(d, n)
    except NotSupported: return "refused"
r18 = random.Random(1818); seen18 = {}; wrong18 = []
def pair18(kind):
    s = 2. ** r18.choice([-1070, -60, -46, -45, -44, -43, 0, 0, 1, 500, 1000, 1023]); f = lambda: r18.uniform(.5, 1.9) * s * r18.choice([1, -1]); q = r18.choice([0, .5, 1, 2, 4, 8]) * 50 * U14; z = lambda: r18.choice([0, 1, 1 + r18.choice([-1, 1]) * 2. ** -r18.randrange(3, 50)])
    if kind: b, a, d = complex(f(), f()), f(), f(); return [complex(a, q * abs(a) * z()), b, b.conjugate() * (1 + 2 * q * z()), complex(d, q * abs(d) * z())]
    b = f(); return [f(), b, b * (1 + 2 * q * z()) + r18.choice([0, 0, 1]) * r18.choice([50, 100, 101]) * U14, f()]
for i in range(6000):
    d = pair18(i % 2); w, g = by_digits(d, 2), looks(d); seen18[w] = seen18.get(w, 0) + 1
    if w is not None and w != g: wrong18.append((d, w, g))
ok("Z2h to Z2k against 400 digits %s" % wrong18[:2], not wrong18 and all(seen18.get(w, 0) > 300 for w in (True, False)) and seen18.get("refused", 0) > 50 and seen18.get(None, 0) < 300)
up = lambda x, k=1: x if not k else up(math.nextafter(x, math.inf), k - 1)
big = 2. ** 1023        # big + the second double below it is the largest number, big + the first one is beyond it by half its last bit
ok("Z2h beyond the largest number: refused, whatever the difference", all(ends(NotSupported, eig, mat([1, b, c, 2], 2)) for b, c in ((1.7e308, 1.6e308), (1.7e308, up(1.7e308)), (1.7e308, -1.7e308), (1.79e308, 1e307))) and all(ends(NotSupported, eig, cx([1, b, c, 2], 2)) for b, c in ((1.2e308 + 1e308j, 1.2e308 - 1.1e308j), (1.7e308 + 1j, 1.7e308 + 1j))))
ok("Z2h the text names the way out", all(w in text(eig, mat([1, 1.7e308, 1.6e308, 2], 2)) for w in ("symmetric = TRUE", "symmetric = FALSE")))
ok("Z2h the edge: a sum of exactly the largest number is judged", looks([1., big, big - 2. ** 971, 1.]) is True and looks([1., big, big - 2. ** 970, 1.]) == "refused" and looks([1., 2. ** 1022, 2. ** 1022 * 1.5, 1.]) is False and looks([1., big, big, 1.]) is True)
ok("Z2h an exactly symmetric matrix, and 'symmetric' given", near([v / 1e308 for v in eig(mat([1e308, 5e307, 5e307, 1e308], 2)).data[0].data], [1.5, .5]) and looks([1., 1.7e308, 1.7e308, 2.]) is True and looks([1 + 0j, 1.1e308 + 1.1e308j, 1.1e308 - 1.1e308j, 2 + 0j]) is True and not ends(NotSupported, eig, mat([1, 1.7e308, 1.6e308, 2], 2), symmetric=T) and not ends(NotSupported, eig, mat([1, 1.7e308, 1.6e308, 2], 2), symmetric=F))
# real, the edge: b = 1, c = 1 + e: 2 e against t (2 + e); e = 100 units is inside, 101 outside. Tiny: the edge is t itself
ok("Z2i real, both sides of the edge", looks([5., 1., 1 + 100 * U14, 3.]) and not looks([5., 1., 1 + 101 * U14, 3.]) and looks([5., 1 + 100 * U14, 1., 3.]) and looks([5., 0., 100 * U14, 3.]) and not looks([5., 0., up(100 * U14), 3.]) and looks([5., -50 * U14, 50 * U14, 3.]) and not looks([5., -50 * U14, up(50 * U14), 3.]))
ok("Z2i real, relative: just above the tolerance in size", looks([5., 200 * U14, 200 * U14 * (1 - 64 * U14), 3.]) and not looks([5., 200 * U14, 150 * U14, 3.]) and looks([5., 100 * U14, 20 * U14, 3.]))
ok("Z2j complex, a pair of mirror images with exact lengths", looks([5 + 0j, 3 + 4j, complex(3, -4 + 256 * U14), 1 + 0j]) and looks([5 + 0j, complex(3, 4), complex(3, -4 - 500 * U14), 1 + 0j]) and not looks([5 + 0j, 3 + 4j, complex(3, -4 - 504 * U14), 1 + 0j]) and looks([5 + 0j, 3e10 + 4e10j, 3e10 - 4e10j, 1 + 0j]))
ok("Z2k sums that can't be told apart are equal, the others aren't", symmetric._compare_lengths([Fr(2), Fr(3), Fr(5)], [Fr(5), Fr(2), Fr(3)]) == 0 and symmetric._compare_lengths([Fr(2), Fr(8), Fr(3)], [Fr(18), Fr(3)]) == 0 and symmetric._compare_lengths([Fr(2), Fr(3), Fr(5) + Fr(1, 2 ** 230)], [Fr(5), Fr(2), Fr(3)]) == 1 and symmetric._compare_lengths([Fr(2), Fr(3)], [Fr(5), Fr(2), Fr(3)]) == -1 and symmetric._compare_lengths([], []) == 0)
ok("Z2j one root against two", [symmetric._compare_lengths([Fr(1), Fr(4)], [z]) for z in (Fr(9), Fr(9) - Fr(1, 10 ** 400), Fr(9) + Fr(1, 10 ** 400), Fr(1))] == [0, 1, -1, 1] and symmetric._compare_lengths([Fr(9)], [Fr(1), Fr(4)]) == 0)
one18 = lambda d, t: symmetric._Apart([(d[1], d[2]), (d[2], d[1])]).within(t)
ok("E4b real: the rows never change the answer", all(not one18(d, 100 * U14) or all(symmetric._Apart([(p, q)]).within(800 * U14) for p, q in ((d[1], d[2]), (d[2], d[1]))) for d in (pair18(0) for _ in range(3000))))
# the qr objects: numbers of asked/qr18
W0 = lambda piv, names=None: RList([mat([-1.41421356237309515, .70710678118654746, -2.8284271247461903, 1.4142135623730951, -2.8284271247461894, 3.5460463716703309e-16], 2, dn=(None, names) if names else None), s.int_([2]), vec([1.7071067811865475, 1.4142135623730954, 3.5460463716703309e-16]), s.int_(piv)], {"names": s.chr_(["qr", "rank", "qraux", "pivot"]), "class": s.chr_(["qr"])})
ok("Q1a columns that qr() moved to the right edge (qr18.wide0)", near(solve(W0([1, 3, 2]), vec([1, 4])).data, [-.5, 0, 1.5]) and nam(solve(W0([1, 3, 2], ["a", "c", "b"]), vec([1, 4]))) == ["a", "b", "c"])
ok("Q1a any other order is refused without useLAPACK, and only there", all(ends(NotSupported, solve, qrx(Q1.data[0].data, 3, 3, 3, Q1.data[2].data, p), vec([1, 4, 9])) for p in ([3, 2, 1], [2, 3, 1], [1, 3, 2])) and near(solve(Q1, vec([1, 4, 9])).data, [7.294117647058817, .823529411764706, -2.882352941176466]) and ends(NotSupported, solve, W0([3, 1, 2]), vec([1, 4])) and near(solve(Q2, vec([1, 2, 3])).data, [1.8823529, .4705882, -.6470588], 1e-6))
# det() at the lower end (D4q)
def outcome(f, *a):
    try: return f(*a).data[0]
    except NotSupported: return "refused"
Z18 = lambda big, small=5e-324: mat([3, 1, 0, 0, 1, 1 / 3, 0, 0, 0, 0, big, small, 0, 0, 0, 1], 4)       # the first two pivots 3 and 0, exactly 3 * fl(1/3) - 1
ok("D4q a pivot rounded to 0 beside numbers below 2^-1022", outcome(det, Z18(1.)) == "refused" and outcome(det, Z18(1e-307)) == "refused" and outcome(det, Z18(1e-308)) == 0 and ends(NotSupported, dtm, Z18(1.)) and ends(NotSupported, dtm, Z18(1e-308)) and outcome(det, mat([3, 1, 1, 1 / 3], 2)) == 0 and outcome(det, mat([3, 1, 0, 1, 1 / 3, 0, 5e-324, 0, 0], 3)) == 0)
ok("D4q order above 16: the bound or a refusal", [outcome(det, mat([e for j in range(20) for i in range(20) for e in [((3, 1), (1, 1 / 3))[j][i] if max(i, j) < 2 else 5e-324 if (i, j) == (3, 2) else q if i == j else 0]], 20)) for q in (1., 1e-20, 1e-17)] == ["refused", 0, "refused"])
def cofactors(c): return c[0][0] if len(c) == 1 else sum((-1) ** j * c[j][0] * cofactors([e[1:] for i, e in enumerate(c) if i != j]) for j in range(len(c)))
ok("D4q the determinant in whole numbers", all(abs(linear._exact_determinant(c)) == abs(cofactors(c)) for c in ([[Fr(r18.choice([0, 0, 1, -2, .1, 1e-310, 3e200])) for _ in range(n)] for _ in range(n)] for n in (1, 2, 3, 4) for _ in range(100))))
def shown(d, n):
    x = mat(d, n); g = outcome(det, x); return g == "refused" or g != 0 or max(map(abs, d)) > 1e-300 or float(cofactors([[Fr(e) for e in d[j * n:j * n + n]] for j in range(n)])) == 0
ok("D4q det() is 0 only for determinants that round to 0", all(shown([r18.choice([0, 1, 1, .1]) * r18.uniform(-1, 1) * 10. ** r18.randrange(-323, -300) for _ in range(n * n)], n) for n in (2, 3) for _ in range(1500)))
ok("Q1a a dependent column moved to the edge, square or more rows than columns: the error comes first", all(text(solve, qrx(d, n, 3, 2, [1.5, 1.2, 0], [1, 3, 2]), vec([1.] * n)) == "singular matrix 'a' in 'solve'" for n in (3, 5) for d in ([1.] * (3 * n),)))
ok("Z2h complex: with 'symmetric' given there is a result", all(not ends(NotSupported, eig, cx([1e300, 1.2e308 + 1e307j, 1.1e308 - 1e307j, 2e307], 2), symmetric=t) for t in (T, F)))
ok("S11 size 1: the number is exactly 1, so tol = 1 is no error and anything above is", all(near(solve(mat([v], 1), tol=vec([1.])).data, [1 / v]) and ends(RError, solve, mat([v], 1), tol=vec([up(1.)])) for v in [3.60476599423449] + [i / 7 for i in range(1, 201)]))
print("checks: %d, failed: %d" % (done, len(failed)), failed)
