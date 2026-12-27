# Conversions into univariate polynomial rings where the source or the size of the
# field decides: strings over Zmod(n), fractions with denominator 1, None.
def val(f):
    try:
        return repr(f())
    except Exception as e:
        return type(e).__name__

# (a quotient of integers is rational, and takes no part with a polynomial; a
# polynomial is divided only by an integer invertible modulo n)
Ts = ['s/s', '(s^2-1)/(s-1)', 's+1/3', '(1/3)*s', '1/3*s', 's*(1/3)', '2*s/2', 's/2-s/2', '4/2', 's/3', '-s/3',
    '(s+1)/3', 's/3+1', 's/3+1/3', '4/2+s', 's+4/2', '4/2*s', 's*4/2', '6/2/3', '4/3+4/3', '1/2+1/2', '1/2*2',
    '4/3*3', '2^3/3', '(1/3)^2', '(1/2)^2', 's^2/3', '(s/3)^2', '3/s', '1/s', '0/s', '0/3', '3/0', 's/0', '0/0',
    's/8', 's/9', 's/(1/3)', 's/(4/2)', '(s/3)/(1/3)', '-1/3', '-(1/3)', '1/-3', 's-1/3', '1/3-s', '1/3-1/3',
    's*(3/3)', 's/(3/3)', 's+3/3', '2^-1', '3^-1', 's^-1', '(4/2)^2', '3^2*s/9', '(3*s)/3', '12/4*s', '1/3+s-s',
    '(1/3+2/3)*s', '9/3', '7', '', '1.5', '3^(4/2)', 's^(4/2)', '2/3/s', '(s-s)/2', '(s-s)/3', '(4*s)/2',
    '1/(1/2)', '1/(2/4)', 's/(-3)', '(s+1)^2/5', '4^(1/2)', '1^(1/2)', '2^(1/2)', '9^(1/2)', 's^(1/2)', 's^(3/3)',
    '(s-s+1)/(s-s+3)', '1/(s-s+3)', '1/(s-s+1)', 's/(s-s+1)', '(s-s+3)^-1', '(s-s+3)^(1/2)', '(s-s+1)^(1/2)',
    's//3', 's//2', 's//s', 's%s', 's%3', '7//2', '7%4', '(7/2)//1', '7//0', '-s', '+s', '-4/2', '+4/2', 's-4',
    '4-s', 's(2)', 's==s', '1==1', '2^s', 's^s', '(1/2)^s', 's^0', '0^0', '(1/3)^0', '(1/3)^-1', '(3/1)*s',
    '0*s/2', '0*s/3', '(s+1)*(s-1)/3', 's/3/5', 's/(3*5)', 's/(3-2)', 's/(s-s)', '(1/3)/s', '1/3/5', 's/3*3',
    '(1,2)', '[1,2]', '3,', 'None', '12345678901234567890123', 's^2^2', '-s^2', '2^-1*2', '10/5+1', '7/1', '1e2',
    's*1.0']
for n in (8, 6, 15):
    R = Zmod(n)['s']
    for t in Ts:
        print(n, repr(t), val(lambda: R(t)))
print([val(lambda: R('None')) for R in (GF(7)['s'], GF(5)['s'], Zmod(8)['s'], GF(25, 'b')['s'])])

# (a fraction by the ring it comes from; GF(p) changes its rule between 46337 and 46349)
K = NumberField(polygen(QQ)^2 + 5, 'a')
Dst = [ZZ, QQ, GF(2), GF(5), GF(7), Zmod(8), Zmod(25), GF(4, 'c'), GF(25, 'b'), GF(2^17, 'c'), K]
Src = [ZZ, QQ, GF(2), GF(3), GF(5), GF(7), GF(46337), GF(46349), GF(65537), GF(4, 'c'), GF(25, 'b'), GF(2^17, 'c'), K]
for A in Src:
    for v in 'st':
        F = A[v].fraction_field(); g = F.gen()
        for e in (F(0), F(3), g, 3*g + 1, 1/g, (g^2 - 1)/(g - 1), F(3 if A in (ZZ, QQ) else A.gen())):
            print(A, v, e, [val(lambda: B['s'](e)) for B in Dst])
F = QQ['t'].fraction_field()
print([val(lambda: B['s'](F.gen()/3 + 1/7)) for B in Dst])

# (a real coefficient is a residue only when it is an integer; one of a number field is reduced)
for A in (RR, RealField(100), RealField(20), K):
    for v in 'st':
        g = A[v].fraction_field().gen()
        for e in (g/2, g/3, A(1/10)*g, g/3 + 1, 2*g + 1, g + 1/2, -3*g, A(10^20)*g, A(10^40)*g + 7, 5*g/5, A(3/2)*g^2, g + A(1/10^30)):
            print(A, v, e, [val(lambda: B['s'](e)) for B in Dst])

# (no None in the binary fields of 2^16 elements and more)
for q in (2, 4, 2^15, 2^16, 2^17, 3^11, 65537):
    R = GF(q, 'b')['s']
    print(q, [val(lambda: R(x)) for x in (None, [None, 1], (None,), {0: None, 1: 1}, range(3), [1, 1])])
for R in (ZZ['s'], QQ['s'], GF(5)['s'], K['s'], Zmod(8)['s']):
    print(R(range(2^20)).degree(), R(range(0)), R(range(5, 1, -2)))
