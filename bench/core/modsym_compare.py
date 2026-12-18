"""Long VM checks. Run with Sage 10.10's Python and argument 'oracle',
then pass its output file to the same script with the installed wheel.
'orders' compares all projective lines, 'routes' compares both quotients.
"""
import json
import sys
from fractions import Fraction
from math import isqrt

sys.tracebacklimit = 0
SAMPLE = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 25, 26, 27,
          30, 32, 33, 35, 36, 37, 39, 45, 49, 50, 60, 65, 91, 325, 1729]


def divisor(n):
    return next((i for i in range(2, isqrt(n)+1) if n % i == 0), n)


def matrix_indices(n):
    return sorted({2, 3, 5, divisor(n), 6})


def levels():
    # Every composite through 2000, all primes from 997 through 1999,
    # plus the smaller primes used for the matrix comparisons.
    return [n for n in range(2, 2001) if n in SAMPLE or n >= 997 or divisor(n) != n]


def oracle():
    from sage.all import ModularSymbols, QQ
    for n in levels():
        for s in (0, 1, -1):
            try:
                m = ModularSymbols(n, 2, s, use_cache=False)
                row = [n, s, str(m.basis()), list(map(int, m.manin_basis()))]
                if n in SAMPLE:
                    row.append([list(map(str, m.hecke_matrix(p).list())) for p in matrix_indices(n)])
                    row.append([str(m(x)) for x in [(1, 2), (2, 3), [0, QQ(2)/5], [QQ(-1)/3, QQ(5)/7]]])
                    if n < 300:
                        row.append([int(x.dimension()) for x in (m.cuspidal_submodule(),
                                    m.eisenstein_submodule(), m.new_submodule())])
                        row.append(sorted(int(x.dimension()) for x in m.decomposition()))
                print(json.dumps(row), flush=True)
            except Exception as e:
                print(n, s, type(e).__name__, str(e), file=sys.stderr, flush=True)


def element(sp, vec):
    parts = []
    for (_, (c, d)), x in zip(sp.basis, sp.coordinates(vec)):
        if x:
            a = '' if abs(x) == 1 else str(abs(x)) + '*'
            parts.append(('-' if x < 0 else '+') + ' ' + a + f'({c},{d})')
    if not parts:
        return "0"
    parts[0] = parts[0][0].replace("+", "") + parts[0][2:]
    return " ".join(parts)


def decomposition(m):
    """Dimensions of simultaneous primary spaces of good Hecke
    operators. The mode has no public decomposition method yet."""
    d = m.dimension()
    spaces = [[[Fraction(i == j) for j in range(d)] for i in range(d)]] if d else []
    for p in (2, 3, 5, 7, 11, 13, 17, 19):
        if m.level() % p == 0:
            continue
        t = m._exact().hecke_matrix(p)
        result = []
        for b in spaces:
            h = ms._restrict(b, t)
            factors = list(ms._qq_matrix(h).charpoly().factor())
            if len(factors) == 1:
                result.append(b)
                continue
            for f, _ in factors:
                # Good Hecke operators act semisimply.
                g = [Fraction(str(x)) for x in f.list()]
                k = ms._kernel(ms._poly_at(g, h), len(h))
                result.append(ms._echelon(ms._mat_mul(k, b), d)[0])
        spaces = result
    return sorted(map(len, spaces))


def product(a, b):
    # Both factors are sparse and the entries here are rational.
    rows = [[(j, x) for j, x in enumerate(row) if x] for row in b]
    for r in a:
        out = [0] * len(rows)
        for k, x in enumerate(r):
            if x:
                for j, y in rows[k]:
                    out[j] += x*y
        yield out


def compare(path):
    pending = {(n, s) for n in levels() for s in (0, 1, -1)}
    counts = [0]*5
    for line in open(path):
        n, s, basis, indices, *sample = json.loads(line)
        pending.remove((n, s))
        assert bool(sample) == (n in SAMPLE), (n, s)
        m = ModularSymbols(n, 2, s, sagemath_basis=True)
        sp = m._exact()
        assert str(m.basis()) == basis, (n, s, basis, m.basis())
        assert sp._farey['kept'] == indices, (n, s)
        counts[0] += 1
        if not sample:
            continue
        default = ModularSymbols(n, 2, s)
        gen = default._exact()
        assert gen._farey and gen.syms == sp.syms
        # Rows of the reference basis in the default basis. Compare
        # exact products including for large U_p, without a charpoly.
        change = [gen.coordinates({i: 1}) for i in indices]
        assert len(change) == gen.dimension()
        assert len(matrix_indices(n)) == len(sample[0])
        for p, expected in zip(matrix_indices(n), sample[0]):
            actual = list(map(str, m.hecke_matrix(p).list()))
            assert actual == expected, (n, s, p, expected, actual)
            left = product(sp.hecke_matrix(p), change)
            right = product(change, default.hecke_matrix(p)._rows)
            assert all(x == y for x, y in zip(left, right, strict=True)), (n, s, p)
            assert gen._inverse is None
            counts[1] += 1
        values = [element(sp, {sp._pidx[sp._norm(c, d)]: 1}) for c, d in [(1, 2), (2, 3)]]
        for a, b in [(0, Fraction(2, 5)), (Fraction(-1, 3), Fraction(5, 7))]:
            v = ms._symbols_of(sp, {0: 1}, b)
            for i, x in ms._symbols_of(sp, {0: 1}, a).items():
                v[i] = v.get(i, 0) - x
            values.append(element(sp, v))
        assert values == sample[1], (n, s, sample[1], values)
        counts[2] += len(values)
        if len(sample) > 2:
            for space in (default, m):
                dims = [x.dimension() for x in (space.cuspidal_submodule(),
                        space.eisenstein_submodule(), space.new_submodule())]
                assert dims == sample[2], (n, s, sample[2], dims)
                parts = decomposition(space)
                assert parts == sample[3], (n, s, sample[3], parts)
            counts[3] += 1
            counts[4] += 1
    assert not pending, sorted(pending)[:5]
    print('bases, matrices, elements, subspace triples, decompositions:', counts)


def routes():
    count = 0
    for n in [*range(1, 63), 65, 91, 169, 325, 389, 512, 997, 1500]:
        for s in (0, 1, -1):
            old = ms.Space(n, 2, s, _eliminate=True)
            new = ms.Space(n, 2, s, sagemath_basis=True)
            assert new._farey and new.basis == old.basis, (n, s)
            for i in range(len(old.syms)):
                assert new.coordinates({i: 1}) == old.coordinates({i: 1}), (n, s, i)
            v = {i: Fraction(i % 7 - 3, i + 1) for i in range(0, len(old.syms), 5)}
            assert new.coordinates(v) == old.coordinates(v), (n, s)
            for p in (2, 3, 4, 6):
                assert new.hecke_matrix(p) == old.hecke_matrix(p), (n, s, p)
            count += 1
    print('routes:', count)


if __name__ == '__main__':
    if sys.argv[1] == 'oracle':
        try:
            oracle()
        except Exception as e:
            print(type(e).__name__, str(e), file=sys.stderr)
            sys.exit(1)
    else:
        from sagebrush.sage import ModularSymbols
        import _sage_modsym as ms
        if sys.argv[1] == 'routes':
            routes()
        elif sys.argv[1] == 'orders':
            for n in range(1, 3001):
                assert ms.Space(n, 2, 1, sagemath_basis=True)._farey['points'] == ms._p1(n)[0], n
            print('orders: 3000')
        else:
            compare(sys.argv[1])
