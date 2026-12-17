# Exact outputs and exception classes for arithmetic over ZZ and QQ.
def attempt(f, *args):
    try:
        return f(*args)
    except Exception as err:
        return "!" + type(err).__name__

for v in [-216, -64, -1, 0, 1, 72, 2^120]:
    print(v, v.perfect_power(), is_square(v, root=True), v.divides(0),
          squarefree_part(v), radical(v), v.radical(), attempt(carmichael_lambda, v))
print([ZZ(i).divides(6) for i in [-3, 0, 4]], 18 in ZZ.ideal(-6), 7 in ZZ.ideal(0))
print([(v.height(), is_square(v, True), squarefree_part(v)) for v in [QQ(0), -5/7, 16/49, 125/3]])
print([is_pseudoprime(v) for v in [-2, 1, 97, 2047, 2^127-1]], next_probable_prime(2^80))
print([attempt(trial_division, v) for v in [-143, 0, 1, 97]])
print([attempt(trial_division, 143, b) for b in [-1, 0, 10, 11]])
print([carmichael_lambda(v) for v in [2, 4, 8, 16, 27, 80, 2^40*9]])
print(CRT(-3, 5, -4, 6), crt([1, 3], [4, 6]), CRT_list([9], [2]), CRT_list([], []))
print(attempt(CRT, 2, 3, 6, 8), attempt(CRT_list, [1], []))
a = CRT_list([Mod(1, 4), Mod(3, 6)])
print(a, parent(a), parent(CRT_list([])))
print([attempt(quadratic_residues, m) for m in [-8, 0, 1, 16]])
y = var('y')
print(solve_mod([x^2 == 1], 24), solve_mod([x^2 == 3], 4))
print(solve_mod([y+x == 1, x*y == 0], 6), solve_mod([x^2 - 2], 7, solution_dict=True))
print(solve_mod([x == 4], 1), parent(solve_mod([x == 2], 7)[0][0]), attempt(solve_mod, [x == 1], 0))
for v in [-1, 0, 1, 28, 50, 123, 325, 1024]:
    print(v, attempt(two_squares, v), attempt(three_squares, v), attempt(four_squares, v))
print([attempt(sum_of_k_squares, k, 16) for k in [-1, 0, 1, 6]], sum_of_k_squares(0, 0))
print([attempt(rational_reconstruction, v, m) for v,m in [(7, 0), (0, 1), (-3, 31), (6, -7), (2, 6), (26, 101)]])
print([attempt(hilbert_symbol, -3/2, -7, p) for p in [-1, 0, 2, 3, 4, 5, 7]])
print(hilbert_symbol(0, 1, 3), hilbert_symbol(6, 15, 3))
print([(lucas_number1(i, 3, 2), lucas_number2(i, 3, 2)) for i in [-3, -1, 0, 1, 6, 60]])
print([(attempt(falling_factorial, v, k), attempt(rising_factorial, v, k))
       for v,k in [(0,0), (-3,4), (3,5), (7,-3), (2,-4), (3/4,3)]])
print(multinomial([2, 1, 3]), multinomial(2, 0, 1), multinomial(2, -1), attempt(multinomial))
for coeffs in [[3,-1,2], [1,2,1], [-2,0,-3]]:
    f = QuadraticForm(ZZ, 2, coeffs)
    print(repr(f).splitlines())
    print(f.matrix())
    print(f.is_positive_definite(), f([2,-1]), f(vector(ZZ, [1,2])), attempt(f, [0]))
print(attempt(QuadraticForm, ZZ, 2, [1,2]))
R.<t> = QQ[]
for a,b in [(0,0), (0,2*t), (t,2*t), (2*t^2-2, 3*t^3-3), (t^2+1, t-2)]:
    g,s,u = R(a).xgcd(R(b))
    print((g,s,u), g == s*a + u*b, parent(s))
print(xgcd(t^2-1, t^3-1))
c = continued_fraction(pi).convergents()
print(c[:0], c[:3], c[1:6], list(c[1:6:2]), c[:5][4])
for z in [Zp(3, 6)(28), Qp(5, 4)(25), Zp(7, 5)(0)]:
    d = z.expansion()
    print(d, list(d), attempt(lambda: d[0]), attempt(lambda: d[-1]))
    print(z.expansion(lift_mode='smallest'))
for v in [next_probable_prime(99), trial_division(57), radical(0), (2/3).height(),
          multinomial(3, 2), quadratic_residues(5)[0], lucas_number2(4, 2, -1),
          rational_reconstruction(0, 5), is_square(4/9, True)[1]]:
    print(v, parent(v))
print(trial_division(35, 1), ZZ(77).trial_division(6), ZZ(77).trial_division(7))
print(sum_of_k_squares(5, 23), sum_of_k_squares(8, 36291))
print(two_squares(65*3^30), three_squares(10^12+9), three_squares(10^12), four_squares(10^12+9))
print([ZZ(v).is_perfect_power() for v in [-8, -4, -1, 0, 1, 7, 81]])
print(ZZ(6).rational_reconstruction(11), attempt(ZZ(3).rational_reconstruction, 11))
print(c[4:2:3], c[2:10:2][:2], list(c[:6][1::2]))
print(solve_mod([x == 2/3], 5), attempt(solve_mod, [x == 2/3], 6))
print(solve_mod([x^2 == 1], 1, solution_dict=True))
print(list(Zp(7,4)(17).expansion()[:3]), attempt(lambda: Zp(7,4)(17).expansion()[4]))
print(multinomial(1,3/2,2), falling_factorial(4/3,2), rising_factorial(2/3,0))
print(is_square(Mod(4,7), True), is_square(Mod(2,3), True))
print(four_squares(65537^2+4), four_squares(65537^2+8))
print(attempt(lucas_number1, -2, 4, 0), lucas_number2(-3, 1, -1))
print(attempt(rational_reconstruction, 1, 5, "other"), hilbert_symbol(3, 7, 2, "direct"))
print(QuadraticForm(ZZ, 3, [1,0,1,1,0,-1]).is_positive_definite())
