# The preparser on single lines: a comment after a declaration, a declaration or a function definition after other
# statements on its line, names of any script, and imaginary literals (Sage's numbers, not Python complex values).

# a comment after a generator declaration
P.<t> = PolynomialRing(QQ) # comment
print(P.variable_name(), t, t^2 + 1)
Q.<u> = QQ[]  # a comment
print(Q, u^3)
R.<a,b> = PolynomialRing(GF(5), order='lex')   # two generators
print(R, a*b + 1)
S.<s> = QQ[[]] # power series
print(S, (1 + s)^-1)
T.<x0, x1> = ZZ[] # z; T.<y> = QQ[] stays a comment
print(T, x0 + x1)
U.<v> = QQ[]; W.<w> = GF(2)[] # two declarations, then a comment
print(U, W, v + 1, w + 1)
g(r) = r^2 + 1  # a function, then a comment
print(g(3))
h = 7  # a plain line with a comment
print(h)

# a declaration or a definition after other statements on its line
z = 1; P2.<t2> = QQ[]
print(z, P2, t2^2)
z = 2; f(t) = t^2
print(z, f(3), f)
z = 3; F(p, q) = p*q + z; G.<c> = GF(7)[]
print(F(2, 5), G, c^7)
z = 4; k(y) = y + 1 # a comment
print(k(z))
print(5); P3.<e> = PolynomialRing(QQ) # comment
print(P3, e)
m = [1, 2]; m2 = (lambda q: q)(3); print(m, m2)

# names of any script
P4.<α> = QQ[]
print(P4, α^2)
Π.<t3> = QQ[]
print(Π, t3^2)
f2(θ) = θ^2
print(f2(3), f2)
Ω.<β, γ> = GF(3)[]
print(Ω, β*γ)
φ(λ, μ) = λ - μ
print(φ(5, 2))

# imaginary literals
print(2j, 2J, 1.5j, .5j, 3.j, 2e3J, 1_0j)
print(2j == CC(0, 2), (2j).parent(), (2j).norm(), (2j)^2, 1 + 2j, 1.5j + 1/2)
z = 1.0000000000000000000000000001j
print(z, z.parent())
print(ComplexNumber(0, '1.' + '0'*40).parent(), ComplexNumber('1.5', '2').parent())
print(ComplexNumber(1, 2), ComplexNumber(0, '2', min_prec=100).parent())
print(2jr, type(2jr), 2rj, 2jR, 1.5jr + 1)
