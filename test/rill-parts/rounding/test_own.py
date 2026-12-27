"""Checks against the definitions, written apart from edges.py.

Usage: test_own.py [--all] [numbers2|calls|more|points|odd]     (all without a word; the parts don't depend on each other and can run side by side)
Run by test/rill-part-rounding.test.ts.
"""
import decimal
import itertools
import math
import random
import struct
import sys
from fractions import Fraction as F

from _rill.parts.rounding import edges
from _rill.parts.rounding.edges import complex_power, complex_quotient, floor_quotient, floor_remainder, rounded_complex
from rill_stub import (BUILTINS, FORMALS, NULL, NotSupported, REnvironment, RError, RFunction, RList, RVector, Session,
                       chr_, cplx, dbl, int_, lgl, read_number)

random.seed(20261224)
ALL = '--all' in sys.argv


def rounds(n):
    return range(n if ALL else n // 20)


done, failed = {}, []
INF, NAN = math.inf, math.nan


def ok(group, good, what=''):
    done[group] = done.get(group, 0) + 1
    if not good:
        failed.append((group, what))


def near(q):
    """The double nearest to a fraction, by Python's exact division of whole numbers."""
    try:
        return q.numerator / q.denominator
    except OverflowError:
        return INF if q > 0 else -INF


def in_the_middle(q):
    """Whether a fraction lies exactly between two neighbouring doubles"""
    d = F(near(q)) if abs(near(q)) < INF else q
    return d != q and any(q - d == F(math.nextafter(float(d), way)) - q for way in (INF, -INF))


def any_double():
    while True:
        x = struct.unpack('d', random.randbytes(8))[0]
        if x - x == 0:
            return x


def bits(x):
    return 'nan' if x != x else struct.pack('d', x)


def call(name, *args, s=None, **named):
    s = s or Session()
    pairs = [(None, a) for a in args] + list(named.items())
    return BUILTINS[name](s, None, FORMALS[name].match(pairs))


def same_frame(v, attrs):
    """Names, row names and class as given, and nothing else (M61)"""
    return {k: list(w.data) for k, w in v.attrs.items()} == {k: list(w.data) for k, w in attrs.items()}


# ------------------------------------------------------------ numbers


def test_division():
    for i in rounds(30000):
        pick = any_double if i % 2 else lambda: random.choice((0., 1., -2., .1, 3., random.uniform(-5, 5)))
        z, w = complex(pick(), pick()), complex(pick(), pick())
        if w == 0:
            continue
        a, b, c, d = map(F, (z.real, z.imag, w.real, w.imag))
        s = c * c + d * d
        q = complex_quotient(z, w)
        ok('complex division, exact', q.real == near((a * c + b * d) / s) and q.imag == near((b * c - a * d) / s), (z, w, q))


def test_power():
    import numpy
    for _ in rounds(4000):
        z = complex(random.choice((random.uniform(-3, 3), random.randint(-4, 4))), random.choice((random.uniform(-3, 3), random.randint(-4, 4))))
        k = random.randint(-12, 12)
        if z == 0 or k == 0:
            continue
        a, b = F(z.real), F(z.imag)
        p, q = F(1), F(0)
        for _ in range(abs(k)):
            p, q = p * a - q * b, p * b + q * a
        if k < 0:
            p, q = p / (p * p + q * q), -q / (p * p + q * q)
        got = complex_power(z, complex(k))
        ok('whole complex powers, exact', got.real == near(p) and got.imag == near(q), (z, k, got))
        aa, bb, _ = edges._gauss(z)
        other = edges._polar_power(z, aa, bb, complex(k))         # the second way must agree
        if not any(in_the_middle(r) for r in (p, q)):             # guard digits can't decide an exact middle
            ok('whole powers by the other way', other == got, (z, k, got, other))
    decimal.getcontext().prec = 700
    for _ in rounds(1500):
        z = complex(random.uniform(-9, 9), random.choice((random.uniform(-9, 9), 10 ** random.uniform(-150, 100), 0.)))
        x, y = decimal.Decimal(z.real), decimal.Decimal(z.imag)
        m = (x * x + y * y).sqrt()
        re_, im = ((m + x) / 2).sqrt(), ((m - x) / 2).sqrt()
        got = complex_power(z, .5 + 0j)
        want = complex(float(re_), math.copysign(float(im), z.imag))
        ok('z^0.5 against square roots', got == want, (z, got, want))
    decimal.getcontext().prec = 28
    for _ in rounds(1500):
        z = complex(random.uniform(-3, 3), random.uniform(-3, 3))
        w = complex(random.uniform(-9, 9), random.uniform(-9, 9))
        want, got = complex(numpy.power(numpy.complex128(z), numpy.complex128(w))), complex_power(z, w)
        ok('powers against NumPy', abs(got - want) <= 3e-13 * abs(want), (z, w, got, want))
    for z, w, want in ((1j, 65536, 1), (1j, 1e12, 1), (-4 + 0j, .5, 2j), (complex(-4, -0.0), .5, -2j), (2j, .5, 1 + 1j), (3 + 4j, .5, 2 + 1j),
                       (-1 + 0j, 1.5, -1j), (1 + 1j, 65537, complex(INF, INF)), (.1 + .1j, 1e300, 0)):
        ok('named powers', complex_power(z, complex(w)) == want, (z, w, complex_power(z, complex(w))))


def test_numbers():
    for _ in rounds(20000):
        t = f'{random.randrange(10 ** random.randint(1, 25))}.{random.randrange(10 ** random.randint(1, 25))}e{random.randint(-345, 310)}'
        ok('decimal numbers, exact', read_number(t).data[0] == near(F(t)), t)
        whole, part = '%x' % random.getrandbits(random.randint(1, 80)), '%x' % random.getrandbits(random.randint(1, 80))
        e = random.randint(-1200, 1100)
        want = near(F(int(whole + part, 16)) / 16 ** len(part) * F(2) ** e)
        ok('hexadecimal numbers, exact', read_number(f'0x{whole}.{part}p{e}').data[0] == want, (whole, part, e))
    for t, want in (('0x1p-1074', 5e-324), ('0x1p-1075', 0), ('0x3p-1075', 1e-323), ('0x1.8p-1075', 5e-324), ('0x1.', 1)):
        ok('named numbers', read_number(t).data[0] == want, t)
    for t, kind, value, warns in (('0xFFL', 'integer', 255, 0), ('1e2L', 'integer', 100, 0), ('2147483647L', 'integer', 2147483647, 0),
                                  ('2147483648L', 'double', 2147483648, 1), ('1.0L', 'integer', 1, 1), ('1.5L', 'double', 1.5, 1),
                                  ('0x1.8p2L', 'integer', 6, 0), ('0x1.8L', 'double', 1.5, 1), ('2i', 'complex', 2j, 0), ('0x10i', 'complex', 16j, 0)):
        v = read_number(t)
        ok('suffixes', v.type == kind and v.data == [value], t)


# ------------------------------------------------------------ calls

def test_pages():
    def values(v): return v.data
    s = Session()
    ok('page examples', values(call('round', dbl([.5 + k for k in range(-2, 5)]))) == [-2, 0, 0, 2, 2, 4, 4])
    x1 = [k / 2 for k in range(-4, 9)]
    ok('page examples', values(call('round', dbl(x1))) == [-2, -2, -1, 0, 0, 0, 1, 2, 2, 2, 3, 4, 4])
    x2 = [math.pi * 100.0 ** k for k in range(-1, 4)]
    ok('page examples', values(call('round', dbl(x2), dbl([3]))) == [.031, 3.142, 314.159, 31415.927, 3141592.654])
    ok('page examples', values(call('signif', dbl(x2), dbl([3]))) == [.0314, 3.14, 314, 31400, 3140000])
    ok('page examples', values(call('^', cplx([0j]), int_(range(-3, 4)))) == [complex(INF, 0)] * 3 + [1] + [0] * 3)
    ok('page examples', values(call('^', cplx([1j]), int_(range(-6, 6)))) == [-1, -1j, 1, 1j] * 3)
    ok('page examples', all(math.isnan(p) for p in (lambda z: (z.real, z.imag))(call('^', dbl([0]), cplx([1j])).data[0])))
    ok('page examples', values(call('%/%', dbl([1]), dbl([.2]))) == [4])
    for t, v in (('2.1', 2.1), ('2.1e10', 2.1e10), ('2.1E-10', 2.1e-10), ('2', 2), ('.1234', .1234), ('0xA0', 160), ('0x123p456', 291 * 2.0 ** 456)):
        ok('page examples', read_number(t).data == [v] and read_number(t).type == 'double')
    ok('page examples', read_number('0xFL').type == 'integer' and read_number('0xFL').data == [15])
    ok('page examples', not s.warnings)


def test_choices():
    def refused(f, *a, kind=NotSupported, **k):
        try:
            f(*a, **k)
        except kind:
            return True
        return False
    r = lambda x, d: call('round', dbl([x]), dbl([d])).data[0]
    g = lambda x, d: call('signif', dbl([x]), dbl([d])).data[0]
    ok('choices', r(1e15 + .125, .7) == 1e15 + .125)
    ok('choices', r(1.2e14 + .25, .2) == 1.2e14 and r(1.2345e17, -1.3) == 1.2345e17 and r(2. ** 50 + .5, .2) == 2. ** 50 and r(2. ** 50 - .5, .2) == 2. ** 50)
    ok('choices', r(INF, None) is r(None, NAN) is r(None, None) is g(NAN, None) is None and math.isnan(r(INF, NAN)))
    ok('choices', bits(r(-0.0, -INF)) == bits(-0.0) and bits(r(-1.5, -INF)) == bits(-0.0) and r(2.44, .49999999999999994) == 2)
    ok('choices', g(2.5, 2147483647.5) == g(2.5, 2147483648) == g(2.5, INF) == 2.5 and g(2.5, -INF) == g(2.5, -1e300) == 2)
    ok('choices', g(1.79e308, 2) == 1.7e308 and g(-0.0, 2) == 0 and bits(g(-0.0, 2)) == bits(-0.0))
    ok('choices', call('round', cplx([1.234 + 5.678j, None]), dbl([1])).data == [1.2 + 5.7j, None])
    ok('choices', call('signif', cplx([1.234 + 5.678j, 0.1234j]), dbl([2])).data == [1.2 + 5.7j, .12j])
    ok('choices', call('signif', cplx([1.234 + 567.8j, .001234 + 5.678j]), dbl([2])).data == [570j, 5.7j] and call('signif', cplx([-1 + 1.2246e-16j])).data == [-1])
    ok('choices', call('signif', cplx([1.25 + 2.75j, complex(NAN, 1)]), dbl([None])).data == [None, None] and call('signif', cplx([1e9 + 1e-20j]), dbl([23])).data == [1e9])
    ok('choices', call('signif', cplx([1.5e6 + 0j, 3.5e9 + 0j]), dbl([1])).data == [2e6, 4e9] and call('signif', cplx([1.5e3 + 0j]), dbl([1])).data == [2e3])
    ok('choices', rounded_complex(1.25 + 2.75j, 1) == 1.2 + 2.8j and rounded_complex(None, 2) is None)
    ok('choices', call('round', lgl([True, None])).data == [1, None])
    f = RVector('integer', [1, 2], {'levels': chr_(['a', 'b']), 'class': chr_(['factor'])})
    ok('choices', refused(call, 'round', f, kind=RError) and call('%%', f, dbl([2])).data == [None, None] and call('/', dbl([1, 2, 3]), f).type == 'logical')
    frame = {'names': chr_(['u', 'v']), 'class': chr_(['data.frame']), 'row.names': int_([1, 2])}
    d = call('round', RList([dbl([1.26, 2.5]), int_([3, 4])], frame), dbl([1]))
    ok('choices', [c.data for c in d.data] == [[1.3, 2.5], [3, 4]] and d.attrs is frame)
    ok('choices', refused(call, 'round', RList([chr_(['a', 'b'])], frame), kind=RError))
    z = call('/', cplx([1 + 0j]), cplx([complex(0, -0.0)])).data[0]
    ok('choices', z.real == INF and z.imag != z.imag)
    z = call('/', cplx([complex(INF, 1)]), dbl([2])).data[0]
    ok('choices', z.real == INF and z.imag != z.imag)
    z = call('/', cplx([1 + 2j]), cplx([complex(INF, NAN)])).data[0]
    ok('choices', z == 0)
    z = call('^', cplx([None]), cplx([1 + 1j])).data[0]
    ok('choices', z.real != z.real and call('^', cplx([None]), dbl([2])).data == [None] and call('^', cplx([None]), dbl([0])).data == [1])
    ok('choices', abs(call('^', cplx([.6 + .8j]), dbl([1e8])).data[0] - (0.09437934 - 0.9955363j)) < 1e-7 and call('^', cplx([1.0 + .001j]), dbl([33554432])).data[0] is not None)
    s = Session()
    v = call('%%', dbl([7, 8, 9]), dbl([2, 5]), s=s)
    ok('choices', v.data == [1, 3, 1] and len(s.warnings) == 1)
    ok('choices', floor_quotient(1e-300, -1.) == -1 and floor_quotient(-1e-20, 3.) == -1 and floor_remainder(-1e-20, 3.)[0] == 3 and floor_quotient(-32., 1e300) == -1)
    v = call('%%', RVector('double', [5, 6], {'names': chr_(['a', 'b'])}), RVector('double', [4, 4], {'names': chr_(['c', 'd']), 'note': chr_(['n'])}))
    ok('choices', v.attrs['names'].data == ['a', 'b'] and v.attrs['note'].data == ['n'])
    m = RVector('double', [1, 2, 3, 4], {'dim': int_([2, 2])})
    t = RVector('double', [1, 2, 3, 4], {'dim': int_([4, 1])})
    ok('choices', refused(call, '%%', m, t, kind=RError) and refused(call, '%%', m, dbl(range(8)), kind=RError))
    ok('choices', call('%%', int_([-7]), lgl([True])).type == 'integer' and call('%/%', int_([7]), dbl([2])).type == 'double')
    ok('choices', call('/', dbl([1]), dbl([4])).data == [.25])


def test_second_round():
    """One group per finding of check/report.md, round 1."""
    def outcome(f, *a, **k):
        try:
            return f(*a, **k)
        except NotSupported:
            return 'refused'
        except RError as e:
            return e
    # 3: errors and warnings that show no call, and those that do
    for f in ('%%', '%/%'):
        e = outcome(BUILTINS[f], Session(), 'the call', [(None, cplx([1j])), (None, dbl([1]))])
        ok('finding 3, call', isinstance(e, RError) and e.call is None, f)
    s = Session()
    BUILTINS['%%'](s, 'the call', [(None, dbl([2. ** 64])), (None, dbl([1]))])
    ok('finding 3, call', s.calls == [None], s.calls)
    e = outcome(BUILTINS['round'], Session(), 'the call', [('x', chr_(['a']))])
    ok('finding 3, call', isinstance(e, RError) and e.call == 'the call')
    # 4: powers of bases near modulus 1; z^(vi) has the angle v log|z| for every z, so Im/Re is its tangent
    with decimal.localcontext(decimal.Context(prec=700)):
        zs = [complex(1, y) for y in (1e-8, 1e-20, 1e-26, 1e-30, 1e-100, -1e-150)]
        zs += [complex(math.cos(a), math.sin(a)) for a in (random.uniform(-3.1, 3.1) for _ in range(150))]
        zs += [.6 + .8j, complex(1 + 2 ** -52, 0), complex(-1 - 2 ** -52, 1e-20), complex(1e-30, 1), 1.06 + .01j, 1.07 + 0j, .9 + .2j]
        for z in zs:
            e = F(z.real) ** 2 + F(z.imag) ** 2
            log = (decimal.Decimal(e.numerator) / decimal.Decimal(e.denominator)).ln() / 2
            for v in (1, -1, .25):
                angle = decimal.Decimal(v) * log
                tangent = angle + angle ** 3 / 3 + 2 * angle ** 5 / 15 + 17 * angle ** 7 / 315 + 62 * angle ** 9 / 2835 + 1382 * angle ** 11 / 155925
                got = complex_power(z, complex(0, v))
                ratio = decimal.Decimal(got.imag) / decimal.Decimal(got.real)
                ok('finding 4, near modulus 1', abs(ratio - tangent) <= abs(tangent) * decimal.Decimal(4e-16), (z, v, got))
    for y in (1e-26, 1e-30, 1e-100, 1e-160):
        ok('finding 4, near modulus 1', complex_power(complex(1, y), 1j) == complex(1, near(F(y) ** 2 / 2)), y)
    # rows added for steps that had none
    ok('rows P13, P14', complex_power(1 + 0j, 1e300 + 1e300j) == 1 and complex_power(1 + 0j, 5j) == 1)
    for z, w in ((complex(NAN, 1), 2 + 0j), (complex(1, NAN), 2j), (2 + 1j, complex(NAN, 1)), (2 + 1j, complex(1, NAN))):
        p = complex_power(z, w)
        ok('rows P13, P14', p.real != p.real and p.imag != p.imag, (z, w))
    # data frames and dates
    frame = {'names': chr_(['u', 'v']), 'class': chr_(['data.frame']), 'row.names': int_([1, 2, 3])}
    df = RList([int_([7, None, -7]), dbl([1.5, 4, -1])], frame)
    for f, a, b, want, kinds in (('%%', df, int_([2]), [[1, None, 1], [1.5, 0, 1]], ['integer', 'double']), ('%/%', df, dbl([2]), [[3, None, -4], [0, 2, -1]], ['double'] * 2),
                          ('%%', dbl([10]), RList([int_([3]), dbl([4])], frame), [[1], [2]], ['double'] * 2),
                          ('/', df, dbl([2]), [[3.5, None, -3.5], [.75, 2, -.5]], ['double'] * 2)):
        v = outcome(call, f, a, b)
        ok('data frames', isinstance(v, RList) and [c.data for c in v.data] == want and [c.type for c in v.data] == kinds and same_frame(v, frame), (f, v))
    dates = RVector('double', [1.0], {'class': chr_(['Date'])})
    fac = RVector('integer', [1], {'levels': chr_(['a']), 'class': chr_(['factor'])})
    narrow = {**frame, 'names': chr_(['u']), 'row.names': int_([1])}
    for a, b in ((df, chr_(['a'])), (df, NULL), (df, dates), (df, RList([dbl([1])] * 2, narrow)), (RList([chr_(['a'])], narrow), dbl([2])),
                 (RList([dates], narrow), dbl([2])), (df, fac), (df, RFunction())):
        for f in ('%%', '%/%', '/', '^'):
            for v in (outcome(call, f, a, b), outcome(call, f, b, a)):
                ok('data frames', v == 'refused' if b is NULL else isinstance(v, RError), (f, a, b, v))        # NULL: M108
    v = call('%%', df, dbl([2, 3, 4, 5]))                          # down the columns: 2 3 4, 5 2 3
    ok('data frames', [c.data for c in v.data] == [[1, None, 1], [1.5, 0, 2]] and same_frame(v, frame), v)
    ok('data frames', [c.data for c in call('%/%', df, df).data] == [[1, None, 1], [1, 1, 1]])
    ok('data frames', [c.data for c in call('/', df, RList([dbl([7]), dbl([.5])])).data] == [[1, None, -1], [3, 8, -2]])
    ok('data frames', call('%%', RList([fac], narrow), dbl([2])).data[0].data == [None])
    two = {**frame, 'row.names': int_([1, 2])}
    wide = RList([dbl([1.234, 5.678]), dbl([9.876, 5.432])], two)
    ok('data frames', [c.data for c in call('round', wide, dbl([1, 2])).data] == [[1.2, 5.68], [9.9, 5.43]], call('round', wide, dbl([1, 2])))
    ok('data frames', [c.data for c in call('signif', wide, dbl([1, 2])).data] == [[1, 5.7], [10, 5.4]])
    ok('data frames', isinstance(outcome(call, 'round', RList([dates], narrow)), RError))
    day = {'class': chr_(['Date'])}
    v = call('round', RVector('double', [18000.4, 18000.5, 18001.5, None, -.6], day))
    ok('dates', v.data == [18000, 18000, 18002, None, -1] and v.attrs is day)
    ok('dates', call('round', RVector('double', [18000.46], day), dbl([1])).data == [18000.5])
    ok('dates', isinstance(outcome(call, 'signif', RVector('double', [18000.4], day)), RError) and outcome(call, 'round', RVector('double', [1.25], day), int_([1, 0])) == 'refused')
    ok('dates', outcome(call, 'round', RVector('double', [1.5e9], {'class': chr_(['POSIXct', 'POSIXt'])})) == 'refused')


def test_third_round():
    """One group per finding of check/report-2.md."""
    def outcome(f, *a):
        try:
            return f(*a)
        except NotSupported:
            return 'refused'
        except RError as e:
            return e
    # 2: dates, differences of times, time series (M23-M25)
    def classed(data, *names, **more):
        return RVector('double', data, {'class': chr_(names), **more})
    day, moment, span = classed([1.], 'Date'), classed([1.], 'POSIXct', 'POSIXt'), classed([90.], 'difftime', units=chr_(['mins']))
    for f in ('%%', '%/%', '/', '^'):
        for v in (day, moment, span):
            for other in (dbl([2]), int_([2]), cplx([2j]), v, classed([2.], 'other'), NULL, chr_(['a'])):
                works = f == '/' and v is span and other is not v and getattr(other, 'type', '') != 'character'
                ok('round 3, finding 2', isinstance(outcome(call, f, v, other), RError) == (not works), (f, v, other))
                ok('round 3, finding 2', isinstance(outcome(call, f, other, v), RError), (f, other, v))
    ok('round 3, finding 2', call('/', span, dbl([60])).data == [1.5])
    ok('round 3, finding 2', call('round', span, dbl([-2])).data == [100])
    ts = classed([1., 2., 3.], 'ts', tsp=dbl([1, 3, 1]))
    late = classed([1., 2., 3.], 'ts', tsp=dbl([2, 4, 1]))
    ok('round 3, time series', call('%%', ts, dbl([2])).data == [1, 0, 1] and call('%%', ts, ts).attrs['tsp'].data == [1, 3, 1])
    v = call('%%', ts, late)                                       # times 2 and 3 are common
    ok('round 3, time series', v.data == [0, 1] and v.attrs['tsp'].data == [2, 3, 1])
    for a, b in ((ts, classed([1., 2., 3.], 'ts')), (ts, classed([1., 2., 3.], 'ts', tsp=NULL)), (ts, classed([1.], 'ts', tsp=dbl([3, 3, 1])))):
        ok('round 3, time series', outcome(call, '%%', a, b) == 'refused', (a, b))


def test_sixth_round():
    """One group per finding of check/report-5.md; the values are what R 4.5.3 printed (rc/l1.py to l5.py)."""
    def outcome(*a, s=None):
        try:
            return call(*a, s=s)
        except (RError, NotSupported) as e:
            return type(e).__name__

    def vec(*data, kind='double', **attrs):
        for k in ('names', 'class_', 'note'):
            if isinstance(attrs.get(k), list):
                attrs[k] = chr_(attrs[k])
        return RVector(kind, list(data), {k.rstrip('_'): w for k, w in attrs.items()} or None)

    def frame(rows, *columns, **more):
        return RList([c for _, c in columns], {'names': chr_([n for n, _ in columns]), 'class': chr_(['data.frame']), 'row.names': rows, **more})

    def names_of(v):
        return v.attrs['names'].data
    ops = ('%%', '%/%', '/', '^')
    # 1: a data frame with rows beside an empty vector: never a silent value (M108)
    group = 'round 6, finding 1'
    for f, none in itertools.product(ops, (dbl([]), int_([]), lgl([]), NULL)):
        for rows, want in ((int_([1, 2]), 'NotSupported'), (int_([1, 3]), 'RError'), (chr_(['p', 'q']), 'RError'), (chr_(['1', '2']), 'RError')):
            d = frame(rows, ('a', vec(1., 2.)), ('b', vec(4, 5, kind='integer')))
            ok(group, outcome(f, d, none) == outcome(f, none, d) == want, (f, rows))
        for rows in (int_([1]), int_([2]), chr_(['p']), chr_(['a'])):                        # M108
            d = frame(rows, ('a', vec(1.)), ('b', vec(4, kind='integer')))
            ok(group, outcome(f, d, none) == outcome(f, none, d) == 'NotSupported', (f, rows))
        d = frame(int_([]), ('a', vec()), ('b', vec(kind='integer')))                        # M58
        v = call(f, d, none)
        ok(group, [c.data for c in v.data] == [[], []] and same_frame(v, d.attrs), (f, v))
    d = frame(int_([1, 2]), ('a', vec(1., 2.)), ('b', vec(4., 5.)))
    ok(group, [c.data for c in call('/', d, dbl([2])).data] == [[.5, 1], [2, 2.5]])
    # the same elsewhere: what a filter leaves on a data frame goes in the operators and stays in round() (M61)
    omit = vec(2, kind='integer', class_=['omit'])
    d = frame(int_([1, 3]), ('a', vec(1., 3.)), **{'na.action': omit})
    d.attrs['class'] = chr_(['mine', 'data.frame'])
    for v in (call('/', d, dbl([2])), call('/', dbl([2]), d), call('%%', d, d)):
        ok(group, set(v.attrs) == {'names', 'row.names', 'class'} and v.attrs['class'].data == ['data.frame'], v)
    ok(group, call('round', d).attrs['na.action'] is omit and call('round', d).attrs['class'].data == ['mine', 'data.frame'])
    # 2: names inside a column (M59, M62)
    group = 'round 6, finding 2'
    rows, uv, zw = int_([1, 2]), ['u', 'v'], ['z', 'w']
    kinds = {'plain': vec(3., 4.), 'named': vec(3., 4., names=uv), 'I': vec(3., 4., class_=['AsIs']), 'I named': vec(3., 4., names=uv, class_=['AsIs']),
             'other': vec(3., 4., names=zw), 'I other': vec(3., 4., names=zw, class_=['AsIs']), 'mine': vec(3., 4., names=uv, class_=['mine']),
             'both': vec(3., 4., names=uv, class_=['mine', 'AsIs'])}
    one = {k: frame(rows, ('b', c)) for k, c in kinds.items()}
    for x, y, want in (('named', 'plain', None), ('plain', 'named', None), ('named', 'named', None), ('I named', 'plain', uv), ('plain', 'I named', uv), ('I', 'other', zw), ('other', 'I named', zw),
                       ('I named', 'I other', uv), ('I', 'I other', zw), ('I named', 'mine', uv), ('mine', 'I other', None), ('both', 'plain', uv)):
        for f in ops:
            got = call(f, one[x], one[y]).data[0].attrs or {}
            ok(group, (got['names'].data if 'names' in got else None) == want, (f, x, y, got))
    for f, other, want in itertools.product(ops, (dbl([2]), vec(2., 5., names=zw), RList([dbl([2])])), (uv,)):
        ok(group, call(f, one['I named'], other).data[0].attrs['names'].data == call(f, other, one['I named']).data[0].attrs['names'].data == want, (f, other))
        ok(group, not call(f, one['named'], other).data[0].attrs and not call(f, other, one['named']).data[0].attrs, (f, other))
    ok(group, call('/', one['I'], RList([vec(2., 5., names=zw)])).data[0].attrs['names'].data == zw)
    ok(group, 'names' not in call('round', one['I named']).data[0].attrs)
    single = frame(int_([1]), ('a', vec(4.)))
    ok(group, call('/', single, vec(2., names=['g'], class_=['AsIs'])).data[0].attrs['names'].data == ['g'] and not call('/', single, vec(2., names=['g'])).data[0].attrs)
    # remark 1: series of one time in a data frame (M63)
    group = 'round 6, remarks'
    s = frame(int_([1]), ('a', vec(1.)), ('s', vec(5., tsp=dbl([1, 1, 1]), class_=['ts'])))
    v = call('/', s, s)
    ok(group, v.data[1].data == [1] and set(v.data[1].attrs) == {'tsp', 'class'}, v)
    # remark 2: round() of a column as tapply() gives it, and as table() does (R34)
    for f in ('round', 'signif'):
        for more in ({}, {'class_': ['table']}):
            t = vec(1., 2., dim=int_([2]), dimnames=RList([chr_(uv)]), **more)
            v = call(f, frame(rows, ('m', t)), dbl([1])).data[0]
            ok(group, set(v.attrs) == {'dim'} | ({'class'} if more else set()) and v.data == [1, 2], v)
    m = vec(3.14159, 2.71828, 1.73205, 2.23606, dim=int_([2, 2]))
    ok(group, call('round', frame(rows, ('m', m)), dbl([1, 2])).data[0].data == [3.1, 2.72, 1.7, 2.24])
    ok(group, outcome('round', frame(rows, ('m', m)), dbl([1, 2, 3, 4, 5])) == 'NotSupported')
    # refused before: matrices and tapply() columns (M60, M64, M65), a 1x1 matrix (M62)
    group = 'round 6, refused before'
    for heads, want in ((['k', 'l'], ['a', 'm.k', 'm.l']), (None, ['a', 'm.1', 'm.2']), (['', None], ['a', 'm.V1', 'm.NA'])):
        m = vec(3., 4., 5., 6., dim=int_([2, 2]), **({'dimnames': RList([NULL, chr_(heads)])} if heads else {}))
        d = frame(rows, ('a', vec(2., 4.)), ('m', m))
        v = call('/', d, dbl([2]))
        ok(group, names_of(v) == want and [c.data for c in v.data] == [[1, 2], [1.5, 2], [2.5, 3]] and not any(c.attrs for c in v.data), v)
        ok(group, [c.data for c in call('/', d, dbl([1, 2, 3, 4, 5, 6])).data] == [[2, 2], [1, 1], [5 / 3, 1.5]])
        ok(group, [c.data for c in call('/', d, d).data] == [[1, 1]] * 3)
    for heads, want in ((['k'], 'k'), ([''], 'V1'), (None, 'm')):
        m = vec(3., 4., dim=int_([2, 1]), **({'dimnames': RList([NULL, chr_(heads)])} if heads else {}))
        ok(group, names_of(call('%%', frame(rows, ('m', m)), dbl([2]))) == [want], heads)
    whole = vec(3., 4., 5., 6., dim=int_([2, 2]), class_=['AsIs'])
    v = call('/', frame(rows, ('m', whole)), dbl([2]))
    ok(group, names_of(v) == ['m'] and v.data[0].attrs == whole.attrs, v)
    tap = vec(3., 4., dim=int_([2]), dimnames=RList([chr_(uv)]))
    ok(group, not call('/', frame(rows, ('m', tap)), dbl([2])).data[0].attrs and outcome('/', frame(rows, ('m', tap)), frame(rows, ('m', m))) == 'RError')
    ok(group, outcome('/', frame(rows, ('m', vec(3., 4., dim=int_([2]), class_=['mine']))), dbl([2])) == 'NotSupported')
    ok(group, names_of(call('/', frame(rows, ('m', vec(*range(8), dim=int_([2, 2, 2])))), dbl([2]))) == ['m.1', 'm.2', 'm.3', 'm.4'])      # M87
    box, warned = vec(2., dim=int_([1, 1]), dimnames=RList([chr_(['r']), chr_(['c'])])), Session()
    v = call('/', frame(rows, ('a', vec(2., 4., names=uv)), ('b', vec(6., 8.))), box, s=warned)
    ok(group, [c.data for c in v.data] == [[1, 2], [3, 4]] and names_of(v) == ['a', 'b'] and len(warned.warnings) == 2, v)
    ok(group, names_of(call('/', frame(int_([1]), ('a', vec(2.)), ('b', vec(6.))), box)) == ['c', 'c'])


def test_seventh_round():
    def call(f, *args, s=None):
        return BUILTINS[f](s or Session(), None, FORMALS[f].match([(None, a) for a in args]))

    def outcome(f, *args):
        try:
            return call(f, *args)
        except (RError, NotSupported) as e:
            return type(e).__name__

    def vec(*data, kind='double', **attrs):
        return RVector(kind, list(data), {k.rstrip('_'): chr_(w) if isinstance(w, list) else w for k, w in attrs.items()} or None)

    def frame(rows, *columns, **more):
        return RList([c for _, c in columns], {'names': chr_([n for n, _ in columns]), 'class': chr_(['data.frame']), 'row.names': rows, **more})

    def names_of(v):
        return v.attrs['names'].data if isinstance(v, RList) else v
    ops = ('%%', '%/%', '/', '^')
    # 1: the length of a list beside a data frame (M67); a vector goes round (M35)
    group = 'round 7, finding 1'
    for f, wide, long_, rows in itertools.product(ops, range(1, 7), range(0, 9), (0, 1, 3)):
        d = frame(int_(range(1, rows + 1)), *((f'c{j}', vec(*[float(j + 2)] * rows)) for j in range(wide)))
        other = RList([dbl([float(i + 2)]) for i in range(long_)])
        for pair in ((d, other), (other, d)):
            v = outcome(f, *pair)
            if long_ not in (1, wide):
                ok(group, v == 'RError', (f, wide, long_, rows, v))
            else:
                want = [call(f, *((c, e) if pair[0] is d else (e, c))).data for c, e in zip(d.data, other.data * (wide if long_ == 1 else 1))]
                ok(group, isinstance(v, RList) and [c.data for c in v.data] == want, (f, wide, long_, rows, v))
    d = frame(int_([1, 2, 3]), *((f'c{j}', vec(2., 4., 8.)) for j in range(4)))
    ok(group, [c.data for c in call('/', d, dbl([2, 4])).data] == [[1, 1, 4], [.5, 2, 2], [1, 1, 4], [.5, 2, 2]])
    # 2: names of columns that are empty, NA or not there (M68, M69)
    group = 'round 7, finding 2'
    rows, uv = int_([1, 2]), chr_(['u', 'v'])
    plain = vec(2., 4.)
    m = vec(3., 4., 5., 6., dim=int_([2, 2]))
    kl = vec(3., 4., 5., 6., dim=int_([2, 2]), dimnames=RList([NULL, chr_(['k', 'l'])]))
    k1 = vec(3., 4., dim=int_([2, 1]), dimnames=RList([NULL, chr_(['k'])]))
    for f in ops:
        for column in (plain, vec(2., 4., class_=['AsIs']), vec(3., 4., dim=int_([2, 1])), vec(3., 4., dim=int_([2]))):
            ok(group, outcome(f, frame(rows, ('a', plain), ('', column)), dbl([2])) == 'NotSupported', (f, column))
        ok(group, names_of(call(f, frame(rows, ('a', plain), ('b', plain)), frame(rows, ('a', plain), ('', plain)))) == ['a', 'b'])
        ok(group, names_of(call(f, frame(rows, (None, plain)), dbl([2]))) == [None])
        for column, empty, missing in ((m, ['1', '2'], ['NA.1', 'NA.2']), (kl, ['k', 'l'], ['NA.k', 'NA.l']), (k1, ['k'], ['k'])):
            ok(group, names_of(call(f, frame(rows, ('', column)), dbl([2]))) == empty and names_of(call(f, frame(rows, (None, column)), dbl([2]))) == missing)
        bare = RList([plain], {'class': chr_(['data.frame']), 'row.names': rows})
        ok(group, outcome(f, bare, dbl([2])) == 'NotSupported' and names_of(call(f, frame(rows, ('a', plain)), bare)) == ['a'])
    ok(group, names_of(call('round', frame(rows, ('a', plain), ('', plain)))) == ['a', ''])
    # a missing name inside a column (M75)
    group = 'round 7, missing names'
    na, pq = vec(2., 4., names=['x', None]), vec(2., 4., names=['p', 'q'])
    for f in ops:
        for first, second, want in ((plain, na, 'RError'), (na, plain, 'RError'), (na, pq, 'RError'), (pq, na, None), (vec(2., 4., names=['p', 'p']), na, 'RError'),
                                    (vec(2., 4., names=[None, None]), plain, None), (vec(2., 4., dim=int_([2]), dimnames=RList([chr_(['x', None])])), plain, 'RError'),
                                    (vec(3., 4., 5., 6., dim=int_([2, 2]), dimnames=RList([chr_(['x', None]), NULL])), na, None), (m, na, 'RError'),
                                    (vec(2., 4., names=['x', None], class_=['AsIs']), plain, 'RError')):
            v = outcome(f, frame(rows, ('a', first), ('b', second)), dbl([2]))
            ok(group, v == want if want else isinstance(v, RList), (f, first, second, v))
    ok(group, [c.data for c in call('round', frame(rows, ('a', na))).data] == [[2, 4]])
    single = frame(int_([1]), ('a', vec(1., names=[''])), ('b', vec(2., names=[None])))
    ok(group, outcome('/', single, dbl([2])) == 'RError' and outcome('/', frame(int_([1]), ('a', vec(1., names=['p'])), ('b', vec(2., names=[None]))), dbl([2])) != 'RError')
    # further classes of a time difference (R36, M76); time differences in a data frame (R37)
    group = 'round 7, time differences'
    for kinds in (['difftime'], ['AsIs', 'difftime'], ['difftime', 'mine']):
        t = vec(1.26, 2., class_=kinds, units=chr_(['mins']), names=['p', 'q'])
        for args in (('round', t, dbl([1])), ('signif', t, dbl([1])), ('/', t, dbl([2])), ('round', t, dbl([1, 1, 1]))):               # R53
            v = outcome(*args)
            if len(kinds) > 1 or len(args[2].data) > 2:
                ok(group, v == 'NotSupported', (kinds, v))
            else:
                ok(group, v.attrs['class'].data == ['difftime'] and v.attrs['units'].data == ['mins'], (kinds, v))
        ok(group, t.attrs['class'].data == kinds)
        v = outcome('/', frame(rows, ('t', t)), dbl([2]))
        ok(group, v == 'NotSupported' if len(kinds) > 1 else set(v.data[0].attrs) == {'class', 'units'}, (kinds, v))
        for f, (kind, data, want) in itertools.product(('round', 'signif'), (('double', (1.2, 2.), 'RError'), ('integer', (1, 2), 'RError'), ('logical', (True, None), 'NotSupported'), ('complex', (1j, 2j), 'NotSupported'))):
            ok(group, outcome(f, frame(rows, ('t', vec(*data, kind=kind, class_=kinds, units=chr_(['mins']))))) == want, (f, kind))
    ok(group, call('round', vec(1.26, class_=['AsIs', 'Date']), dbl([1])).attrs['class'].data == ['AsIs', 'Date'])
    # 3: row names of a data frame without rows (M70)
    group = 'round 7, remarks'
    d = frame(chr_([]), ('a', vec()), ('b', vec(kind='integer')))
    for f, other in itertools.product(ops, (dbl([2]), d, dbl([]), RList([dbl([2])]))):
        ok(group, call(f, d, other).attrs['row.names'].type == 'integer' and call(f, d, other).attrs['row.names'].data == [], (f, other))
    ok(group, [c.data for c in call('round', d).data] == [[], []] and call('round', d).attrs['row.names'].data == [])   # R52: one digit, no rows
    for more, kept in (({}, {'dim'}), ({'dimnames': RList([uv])}, {'dim'}), ({'dimnames': RList([NULL])}, {'dim'})):          # R52
        ok(group, set(call('round', frame(rows, ('a', vec(2., 4., dim=int_([2]), **more)))).data[0].attrs) == kept, more)
    # refused before: a matrix without rows (M71), a table() column (M72, M73)
    group = 'round 7, refused before'
    for f in ops:
        for heads, want in ((None, ['a.1', 'a.2', 'b.1', 'b.2']), (['a', 'b'], ['a.a', 'a.b', 'b.a', 'b.b'])):
            none = vec(dim=int_([0, 2]), **({'dimnames': RList([NULL, chr_(heads)])} if heads else {}))
            ok(group, names_of(outcome(f, d, none)) == names_of(outcome(f, none, d)) == want, (f, heads))
        for size, count in (([2, 0], 0), ([0, 0], 0), ([0], 1), ([0, 2, 2], 4), ([0, 1, 1], 1), ([3, 1, 0], 0)):         # M107, M87
            got = outcome(f, d, vec(dim=int_(size)))
            ok(group, [v.data for v in got.data] == [[]] * len(d.data) * count and got.attrs['row.names'].data == list(range(1, size[0] + 1)), (f, size))
        ok(group, outcome(f, frame(rows, ('a', plain)), vec(dim=int_([0, 2]))) == 'NotSupported')
    for labels, title, levels, codes, name in ((['z', 'x'], 'g', ['z', 'x'], [1, 2], 'g'), (['x', 'x'], '', ['x'], [1, 1], 'Var1'), ([None, 'x'], 'g.h', ['x'], [None, 1], 'g.h'), (None, None, ['A', 'B'], [1, 2], 'Var1')):
        t = vec(4, 6, kind='integer', dim=int_([2]), class_=['table'], **({'dimnames': RList([chr_(labels)], {'names': chr_([title])})} if labels else {}))
        for place, before in (('t', 't.'), ('', ''), (None, 'NA.')):
            v = call('/', frame(rows, ('a', plain), (place, t)), dbl([2]))
            ok(group, names_of(v) == ['a', before + name, before + 'Freq'] and v.data[1].data == codes and v.data[1].attrs['levels'].data == levels
               and v.data[1].attrs['class'].data == ['factor'] and v.data[2].data == [2, 3] and not v.data[2].attrs, v)
    t = vec(*range(60), kind='integer', dim=int_([60]), class_=['table'])
    v = call('/', frame(int_(range(1, 61)), ('t', t)), dbl([2]))
    ok(group, [v.data[0].attrs['levels'].data[i] for i in (0, 25, 26, 51, 52, 59)] == ['A', 'Z', 'A1', 'Z1', 'A2', 'H2'])
    for title, want in (('my var', 'my.var'), ('Freq', 'Freq'), ('if', 'if.'), ('.1a', 'X.1a'), ('1a', 'X1a'), (None, 'NA.'), ('é', 'é')):       # M94, refused before round 13
        t = vec(4, 6, kind='integer', dim=int_([2]), class_=['table'], dimnames=RList([uv], {'names': chr_([title])}))
        ok(group, names_of(outcome('/', frame(rows, ('t', t)), dbl([2])))[0] == 't.' + want, title)
    ok(group, outcome('/', frame(rows, ('t', vec(4., 6., dim=int_([2]), class_=['table'], dimnames=RList([uv], {'names': chr_(['a\u0301'])})))), dbl([2])) == 'NotSupported')
    for kinds, dim in ((['mine', 'table'], [2]), (['table', 'AsIs'], [2]), (['mine', 'table'], [2, 1])):
        ok(group, outcome('/', frame(rows, ('t', vec(4., 6., dim=int_(dim), class_=kinds))), dbl([2])) == 'NotSupported', kinds)

# ------------------------------------------------------------ the ten points of round 14, from their definitions


def by_places(x, p):
    """round() of a double to a whole number of places in fractions (R47 to R49)"""
    here, unit = abs(F(x)), F(10) ** -p
    k = math.floor(here / unit)
    if p > 0:
        pair = [near(k * unit), near((k + 1) * unit)]
        far = [abs(here - F(v)) for v in pair]
    else:
        pair = [near(k * unit), near((k + 1) * unit)]
        far = [here - k * unit, (k + 1) * unit - here if pair[1] < INF else INF]
    return math.copysign(pair[0] if far[0] < far[1] or far[0] == far[1] and k % 2 == 0 else pair[1], x)


def shortest(x):
    """The decimal of fewest figures that reads back as x > 0, nearest to x, as (figures, power of ten), by trying"""
    for n in range(1, 18):
        body, power = f'{x:.{n - 1}e}'.split('e')
        if float(f'{body}e{power}') == x:
            return int(body.replace('.', '')), int(power) - n + 1


def even_whole(q):
    """The whole number nearest to a fraction, a tie to the even one"""
    k, rest = divmod(q.numerator, q.denominator)
    return k + (2 * rest > q.denominator or 2 * rest == q.denominator and k % 2)


def at_place(x, p):
    """The shortest decimal of x to p places, a tie to the even figure, then the nearest double (S33, S34)"""
    m, e = shortest(abs(x))
    here = m * F(10) ** e
    if p >= -e:
        return x
    k = even_whole(here * F(10) ** p)
    value = near(k * F(10) ** -p)
    return math.copysign(value if value < INF else near((k - 1) * F(10) ** -p), x)


def by_figures(x, n):
    """signif() from its definition (S33), in fractions"""
    m, e = shortest(abs(x))
    return at_place(x, n - len(str(m)) - e)


def written_tie():
    """A number a program writes with a 5 at the end"""
    return float(f'{random.choice("+-")}{random.randrange(10 ** random.randint(1, 15))}5e{random.randint(-20, 8)}')


def test_points_1_to_3():
    r = lambda x, *d: call('round', dbl([x]), dbl(list(d))).data[0]                                         # noqa: E731
    g = lambda x, *d: call('signif', dbl([x]), dbl(list(d))).data[0]                                        # noqa: E731
    for i in rounds(60000):
        x, p = written_tie() if i % 3 else any_double(), random.randint(-24, 24)
        ok('point 1, round', bits(r(x, p)) == bits(by_places(x, p)), (x, p, r(x, p), by_places(x, p)))
        if i % 10 == 0:                                       # a place near the figures of any double
            x = any_double()
            p = random.randint(-3, 20) - math.frexp(x)[1] * 3 // 10
            ok('point 1, any size', bits(r(x, p)) == bits(by_places(x, p)), (x, p))
    # beside the middle and in it: k + 1/2 in units of the place, and its neighbours (the margin R51)
    for _ in rounds(40000):
        p, k = random.randint(-22, 22), random.randrange(2 ** random.randint(1, 49))
        x = near(F(2 * k + 1, 2) / F(10) ** p)
        x = random.choice((x, math.nextafter(x, INF), math.nextafter(x, 0)))
        ok('point 1, beside the middle', bits(r(x, p)) == bits(by_places(x, p)), (x, p))
    # multiples of a power of ten as written; ties of whole numbers are exact
    for k, d in itertools.product(range(1, 10), range(1, 23)):
        ok('point 1, whole tens', r(float(f'{k}e{d}'), -d) == float(f'{k}e{d}'), (k, d))
        x = (2 * k + 1) * 5 * 10 ** (d - 1)
        if int(float(x)) == x:
            ok('point 1, whole tens', r(float(x), -d) == float((k + k % 2) * 10 ** d), (x, d))
    for x, p, want in ((250000., -5, 2e5), (350000., -5, 4e5), (5e-324, 324, 5e-324), (5e-324, 322, 0), (1e-310, 310, 1e-310), (1.26e-310, 311, 1.3e-310), (1e-320, 1e10, 1e-320), (9e307, -308, 1e308),
                       (1e308, -309, 0), (1e308, -1e300, 0), (1e308, -308.5, 1e308), (1e308, -308.6, 0), (2.5, .5, 2.5), (2.5, -.5, 2), (15., -.5000000000000001, 20)):
        ok('point 1, named', bits(r(x, p)) == bits(float(want)) and bits(r(-x, p)) == bits(-r(x, p)), (x, p, r(x, p)))
    for p in (-INF, -1e9, -400, -309, -308, -1, 0, 1, 300, 309, 1073, 1074, INF):
        ok('point 1, zeros', bits(r(-0., p)) == bits(-0.) and bits(r(0., p)) == bits(0.) and r(INF, p) == INF and r(-INF, p) == -INF and r(None, p) is None, p)
        if p < -308:
            ok('point 1, zeros', bits(r(-1e308, p)) == bits(-0.), p)
    for _ in rounds(3000):
        d = random.choice((random.uniform(-30, 30), random.randint(-30, 30) + .5, math.nextafter(random.randint(-30, 30) + .5, random.choice((INF, -INF)))))
        ok('point 1, fractional digits', edges.nearest_whole(d) == math.floor(F(d) + F(1, 2)), d)
    # 2
    for i in rounds(60000):
        x, n = written_tie() if i % 2 else any_double(), random.randint(1, 22)
        if x:
            ok('signif against S33', bits(g(x, n)) == bits(by_figures(x, n)), (x, n, g(x, n)))
    for x, n, want in ((.545, 2, .54), (.575, 2, .58), (1.015, 3, 1.02), (1.255, 3, 1.26), (4.5e-24, 1, 4e-24), (2.5e30, 1, 2e30), (5e-324, 1, 5e-324), (1.5e-323, 1, 2e-323), (9.96, 2, 10),
                       (1.79e308, 2, 1.7e308), (1.234, 1e300, 1.234), (1.234, -1e300, 1), (1.25, 1.5, 1.2), (1.25, 1.4999, 1), (1.25, 0, 1)):
        ok('signif, named values', g(x, n) == want and g(-x, n) == -want, (x, n, g(x, n)))
    for _ in rounds(20000):
        z, n = complex(*(random.choice((any_double(), written_tie(), written_tie(), random.uniform(-9, 9), 0., INF, NAN)) for _ in 'ab')), random.randint(1, 22)
        got = call('signif', cplx([z]), int_([n])).data[0]
        size = max((abs(v) for v in (z.real, z.imag) if v - v == 0), default=0)
        if size:
            m, e = shortest(size)
            p = n - len(str(m)) - e
            want = [at_place(v, p) if v and v - v == 0 else v for v in (z.real, z.imag)]
        else:
            want = [z.real, z.imag]
        ok('point 2, complex', [bits(got.real), bits(got.imag)] == [bits(v) for v in want], (z, n, got, want))
    for z in (1.5 + 2j, 0j, complex(NAN, 1), complex(INF, 0)):
        got = call('signif', cplx([z, None]), dbl([NAN])).data
        ok('point 2, missing digits', got[0].real != got[0].real and got[0].imag != got[0].imag and got[1] is None and call('signif', cplx([z]), dbl([None])).data == [None], z)
    # 3
    fac = RVector('integer', [1], {'levels': chr_(['1']), 'class': chr_(['factor'])})
    dated = RVector('double', [1.], {'class': chr_(['Date'])})
    frame = RList([cplx([1.26 + 2j])], {'names': chr_(['a']), 'class': chr_(['data.frame']), 'row.names': int_([1])})
    for f, x, d in itertools.product(('round', 'signif'), (cplx([1.26 + 2j]), cplx([]), frame), (chr_(['1']), fac, RList([dbl([1])]), cplx([1 + 0j]), dated, RFunction(), REnvironment())):
        try:
            v = call(f, x, d)
        except (RError, NotSupported) as e:
            v = type(e).__name__
        ok('point 3, digits', v == 'NotSupported', (f, x, d, v))
    ok('point 3, digits', call('round', cplx([1.26 + 2j]), lgl([True])).data == call('round', cplx([1.26 + 2j]), int_([1])).data == [1.3 + 2j])


def annex_g(z, w):
    """Quotient by example 2 of N1570 G.5.1, its last part only"""
    (a, b), (c, d) = [[v for v in (u.real, u.imag)] for u in (z, w)]
    sign, corner = math.copysign, lambda v: math.copysign(1. if abs(v) == INF else 0., v)
    if c == d == 0 and (a == a or b == b):
        return sign(INF, c) * a, sign(INF, c) * b
    if INF in (abs(a), abs(b)) and abs(c) < INF and abs(d) < INF:
        a, b = corner(a), corner(b)
        return INF * (a * c + b * d), INF * (b * c - a * d)
    if INF in (abs(c), abs(d)) and abs(a) < INF and abs(b) < INF:
        c, d = corner(c), corner(d)
        return 0. * (a * c + b * d), 0. * (b * c - a * d)


def test_round_15():
    r = lambda x, p: call('round', dbl([x]), dbl([p])).data[0]                                              # noqa: E731
    # R55: many places, where the short way ends, up to where x stays; places above 22 beside tiny numbers
    for i in rounds(60000):
        p = random.randint(1, 22) if i % 3 else random.randint(23, 322)
        size = random.choice((2 ** random.uniform(-3, 4), 2 ** random.uniform(47, 58)))
        x = near(F(size) / F(10) ** p)
        if i % 2:                                              # beside the middle of two decimals
            x = near((F(int(size)) + F(1, 2)) / F(10) ** p)
            x = random.choice((x, math.nextafter(x, INF), math.nextafter(x, 0)))
        ok('R55, R56, many places', bits(r(x, p)) == bits(by_places(x, p)) and bits(r(-x, p)) == bits(-by_places(x, p)), (x, p, r(x, p)))
    for _ in rounds(20000):                                     # R56: about a quarter and a half of the place
        p = random.randint(1, 323)
        x = near(F(random.choice((.2499999, .25, .2500001, .4999999, .5, .5000001, 1e-9))) / F(10) ** p)
        ok('R55, R56, small numbers', bits(r(x, p)) == bits(by_places(x, p)), (x, p, r(x, p)))

    def series(start, n=6, often=1.0, end=None):
        return RVector('double', [2.0 ** i for i in range(n)],
                       {'tsp': dbl([start, start + (n - 1) / often if end is None else end, often]), 'class': chr_(['ts'])})

    def outcome(a, b, f='/'):
        try:
            v = call(f, a, b, s=Session())
        except (RError, NotSupported) as e:
            return type(e)
        return NULL if v is NULL else (v.attrs['tsp'].data, v.data)
    # M112: added-up times are the same ones; the result's times are right to the 13th digit
    for often in (1.0, 4.0, 7.0, 12.0, 52.0, 365.25, 8766.0, .2):
        for f in ('/', '^', '%%', '%/%'):
            t = 1990.0
            for _ in range(random.randint(1, 200)):
                t += 1 / often
            steps = round((t - 1990) * often)
            a, b = series(1990.0, 300, often), series(t, 6, often)
            for x, y in ((a, b), (b, a)):
                v = outcome(x, y, f)
                ok('M112, added-up times', isinstance(v, tuple) and len(v[1]) == 6 and abs(v[0][0] - 1990 - steps / often) < 1e-9, (often, f, v))
        for off, want in ((9e-6, NotSupported), (2e-6, NotSupported), (1.2e-5, RError), (1e-4, RError), (.01, RError), (.5, RError)):
            for sign, lag in itertools.product((1, -1), (0, 2)):
                got = outcome(series(2001.0, 6, often), series(2001 + (lag + sign * off) / often, 6, often))
                ok('M112, times beside each other', got is want, (often, off, got))
    ok('M112, finding 2', outcome(series(2001.0), series(2001.0000001)) is NotSupported and outcome(series(2001.0), series(2001.0001)) is RError)
    for start, often, want in ((1.7e9, 1.0, tuple), (1e15, 1.0, tuple), (1e300, 1.0, None), (1e300, 1e300, NotSupported), (0.0, 1e300, None)):
        got = outcome(series(start, 2, often), series(start, 2, often), '%%')
        ok('M112, huge times', got in (NotSupported, RError) or isinstance(got, tuple) if want is None else got is want or isinstance(got, want), (start, often, got))
    # M111
    for often, off in itertools.product((1.0, 4.0, 12.0, .2), (1e-12, 1e-6, 1.9e-5, 2.1e-5, 1e-3, .1)):
        got = outcome(series(2001.0, 6, often), series(2001.0, 6, often + off))
        ok('M111, frequencies', got is (NotSupported if off < 2e-5 else RError), (often, off, got))
    for n in range(2, 400):                                    # M114
        a, b = series(2001.0, 6, float(n)), series(2001.0 + 2 / n, 6, 1 / (1 / n))
        v, w = outcome(a, b), outcome(b, a)
        ok('M114, a frequency from 1/deltat', all(isinstance(u, tuple) and len(u[1]) == 4 for u in (v, w)) and v[0][2] == n and w[0][2] == 1 / (1 / n), n)
    # M113
    for end in (2006.4, 2006.0001, -1e308, 1e308, INF, NAN):
        bad = series(2001.0, 6, 1.0, end)
        ok('M113, times that don\'t fit', outcome(bad, bad) is NotSupported and outcome(series(2001.0), bad) is NotSupported, end)
    wide = series(-1e308, 2, 1.0, 1e308)
    ok('M113, times that don\'t fit', outcome(wide, wide) is NotSupported and outcome(series(-1.7e308, 1), series(1.7e308, 1)) is NotSupported)


def test_round_16():
    g = lambda x, n: call('signif', dbl([x]), dbl([n])).data[0]                                             # noqa: E731
    # S33: a tie as it is written goes to the even figure, whatever the double's own side; what was written comes back
    for x, n, want in ((2.345, 3, 2.34), (.04105, 3, .041), (.07755, 3, .0776), (37.995, 4, 38), (.29665, 4, .2966), (2.355, 3, 2.36), (43.35, 3, 43.4), (.85, 1, .8), (.45, 1, .4), (.35, 1, .4),
                       (3.49419999214121e-09, 15, 3.49419999214121e-09), (7.7668236e-17, 9, 7.7668236e-17), (2.463524938338e+36, 13, 2.463524938338e+36), (1.380649e-23, 3, 1.38e-23), (6.62607015e-34, 4, 6.626e-34)):
        ok('S33, named values', g(x, n) == want and g(-x, n) == -want, (x, n, g(x, n)))
    # against the definition: ties, any size, and x with no more figures than wanted
    for i in rounds(15000):
        n = random.randint(1, 22)
        x = (written_tie(), any_double(), random.choice((1, -1)) * float(f'{random.randrange(1, 10 ** min(n, 15))}e{random.randint(-300, 290)}'))[i % 3]
        if x:
            ok('S33, against the definition', bits(g(x, n)) == bits(by_figures(x, n)) and (i % 3 < 2 or g(x, n) == x), (x, n, g(x, n)))
    for _ in rounds(5000):                                    # 15 figures, any size: what is written comes back
        n = random.randint(1, 15)
        x = float(f'{random.randrange(10 ** (n - 1), 10 ** n)}e{random.randint(-300, 290)}')
        ok('S33, no more figures than wanted', g(x, n) == x, (x, n, g(x, n)))
    # the smallest doubles
    for x, digits in ((1.2345e-300, (7, 8, 9, 10, 11, 12)), (1.2345678912345e-296, (12, 13, 14, 15)), (3e-308, (1, 2, 3)), (5e-324, (1, 2, 15, 22)), (2.5e-310, (1, 2, 3))):
        for n in digits:
            ok('S33, the smallest doubles', bits(g(x, n)) == bits(by_figures(x, n)), (x, n, g(x, n)))
    for _ in rounds(5000):
        x, n = random.uniform(1, 10) * float(f'1e{random.randint(-323, -285)}'), random.randint(1, 22)
        if x:
            ok('S33, the smallest doubles', bits(g(x, n)) == bits(by_figures(x, n)), (x, n, g(x, n)))
    # beside a power of ten: the figures are counted in the decimal
    for x, n, want in ((99999.99999999994, 15, 99999.9999999999), (99999.9999999999, 15, 99999.9999999999), (99999.99999999994, 14, 100000.), (9.99999999999998e-07, 15, 9.99999999999998e-07), (100000., 15, 100000.)):
        ok('S35, beside a power of ten', g(x, n) == want, (x, n, g(x, n)))
    for e in range(-300, 301) if ALL else (-300, -50, *range(-24, 25, 3), 22, 23, 50, 300):
        for way in (0, INF):
            x = float(f'1e{e}')
            for _ in range(8):
                for n in (1, 6, 13, 14, 15, 16, 17, 22):
                    ok('S35, beside a power of ten', bits(g(x, n)) == bits(by_figures(x, n)), (x, n, g(x, n)))
                x = math.nextafter(x, way)
    # S35: beside the middle, on both sides of the margin
    for _ in rounds(40000):
        n = random.randint(1, 16)
        k, p = random.randrange(10 ** (n - 1), 10 ** n), random.randint(-24, 24)
        x = near(F(2 * k + 1, 2) / F(10) ** p)
        for _ in range(random.randint(0, 9)):
            x = math.nextafter(x, random.choice((0, INF)))
        ok('S35, beside the middle', bits(g(x, n)) == bits(by_figures(x, n)), (x, n, g(x, n)))
    # S8: from 17 digits on x stays
    for x, n, want in ((2.5, 1e10, 2.5), (123.456, 30, 123.456), (math.pi, 17, math.pi), (math.pi, 22, math.pi), (math.pi, INF, math.pi), (.1 + .2, 16, .3), (.1 + .2, 17, .1 + .2), (.1 + .2, 16.49, .3), (.1 + .2, 16.5, .1 + .2)):
        ok('S8, many digits', g(x, n) == want, (x, n, g(x, n)))
    # S4: the top of the doubles
    x = sys.float_info.max
    for want, n in ((1e308, 1), (1.7e308, 2), (1.79e308, 3), (x, 22)):
        ok('S4, never infinite', g(x, n) == want, (x, n, g(x, n)))
    for _ in rounds(100):
        for n in range(1, 23):
            ok('S4, never infinite', g(x, n) < INF and g(-x, n) == -g(x, n) and bits(g(x, n)) == bits(by_figures(x, n)), (x, n, g(x, n)))
        x = math.nextafter(x, 0)
    # S34: a complex number without an imaginary part goes as the real one
    for _ in rounds(4000):
        x, n = random.choice((written_tie, any_double))(), random.randint(1, 22)
        if x:
            r = g(x, n)
            for z, want in ((complex(x, 0.), (r, 0.)), (complex(0., x), (0., r)), (complex(x, -x), (r, -r))):
                got = call('signif', cplx([z]), dbl([n])).data[0]
                ok('S34, as real numbers', [bits(got.real), bits(got.imag)] == [bits(v) for v in want], (z, n, got))


def test_points_5_and_6():
    kind = lambda v: 'nan' if v != v else math.copysign(1, v) * (2 if abs(v) == INF else 0 if v == 0 else 1)       # noqa: E731
    # D4, D6, D8, D9 against the standard's example
    parts = (0., -0., 1., -2., .5, 3e200, INF, -INF, NAN)
    for a, b, c, d in itertools.product(parts, repeat=4):
        want = annex_g(complex(a, b), complex(c, d))
        if want is None:
            continue
        got = complex_quotient(complex(a, b), complex(c, d))
        for v, u, terms in ((got.real, want[0], (a * c, b * d)), (got.imag, want[1], (b * c, -a * d))):
            both = all(abs(e) == INF for e in terms) and terms[0] != terms[1] and abs(a) == abs(b) == INF
            ok('division, annex G', kind(v) == 'nan' if both else kind(v) == kind(u) or v == u == 0, (a, b, c, d, got, want))
    # 5: the modulus of the limit, and no refusal
    parts = (0., -0., 1., -1., .5, 3., 1.7e308, 1e-300, INF, -INF, NAN)
    for a, b, c, d in itertools.product(parts, repeat=4):
        z, w = complex(a, b), complex(c, d)
        if all(v - v == 0 for v in (a, b, c, d)):
            continue
        p = complex_power(z, w)
        ok('point 5, always a value', isinstance(p, complex), (z, w))
        if w == 1:
            ok('point 5, exponent 1', [bits(p.real), bits(p.imag)] == [bits(a), bits(b)], z)
        elif INF in (abs(a), abs(b)) and d == 0 and c - c == 0 and c:
            ok('point 5, infinite base', INF in (abs(p.real), abs(p.imag)) if c > 0 else p == 0, (z, w, p))
        elif z != 0 and z - z == 0 and d == 0 and abs(c) == INF and F(a) ** 2 + F(b) ** 2 != 1:
            ok('point 5, infinite exponent', INF in (abs(p.real), abs(p.imag)) if (F(a) ** 2 + F(b) ** 2 > 1) == (c > 0) else p == 0, (z, w, p))
    for y in (1e-9, 1e-100, 1e-160):                              # modulus just above 1 (P22)
        p = complex_power(complex(1, y), complex(INF, 0))
        ok('point 5, near modulus 1', p.real == INF and complex_power(complex(1, y), complex(-INF, 0)) == 0, p)
    for w in (2., -1., 1.):
        ok('point 5, missing base', complex_power(None, complex(w)) is None, w)
    for w in (.5 + 0j, 2 + 1j, complex(INF, 0), complex(NAN, 0), 1e300 + 0j, -1e300 + 0j, 2. ** 60 + 0j):      # large whole ones as R 4.5.3 has them (P23)
        p = complex_power(None, w)
        ok('point 5, missing base', p.real != p.real and p.imag != p.imag, w)
    # 6
    def pair(i):
        if i % 4 == 0:
            return any_double(), any_double()
        if i % 4 == 1:                                            # near a whole quotient
            y = random.choice((.1, .3, .7, .01, .009, .055, 3., random.uniform(.001, 9))) * random.choice((1, -1))
            x = y * random.randrange(10 ** random.randint(1, 18)) * random.choice((1, -1))
            return random.choice((x, math.nextafter(x, INF), math.nextafter(x, -INF))), y
        if i % 4 == 2:
            return float(random.randint(-2 ** 60, 2 ** 60)), float(random.choice((-1, 1)) * random.randint(1, 2 ** random.randint(1, 54)))
        return random.uniform(-1, 1) * 10. ** random.randint(-20, 20), random.uniform(-1, 1) * 10. ** random.randint(-5, 20)
    for i in rounds(120000):
        x, y = pair(i)
        if not y:
            continue
        n = math.floor(F(x) / F(y))
        q, (r, warned) = floor_quotient(x, y), floor_remainder(x, y)
        if abs(near(F(x) / F(y))) == INF:
            ok('point 6, overflow', abs(q) == INF and r != r and not warned, (x, y))
            continue
        ok('point 6, %/%', q == near(F(n)) and bits(q) != bits(-0.), (x, y, q))
        want = near(F(x) - F(y) * n)
        ok('point 6, %%', r == want and bits(r) != bits(-0.) and (r == 0 or (r > 0) == (y > 0)) and abs(r) <= abs(y), (x, y, r, want))
        ok('point 6, warning', warned == (abs(x / y) > 2. ** 63), (x, y))
    for x, y, q, r in ((641.421, .171, 3750, None), (1e-300, -1., -1, -1), (-1e-20, 3., -1, 3), (1e300, 7., None, 10 ** 300 and int(1e300) % 7), (2. ** 62, .3, None, near(F(2) ** 62 % F(.3))),
                       (-0., 3., 0, 0), (-6., 3., -2, 0), (5e-324, 1e308, 0, 5e-324), (-5e-324, 1e308, -1, 1e308)):
        ok('point 6, named', (q is None or floor_quotient(x, y) == q) and (r is None or floor_remainder(x, y)[0] == r), (x, y, floor_quotient(x, y), floor_remainder(x, y)))


def test_points_4_and_7_to_10():
    def vec(*data, kind='double', **attrs):
        return RVector(kind, list(data), {k.rstrip('_'): chr_(w) if isinstance(w, list) else w for k, w in attrs.items()} or None)

    def frame(rows, *columns):
        return RList([c for _, c in columns], {'names': chr_([n for n, _ in columns]), 'class': chr_(['data.frame']), 'row.names': rows})

    def outcome(f, *args, s=None):
        try:
            return call(f, *args, s=s)
        except (RError, NotSupported) as e:
            return type(e).__name__
    ops = ('%%', '%/%', '/', '^')
    # 4
    two = frame(int_([1, 2]), ('a', vec(1.26, 2.345)), ('b', vec(9.876, 5.432)))
    for f in ('round', 'signif'):
        v = call(f, two, dbl([1, 2]))
        ok('point 4', [c.data for c in v.data] == [call(f, c, dbl([1, 2])).data for c in two.data], f)
        ok('point 4', outcome(f, two, dbl([1, 2, 3])) == outcome(f, frame(int_([1, 2]), ('a', vec())), dbl([1])) == 'NotSupported', f)
        for dims in ({}, {'dimnames': RList([chr_(['p', 'q'])])}, {'dimnames': RList([NULL])}):
            v = call(f, frame(int_([1, 2]), ('a', vec(1., 2., dim=int_([2]), **dims))), dbl([1]))
            ok('point 4', set(v.data[0].attrs) == {'dim'}, dims)
        ok('point 4', call(f, vec(1.5, 2.5, class_=['difftime'], units=['mins']), dbl([1, 0])).attrs['units'].data == ['mins'])
        ok('point 4', outcome(f, vec(1.5, class_=['difftime'], units=['mins']), dbl([1, 0])) == 'NotSupported')
        ok('point 4', outcome(f, vec(1.5, class_=['difftime', 'mine'], units=['mins'])) == 'NotSupported')
        for kind in ('double', 'complex'):
            none = vec(kind=kind, dim=int_([0, 2]), note=['n'])
            ok('point 4', call(f, none, dbl([1])).attrs == none.attrs and call(f, none, dbl([1])).type == kind)
    ok('point 4', outcome('round', vec(1.5, class_=['Date']), dbl([1, 0])) == 'NotSupported')
    # 7
    ones = (vec(2., dim=int_([1, 1])), vec(2., dim=int_([1])), vec(2, kind='integer', dim=int_([1, 1, 1]), dimnames=RList([NULL, NULL, chr_(['k'])])))
    for f, one in itertools.product(ops, ones):
        named = (vec(1., 2., names=['p', 'q']), vec(1, 2, kind='integer', names=['p', 'q']), vec(1., 2., names=['p', 'q'], class_=['mine']),
                 vec(1, 1, kind='integer', names=['p', 'q'], levels=['u'], class_=['factor']), vec(1., 2., names=['p', 'q'], class_=['ts'], tsp=dbl([1, 2, 1])))
        for v in named:
            s = Session()
            # M116: these calls name no variable
            keeps = not {'levels', 'tsp'} & set(v.attrs) and (v.type == 'double' or one.type == 'integer' and f in ('%%', '%/%'))
            bare = {} if 'levels' in v.attrs else {k: w for k, w in v.attrs.items() if k != 'names'}
            ok('point 7', (call(f, v, one, s=s).attrs or {}) == ({'names': v.attrs['names']} if keeps else {}) | bare, (f, v))
            ok('point 7', (call(f, one, v, s=s).attrs or {}) == bare and len(s.warnings) == 2, (f, v))
        s = Session()
        plain = vec(1., 2., note=['n'])
        ok('point 7', call(f, plain, one, s=s).attrs == call(f, one, plain, s=s).attrs == plain.attrs and len(s.warnings) == 2, f)
        d = frame(int_([1, 2]), ('a', named[0]), ('b', plain))
        ok('point 7', [c.data for c in call(f, d, one).data] == [call(f, plain, one).data] * 2, f)
        ok('point 7', call(f, vec(4., names=['p']), one).attrs.get('names') is None)            # not longer: an ordinary array
    # 8
    n, m, one = vec(names=[]), vec(kind='integer', note=['n']), vec(3., names=['k'])
    box = vec(dim=int_([0, 2]), dimnames=RList([NULL, chr_(['u', 'v'])]))
    for f, kind in itertools.product(ops, ('double', 'integer')):
        n = vec(kind=kind, names=[])
        for a, b, want in ((n, m, {'names'}), (m, n, set()), (n, one, {'names'}), (one, n, {'names'}), (one, m, set()), (m, m, set()), (box, n, {'dim', 'dimnames'}), (n, box, {'dim', 'dimnames'}), (n, NULL, {'names'}),
                           (NULL, n, set()), (box, one, {'dim', 'dimnames'})):
            v = outcome(f, a, b)
            ok('point 8', v.data == [] and set(v.attrs or {}) == want, (f, a, b, v))
    series = [vec(1., 2., class_=['ts'], tsp=dbl([1, 2, 1])), vec(1., 2., 3., 4., dim=int_([2, 2]), class_=['ts'], tsp=dbl([8, 9, 1]))]
    s = Session()
    ok('point 8', outcome('/', *series, s=s) == outcome('/', *series[::-1], s=s) == 'NotSupported' and not s.warnings)
    # 9
    fac = vec(1, 1, kind='integer', levels=['u'], class_=['factor'])
    day, span, order = vec(1., 2., class_=['Date']), vec(1., 2., class_=['difftime'], units=['mins']), vec(1, 1, kind='integer', levels=['u'], class_=['ordered', 'factor'])
    objects = (fac, day, span, order, series[0])
    for f, (a, b) in itertools.product(ops, itertools.permutations(objects, 2)):
        ok('point 9', outcome(f, a, b) == 'NotSupported', (f, a, b))
    for f, a in itertools.product(ops, objects):
        for other in (frame(int_([1, 2]), ('a', vec(1., 2.))), RList([dbl([1]), dbl([2])], {'class': chr_(['POSIXlt', 'POSIXt'])})):
            s = Session()
            ok('point 9', outcome(f, a, other, s=s) == outcome(f, other, a, s=s) == 'RError' and not s.warnings, (f, a, other))
        s = Session()                                             # the factor warns, the Date behind it is an error
        d = frame(int_([1, 2]), ('a', fac), ('b', day))
        ok('point 9', outcome(f, d, dbl([2]), s=s) == 'RError' and not s.warnings, f)
        s = Session()
        ok('point 9', isinstance(outcome(f, frame(int_([1, 2]), ('a', fac), ('b', fac)), dbl([2]), s=s), RList) and len(s.warnings) == 2, f)
    # 10
    square = vec(4., 6., 8., 10., dim=int_([2, 2]))
    cells = vec(4., 6., 8., 10., dim=int_([2, 2]), class_=['table'])
    numbered, own, single = int_([1, 2]), chr_(['p', 'q']), int_([7])
    for f in ops:
        for rows, want in ((numbered, 'NotSupported'), (own, 'RError'), (int_([2, 1]), 'RError')):
            for d, other in ((frame(rows, ('a', vec(1., 2.)), ('b', cells)), dbl([2])), (frame(rows, ('a', fac)), RList([square])), (frame(rows, ('a', vec(1., 2.))), NULL), (frame(rows, ('a', vec(1., 2.))), dbl([]))):
                ok('point 10', outcome(f, d, other) == outcome(f, other, d) == want, (f, rows, d, other))
            v = call(f, frame(rows, ('a', vec(1., 2.)), ('b', square)), dbl([2]))
            ok('point 10', v.attrs['row.names'] is rows and len(v.data) == 3, f)
            ok('point 10', outcome(f, frame(rows, ('a', vec(1., 2.)), ('b', vec(1., 2.))), RList([dbl([2]), dbl([])])) == 'RError', f)          # 0 divides nothing
        ok('point 10', outcome(f, frame(single, ('a', vec(1.))), dbl([])) == 'NotSupported')
        none = frame(chr_([]), ('a', vec(kind='integer', levels=['u'], class_=['factor'])), ('b', vec(kind='integer', levels=['u'], class_=['factor'])))
        v = outcome(f, none, dbl([2]))
        ok('point 10', [c.data for c in v.data] == [[None], [None]] and v.attrs['row.names'].data == [1], v)
        ok('point 10', outcome(f, frame(int_([]), *zip('ab', (none.data[0], vec()))), dbl([2])) == 'RError')
        # four rows, beside them a table of four cells and a named column of two that goes round
        labels = vec(1., 2., names=['p', 'q'], class_=['mine'])
        four = frame(int_([1, 2, 3, 4]), ('a', vec(1., 2., 3., 4.)), ('t', cells), ('m', vec(1., 2.)), ('n', vec(3., 4., names=['p', 'q'])))
        s = Session()
        v = outcome(f, four, dbl([2]), s=s)
        ok('point 10', [len(c.data) for c in v.data] == [4] * 6 and v.data[-1].data == call(f, vec(3., 4.), dbl([2])).data * 2 and v.attrs['row.names'].data == [1, 2, 3, 4] and len(s.warnings) == 1, v)
        four.data[3] = labels
        ok('point 10', outcome(f, four, dbl([2])) == 'RError', f)                               # a column with a class isn't plain
        bare = RList([vec(1., 2.)], {'class': chr_(['data.frame']), 'row.names': own})
        ok('point 10', outcome(f, bare, dbl([2])).attrs['row.names'] is own and outcome(f, RList(bare.data, {**bare.attrs, 'row.names': numbered}), dbl([2])) == 'NotSupported')


def odd_values():
    fac = RVector('integer', [1, None], {'levels': chr_(['a']), 'class': chr_(['factor'])})
    date = RVector('double', [1.0], {'class': chr_(['Date'])})
    arr = RVector('double', [1., 2.], {'dim': int_([2, 1]), 'dimnames': RList([NULL, chr_(['u'])])})
    empty = RVector('double', [], {'dim': int_([0, 2])})
    frame = RList([fac], {'class': chr_(['data.frame']), 'names': chr_(['f'])})
    numbers = [0., -0., 1., -1., .5, 2.5, 22., 23., 307.5, -308., -308.5, 1e14 + .5, 1e15, 2. ** 53, 2. ** 63, 1e19, 1e22, 5e-324, -5e-324,
               2.3e-308, 1.7976931348623157e308, -1.7976931348623157e308, 1e10, -1e10, 2147483647.5, INF, -INF, NAN, None]
    out = [NULL, RList([]), RList([dbl([1])]), RFunction(), REnvironment(), chr_([]), chr_(['a']), chr_([None]), fac, date, arr, empty, frame,
           lgl([]), lgl([True]), lgl([None]), int_([]), int_([0]), int_([-3, None]), int_([2147483647]), dbl([]), dbl([1, 2, 3]),
           cplx([]), cplx([None])] + [dbl([x]) for x in numbers]
    parts = [0., -0., 1., -1., .3, 1e-310, 5e-324, 1.7e308, INF, -INF, NAN, 1e9, 3e7]
    names = {'class': chr_(['data.frame']), 'names': chr_(['f'])}
    for c, more in (('difftime', {'units': chr_(['mins'])}), ('difftime', {'units': NULL}), ('ts', {'tsp': dbl([1, 1, 1])}), ('ts', {'tsp': NULL}), ('POSIXct', {}), ('ts', {})):
        out.append(RVector('double', [1.0], {'class': chr_([c]), **more}))
    out.append(RList([dbl([1.0])], {'class': chr_(['POSIXlt', 'POSIXt'])}))
    out += [RList([], names), RList([dbl([1.5, None])], names), RList([5, None], names), RList([cplx([1j, None])], names)]
    return out + [cplx([complex(a, b)]) for a, b in itertools.product(parts, parts)]


def test_odd_objects():
    """Values whose class, data and attributes don't fit each other (M40): a value or an error of R's kinds, never a Python one."""
    # each class that has rules of its own, on a list
    for c, more in (('difftime', {'units': chr_(['mins'])}), ('ts', {'tsp': dbl([1, 3, 1])}), ('Date', {}), ('POSIXct', {}), ('other', {})):
        v = RList([dbl([1.]), dbl([2.]), dbl([3.])], {'class': chr_([c]), **more})
        for f in ('%%', '%/%', '/', '^'):
            for w in (dbl([2.]), v):
                for pair in ((v, w), (w, v)):
                    try:
                        got = BUILTINS[f](Session(), None, [(None, e) for e in pair])
                    except RError:
                        got = 'error'
                    except Exception as e:
                        got = repr(e)
                    ok('classed lists', got == 'error', (f, c, got))
    # an attribute that is NULL is none (M41)
    v = call('%%', RVector('double', [], {'dim': dbl([1, 3, 1]), 'class': chr_(['other'])}), RVector('integer', [3], {'dim': NULL, 'names': NULL}))
    ok('NULL attributes', v.data == [])
    v = call('/', RVector('double', [4.], {'dim': NULL}), RVector('double', [1., 2.], {'dim': int_([1, 2])}))
    ok('NULL attributes', v.data == [4, 2] and v.attrs['dim'].data == [1, 2])
    data = [('double', [1., 2.5, None]), ('double', [1.]), ('double', []), ('integer', [1, None]), ('integer', [3]), ('logical', [True, None]),
            ('complex', [1 + 2j, None]), ('character', ['a', '2']), ('character', []), ('integer', []), ('double', [NAN, INF, -INF, 0.])]
    lists = [[], [dbl([1., 2.])], [dbl([1.]), chr_(['a'])], [NULL], [RFunction(), dbl([])], [RList([])], [dbl([1., 2.]), int_([1])]]
    classes = [None, 'difftime', 'ts', 'Date', 'POSIXct', 'POSIXlt', 'factor', 'data.frame', 'other']
    extra = [NULL, dbl([]), dbl([1, 3, 1]), dbl([1, 1, 1]), dbl([None, 1, 1]), int_([2, 1]), int_([0]), int_([3]), int_([1, 1]), chr_(['mins']),
             chr_(['a', 'b']), RList([]), RList([chr_(['a']), NULL]), RList([NULL, chr_(['b'])]), dbl([1, 2, 0]), dbl([1, INF, 1]), lgl([None])]

    def one():
        attrs = {}
        for c in random.sample(classes, random.choice((1, 1, 1, 2))):
            if c:
                attrs['class'] = chr_(([] if 'class' not in attrs else attrs['class'].data) + [c])
        for key in ('names', 'dim', 'dimnames', 'tsp', 'units', 'levels', 'row.names'):
            if random.random() < .25:
                attrs[key] = random.choice(extra)
        if random.random() < .4:
            return RList(list(random.choice(lists)), attrs or None)
        kind, values = random.choice(data)
        return RVector(kind, list(values), attrs or None)
    texts = ('x/y', '(x + 1)/y', 'x[1]/z$b', 'f(x)/y', 'x/y/z', 'x/(', ')/x', '"/x', '`a/`/b', '', '/', 'x' * 70 + '/y', 'c(1, "\\"/")/y')
    for _ in rounds(120000):
        f, a, b = random.choice(('round', 'signif', '%%', '%/%', '/', '^')), one(), one()
        if random.random() < .5:
            b = random.choice((dbl([1.]), dbl([1., 2.]), int_([2]), NULL, cplx([1j]), dbl([])))
        try:
            v, what = BUILTINS[f](Session(), random.choice(texts).replace('/', f), [(None, a), (None, b)]), None
        except (RError, NotSupported):
            v, what = NULL, None
        except Exception as e:
            v, what = None, f'{type(e).__name__}: {e}'
        ok('odd objects', v is NULL or isinstance(v, (RVector, RList)), (what, f, a, b))


def test_odd():
    values = odd_values()
    small = values[:24 + 29 + 11] + values[64::7]
    for name in ('round', 'signif', '%%', '%/%', '/', '^'):
        for x in values:
            for y in (values if name in ('/', '^') else small)[::1 if ALL else 11]:
                try:
                    v = BUILTINS[name](Session(), None, [(None, x), (None, y)])
                    good = isinstance(v, (RVector, RList))
                except (RError, NotSupported):
                    good = True
                except Exception as e:
                    good = False
                    x = (type(e).__name__, str(e), x)
                ok('odd values: ' + name, good, (name, x, y))
                if not good:
                    break
    for name in ('round', 'signif', '%%', '/'):
        for args in ([], [('digits', dbl([1]))], [('zzz', dbl([1]))], [(None, dbl([1]))], [(None, dbl([1]))] * 3, [('x', 5)], [('x', None), ('digits', 'a')]):
            try:
                BUILTINS[name](Session(), None, args)
                good = True
            except (RError, NotSupported):
                good = True
            except Exception as e:
                good = False
                args = (repr(e), args)
            ok('odd argument lists', good, (name, args))
    for z, d in itertools.product([None, 1j, complex(NAN, 1), complex(INF, -INF), 'a', [], 5, 10 ** 400], [None, NAN, INF, -INF, 2, 1e300, 'a', [], 10 ** 400]):
        try:
            good = isinstance(rounded_complex(z, d), (complex, type(None)))
        except (RError, NotSupported):
            good = True
        except Exception as e:
            good, z = False, (repr(e), z)
        ok('odd values: rounded_complex', good, (z, d))


if __name__ == '__main__':
    parts = {'numbers2': (test_division, test_power, test_numbers),
             'calls': (test_pages, test_choices, test_second_round, test_third_round, test_sixth_round, test_seventh_round),
             'more': (test_round_15, test_round_16),
             'points': (test_points_1_to_3, test_points_5_and_6, test_points_4_and_7_to_10),
             'odd': (test_odd_objects, test_odd)}
    for word in [word for word in sys.argv[1:] if word != '--all'] or parts:
        for test in parts[word]:
            test()
    for group, count in done.items():
        bad = [w for g, w in failed if g == group]
        print(f'{group}: {count - len(bad)} of {count} pass')
        for w in bad[:4]:
            print('    ', repr(w)[:300])
    print(f'all: {sum(done.values()) - len(failed)} of {sum(done.values())} pass')
