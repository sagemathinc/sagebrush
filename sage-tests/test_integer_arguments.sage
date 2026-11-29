# Integer arguments checked exactly, never truncated by int(): Dirichlet
# character values and powers, continued-fraction slices, elliptic-curve
# coefficients and local data, and the levels of Gamma0 and DirichletGroup,
# against Sage.  (Where Sage's error class is PARI's, only the refusal is
# printed.)

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

def refused(f):
    try:
        f()
        print("answered")
    except Exception:
        print("refused")

# a character's value at a rational is the value at its residue
chi = DirichletGroup(5).gen()
for a in [3/2, -7/3, 2/7, 4/6, 1/5, 2/10, 3, -1, 7]:
    show(lambda: chi(a))
for a in [2.5, 3.0]:
    show(lambda: chi(a))
psi = DirichletGroup(12).gen(1)
print([psi(a) for a in [1/5, 5/7, 7/11, 11/5]])
show(lambda: psi(1/3))

# a power needs an integer exponent
for n in [3/2, 1/2, 2.5]:
    show(lambda: (chi ** n).values())
for n in [-1, 0, 2, 3]:
    print((chi ** n).values())

# a slice of a finite continued fraction is in canonical form
c = continued_fraction(8/5)
for s in [slice(None, 2), slice(1, 3), slice(None, None, 2), slice(None, 3), slice(-2, None), slice(1, 2), slice(2, None)]:
    d = c[s]
    print(list(d), len(d), d[0], d.value())
show(lambda: c[:0])
show(lambda: c[5:7])
d = continued_fraction(-7/3)[:2]
print(list(d), d.value())
for x in [415/93, 13/8, 21/34, -55/89]:
    c = continued_fraction(x)
    print([(list(c[:k]), c[:k].value()) for k in range(1, len(c) + 1)])

# elliptic-curve coefficients and local data need an integer index or prime
E = EllipticCurve('11a1')
for n in [5/2, 2.5, 2.0]:
    refused(lambda: E.an(n))
print([E.an(n) for n in [0, -1, 1, 2, 4/2, 25]])
for p in [23/2, 4, -11, 1]:
    show(lambda: E.kodaira_symbol(p))
    show(lambda: E.tamagawa_number(p))
print(E.kodaira_symbol(11), E.tamagawa_number(11), E.kodaira_symbol(22/2), E.tamagawa_number(11.0), E.kodaira_symbol(2))

# levels and moduli are positive integers
for N in [3/2, 9/2, 0, -1, -5, 2.5]:
    show(lambda: Gamma0(N).level())
    show(lambda: DirichletGroup(N).modulus())
print(Gamma0(6/2).level(), DirichletGroup(8/2).modulus(), Gamma0(4.0).level(), DirichletGroup(1).modulus())
