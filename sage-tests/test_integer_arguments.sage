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

# residues and booleans are integers here too: Mod(5, 7) and GF(7)(5) are
# 5, True is 1 (as Sage converts them)
def msg(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)
print(Gamma0(Mod(5, 7)).level(), Gamma0(GF(7)(5)).level(), Gamma0(True).level())
print(DirichletGroup(Mod(5, 7)).modulus(), DirichletGroup(GF(7)(5)).modulus(), DirichletGroup(True).modulus())
print((chi ** True).values())
print(E.kodaira_symbol(Mod(11, 13)), E.tamagawa_number(GF(13)(11)))
for p in [True, Mod(4, 13), 23/2]:
    msg(lambda: E.tamagawa_number(p))
# a residue's modulus must be a multiple of N
eta = DirichletGroup(7).gen()
for a in [Mod(3, 14), Mod(3, 21), Mod(3, 7), Mod(3, 5), GF(5)(3), GF(7)(3), Mod(10, 35)]:
    msg(lambda: eta(a))
msg(lambda: Gamma0(2.5))
msg(lambda: DirichletGroup(2.5))
msg(lambda: chi(1.0))
# any other constant is a level by its exact integer value: a number field
# or p-adic element, a constant polynomial
print(Gamma0(QuadraticField(5)(11)).level(), DirichletGroup(QuadraticField(5)(11)).modulus(), Gamma0(Zp(5)(11)).level(), Gamma0(ZZ['x'](11)).level(), DirichletGroup(QQ['x'](8)).modulus())
for f in [lambda: Gamma0(QuadraticField(5).gen()), lambda: Gamma0(QuadraticField(5)(1/2)), lambda: Gamma0(ZZ['x'].gen()), lambda: DirichletGroup(QuadraticField(5)(-3))]:
    show(f)
# integral reals of any precision are integers; a residue exponent mod M is
# its lift when the character's exponents are mod a divisor of M
R100 = RealField(100)
print(Gamma0(R100(5)).level(), DirichletGroup(R100(5)).modulus(), E.kodaira_symbol(R100(11)), E.tamagawa_number(R100(11)))
msg(lambda: Gamma0(R100(5) / 2))
msg(lambda: chi(R100(2)))
print((chi ** Mod(2, 8)).values(), (chi ** Mod(3, 4)).values())
print((eta ** Mod(2, 6)).values(), (eta ** Mod(5, 12)).values())
# symbolic constants by their exact value, never truncated; text is not a
# number (except an integer literal as a level, as Sage takes it)
print(Gamma0(SR(3)).level(), DirichletGroup(SR(4)).modulus(), E.kodaira_symbol(SR(11)), E.tamagawa_number(SR(11)), E.an(SR(2)), Gamma0('5').level())
for f in [lambda: Gamma0(SR(1.5)), lambda: DirichletGroup(SR(2.5)), lambda: chi(SR(1.5)), lambda: chi(SR(3)), lambda: (chi ** SR(1.5)).values(), lambda: E.kodaira_symbol(SR(11.5)), lambda: E.tamagawa_number(SR(11.5))]:
    msg(f)
refused(lambda: E.an(SR(2.5)))
for f in [lambda: chi('3/2'), lambda: Gamma0('10/2'), lambda: E.tamagawa_number('22/2')]:
    show(f)
# integer text as an index (blank text is 0) and as a level, as Sage reads
# it; residues refused as indices; modulo 1 an integral real is a residue
print([E.an(t) for t in ['2', ' 2', '0x2', '2/1', b'2', '-2', '0', ' ']])
for t in ['2.0', '3/2', 'abc']:
    refused(lambda: E.an(t))
refused(lambda: E.an(Mod(5, 7)))
refused(lambda: E.an(GF(7)(5)))
print([Gamma0(t).level() for t in [b'11', '0xB', '0b1011', '0o13', '011', '1_1', ' 11 ']], [DirichletGroup(t).modulus() for t in [b'11', '0xB', '011']])
chi1 = DirichletGroup(1)[0]
print(chi1(RR(2)), chi1(3), chi1(Mod(3, 5)), chi1(True))
for a in [1/2, RR(2.5), '3']:
    show(lambda: chi1(a))
# integer text as Sage reads a level (underscores anywhere, blanks after the
# sign and among the digits) and as PARI reads an index (blanks anywhere, no
# underscores, no 0o); modulo 1, RDF's reals and the non-finite are refused
# (each on a new character: Sage's refuses every real after one refusal)
print([E.an(t) for t in ['20/10', '0x4/0x2', '0 x2', '2 2', '0b 10', '0x']])
for t in ['0x_2', '2_0/10', '2_0', '_2', '0o2', '0x2/0', '- ']:
    refused(lambda: E.an(t))
print([Gamma0(t).level() for t in [b'0x__B', '0x_B', '_1_1', '1_1_', '1 1', '0x B', '+ 11', '0_xB']], [DirichletGroup(t).modulus() for t in [b'0x__B', '1__1']])
for t in ['0 xB', '00xB', '0x', '_', '٣', '1e1', '--11', '- 11']:
    show(lambda: Gamma0(t).level())
for a in [RDF(2), RR('inf'), RR('-inf'), RR('nan'), RDF('inf'), RealField(100)(2), float(2), RR(-0.0), RR(2)**80]:
    show(lambda: DirichletGroup(1)[0](a))
show(lambda: DirichletGroup(5)[1](RDF(2)))
# a long blank text is read in one pass (a pattern of touching blank runs
# took cubic time)
for f in [lambda: Gamma0(' ' * 20000 + '!'), lambda: DirichletGroup(' ' * 20000 + '!'), lambda: Gamma0(' ' * 20000 + '11').level()]:
    show(f)
# a bare prefix is index 0, but a fraction needs digits on both sides; bytes
# are read up to a NUL
for t in ['0x/2', '0b/2', '2/0x', '0x/0x2']:
    refused(lambda: E.an(t))
print([E.an(t) for t in ['0x', '-0x', '4/0b10', b'11\x00\xff']], Gamma0(b'11\x00\xff').level(), DirichletGroup(b'11\x00\xff').modulus())
