# Power and Laurent series converted into polynomials in several variables and into fractions over power series
import warnings; warnings.simplefilter('ignore')
T = [QQ['x,y'], ZZ['x,y'], GF(5)['x,y'], Frac(QQ['x,y']), Frac(QQ[['z']]['x']), Frac(GF(5)[['z']]['x'])]
for K in (RR, RDF, CC, CDF, RealField(100), Qp(5, 6), Zp(5, 6), QQ, ZZ):
    for v in ('x', 'z'):
        for S in (PowerSeriesRing(K, v), LaurentSeriesRing(K, v)):
            t = S.gen()
            for n, f in (('t', lambda: t), ('t/3', lambda: t/3), ('2', lambda: S(2)), ('t^2+2', lambda: t^2 + 2), ('0', lambda: S(0)), ('1/2', lambda: S(1/2))):
                print(n, end=': ')
                for R in T:
                    try: print(R(f()), end=', ')
                    except (TypeError, ValueError, ZeroDivisionError) as err: print('TypeError' if isinstance(err, TypeError) else type(err).__name__, end=', ')
            print('.')
for K in (GF(5), AA, QuadraticField(2, 'a')):
    for S in (PowerSeriesRing(K, 'z'), LaurentSeriesRing(K, 'z')):
        t = S.gen()
        for f in (t, t/3, t^2 + 2, S(0), S(1/2)):
            for R in T[1:3] + T[4:]:
                try: print(R(f), end=', ')
                except TypeError: print('TypeError', end=', ')
        print('.')
