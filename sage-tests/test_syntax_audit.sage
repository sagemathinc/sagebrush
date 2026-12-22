# Sage 10.10. Numbered groups follow the syntax audit.
import sys
sys.tracebacklimit = int(0)

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

# 1-4. A singleton sequence stays a tuple.
print(var("q", n=3), q2)
print(var("qr", domain=RR).is_real())
print(var("qi", domain=ZZ).is_integer())
print(var(["a"]), var("a,"), SR.var(("a",)))
print(var("b, c,"), var("d e"), var("f", n=1))
forget()

# 5. Preserve content and form gcds at common monomials.
R.<x,y> = ZZ[]
print(((2,x)*R).groebner_basis())
print(R.ideal(2*x, 3*y).groebner_basis())
print(R.ideal(-2*x, 4*x).groebner_basis())
print(R.ideal(x-1, 2).groebner_basis())
print(R.ideal(2*x+1, 3*y+1).groebner_basis())
print(R.ideal(2*x^2-y, x*y-1).groebner_basis())

# 6-10. Converting coordinates and testing membership are separate operations.
E = EllipticCurve([1,1])
P = E(0,1)
F = EllipticCurve(GF(5), [1,1])
Q = F(0,1)
print(E.point(0,1), E.point([0,1]))
print(Q == tuple(Q), Q == list(Q), P == tuple(P))
print(E(0) == float(0), F(0) == float(0), E(0) == 0.0)
D = EllipticCurve([-1,0])
print(D(vector([0,0])), D([0,0]))
show(lambda: E(vector([0,1])))
print(E(0) in F, P in F, Q in E, F(0) in E)

# 11-16. Ring conversion, coefficient lookup and ideal shorthand.
R.<x,y> = QQ[]
g = ((x,y)*R).gen(0)
h = GF(5)['x','y'].gen(0)
print(g == h, h == g, g == ZZ['x','y'].gen(0))
print(R.ideal(4*h).gen(0), R.ideal(h).gen(0).parent() == R)
A.<u,v> = RR[]
print(((u,ZZ['v','u'].gen(0))*A).gens())
print(R.ideal(ZZ['y','x'].gen(0)).gens())
print((2*x*y+1)[x*y], x[1,0])
print((6,9)*ZZ)
print((ZZ*[-6,9]).gens(), (ZZ*0).gens())
T.<t> = QQ[]
print(((t,t^2)*T).gens())
print((x*R).gens(), (R*x).gens())

# 17. Coefficients matter for membership.
R.<x,y> = ZZ[]
print(x in ((x,y)*R))
I = R.ideal(2*x, 3*y)
print(x in I, x*y in I, 2*x + 3*y in I, 1 in I)

# 18-24. Coordinates, comparison and base change.
print(P in E, Q in F, [0,1] in E, [0,0] in E)
print(P.x(), Q.y(), P.y(), Q.x())
show(lambda: E(0).x())
show(lambda: F(0).y())
print(Q <= Q, P > 0, Q >= 0, F(0) < Q, P > float(0))
show(lambda: P > 1)
print(F(P), F(2*P), F(E(0)), P.change_ring(GF(5)))
show(lambda: 2.0*P)
print(2.0*Q, Q*2.0)
show(lambda: 2.5*Q)
show(lambda: E([0,0,0]))
show(lambda: F([0,0,0]))

# 25-29. Validate before injecting names.
show(lambda: var("a,b c"))
show(lambda: var("q", domain="negative"))
show(lambda: var("q", positive=True))
show(lambda: var("p q", latex_name="W"))
show(lambda: var("u", 3))
show(lambda: var(["a"], n=2))
show(lambda: SR.var("a,", latex_name="W"))

# 30-35. Compile invalid forms separately.
show(lambda: sage_eval("1", cmds="R.<x,> = QQ[]"))
show(lambda: sage_eval("[1..3)"))
show(lambda: sage_eval("[1..3; 2]"))
R.<x> = QQ[ ]
print(x)
print([R.0 for R in [QQ["x"]]])
print(01, 008, 010)
print([1..5, step=2])

# 36. Signs of real coefficients.
R.<x,y> = RR[]
print(((x-y,x)*R).gens())

# Follow-up 1. Equal arity keeps the unsigned lift, dropping z uses a signed lift.
for K in [QQ, ZZ, GF(7)]:
    R = K['x','y']
    x,y = R.gens()
    for S in [GF(5)['x','y'], GF(5)['x','y','z']]:
        h = S.gen(0)
        I = R.ideal(4*h+1)
        print(I.gens(), I.groebner_basis(), x-1 in I, 4*x+1 in I)

# 2-3. Avoid expanding powers before the simpler relations.
R.<x,y,z,w> = ZZ[]
print(R.ideal(x-y-z-w-1,x^120,1).groebner_basis())
R.<x,y> = ZZ[]
print(R.ideal(x-y-1,x^3000,y+1).groebner_basis())

# 4-5. Reduction of points and quotient rings.
print(E.change_ring(GF(3))(4*P), F(9*P))
show(lambda: (4*P).change_ring(GF(3)))
A = R.quotient(R.ideal(x,y))
print(A.ngens(), A.gens())
print(R.quotient(R.ideal(2,x)).gens())

# 6-7. An index is raw syntax, a method argument is preparsed.
for source in ['R.01', '[R.01 for R in [R]]', 'R.gen(01)', 'Bé.0', 'Bé.01', '0x10r']:
    show(lambda: sage_eval(source, locals={'R': R, 'Bé': R}))

# 8-9. Complex domains and integer ideal operands.
print(var("freshq", domain=ComplexField(100)), SR.var("freshr", domain=ComplexField(100)))
show(lambda: var("fresht", domain=RealField(100)))
show(lambda: ZZ*vector([2,4]))
show(lambda: vector([2,4])*ZZ)
print(ZZ*QQ(3), QQ(3)*ZZ)
show(lambda: ZZ*QQ(3/2))

# 10-11. Invalid projective coordinates, identities, integer tails.
show(lambda: [0,0,0] in E)
show(lambda: [0,0,0] in F)
print(len({0,E(0),F(0)}))
print(R.ideal(x+3*y,2*y).groebner_basis())
print(R.ideal(x+3*y,4*y+1).groebner_basis())
print(R.ideal(x+3*y,2*y,4).groebner_basis(), R.ideal(2*y,4).reduce(3*y))

# 12. Modular scalars, positive symbols and optional implicit products.
print(P*GF(5)(2), GF(5)(2)*P)
print(var("v",domain="positive").is_positive(), var("vu").is_positive())
forget()
x = ZZ(3)
implicit_multiplication(True)
print(sage_eval('2x',locals={'x':x}))
print(sage_eval('2x + 3e2',locals={'x':x}), sage_eval("'2x'"))
implicit_multiplication(False)
show(lambda: sage_eval('2x',locals={'x':x}))
show(lambda: sage_eval('0_1'))
