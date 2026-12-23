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
f3(x) = x; g3(y) = y + 1
print(f3(2), g3(2))
a = 0; b = 1; h3(t) = t*b; c = 3
print(a, h3(5), c)
R5.<r> = QQ[]; f5(t) = t + 1;g5(u)=u
print(R5, f5(r), g5(2))
z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0;z1 = 0; f7(t) = t^2 + z1
print(f7(3), z1)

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
print(ComplexNumber(0, '1.' + '0'*787).prec(), ComplexNumber(0, '1' * 935).prec(), ComplexNumber(0, '1' * 934).prec())
print(ComplexNumber(1, 2, min_prec=100), ComplexNumber(1, 2, min_prec=100).parent(), ComplexNumber(1.5, 2, min_prec=60).parent())
print(ComplexNumber(0, '2', min_prec=20).parent(), ComplexNumber(1, 2, min_prec=53).parent())
for parts in [(QQ(1)/3, QQ(2)/7), (QQ(1)/3,), (1, QQ(1)/2), ('1', QQ(1)/2), (SR(1)/3, 1), (ZZ(1), ZZ(2)), (QQ(2), QQ(3)), (RR(1.5), RR(2)), (RealField(100)(1)/3, 0)]:
    try:
        z = ComplexNumber(*parts); print(z, z.parent())
    except TypeError as e:
        print("TypeError:", e)
try:
    ComplexNumber(QQ(1)/3, QQ(2)/7, min_prec=100)
except TypeError as e:
    print("TypeError:", e)
for x in [0.1r, 0.30000000000000004r, 1r, RR(1.5), RealField(100)(1)/3, int(10)**30, 1e300r]:
    for p in [20, 53, 100]:
        z = ComplexNumber(x, 0, min_prec=p); w = ComplexNumber(0, x, min_prec=p)
        print(p, z.prec(), z.real().exact_rational() % 1000003, w.imag().exact_rational() % 1000003, ComplexNumber(x).prec())
for t in ['1e1_0', 'NAN', 'nan', 'Inf', '+Infinity', '-Infinity', '+infinity', '1@2', ' 1.5 ', '\t2', '1_0', '-.5e-3', '1.5e+3', '0x10', 'abc', '', '1e', '.', 'infinity']:
    try:
        print(repr(t), ComplexNumber(0, t).imag(), ComplexNumber(0, t, min_prec=100).imag())
    except (TypeError, ValueError) as e:
        print(repr(t), type(e).__name__, e)
for args, kw in [((1, 2, 100), {}), ((1, 2), {'pad': 10}), ((1, 2), {'pad': 60}), ((1, 2), {'pad': 100, 'min_prec': 200}), ((1, 2), {'pad': 100, 'min_prec': 50}),
                 ((0, '1.' + '0'*40), {'pad': 5}), ((RR(1.5), 0), {'pad': 3}), ((1, 2), {'pad': -10}), ((1,), {'pad': 7}), ((), {'s_real': 1, 's_imag': 2}), ((0.1, 0), {'pad': 100})]:
    z = ComplexNumber(*args, **kw); print(z.prec(), z.real().exact_rational() % 1000003)
for t in ['1 2', '1e 2', ' 1', '1 ', '\t1', '1\t', '\n1', '1\n', '\t1\n', '1\t2', '\u0661', '1\u0662', '\u00a01', 'Infinity', 'INFINITY', 'iNf', '+INFINITY', '+ inf', '- 1', '1 . 5', '_1', '1e+_2',
          'nAn', '@nan@', '1@ 2', '5.', '.e1', '1e1.5', '1,5', 'nan(abc)', 'NaN(12)', 'nan()', '@nan@(1)', 'nan(a b)', '-nan(x_1)', 'nan(']:
    try:
        print(repr(t), ComplexNumber(0, t).imag())
    except (TypeError, ValueError) as e:
        print(repr(t), type(e).__name__, e)
for parts in [(CC(1, 2),), (complex(1, 2),), (True, False), (None,)]:
    try:
        print(ComplexNumber(*parts))
    except TypeError as e:
        print("TypeError:", e)
print(CC(3, 4).norm(), CC(1e154, 1e153).norm(), CC(0.1, 0.2).norm(), (1.5j).norm(), CC(-2, 0).norm(), CC(0).norm())
print([CC(a, b).norm().exact_rational() for a, b in [(0.1, 0.2), (0.3, 0.6), (0.1, 0.9), (2.3, 5.1)]])
print(CC(10^200).norm(), CC(1/10^200).norm(), CC(1e-160).norm(), CC(1e154, 1e154).norm(), CC(1e-155, 3e-155).norm())
print([(lambda q: (q.numerator() % 1000003, q.denominator() % 1000003))(r.exact_rational()) for r in [CC(10^200).norm(), CC(1/10^200).norm(), CC(1.7976931348623157e308, 1e308).norm(), CC(7e+199, 5.999999999999999e+199).norm(), CC(2.2999999999999997e+200, 9e+199).norm(), CC(1.0000000000000001e-201, 2.0000000000000003e-201).norm(), CC(1.0000000000000001e-201, 9e-201).norm()]])

# an imaginary literal in an f-string field is Sage's number, and a debug field shows the same text whatever the string's quotes
print(f'{1j}', f'{2.5j}' == str(2.5j), f'{1j=}' == f"{1j=}", f'{1.5=}' == f"{1.5=}")

# a generator by its number, R.0, before a word or a call: M.0 in M is M.gen(0) in M
A.<a0,a1> = QQ[]
print(A.0 in A, A.1 not in A, 0.5 in QQ, .5 in ZZ)
print([B.0 for B in (A, ZZ['w'])], A.0 if A.1 else 0, A.0 and A.1, A.0 is A.0)
print(A.0(2, 3), A.1 (2, 3), A.0(A.1, 1) + A.1 # A.0 in A
      )
print(f'{A.0 in A} {A.1(5, 7)}', 'A.0 in A')
s1.<w1> = GF(7)[]; print(s1.0 in s1, s1.0(3)^2)
ⅣA = QQ['x']; print(ⅣA.0, ⅣA.0 in ⅣA, A.0in A, [B.0for B in [A]], A.0r in A)
print(f'{A.0 in A=} {A.1=}')
# names that end like a keyword (a middle dot and a combining mark continue a name), and the suffix l
a·in = QQ['x']; R̂in = QQ['y']
print(a·in.0, R̂in.0, R̂in.0 in R̂in, a·in.0l in a·in, [a·in.0for i in [1]])
