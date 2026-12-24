# Fractions and elements of quotient rings of polynomial rings over different
# rings of coefficients meet over the common ring of coefficients, or nowhere:
# (x + 1/2)/(y + 3) over QQ was reduced modulo 7, or an element of GF(7) lifted.
import operator
def name(P):
    # (the kind of ring and its ring of coefficients)
    return "%s %s" % (str(P).split()[0], P.base_ring())
def show(f):
    try:
        v = f()
        return "%s | %s" % (v, name(v.parent())) if hasattr(v, 'parent') and v is not True and v is not False else str(v)
    except Exception as e:
        return type(e).__name__
F7 = GF(7); F49.<a> = GF(49); F5 = GF(5); K.<s> = QuadraticField(2)
bases = [(ZZ, 3, 10), (QQ, 1/2, 5), (F7, 3, 5), (F49, a, a + 1), (F5, 3, 1), (K, s, s + 1)]
ops = [operator.add, operator.sub, operator.mul, operator.truediv, operator.eq]
def items(B, c, d):
    R = B['x']; x = R.gen(); M = B['x', 'y']; X, Y = M.gens()
    out = {'c': B(c), 'p': x^2 + c*x + d, 'P': X*Y + c, 'r': (x^2 + c*x + d)/(x + c), 'F': (X^2 + c*Y)/(Y + d)}
    if B is not K:
        out['q'] = R.quotient(x^3 + 3*x + 1, 'w')(x^2 + d)
    if B not in (ZZ, K):
        out['Q'] = M.quotient([X^2 - d, Y^2 - X], 'u,v')(X*Y + d)
    return out
all_items = [(B, items(B, c, d)) for B, c, d in bases]
pairs = ['rr', 'rp', 'rc', 'FF', 'FP', 'Fc', 'qp', 'qc', 'qr', 'QP', 'Qc']
for B, A in all_items:
    for C, D in all_items:
        if B is C:
            continue
        print(B, "&", C)
        for e, h in pairs:
            if e + h in ('rc', 'Fc') and C is K and B in (ZZ, QQ):
                continue  # (Sage: a TypeError; here in K(x) or K(x, y), design/sage-deviations.md)
            if e in A and h in D:
                if e + h == 'FP' or e == 'Q':
                    # (F/P and P/F over two rings crash Sage 10.10; Q/P is not implemented in Sagebrush)
                    print("   ", e, h, " ; ".join(show(lambda: o(A[e], D[h])) for o in ops if o is not operator.truediv))
                    print("   ", h, e, " ; ".join(show(lambda: o(D[h], A[e])) for o in ops if o is not operator.truediv))
                    continue
                print("   ", e, h, " ; ".join(show(lambda: o(A[e], D[h])) for o in ops))
                print("   ", h, e, " ; ".join(show(lambda: o(D[h], A[e])) for o in ops))
def message(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)
R.<x,y> = QQ[]; S.<X,Y> = GF(7)['x,y']; T.<p,q> = ZZ['x,y']
message(lambda: (x/y) + X)
message(lambda: (x/y) * (X/Y))
message(lambda: (x/y) == (X/Y))
message(lambda: (p + 10)/q + (X + 5)/Y)
message(lambda: ((p + 10)/q + (X + 5)/Y).parent())
message(lambda: (p + 10)/q + x/2)
message(lambda: (2*p + 4)/(2*q) + 1/2)
message(lambda: R.quotient([x^2 + 1, y])(x) + GF(7)(1))
message(lambda: QQ['x'].quotient(QQ['x'].gen()^2 + 1, 'w').gen() + GF(7)(1))
