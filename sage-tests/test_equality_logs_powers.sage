# Zero tests, comparisons, substitution, modular powers and module bases as Sage 10.10's.
def refused(f, *args, **kwds):
    try:
        return f(*args, **kwds)
    except (TypeError, ValueError, ArithmeticError) as e:
        return "%s: %s" % (type(e).__name__, e)

var('x y z n')
# a floating-point exponent is the exact number it is (#17405)
print(bool(x^0.5 == sqrt(x)), bool(x^0.5 != sqrt(x)), bool(x^2.0 == x^2), bool(x^2.0 + 1 == x^2 + 1), bool(x^0.25 == x^(1/4)))
print(bool(x^0.5*y == y*sqrt(x)), bool(x^2.5 == x^2*sqrt(x)), bool(2^(0.5*x) == 2^(x/2)), (x^0.5 - sqrt(x)).is_zero())
print(bool(x^0.1 == x^(1/10)), bool(x^0.3 == x^(3/10)), bool(x^(1/3) == x^0.333333333333333), bool(x^0.5 == sqrt(y)))
print(bool(x^0.5 <= sqrt(x)), bool(x^0.5 < sqrt(x)))
# two relations (#17401)
print(bool((x == 3) == (SR(3) == x)), bool((x == 3) != (SR(3) == x)), bool((x < 3) == (SR(3) > x)), bool((x != 3) == (SR(3) != x)))
print(bool((x == 3) == (x == 4)), bool((x < 3) == (x > 3)), bool((x < 3) == (x <= 3)), bool((x < 3) == (SR(3) < x)), bool((2*x == 6) == (x == 3)))
print((x == 3) == (x == 3), (x == 3) in [SR(3) == x], [SR(3) == x].index(x == 3), len({x == 3, SR(3) == x}), bool((x == y) == (y == x)))
# logarithms: orders, products, quotients, multiples (#16965 to #16969, #17137, #17138)
u = log(8)/log(2)
print(bool(u <= 3), bool(u >= 3), bool(u == 3), bool(u < 3), bool(u > 3), bool(log(8) <= log(9)))
print((log(2)*log(4) - 2*log(2)^2).is_zero(), (log(2)/log(4) + log(3)/log(9) - 1).is_zero())
print((log(2^sqrt(2)) - sqrt(2)*log(2)).is_zero(), (x*(log(6) - log(2) - log(3))).is_zero())
a = log(8)/log(2)*log(5); b = 3*log(5)
print(bool(a == b), (a - b).is_zero(), bool(a - b == 0), bool(log(8)/log(2)*log(8) == 3*log(8)))
print((log(-2)*log(3) - log(2)*log(3) - I*pi*log(3)).is_zero(), (log(-2)*log(3) - log(2)*log(3) + I*pi*log(3)).is_zero())
print((log(-4)*log(3) - 2*log(-2)*log(3)).is_zero(), (log(2)*log(3) - log(6)).is_zero(), (log(2)*log(4) - 2*log(2)^2 + 1/10^30).is_zero())
print((log(x)*log(4) - 2*log(x)*log(2)).is_zero(), (log(x^2)*log(4) - 4*log(x)*log(2)).is_zero(), (log(1/2)*log(3) + log(2)*log(3)).is_zero())
# substitution: a symbolic power's reciprocal, and one expression with two values (#17473, #17474)
print((1/x^y).subs({x^y: 5}), (1/2^n).subs({2^n: x}), (2/x^y + x^y).subs({x^y: 5}), (1/x^(y + 1)).subs({x^(y + 1): 5}), (1/x^y).subs({x^y: z}))
print((x^y).subs({x^-y: 5}), (1/exp(x)).subs({exp(x): 5}), (x^(2*y)).subs({x^y: 5}))
print(refused((x^2).subs, [x^2 == 0, x^2 == 4]))
print(refused((x^2 + x).subs, solve(x^2 == 4, x)))
print(refused((x + y).subs, {x: 1}, x=2))
print((x + y).subs([x == 1, y == 2]))
# only explicit solutions (#17451)
print((solve(sin(x) == cos(x), x, algorithm='maxima', explicit_solutions=True), solve(x^5 - x + 1 == 0, x, explicit_solutions=True)))
print((solve((x^5 - x + 1)*(x - 1)^2 == 0, x, explicit_solutions=True, multiplicities=True), solve(x^2 == 4, x, explicit_solutions=True)))
print((solve(x^5 - x + 1 == 0, x, explicit_solutions=True, solution_dict=True), solve([x + y == 3, x - y == 1], x, y, explicit_solutions=True)))
# powers modulo a polynomial (#17936)
P.<w> = GF(7)[]
print(power_mod(w + 1, -1, w^2 + 1), power_mod(w + 1, -2, w^2 + 1), power_mod(w + 1, 5, w^2 + 1), power_mod(w + 1, 0, P(1)))
print(refused(power_mod, w + 1, -1, w + 1))
Q.<q> = QQ[]
print(power_mod(q + 1, -1, q^2 + 1), power_mod(q + 1, 3, q^2 + 1), power_mod(2, -1, q^2 + 1), refused(power_mod, q + 1, -1, 0))
T.<t> = ZZ[]
print(power_mod(t, -1, t^2 + 1), power_mod(t, -3, t^2 + 1), refused(power_mod, t + 1, -1, t^2 + 1))
print(power_mod(3, -1, 7), power_mod(3, 2, -7), power_mod(1/2, 2, 7), refused(power_mod, 3, -1, 6), refused(power_mod, 3, 1/2, 7))
# sigma of an integer only (#17909)
for v in (2.5, 1/2, 7.9, 6.0, 12/2):
    print(refused(sigma, v))
print(refused(sigma, 6, 1/2), sigma(6, 1.0))
# eigenspaces with their multiplicities (#17388)
M = matrix(GF(5), [[2, 1, 0], [0, 2, 0], [0, 0, 3]])
print(M.eigenspaces_right(algebraic_multiplicity=True))
print(M.eigenspaces_left(algebraic_multiplicity=True))
print(len(M.eigenspaces_right()[0]), refused(M.eigenspaces_right, format='foo'))
# the bases of subspaces of QQ^n are over QQ (#17366), and the zero space's coordinates (#17367)
v = zero_matrix(QQ, 2).right_kernel().basis()[0]
print(v.base_ring(), v[0]//3, matrix(QQ, [[2, 0], [0, 2]]).row_space().basis()[0].base_ring(), matrix(QQ, [[2, 0], [0, 3]]).eigenvectors_right()[0][1][0].base_ring())
print(matrix(ZZ, [[1, 2]]).right_kernel().basis()[0].base_ring())
Z = identity_matrix(QQ, 2).right_kernel()
print(refused(Z.coordinate_vector, vector(QQ, [1, 0])), Z.coordinate_vector([0, 0]))
# bases are pickled (#17415, #17384)
import pickle
for B in (matrix(GF(7), 1, 3, [1, 2, 3]).right_kernel().basis(), (QQ^2).basis()):
    C = pickle.loads(pickle.dumps(B))
    print(len(C), C == B, C[0].base_ring(), refused(C.append, 1))
# x^2 - 2 and t^2 - 2 define two fields (#17978)
X = polygen(QQ, 'x'); S = polygen(QQ, 't')
K = NumberField(X^2 - 2, 'a'); L = NumberField(S^2 - 2, 'a')
print(K is L, K == L, K is NumberField(X^2 - 2, 'a'), K.gen() == L.gen(), K.has_coerce_map_from(L)); print(L, L.defining_polynomial())
# a real number and a complex one with no imaginary part (#17214)
r = RealField(100)(3)
print(r == CC(3), CC(3) == r, r == complex(3), complex(3) == r, r == CC(3, 1), r != CC(3), {r: 1}.get(CC(3)), {CC(3): 1}.get(r), len({r, CC(3)}))
print(QQ['x']({3: 1/2, 0: 2}), QQ['x']({10^5: 1}).degree())
# exponentials: the period, and one key for equal values
print(bool(exp(I*pi/7 + 2*I*pi) == exp(I*pi/7)), {exp(log(8)/log(2) - 3): 7}.get(1))
# equal expressions are one key, and compare alike in relations
print({x^2.0: 7}.get(x^2), {x + 1.0: 7}.get(x + 1), hash(x^2.0) == hash(x^2), {log(8)/log(2)*x: 7}.get(3*x))
a = log(2)*log(4); b = 2*log(2)^2
print(bool(a == b), bool(a <= b), bool(a >= b), bool(a < b), bool(a > b), {a: 7}.get(b))
print((x^2.0 == y) == (x^2 == y), (x == CC(0, 1)) == (x == I), (x == 2.0*I) == (x == 2*I), (x == log(8)/log(2)) == (x == 3), (x == sqrt(4.0)) == (x == 2))
print((x*(x + 1) == 0) == (x^2 + x == 0), (x == CC(1, 1)) == (x == 1 + I), (x^2.0 == y) == (x^3 == y), len({x^2.0 == y, x^2 == y, y == x^2}))
# large exponents are compared without being expanded or evaluated
print(bool(1.0*x^1000000 == y), (x^1000000*log(2) - log(3)).is_zero(), bool(x^1000000.0 == y), bool(x^(10^9)*log(2) == x*log(3)))
print(bool(1.0*x^1000000 + x^999999*y == z), bool(2.0^(10^9*x) == y), {x^1000000.0 == y: 7}.get(x^1000000 == y))
# reciprocals of symbolic powers, and one key written in two ways
print((1/x^(1 - y)).subs({x^(1 - y): 5}), (1/x^y).subs({x^y: log(2)}), (1/x^(-y)).subs({x^(-y): 5}), (1/x^pi).subs({x^pi: 5}), (1/2^(1 - y)).subs({2^(1 - y): 5}))
print(refused((1/x^y).subs, {x^y: 0}), (x^2.0 + x).subs({x^2: 3}))
try:
    print((x^2 + x).subs([x^2.0 == 3, x^2 == 4]))
except ValueError as err:
    print(type(err).__name__)
# powers modulo a polynomial: the ring both are over, or none
v = polygen(GF(5), 't'); r = polygen(GF(7), 't'); u = polygen(QQ, 't')
for A, k, N in ((v + 4, 2, t^2 + 1), (u + 1, -1, t^2 + 1), (u/2, 2, t^2 + 1), (t + 1, 2, u^2 + 1), (w + 1, 0, 2), (w + 1, 0, P(2))):
    B = power_mod(A, k, N); print(B, B.parent())
for A, N in ((w + 1, t^2 + 1), (v + 4, r^2 + 1)):
    try:
        print(power_mod(A, 2, N))
    except TypeError as err:
        print(type(err).__name__)
for A, k, N in ((1/2, -1, -7), (1/2, 0, -7), (1/2, 2, 7), (1/2, 2, -7), (4/2, 2, 7), (2, -1, -7), (2, 0, -7), (3, 2, -7), (4, 0, 1)):
    B = power_mod(A, k, N); print(B, B.parent())
# the basis of a kernel is in the kernel, and the zero space reads what QQ reads
V = matrix(QQ, 1, 2, [1, 0]).right_kernel(); B = V.basis()[0]
print(B.parent().dimension(), B.parent() == V, (B + B).parent() == V, (B/2).parent() == V, hash(B.parent()) == hash(V))
print(Z.coordinate_vector(['0', '0']), refused(Z.coordinate_vector, vector(QQ, [0, 1])), V.coordinate_vector(['0', '1']))
# a symbolic expression in Q[x][y]: a variable that the ring doesn't have is refused, whatever the shape of the expression
def value(f):
    try:
        return f()
    except TypeError:
        return "TypeError"
for R in (QQ['x']['y'], ZZ['x']['y'], QQ['x','y']['z']):
    print([value(lambda: R(e)) for e in (x*z + y, z, x*z, 2*z^3 - x, y + z + 1, n, x*n + y, x*y + 2, x^2*y^3 - 5*x, (x + y)^2, (x + z)*(y + 1), x - x + 3)])
print([value(lambda: QQ['x']['y'](e)) for e in (x*y/3 + 1/2, z - z, x*z - z*x + y, sin(z), sin(x), x^z, sqrt(2)*x)])
