# Sage 10.10. Check parents and operations as well as printed values.
import sys
sys.tracebacklimit = int(0)

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

# Rank one, with both orientations inside and outside the small table.
for coeffs in [[1,1,1,10,3], [1,-1,0,4,3], [1,-1,0,3,3], [1,0,1,-4,3],
               [0,0,1,-1,0], [0,0,0,2,1], [0,0,0,-36,0], [0,1,0,-1,3],
               [1,1,0,-87,261]]:
    show(lambda: EllipticCurve(coeffs).gens())

# Positional display name, count and domain. Only global var injects names.
show(lambda: SR.var(['zz'],2))
show(lambda: SR.var('ab,cd','ef'))
show(lambda: SR.var('w',None,2))
show(lambda: SR.var('fg','G',2))
show(lambda: SR.var('sx',None,2,'positive')[1].is_positive())
show(lambda: SR.var('wx','W',2,n=1))
show(lambda: SR.var('ry',QQ(3)/2))
show(lambda: latex(SR.var('ry')))
show(lambda: SR.var('rq',QQ(2)))
show(lambda: SR.var('rs',n=QQ(3)/2))
show(lambda: var('xy',2))
show(lambda: latex(var('hz',n=2,latex_name='Q')))
show(lambda: latex(SR.var('h',2)[1]))
show(lambda: latex(SR.var('alpha',2)))
show(lambda: latex(SR.var('seq',12)[11]^2))
show(lambda: latex(SR.var('fg','G',2)))
show(lambda: SR.var('za',domain='abc'))
show(lambda: SR.var('zd',domain='positive').is_positive())
forget()

A.<a,b> = QQ[]
p = (4*a*b + 9)
show(lambda: (p[a*b].parent(),p[1,1].parent(),p[a].parent()))
show(lambda: p[a*b].parent()(1/2))
show(lambda: (p[bytes([1,1])],p[range(2)],p[iter([0,0])]))
show(lambda: p[iter([1,1,1])])
for K in [ZZ,QQ,GF(7)]:
    S = K['i','j']
    i,j = S.gens()
    show(lambda: (i[i].parent() == K, i[j].parent() == K, i[1,0].parent() == K))

R.<t> = QQ[]
J = R.ideal(t+1)
show(lambda: R.quo(J*0)(t+3))
show(lambda: R.quo((0,0)*R)(t+3))
show(lambda: R.quo(0,'s') is R)
show(lambda: R.quo(J)(t+3))
show(lambda: (J*ZZ.ideal(2)).gen())
show(lambda: (J*ZZ.ideal(0)).gen())
show(lambda: (J*(t,t^2)).gen())
show(lambda: ([t,t^2]*J).gen())
show(lambda: (J*ZZ['t'].ideal(ZZ['t'].gen())).gen())
show(lambda: ZZ.ideal(2)*J)
show(lambda: J.gen(1))
show(lambda: J.1(t=2))
show(lambda: (ZZ['t'].gen()*R).gen())
show(lambda: (2,4)*ZZ)
Z.<v> = ZZ[]
show(lambda: (2,v)*Z)
show(lambda: (Z.ideal(2,v).gens(),Z.ideal(2,v).gen(1)))
show(lambda: v in Z.ideal(2,v))
show(lambda: QQ.ideal(1))
show(lambda: (QQ.ideal(0).is_maximal(), QQ.ideal(1) == 2, 1/2 in QQ.ideal(1)))
show(lambda: (QQ.ideal(0), QQ.ideal(1/2).gen().parent()))
show(lambda: (QQ.ideal(0).reduce(3/2), QQ.ideal(1).reduce(3/2)))
show(lambda: (J*QQ.ideal(1/2)).gen())

show(lambda: A^(-2))
show(lambda: R^(-2.0))
show(lambda: R^(-3/2))
show(lambda: A^2)
M = (R^2)
show(lambda: M(0))
show(lambda: (M([1,t]) in M, M([1,t]) in R^3, [1,t] in M, 0 in M))
show(lambda: M.basis())
show(lambda: M.basis()[0].parent() == M)

for text in ['\f', '#abc\n\f', ' \f', '\f ', '\t\f\t']:
    show(lambda: compile(text,'ab','single'))

# Equality uses the ideal, including redundant generators and proper inclusions.
show(lambda: (2,v)*Z == Z.ideal(2,v))
H = Z.ideal(2,v)
show(lambda: (H == Z.ideal(v+2,-2,v), H == Z.ideal(2,3*v), H != Z.ideal(2,v+1)))
show(lambda: (H == Z.ideal(2,v^2), Z.ideal(2,v^2) == H, H == 1))
show(lambda: (Z.ideal(2,2*v) == 2, Z.ideal(2) == Z.ideal(2,2*v)))
show(lambda: (H == QQ['v'].ideal(1), H == GF(2)['v'].ideal(GF(2)['v'].gen()), H == QQ['w'].ideal(1)))

# Vector membership checks dimension, conversion and coefficient parents.
M = (Z^2)
show(lambda: (vector([1/2,2]) in M, vector(GF(5),[1,2]) in M, vector(GF(5),[0,0,0]) in M))
show(lambda: (vector(QQ,[1,2]) in M, M(vector(GF(5),[4,0])), vector(GF(5),[0,0]) in M))
show(lambda: M(vector([1/2,2])))
show(lambda: M(vector(GF(5),[0,0,0])))
show(lambda: (vector(GF(5),[1,2]) in QQ['v']^2, vector(QQ,[1,2]) in GF(5)['v']^2))
F.<b> = GF(9)
show(lambda: (vector(F,[1,2]) in M, vector(F,[b,2]) in M))
show(lambda: M(vector(F,[2*b+1,1])))

# A linear relation may reduce the term before centering its coefficient.
R.<x,y> = ZZ[]
I = R.ideal(2,x-y)
Q = R.quotient(I)
show(lambda: (I.reduce(3*x), Q(3*x) == Q(3*y), Q(3*x)-Q(3*y)))
show(lambda: [I.reduce(h) for h in [x,-x,-3*x,3*x+2*y,3*x*y]])
show(lambda: R.ideal(4,x+y).reduce(3*x+y))
show(lambda: [R.ideal(4,2*x+2*y).reduce(h) for h in [3*x,6*x]])
show(lambda: (vector(GF(5),[1,2]) in R^2, vector([1/2,2]) in R^2))

# A closing parenthesis admits products a level earlier than a name.
implicit_multiplication(2)
show(lambda: sage_eval('x 2',locals={'x':3}))
show(lambda: sage_eval('(x+1)2',locals={'x':3}))
implicit_multiplication(True)
show(lambda: sage_eval('x 2',locals={'x':3}))
show(lambda: sage_eval('(x+1)2',locals={'x':3}))
show(lambda: sage_eval('x 2x + 2 3',locals={'x':3}))
show(lambda: sage_eval("('x 2', x2, x 1e2)",locals={'x':3,'x2':7}))
implicit_multiplication(False)
show(lambda: sage_eval('x 2',locals={'x':3}))

# Apply symbol labels once, preserving commands and unrelated names.
k = SR.var('k',latex_name='G')
show(lambda: latex(k^2))
show(lambda: latex(SR.var('a_b',2)[1]^2))
u = SR.var('u',latex_name='s')
s = SR.var('s',latex_name='J')
show(lambda: latex(sin(s)+u^2))
show(lambda: latex(s+SR.var('a_s')+SR.var('ss')))
