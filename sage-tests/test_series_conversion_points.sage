# The sixteen points of the second review of the conversions S(q): nested fractions, precision, characteristics, equal names.
def show(n,f):
    try: r=f(); print(n,'->',r,flush=True)
    except Exception as e: print(n,'-> ERR',type(e).__name__,flush=True)
P=PowerSeriesRing; L=LaurentSeriesRing
q=QQ['x'].gen(); y=QQ['x']['y'].gen(); S1=P(P(Frac(QQ['x']),'y'),'z')
show('1a',lambda:S1(q)); show('1b',lambda:S1(1/q)); show('1c',lambda:S1(y/q))
h=P(QQ,'x').gen(); S2=P(QQ['x'],'z')
show('2a',lambda:S2(O(h^3))); show('2b',lambda:S2(1+h+O(h^3)).precision_absolute()); show('2c',lambda:P(QQ['x,y'],'z')(O(h^3)))
a,b=GF(5)['x,y'].gens(); S3=P(Frac(GF(9,'a')['y']),'x')
show('3a',lambda:S3(a/b)); show('3b',lambda:S3(3*a/b))
c,d=GF(9,'a')['x,y'].gens(); show('3c',lambda:P(Frac(QQ['y']),'x')(c/d))
a4,b4=QQ['x,y'].gens(); S4=P(P(QQ['x'],'y'),'y')
show('4a',lambda:(S4(b4)[0],S4(b4)[1])); show('4b',lambda:S4(b4)==S4(QQ['x']['y'].gen()))
S5=P(Frac(QQ['y']),'x',default_prec=2); show('5',lambda:S5(1/(1-a4*b4),prec=4))
a6,b6,c6=QQ['x,y,z'].gens(); S6=P(P(QQ,'x')['y'],'z'); show('6a',lambda:S6(a6+c6)); show('6b',lambda:S6(a6+b6+c6))
V=QQ['x']['z']; u=Frac(V)(V.gen()); s=L(P(P(QQ,'z'),'y'),'x').gen(); show('7a',lambda:u-s); show('7b',lambda:u/s)
