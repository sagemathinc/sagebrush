# rewritten from public sources: Sage p-adic generic element manual, Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def call(f, *args):
    try:
        return f(*args)
    except Exception as e:
        return type(e).__name__ + " " + str(e)

def row(a):
    print(a, call(a.is_square), call(a.sqrt), call(a.square_root, False, True))
    print(call(a.sqrt, False, False, 'pari'), call(a.square_root, True, True, 'sage'))

def check(P, p, u, v, r):
    a = P(u * p^v, v+r)
    square = call(a.is_square)
    if p == 2 and r < 3 and square == False:
        # Only the decision agrees here. Extraction is tested separately.
        return "N"
    roots = call(a.square_root, False, True, 'sage')
    if isinstance(square, str):
        if square == roots and square.startswith("PrecisionError"):
            return "?"
    elif square == False and roots == []:
        return "N"
    elif square == True and isinstance(roots, list) and len(roots) == 2:
        x, y = roots
        m = 4 if p == 2 else p
        d = r - int(p == 2)
        s, t = x.unit_part().lift(), y.unit_part().lift()
        if (s % m < t % m and (s+t) % (p^d) == 0 and (s*s-u) % (p^r) == 0
            and x.parent() == y.parent() == P
            and x.precision_relative() == y.precision_relative() == d
            and x.precision_absolute() == y.precision_absolute() == v//2+d
            and x.valuation() == y.valuation() == v//2):
            return "Y"
    print("unexpected", p, u, v, r, square, roots)
    return "!"

try:
    for P in [Zp(3, 6), Qp(5, 7), Qp(2, 6)]:
        for a in [P(0), P(0, 2), P(1), P(2), P(9), P(1, 1)]:
            row(a)
    row(Qp(7, 9)(2/7^4, 3))
    row(Zp(2, 8)(1, 2))
    row(Zp(5, 8, print_pos=False)(-1))
    for p in [2, 3, 5, 7, 101]:
        units = [1, 3, 5, 7] if p == 2 else range(1, p) if p < 10 else [1, 2, 37, 100]
        for P in [Zp(p, 12, 'capped-rel'), Qp(p, 12, 'capped-rel')]:
            for v in range(-4 if P.is_field() else 0, 5):
                line = []
                for r in range(1, 13):
                    try:
                        line.append(''.join(check(P, p, u, v, r) for u in units))
                    except Exception as e:
                        print(type(e).__name__, str(e))
                print(p, P.is_field(), v, ' '.join(line))
    p = 10^199 + 153
    for P in [Zp(p, 6), Qp(p, 6)]:
        try:
            t = p//7
            a = P(t*t + 3*p)
            b = a.sqrt(algorithm='pari')
            print(a.is_square(), b.parent() == P, b.precision_relative(),
                  b.unit_part().lift() % p == t, b*b == a)
        except Exception as e:
            print(type(e).__name__, str(e))

    # at 2 the known digits grow by 1, 2, 4, 8, ... less one at each step
    for n in [5, 6, 8, 9, 12, 17, 33]:
        for u in [9, 17, 41, 73, 105, 169, 2041]:
            print(n, u, Zp(2, n)(u).sqrt(), call(Zp(2, n)(u).square_root, False, True))
except Exception as e:
    print(type(e).__name__, str(e))
