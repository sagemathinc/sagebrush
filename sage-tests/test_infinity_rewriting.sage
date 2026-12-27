# Infinities off the real line through expand, factor, subs and the like, and equal directions written differently.
def show(l, f):
    try: r = f()
    except RuntimeError: r = 'RuntimeError'
    except Exception as e: r = type(e).__name__
    print(l, '|', r)
z = I*arctanh(1); w = (1+I)*arctanh(1); y = var('y')
for l, e in [('z', z), ('w', w), ('(3+4*I)*oo', (3+4*I)*SR(oo)), ('(I*pi+1)*oo', (I*pi+1)*SR(oo)), ('(2-I)*oo', (2-I)*SR(oo)), ('-I*oo', -I*SR(oo))]:
    show(l+' expand', lambda: e.expand().imag_part().n())
    show(l+' numerator', lambda: (e.numerator().imag_part().n(), e.denominator()))
    show(l+' real, imag', lambda: (e.real_part().n(), e.imag_part().n()))
    for c in [1, 2, 1/3, pi, sqrt(2), 5/7]:
        show(l+' == *%s' % c, lambda: (bool(e == c*e), bool(e*c == e), bool(e == e/c), bool(e == -c*e), bool(e != c*e)))
    show(l+' power', lambda: (bool(e == e^1), bool(e^2 == (e*3)^2), bool(e + 1 == e), bool(e*e == e^2)))
    show(l+' conjugate', lambda: (e.conjugate().real_part().n(), e.conjugate().imag_part().n(), bool(e.conjugate().conjugate() == e)))
    show(l+' subs', lambda: (bool(e.subs({I: 1}) == e), bool((3*x).subs(x=e) == e), bool((x+1).subs(x=e) == e), bool((x^2+1).subs(x=e) == e^2), bool((y*x+x).subs(x=e, y=2) == e)))
    show(l+' f', lambda: bool(function('f')(e).expand() == function('f')(2*e)))
    show(l+' f args', lambda: bool(function('f')(e).expand().operands()[0] == e))
show('hash', lambda: hash(w) == hash(2*w))
show('sorted parts', lambda: [bool(a == b) for a in [z, w, -z, -w] for b in [z, w, -z, -w]])
show('sqrt', lambda: (sqrt(z).real_part().n(), sqrt(z).imag_part().n()))
show('sum', lambda: z + 2*z)
show('sum w', lambda: w + 2*w)
show('quotient', lambda: w/w)
show('0*w', lambda: 0*w)
show('subs product', lambda: (x*y).subs(x=z))
show('subs power', lambda: (1/x).subs(x=z))
show('w', lambda: (w, w*1, 2*w, w*3/2))
show('expand', lambda: [e.expand() for e in [z, w, -w, function('f')(z), function('f')(w) + x*(x+1)]])
show('numerator', lambda: [e.numerator() for e in [z, w, -w]])
# a built-in function and a formal one of its name
P = legendre_P; p = function('legendre_P')
show('legendre_P', lambda: (P(y, x).operator() == p, P(y, x).subs({p(y, x): 9})))
