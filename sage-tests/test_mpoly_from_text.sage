# Multivariate polynomials from text and floats; an equation beside a fraction.
var('y'); q = 1/(QQ['t'].gen() - 1); q5 = 1/(GF(5)['t'].gen() - 1)
print(q == (y == 1), q != (y == 1), (y == 1) == q, (y == 1) != q, q5 == (y == 1), (y == 1) == q5)

def show(R, v):
    try:
        return R(v)
    except Exception as e:
        return type(e).__name__

texts = ['x^2/3', '1/3*x^2', '2*x^3/4', 'x^2*y/3 + 1/3', '6/3*x', '2^3/4*x', '2^3/7*x', 'x2/3', '-1/3', '(1/3)*x', 'x/2', 'y^10/3',
         '1/2/3', '2/3^2*x', '(1 + 1)/3*y', 'x^12/12', '(x + 1)^2/3', '3 - x/2*y', 'x*1/3', 'x^2', '7*x*y - 3', 'x/0', '1/0']
for R in (QQ['x, y'], GF(5)['x, y'], ZZ['x, y'], GF(9, 'a')['x, y'], Zmod(6)['x, y']):
    for s in texts:
        print(R.base_ring(), s, show(R, s))
for R in (GF(5)['x, y'], Zmod(6)['x, y'], GF(9, 'a')['x, y']):
    print([show(R, v) for v in (2.0, 7.0, 1/5, 0.5, 2.5, SR(0.5), RealField(100)(0.5), RealField(100)(2), RR('inf'), RR('nan'), RDF(0.5))])
var('x'); print(x/2 in Zmod(6)['x, y'], x/2 in ZZ['x, y'], x/2 in QQ['x, y'], x/5 in GF(5)['x, y'])
