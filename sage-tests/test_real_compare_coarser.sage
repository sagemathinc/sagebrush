# Two numbers of different real or complex fields are compared in the coarser
# field, and a rational number beside a real in the real's field.
import operator
RF, R60, R30 = RealField(100), RealField(60), RealField(30)
C1, C30 = ComplexField(100), ComplexField(30)
ops = [operator.eq, operator.ne, operator.lt, operator.le, operator.gt, operator.ge]

def signs(x, y, k=6):
    out = ''
    for o in ops[:k]:
        try:
            out += 'T' if bool(o(x, y)) else 'F'
        except Exception as e:
            out += type(e).__name__
    return out

# the rows of the report
r = RF(1)/10
print(r == 0.1, r in [0.1], r == 1/10, r != RR(0.1), 0.1 < r)
print(RR(1)/3 == 1/3, RF(1)/3 == 1/3, RF(1)/3 == RR(1)/3, RF(1)/3 == RDF(1)/3, RF(1)/3 == float(1/3), RF(1)/3 == R60(1)/3)
print(RF(pi) == RR(pi), N(pi, 100) == pi.n(), C1(1/3) == CC(1/3), C1(1/3) == RR(1/3), C1(1/3) == 1/3)
print(RF(2)^120 == 2^120 + 1, RF(2)^60 + 1 == RR(2)^60, RF(1)/3 > RR(1)/3, RF(1)/3 >= RR(1)/3, RR(1)/3 < RF(1)/3, RR(1)/3 <= RF(1)/3)

# every pair, both ways
reals = [('RF 1/3', RF(1)/3), ('RR 1/3', RR(1)/3), ('R60 1/3', R60(1)/3), ('R30 1/3', R30(1)/3), ('RDF 1/3', RDF(1)/3), ('float 1/3', float(1/3)), ('1/3', 1/3), ('1/3 + 2^-70', 1/3 + 1/2^70),
         ('0.1', 0.1), ('RF 0.1', RF(1)/10), ('1/10', 1/10), ('RF pi', RF(pi)), ('RR pi', RR(pi)), ('R30 pi', R30(pi)), ('2^120 + 1', 2^120 + 1), ('RF 2^120', RF(2)^120), ('3', 3), ('RF 3', RF(3)), ('RR 3', RR(3)),
         ('inf', RR('inf')), ('RF -inf', RF('-inf')), ('nan', RR('nan')), ('RF nan', RF('nan')), ('0', 0), ('RR 0', RR(0)), ('10^400', 10^400), ('1/10^400', 1/10^400), ('RF 10^-400', RF(10)^-400), ('RR 10^-400', RR(10)^-400), ('RR 10^400/3', RR(10)^400/3),
         ('10^400/3', 10^400/3), ('digits', 0.3333333333333333333333333333333), ('up', RealField(100, rnd='RNDU')(1/3)), ('down', RealField(40, rnd='RNDD')(1/3)), ('-RF 1/3', -RF(1)/3), ('-1/3', -1/3)]
for m, x in reals:
    print(m, ':', ' '.join(signs(x, y) for n, y in reals))

# complex numbers: equality
z = CC(1/3, 1/3)
cs = [('C1 1/3', C1(1/3)), ('CC 1/3', CC(1/3)), ('CDF 1/3', CDF(1/3)), ('C30 1/3', C30(1/3)), ('complex 1/3', complex(1/3)), ('C1 1/3, 1/3', C1(1/3, 1/3)), ('CC 1/3, 1/3', z), ('C1 pi', C1(pi)), ('CC pi', CC(pi)), ('C1 3', C1(3)), ('CC 3', CC(3)), ('CDF 3', CDF(3))]
for m, x in cs:
    print(m, ':', ' '.join(signs(x, y, 2) for n, y in cs), '|', ' '.join(signs(x, y, 2) + signs(y, x, 2) for n, y in reals if not 'nan' in n and not '400' in n))

# sorting, extremes, sets
v = [RF(1)/3, 1/3, RR(1)/3, R30(1)/3, 1/4, RF(1)/2, 0.3, RR(2)/3]
print(sorted(v), sorted(reversed(v)))
print(max(v), min(v), max(RF(1)/3, RR(1)/3), max(RR(1)/3, RF(1)/3), min(RF(1)/3, 1/3).parent())
print(len({RF(3), RR(3), 3, CC(3), C1(3), RDF(3)}), RF(3) in {CC(3): 1}, CC(3) in {RF(3)}, [RF(1)/3, 2].index(1/3), [1/3, RR(1)/3, 2].count(RF(1)/3))

# values around one another
bad = []
set_random_seed(7)
for i in range(-6, 7):
    for d in (28, 30, 31, 52, 53, 54, 59, 61, 99, 101):
        q = 5/7 + i/2^d
        bad.append(''.join(signs(x, y) for x, y in ((RR(5)/7, q), (q, RR(5)/7), (RF(q), RR(5)/7), (RR(5)/7, RF(q)), (R30(5)/7, RF(q)), (RF(q), 5/7), (5/7, R60(q)), (RDF(5)/7, RF(q)), (float(5/7), q))))
import hashlib
for j in range(13):
    print(' '.join(s[:24] for s in bad[10*j:10*j + 10]))
print(hashlib.md5(' '.join(bad).encode()).hexdigest())
