# Sage 10.10. Ring products use explicit conversion, including changes of arity.
def show(fn):
    try:
        print(fn())
    except Exception as e:
        print(type(e).__name__, str(e))

R = ZZ['x,y']
x,y = R.gens()
for K in (RR, AA, QQbar):
    A = K['y,x']
    show(lambda: (((x-y,x)*A).gens(), (A*K(2)).gens(), K['y,x,w'](x)))
    show(lambda: A(ZZ['x,y,w'].gen()))
    P = ZZ['w,x,y']
    show(lambda: (K['x,y'](P.gen(1)), A(P.gen(2))))
    show(lambda: A(P.gen(1)))
    show(lambda: K['x,y'](P.gen()))
B = QQ['x,y']
show(lambda: ((B*GF(7)(5)).gens(), (QQ['x'].gen()*B).gens()))
for K in (QQ, ZZ, GF(7)):
    A = K['x,y']
    S = GF(5)['y,z,w']
    show(lambda: (A*(S.gen()-1)).gens())
    show(lambda: A(S(4)))
    show(lambda: [A(GF(p)['x,y,z'].gen()-1) for p in (5,536870923)])

# List reduction, ideal normal form and exact membership can give different answers.
for f,G in [(3*x,[2,x-y]), (3*x,[4,2*x+2*y]), (3*x,[2*x+1,4]), (-5*x,[2*x+1,4])]:
    show(lambda: (f.reduce(G), R.ideal(G).reduce(f), f in R.ideal(G)))
show(lambda: (B.gen()^2).reduce([B.gen()+1,2*B.gen()+1]))
implicit_multiplication(2)
show(lambda: (LatexExpr('xyz'), sage_eval('(x+1)2', locals={'x':3})))
implicit_multiplication(False)
