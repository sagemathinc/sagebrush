# numbers of quadratic fields and values at complex points, each rounded once: against 3000 bits (square roots, sines and cosines
# of RealField(3000), not the conversion under test), and without a search for the precision (counted, not timed)
import random, _sage_qqbar, _sage_rpoly
random.seed(int(11)); x = polygen(QQ, 'x'); H = RealField(3000)
balls = []; rounds = []; ball = _sage_qqbar.AlgebraicNumber._ball; nearest = _sage_rpoly._nearest_sum
def count_ball(self, digits): balls.append(digits); return ball(self, digits)
def count_round(*a): rounds.append(int(a[2])); return nearest(*a)
_sage_qqbar.AlgebraicNumber._ball = count_ball; _sage_rpoly._nearest_sum = count_round
def q_(a): return a.exact_rational() if parent(a) is H else QQ(a)
def same(a, b): return a == b and str(a) == str(b) and parent(a) is parent(b)
def expected(F, re, im):
    if F in (RDF, CDF):
        f = lambda a: float(a) if abs(a) < 2^1024 - 2^970 else float(sign(a)) * float('inf')
        return F(f(q_(re)), f(q_(im))) if F is CDF else F(f(q_(re)))
    if F is RR or hasattr(F, '_rnd'): return F(q_(re))
    P = RealField(F.precision()); return F(P(q_(re)), P(q_(im)))
tie = [1 + 1/2^53, 1 + 3/2^53, -1 - 1/2^53, 1/2^1075, 3/2^1075, 1 + 1/2^53 + 1/2^200, 1 + 1/2^53 - 1/2^200, 1 + 1/2^24, 5 + 1/2^51]
reals = [RR, RDF] + [RealField(p, rnd=r) for p in (2, 24, 53, 100, 331) for r in ('RNDN', 'RNDD', 'RNDU', 'RNDZ')]; cplx = [CC, CDF, ComplexField(24), ComplexField(200)]

# a*x^2 + b*x + c and the side of the root: 1 the larger or the upper one
D = [(1,0,-2,1), (1,0,-2,-1), (2,0,-1,1), (2,0,-1,-1), (1,-1,-1,1), (1,-1,-1,-1), (3,-2,-7,1), (-1,0,2,-1), (1,0,-10^30-57,1), (1,0,1,1), (1,0,1,-1), (1,0,4,1), (4,0,1,1), (1,0,3,1), (1,1,1,-1), (3,2,5,1), (3,2,5,-1), (1,-2,2,1), (1,0,163,1)]
total = {}
for a, b, c, s in D:
    disc = b^2 - 4*a*c; r = H(abs(disc)).sqrt()
    if abs(disc) in (1, 4, 16): r = QQ(r)
    root = CC(-b/(2*a), s*CC(r)/(2*a)) if disc < 0 else RR(-b/(2*a)) + s*RR(r)/(2*abs(a))
    K = NumberField(a*x^2 + b*x + c, 'w', embedding=root); w = K.gen(); bad = n = 0; balls[:] = []
    for k in range(24):
        q = random.choice((1, -1, random.randint(-99, 99)/random.randint(1, 50), random.randint(1, 10^30)/10^random.choice((1, 40, 340)), 10^random.choice((40, 309, 400)))) or 1
        t = q*s/(2*abs(a)) if disc > 0 else 0
        p = random.choice((0, 1, random.randint(-10^6, 10^6)/random.randint(1, 10^4), random.choice(tie), random.choice(tie)*2^random.randint(-60, 60)))
        if disc > 0 and k % 3 == 0:
            m = random.choice((20, 53, 120, 400)); p = -(H(t)*r*2^m).round()/2^m + random.choice((0, 0, random.choice(tie)))    # (the terms cancel)
        if disc < 0 and k % 3 == 0 and parent(r) is QQ: q = random.choice(tie)*2*abs(a)/r    # (a middle in the imaginary part)
        # e = p + q*(w + b/(2a))
        e = K(p + q*b/(2*a)) + q*w; z = H(q)*r*s/(2*abs(a)) if parent(r) is H else q*r*s/(2*abs(a))
        for F in (reals if disc > 0 else []) + cplx:
            re, im = (H(p) + z, 0) if disc > 0 else (p, z)
            if F is CC and any(h and not 2^-1000 < abs(h) < 2^1000 for h in (re, im)): continue    # (CC(e) goes through doubles)
            n += 1
            if not same(F(e), expected(F, re, im)):
                bad += 1
                if bad < 3: print('wrong', (a, b, c, s), F, e, F(e), expected(F, re, im))
    print((a, b, c, s), n, "values, wrong:", bad, "approximations:", len(balls))

# values at complex points where parts of the exact value are 0, a middle of two numbers, or next to one
def row(name, K, f, z, re, im, F):
    rounds[:] = []; v = f(F(*z)); e = expected(F, re, im)
    print(name, F.precision(), v, 'right' if same(v, e) else 'WRONG %s' % e, 'rounds:', len(rounds), flush=True)
targets = [(0, 0), (0, 1/3), (1 + 1/2^53, 0), (0, 1 + 3/2^53), (1 + 1/2^53, -1 - 1/2^53), (1/2^1075, 3/2^1075), (1 + 1/2^53 + 1/2^300, 1 + 1/2^53 - 1/2^300), (-10^400, 10^400)]
with_i = [('Q(i)', QuadraticField(-1, 'j')), ('-i', NumberField(x^2 + 1, 'j', embedding=CC(0, -1))), ('zeta4', CyclotomicField(4)), ('zeta20', CyclotomicField(20)), ('zeta36', CyclotomicField(36)), ('i+sqrt2', NumberField(x^4 - 2*x^2 + 9, 'a', embedding=CC(1.4, 1)))]
for name, K in with_i:
    s = K['s'].gen(); i = [r for r, _ in (s^2 + 1).roots() if CC(r).imag() > 0][0]; g = K.gen() + K.gen()^2/3
    for re, im in targets[:-1] if name == 'i+sqrt2' else targets:
        for F, z in ((CC, (0, 1 + 1/2^40)),) if name == 'zeta36' else ((CC, (0, 1 + 1/2^40)), (CDF, (3/4, -5/8)), (ComplexField(53), (1/2, 2))):
            f = g*s^3 - i*s/7 + g^2; f += re + im*i - f(z[0] + z[1]*i); row(name, K, f, z, re, im, F)
for n, d in ((20, 60), (100, 5), (100, 20)):
    K = CyclotomicField(n); s = K['s'].gen(); c = K.gen() + K.gen()^2/3; q = 1 + 1/2^40
    row('zeta%d^%d' % (n, d), K, c*(q + K.gen()^(n//4)*s)*s^d + 1, (0, q), 1, 0, CC)
# fields without i: the real part is a rational number or cancels, the imaginary part is a sum of irrational ones
r3 = H(3).sqrt(); J = QuadraticField(-3, 'j'); C3 = CyclotomicField(3); C6 = CyclotomicField(6)
ta = [0, 1 + 1/2^53, 1 + 3/2^53, -1 - 1/2^53, 1/2^1075, 1 + 1/2^53 + 1/2^300]
for name, K, j in (('sqrt(-3)', J, J.gen()), ('zeta3', C3, 2*C3.gen() + 1), ('zeta6', C6, 2*C6.gen() - 1)):
    s = K['s'].gen()
    for m in ta:
        row(name, K, j/5 + m + s*7, (0, 3/2), m, r3/5 + 21/2, CC); row(name, K, j*(s^2 + 1) + m + s*j*0 + 2*s^3, (0, 1), m, -2, CDF)
        m2 = (r3*2^150).floor()/2^150; row(name + ' cancels', K, j*s + m2 + j*m, (0, 1), H(m2) - r3, r3*m, CC)
for n in (5, 7, 15, 10):
    K = CyclotomicField(n); s = K['s'].gen(); z = K.gen(); t = 2*H.pi()/n
    for m in ta: row('zeta%d' % n, K, z - 1/z + m + (z + 1/z)*s, (0, 3/2), m, 2*t.sin() + 3*t.cos(), CC)
Q = NumberField(x^4 + 10*x^2 + 1, 'q', embedding=CC(0, 3.1)); s = Q['s'].gen(); s2, s3 = [max((r for r, _ in (s^2 + k).roots()), key=lambda r: CC(r).imag()) for k in (2, 3)]
B = NumberField(x^3 - 2, 'b', embedding=CC(-0.6, 1)); O = NumberField(x^8 + 3, 'o', embedding=CC(0.9, 0.5)); y = B['s'].gen(); v = O['s'].gen()
o4 = O.gen()^4; o4 = o4 if CC(o4).imag() > 0 else -o4
for m in ta:
    row('sqrt(-2), sqrt(-3)', Q, s3 + m + s2*s3*s, (0, 1), m, r3 - H(6).sqrt(), CC); row('cubic', B, B.gen()*(y^2 + 1) + m + y, (0, 1), m, 1, CC); row('octic', O, o4 + m + 7*v, (0, 1), m, r3 + 7, CC)
