# Generated from ../test_integer_arguments.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_5 = Integer(5); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_7 = Integer(7); _sage_const_4 = Integer(4); _sage_const_6 = Integer(6); _sage_const_1 = Integer(1); _sage_const_10 = Integer(10); _sage_const_2p5 = RealNumber('2.5'); _sage_const_3p0 = RealNumber('3.0'); _sage_const_12 = Integer(12); _sage_const_11 = Integer(11); _sage_const_0 = Integer(0); _sage_const_8 = Integer(8); _sage_const_415 = Integer(415); _sage_const_93 = Integer(93); _sage_const_13 = Integer(13); _sage_const_21 = Integer(21); _sage_const_34 = Integer(34); _sage_const_55 = Integer(55); _sage_const_89 = Integer(89); _sage_const_2p0 = RealNumber('2.0'); _sage_const_25 = Integer(25); _sage_const_23 = Integer(23); _sage_const_22 = Integer(22); _sage_const_11p0 = RealNumber('11.0'); _sage_const_9 = Integer(9); _sage_const_4p0 = RealNumber('4.0'); _sage_const_14 = Integer(14); _sage_const_35 = Integer(35); _sage_const_1p0 = RealNumber('1.0'); _sage_const_100 = Integer(100); _sage_const_1p5 = RealNumber('1.5'); _sage_const_11p5 = RealNumber('11.5'); _sage_const_0p0 = RealNumber('0.0'); _sage_const_80 = Integer(80); _sage_const_20000 = Integer(20000)# Integer arguments checked exactly, never truncated by int(): Dirichlet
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
chi = DirichletGroup(_sage_const_5 ).gen()
for a in [_sage_const_3 /_sage_const_2 , -_sage_const_7 /_sage_const_3 , _sage_const_2 /_sage_const_7 , _sage_const_4 /_sage_const_6 , _sage_const_1 /_sage_const_5 , _sage_const_2 /_sage_const_10 , _sage_const_3 , -_sage_const_1 , _sage_const_7 ]:
    show(lambda: chi(a))
for a in [_sage_const_2p5 , _sage_const_3p0 ]:
    show(lambda: chi(a))
psi = DirichletGroup(_sage_const_12 ).gen(_sage_const_1 )
print([psi(a) for a in [_sage_const_1 /_sage_const_5 , _sage_const_5 /_sage_const_7 , _sage_const_7 /_sage_const_11 , _sage_const_11 /_sage_const_5 ]])
show(lambda: psi(_sage_const_1 /_sage_const_3 ))

# a power needs an integer exponent
for n in [_sage_const_3 /_sage_const_2 , _sage_const_1 /_sage_const_2 , _sage_const_2p5 ]:
    show(lambda: (chi ** n).values())
for n in [-_sage_const_1 , _sage_const_0 , _sage_const_2 , _sage_const_3 ]:
    print((chi ** n).values())

# a slice of a finite continued fraction is in canonical form
c = continued_fraction(_sage_const_8 /_sage_const_5 )
for s in [slice(None, _sage_const_2 ), slice(_sage_const_1 , _sage_const_3 ), slice(None, None, _sage_const_2 ), slice(None, _sage_const_3 ), slice(-_sage_const_2 , None), slice(_sage_const_1 , _sage_const_2 ), slice(_sage_const_2 , None)]:
    d = c[s]
    print(list(d), len(d), d[_sage_const_0 ], d.value())
show(lambda: c[:_sage_const_0 ])
show(lambda: c[_sage_const_5 :_sage_const_7 ])
d = continued_fraction(-_sage_const_7 /_sage_const_3 )[:_sage_const_2 ]
print(list(d), d.value())
for x in [_sage_const_415 /_sage_const_93 , _sage_const_13 /_sage_const_8 , _sage_const_21 /_sage_const_34 , -_sage_const_55 /_sage_const_89 ]:
    c = continued_fraction(x)
    print([(list(c[:k]), c[:k].value()) for k in range(_sage_const_1 , len(c) + _sage_const_1 )])

# elliptic-curve coefficients and local data need an integer index or prime
E = EllipticCurve('11a1')
for n in [_sage_const_5 /_sage_const_2 , _sage_const_2p5 , _sage_const_2p0 ]:
    refused(lambda: E.an(n))
print([E.an(n) for n in [_sage_const_0 , -_sage_const_1 , _sage_const_1 , _sage_const_2 , _sage_const_4 /_sage_const_2 , _sage_const_25 ]])
for p in [_sage_const_23 /_sage_const_2 , _sage_const_4 , -_sage_const_11 , _sage_const_1 ]:
    show(lambda: E.kodaira_symbol(p))
    show(lambda: E.tamagawa_number(p))
print(E.kodaira_symbol(_sage_const_11 ), E.tamagawa_number(_sage_const_11 ), E.kodaira_symbol(_sage_const_22 /_sage_const_2 ), E.tamagawa_number(_sage_const_11p0 ), E.kodaira_symbol(_sage_const_2 ))

# levels and moduli are positive integers
for N in [_sage_const_3 /_sage_const_2 , _sage_const_9 /_sage_const_2 , _sage_const_0 , -_sage_const_1 , -_sage_const_5 , _sage_const_2p5 ]:
    show(lambda: Gamma0(N).level())
    show(lambda: DirichletGroup(N).modulus())
print(Gamma0(_sage_const_6 /_sage_const_2 ).level(), DirichletGroup(_sage_const_8 /_sage_const_2 ).modulus(), Gamma0(_sage_const_4p0 ).level(), DirichletGroup(_sage_const_1 ).modulus())

# residues and booleans are integers here too: Mod(5, 7) and GF(7)(5) are
# 5, True is 1 (as Sage converts them)
def msg(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)
print(Gamma0(Mod(_sage_const_5 , _sage_const_7 )).level(), Gamma0(GF(_sage_const_7 )(_sage_const_5 )).level(), Gamma0(True).level())
print(DirichletGroup(Mod(_sage_const_5 , _sage_const_7 )).modulus(), DirichletGroup(GF(_sage_const_7 )(_sage_const_5 )).modulus(), DirichletGroup(True).modulus())
print((chi ** True).values())
print(E.kodaira_symbol(Mod(_sage_const_11 , _sage_const_13 )), E.tamagawa_number(GF(_sage_const_13 )(_sage_const_11 )))
for p in [True, Mod(_sage_const_4 , _sage_const_13 ), _sage_const_23 /_sage_const_2 ]:
    msg(lambda: E.tamagawa_number(p))
# a residue's modulus must be a multiple of N
eta = DirichletGroup(_sage_const_7 ).gen()
for a in [Mod(_sage_const_3 , _sage_const_14 ), Mod(_sage_const_3 , _sage_const_21 ), Mod(_sage_const_3 , _sage_const_7 ), Mod(_sage_const_3 , _sage_const_5 ), GF(_sage_const_5 )(_sage_const_3 ), GF(_sage_const_7 )(_sage_const_3 ), Mod(_sage_const_10 , _sage_const_35 )]:
    msg(lambda: eta(a))
msg(lambda: Gamma0(_sage_const_2p5 ))
msg(lambda: DirichletGroup(_sage_const_2p5 ))
msg(lambda: chi(_sage_const_1p0 ))
# any other constant is a level by its exact integer value: a number field
# or p-adic element, a constant polynomial
print(Gamma0(QuadraticField(_sage_const_5 )(_sage_const_11 )).level(), DirichletGroup(QuadraticField(_sage_const_5 )(_sage_const_11 )).modulus(), Gamma0(Zp(_sage_const_5 )(_sage_const_11 )).level(), Gamma0(ZZ['x'](_sage_const_11 )).level(), DirichletGroup(QQ['x'](_sage_const_8 )).modulus())
for f in [lambda: Gamma0(QuadraticField(_sage_const_5 ).gen()), lambda: Gamma0(QuadraticField(_sage_const_5 )(_sage_const_1 /_sage_const_2 )), lambda: Gamma0(ZZ['x'].gen()), lambda: DirichletGroup(QuadraticField(_sage_const_5 )(-_sage_const_3 ))]:
    show(f)
# integral reals of any precision are integers; a residue exponent mod M is
# its lift when the character's exponents are mod a divisor of M
R100 = RealField(_sage_const_100 )
print(Gamma0(R100(_sage_const_5 )).level(), DirichletGroup(R100(_sage_const_5 )).modulus(), E.kodaira_symbol(R100(_sage_const_11 )), E.tamagawa_number(R100(_sage_const_11 )))
msg(lambda: Gamma0(R100(_sage_const_5 ) / _sage_const_2 ))
msg(lambda: chi(R100(_sage_const_2 )))
print((chi ** Mod(_sage_const_2 , _sage_const_8 )).values(), (chi ** Mod(_sage_const_3 , _sage_const_4 )).values())
print((eta ** Mod(_sage_const_2 , _sage_const_6 )).values(), (eta ** Mod(_sage_const_5 , _sage_const_12 )).values())
# symbolic constants by their exact value, never truncated; text is not a
# number (except an integer literal as a level, as Sage takes it)
print(Gamma0(SR(_sage_const_3 )).level(), DirichletGroup(SR(_sage_const_4 )).modulus(), E.kodaira_symbol(SR(_sage_const_11 )), E.tamagawa_number(SR(_sage_const_11 )), E.an(SR(_sage_const_2 )), Gamma0('5').level())
for f in [lambda: Gamma0(SR(_sage_const_1p5 )), lambda: DirichletGroup(SR(_sage_const_2p5 )), lambda: chi(SR(_sage_const_1p5 )), lambda: chi(SR(_sage_const_3 )), lambda: (chi ** SR(_sage_const_1p5 )).values(), lambda: E.kodaira_symbol(SR(_sage_const_11p5 )), lambda: E.tamagawa_number(SR(_sage_const_11p5 ))]:
    msg(f)
refused(lambda: E.an(SR(_sage_const_2p5 )))
for f in [lambda: chi('3/2'), lambda: Gamma0('10/2'), lambda: E.tamagawa_number('22/2')]:
    show(f)
# integer text as an index (blank text is 0) and as a level, as Sage reads
# it; residues refused as indices; modulo 1 an integral real is a residue
print([E.an(t) for t in ['2', ' 2', '0x2', '2/1', b'2', '-2', '0', ' ']])
for t in ['2.0', '3/2', 'abc']:
    refused(lambda: E.an(t))
refused(lambda: E.an(Mod(_sage_const_5 , _sage_const_7 )))
refused(lambda: E.an(GF(_sage_const_7 )(_sage_const_5 )))
print([Gamma0(t).level() for t in [b'11', '0xB', '0b1011', '0o13', '011', '1_1', ' 11 ']], [DirichletGroup(t).modulus() for t in [b'11', '0xB', '011']])
chi1 = DirichletGroup(_sage_const_1 )[_sage_const_0 ]
print(chi1(RR(_sage_const_2 )), chi1(_sage_const_3 ), chi1(Mod(_sage_const_3 , _sage_const_5 )), chi1(True))
for a in [_sage_const_1 /_sage_const_2 , RR(_sage_const_2p5 ), '3']:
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
for a in [RDF(_sage_const_2 ), RR('inf'), RR('-inf'), RR('nan'), RDF('inf'), RealField(_sage_const_100 )(_sage_const_2 ), float(_sage_const_2 ), RR(-_sage_const_0p0 ), RR(_sage_const_2 )**_sage_const_80 ]:
    show(lambda: DirichletGroup(_sage_const_1 )[_sage_const_0 ](a))
show(lambda: DirichletGroup(_sage_const_5 )[_sage_const_1 ](RDF(_sage_const_2 )))
# a long blank text is read in one pass (a pattern of touching blank runs
# took cubic time)
for f in [lambda: Gamma0(' ' * _sage_const_20000  + '!'), lambda: DirichletGroup(' ' * _sage_const_20000  + '!'), lambda: Gamma0(' ' * _sage_const_20000  + '11').level()]:
    show(f)
# a bare prefix is index 0, but a fraction needs digits on both sides; bytes
# are read up to a NUL
for t in ['0x/2', '0b/2', '2/0x', '0x/0x2']:
    refused(lambda: E.an(t))
print([E.an(t) for t in ['0x', '-0x', '4/0b10', b'11\x00\xff']], Gamma0(b'11\x00\xff').level(), DirichletGroup(b'11\x00\xff').modulus())