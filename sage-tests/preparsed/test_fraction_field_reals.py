# Generated from ../test_fraction_field_reals.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_200 = Integer(200); _sage_const_30 = Integer(30); _sage_const_1 = Integer(1); _sage_const_5 = Integer(5); _sage_const_3 = Integer(3); _sage_const_1p5 = RealNumber('1.5'); _sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_11 = Integer(11); _sage_const_p5 = RealNumber('.5'); _sage_const_49 = Integer(49); _sage_const_0p1 = RealNumber('0.1'); _sage_const_53 = Integer(53); _sage_const_1en10 = RealNumber('1e-10'); _sage_const_40 = Integer(40)# a fraction of polynomials in one variable beside real numbers, real polynomials and real fractions: they meet over the
# real field of lower precision (1/y/RR(3) was 1/3/y, 1/RR["y"].gen() took x as y and GF(5)(2) as 2)
def k(f):
    try: r = f(); return r if isinstance(r, bool) else "%s in %s" % (r, str(parent(r)).replace("Univariate Polynomial Ring", "ring"))
    except (TypeError, ZeroDivisionError) as e: return type(e).__name__
R200 = RealField(_sage_const_200 ); R30 = RealField(_sage_const_30 )
F = {"R": _sage_const_1 /RR["y"].gen(), "R200": _sage_const_1 /R200["y"].gen(), "Rx": _sage_const_1 /RR["x"].gen(), "Q": _sage_const_1 /QQ["y"].gen(), "Z": _sage_const_1 /ZZ["y"].gen(), "Qx": _sage_const_1 /QQ["x"].gen(), "F5": _sage_const_1 /GF(_sage_const_5 )["y"].gen()}
X = {"RR": RR(_sage_const_3 ), "R30": R30(_sage_const_3 ), "R200": R200(_sage_const_3 ), "1.5": _sage_const_1p5 , "0": RR(_sage_const_0 ), "y/R": RR["y"].gen(), "x/R": RR["x"].gen(), "2/R[x]": RR["x"](_sage_const_2 ), "y/R30": R30["y"].gen(), "y/R200": R200["y"].gen()}
Y = {"int": _sage_const_3 , "QQ": _sage_const_2 /_sage_const_3 , "int0": _sage_const_0 , "GF5": GF(_sage_const_5 )(_sage_const_2 ), "Z6": Zmod(_sage_const_6 )(_sage_const_5 ), "'2'": "2", "y/Z": ZZ["y"].gen(), "y/Q": QQ["y"].gen(), "x/Q": QQ["x"].gen(), "y/F5": GF(_sage_const_5 )["y"].gen()}
for n, f in F.items():
    for m, x in (X | F | Y if n[_sage_const_0 ] == "R" else X | {t: F[t] for t in ("R", "R200", "Rx")}).items():
        print("%s, %s:" % (n, m), "; ".join(str(k(g)) for g in (lambda: f + x, lambda: x - f, lambda: f*x, lambda: f/x, lambda: x/f, lambda: f == x, lambda: x == f)))
# exact values: numerator and denominator are rounded, a result's denominator is made monic, and nothing is cancelled
def ex(p): return [c.exact_rational() for c in p.list()]
def d(g): return (ex(g.numerator()), ex(g.denominator()))
y = QQ["y"].gen(); h = (_sage_const_2 *y + _sage_const_1 )/(_sage_const_3 *y + _sage_const_7 ); r = RR(_sage_const_1 )/_sage_const_7 ; Y = RR["y"].gen(); G = (_sage_const_2 *Y + _sage_const_1 )/(_sage_const_3 *Y + _sage_const_7 ); w = RR["w"].gen()
z = ZZ['y'].gen(); H = (_sage_const_2 *z + _sage_const_1 )/(_sage_const_3 *z + _sage_const_7 )
for u in (h, G, H):
    for f in (u + r, r - u, u*r, u/r, r/u, u*RR(_sage_const_0 ), u - u + r, u/RR(_sage_const_3 ), RR(_sage_const_3 )/u): print(d(f), f)
print(_sage_const_1 /(_sage_const_2 *w), _sage_const_1 /w + _sage_const_1 /w, (_sage_const_1 /w)/(_sage_const_1 /w), (w**_sage_const_2  - _sage_const_1 )/(w - _sage_const_1 ), (_sage_const_0 *w)/(w + _sage_const_1 ), _sage_const_1 /w - _sage_const_1 /w, (_sage_const_0 *w)/w + _sage_const_1 /w, (_sage_const_0 *w/(w + _sage_const_1 )).denominator())
f = _sage_const_1 /y
print((f/RR(_sage_const_3 ))(_sage_const_11 ), parent((f/RR(_sage_const_3 ))(_sage_const_11 )), f/RR(_sage_const_3 ) == _sage_const_1 /y/_sage_const_3 , f*y == RR(_sage_const_1 ), f == _sage_const_1 /Y, _sage_const_1 /Y == f, f == _sage_const_1 /w, sum([f, _sage_const_1p5 ]), _sage_const_1p5 *f + _sage_const_2 , (f + _sage_const_p5 )**_sage_const_2 , bool(f*RR(_sage_const_0 )))
a = _sage_const_1 /(_sage_const_2 *Y); C = {"G": G, "h": h, "H": H, "a": a, "49z": _sage_const_1 /(_sage_const_49 *z), "1/2y": _sage_const_1 /(_sage_const_2 *y), "Y/1": Y/_sage_const_1 , "c": (Y - _sage_const_1 )/(_sage_const_5 *Y**_sage_const_2  + _sage_const_3 *Y)}
for n, p in C.items():
    for m, q in C.items():
        if n in "GaY/1c" or m in "GaY/1c": print(n, m, p + q, p - q, p*q, p/q, p == q)
for u in (a, G): print(u, -u, u**_sage_const_1 , u**_sage_const_2 , u**-_sage_const_1 , ~u, u.derivative(), sum([u, u]), u(Y + _sage_const_1 ), u.partial_fraction_decomposition(), u*_sage_const_1 , u + _sage_const_0 , SR(_sage_const_2 )*(_sage_const_1 /Y))
print(_sage_const_1 /(_sage_const_49 *Y) == _sage_const_1 /(_sage_const_49 *z), _sage_const_1 /(_sage_const_49 *z)*RR(_sage_const_1 ) == _sage_const_1 /(_sage_const_49 *z), matrix(_sage_const_1 , [_sage_const_1 /Y]).rank(), (matrix(_sage_const_1 , [_sage_const_1 /Y])**-_sage_const_1 )[_sage_const_0 ][_sage_const_0 ](y=_sage_const_3 ))
for F, g in ((QQ["y"], _sage_const_1p5 /y), (QQ["x"], _sage_const_1p5 /y), (ZZ["y"], _sage_const_2 /Y), (ZZ["y"], _sage_const_1p5 /y), (QQ["y"], (_sage_const_0p1 *Y + _sage_const_1p5 )/(_sage_const_3 *Y + _sage_const_1 ))): print(k(lambda: F.fraction_field()(g)))
print((_sage_const_1 /R200["y"].gen() + RealField(_sage_const_53 , rnd="RNDD")(_sage_const_3 )).parent())
Y3 = _sage_const_1 /Y; D = RealField(_sage_const_53 , rnd="RNDD")["y"].gen()
print(Y3/_sage_const_49 *_sage_const_49  == Y3, Y3/RR(_sage_const_49 )*_sage_const_49  == Y3, Y3*_sage_const_49 /_sage_const_49  == Y3, f*_sage_const_1en10 , _sage_const_1en10 *Y/(Y + _sage_const_1 ), (_sage_const_1en10 *Y + _sage_const_1 )/Y, -_sage_const_1en10 *f, hash((Y + _sage_const_1 )/RR(_sage_const_2 )) == hash((Y + _sage_const_1 )/_sage_const_2 ))
print([str(parent(v))[-_sage_const_40 :] for v in (_sage_const_1 /D + _sage_const_1p5 , _sage_const_1 /D + Y3, Y3 + _sage_const_1 /D, _sage_const_1 /D*Y, _sage_const_1 /D + _sage_const_1 /R200["y"].gen(), f + D.base_ring()(_sage_const_3 ))])
a = _sage_const_1 /(_sage_const_3 *Y); b = RR(_sage_const_1 /_sage_const_3 )/Y  # (equal by rounding, with different values: two keys)
print(a == b, a(_sage_const_11 ) == b(_sage_const_11 ), len({a, b}), {a: _sage_const_1 , b: _sage_const_2 }[a], {a: _sage_const_1 , b: _sage_const_2 }[b], len({_sage_const_1 /(_sage_const_2 *y), (_sage_const_1 /_sage_const_2 )/y}))
# a conversion from ZZ or QQ rounds numerator and denominator and divides nothing (its denominator was made monic,
# which rounds again: two keys were one, a pole was a number, and q was not in F)
z = ZZ["x"].gen(); x = RR["x"].gen(); F = RR["x"].fraction_field(); a = F(_sage_const_1 /(_sage_const_3 *z)); b = RR(_sage_const_1 /_sage_const_3 )/x; d = {a: _sage_const_1 , b: _sage_const_2 }
print(a == b, a(_sage_const_11 ) == b(_sage_const_11 ), hash(a) == hash(b), len(d), d[a], d[b])
print(F(_sage_const_1 /(_sage_const_3 *z - _sage_const_5 ))(RR(_sage_const_5 )/_sage_const_3 ), F(_sage_const_1 /(_sage_const_3 *QQ["x"].gen() - _sage_const_5 ))(RR(_sage_const_5 )/_sage_const_3 ))
for q in (_sage_const_3 /(_sage_const_5 *z + _sage_const_1 ), _sage_const_3 /(_sage_const_5 *QQ["x"].gen() + _sage_const_1 ), (z/_sage_const_2  + _sage_const_1 )/(_sage_const_7 *z - _sage_const_3 )): print(q == F(q), F(q) == q, q != F(q), q in F, F(q), F(q).denominator())
X = ZZ["x,y"].gen(_sage_const_0 ); q = _sage_const_1 /(_sage_const_3 *X - _sage_const_5 ); print(F(q), F(q)(RR(_sage_const_5 )/_sage_const_3 ), q == F(q), q in F)