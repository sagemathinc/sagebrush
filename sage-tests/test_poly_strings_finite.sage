# Strings of polynomials over finite fields: a rational number is no factor and no term there
S = ['1/2x', '3/2x', '(1/2)x', '1/2*x', '1/2x^2', '1/2x+1', '-1/2x', '+1/2x', '1/2 x', 'x+1/2x', '4/2x', '2^-1x', '5/5x', '1/2+x', 'x+4/4', 'x*(1/2)', '1/2x-1/2x',
     '1/2', '3^-1', '1/2+1/2', 'x/2', 'x/2x', '2x/3', 'x/2/2', 'x*2/4', '(x+1)^2/2', 'x^1/2', '2^3x', '2^100*x', 'x^-1*x', '(x^2+x)/x', 'x^(4/2)', '4^(1/2)', '1/x', 'x == x', 'x+1 == 2', '1/2 == 3', 'x/5', 'x(x+1)', '(x+1)(x+2)']
for R in (GF(5)['x'], GF(7)['x'], GF(9,'a')['x'], GF(next_prime(2^70))['x'], GF(5)['s']['x'], GF(9,'a')['s']['x'], Frac(GF(5)['x']), Frac(QQ['x']), Frac(GF(5)['s']['x'])):
    for s in S:
        try: print(R(s), end=' | ')
        except Exception as err: print('error' if 'Fraction' in str(R) else type(err).__name__, end=' | ')
    print('.')
R = GF(9,'a')['x']
for s in ('a/2x', 'x/a', '(a+1)/2*x', 'a^2x/2', '1/a*x', 'x^2.0'): print(R(s), end=' | ')
print('.')
