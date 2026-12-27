# The base ring of a matrix or vector in several variables after values by name and by position (Sage 10.10).
def show(f):
    try:
        w = f(); return str(w.list()) + ' | ' + str(w.base_ring())
    except Exception as e: return type(e).__name__
for B in (QQ, ZZ, GF(5)):
    X, Y = B['X,Y'].gens(); x = (B if B.is_field() else QQ)['x'].gen()
    rows = {'X-2':[X-2], 'X-2,0':[X-2,0*X], 'X-2,X-2':[X-2,X-2], 'X-2,Y-3':[X-2,Y-3], 'X-2,X^2-4':[X-2,X^2-4], 'X+Y-5':[X+Y-5], 'X+Y-5,X-2':[X+Y-5,X-2], 'XY-6':[X*Y-6], '(X-2)Y':[(X-2)*Y], '(X-2)Y,0':[(X-2)*Y,0*X], '2X-4':[2*X-4], 'X^2-4':[X^2-4], 'Y-3':[Y-3], 'X-2,1':[X-2,1+0*X], 'X,Y-3':[X,Y-3], '(X-2)/Y':[(X-2)/Y], '(X-2)/(X+Y)':[(X-2)/(X+Y)], '(X-2)/(X+Y),X':[(X-2)/(X+Y),X], '(X-2)/X':[(X-2)/X], '(X-2)/X,0':[(X-2)/X,0*X], '(X-2)/X,X-2':[(X-2)/X,X-2], '(X+Y-5)/X':[(X+Y-5)/X]}
    for n in rows:
        r = rows[n]
        print(B, n, 'M2,3', show(lambda: matrix([r])(X=2, Y=3)))
        print(B, n, 'V2,3', show(lambda: vector(r)(X=2, Y=3)))
        print(B, n, 'M2,x', show(lambda: matrix([r])(X=2, Y=x)))
        print(B, n, 'Mx,3', show(lambda: matrix([r])(X=x, Y=3)))
        print(B, n, 'P2,3', show(lambda: matrix([r])(2, 3)))

# fractions over ZZ and QQ with values from ZZ['z'], QQ['x'] and ZZ['u, v']; what is put into a denominator decides, also where it cancels
x = QQ['x'].gen(); z = ZZ['z'].gen(); u, v = ZZ['u,v'].gens()
V = {'x,x+1': (x, x + 1), 'x,2': (x, 2), '0,x': (0, x), 'x,1x': (x, x^0), '0x,2': (0*x, 2), 'z,z+1': (z, z + 1), 'z,2': (z, 2), '1,z': (1, z), 'u,u+1': (u, u + 1), 'u,2': (u, 2), '1,u': (1, u), '1,2': (1, 2)}
for B in (QQ, ZZ):
    X, Y = B['X,Y'].gens()
    E = {'X-1': X - 1, 'X/(X-Y)': X/(X - Y), '1/Y': 1/Y, 'X1': (X/Y)*Y, '(X-1)/(X+Y)': (X - 1)/(X + Y)}
    for n in E:
        e = E[n]
        for m, row in (('1', [e]), ('e0', [e, 0*e]), ('eX', [e, X]), ('e1/Y', [e, 1/Y])):
            for k in V:
                p, q = V[k]
                print(B, n, m, k, 'M', show(lambda: matrix([row])(X=p, Y=q)))
                if m != 'e0':
                    print(B, n, m, k, 'P', show(lambda: matrix([row])(p, q)))
                if B is ZZ and k in ('1,2', 'z,2', '0,x'):
                    print(B, n, m, k, 'X', show(lambda: matrix([row])(X=p)))

# a denominator that becomes a number, and a last value 0
for B in (QQ, ZZ, GF(5)):
    X, Y = B['X,Y'].gens(); w = (B if B.is_field() else QQ)['x'].gen()
    for n, row in (('X/Y', [X/Y]), ('X/Y,X', [X/Y, X]), ('(X+3)/(Y^2+1)', [(X + 3)/(Y^2 + 1)]), ('XY', [X*Y]), ('XY,X', [X*Y, X]), ('(X-1)Y', [(X - 1)*Y])):
        for k, (p, q) in {'x,2': (w, 2), 'z,2': (z, 2), 'u,2': (u, 2), '2,0': (2, 0), '1,0': (1, 0), '0,2': (0, 2)}.items():
            if B is GF(5) and k in ('z,2', 'u,2'):
                continue
            print(B, n, k, show(lambda: matrix([row])(X=p, Y=q)), '/', show(lambda: vector(row)(p, q)))

# polynomials in several variables over SR: a symbol is a constant, also one with a variable's name
R = SR['t, u']; T, U = R.gens(); a, t = SR.var('a t')
print(SR.characteristic(), R.characteristic(), R.fraction_field().characteristic())
for n, x in (('a', a), ('t', t), ('t + a', t + a), ('sqrt(2)', sqrt(2)), ('sin(t)*a', sin(t)*a), ('3', SR(3)), ('0', SR(0)), ('1.5', SR(1.5))):
    print(n, R(x), R(x) == T, R(x).degree(), R(x).subs(t=2), R(x).is_constant(), R.fraction_field()(x) == T)
for f in (T + a, a + T, a*T, T*a, T/a, T - a, a - T, a/T, a/T + a, (1/T)*a, T*pi, T*0, a*T - a*T, t*T, t + T, T + 1/T, T.subs(t=1/2), (a*T + 1).subs(t=U, u=T), (a*T + U)(U, T)):
    print(f, '|', parent(f))
print([T*(1/T) == 1, (1/T)*T == 1, T == a, a == T, t == T, T^0 == (1/T)^0, T == T/1, vector([T, 2*T])/T == vector([1, 2]), (t + T).subs(t=2)])
s = SR['t'].gen(); w = vector([T*U, 1])(t=1/U); print(w == vector([1, 1]), w.base_ring())
for n, f in (('T/U 1/U', lambda: vector([T/U, 1])(t=1/U)), ('aT s^2', lambda: vector([a*T, 1]).subs(t=s^2)), ('TU s,2', lambda: vector([T*U, 1]).subs(t=s, u=2))):
    print(n, show(f))
