# Series in x over fourteen coefficient rings beside polynomials over polynomials and over fractions: sums, products, ==, S(g).
def show(n,f):
    try: r=f(); print(n,'->',str(r)[:150],'|',str(parent(r))[:110])
    except Exception as e: print(n,'->',type(e).__name__)
pairs=[]
for cn,C in [("QQ[[y]][z]",QQ[['y']]['z']),("QQ[[y]][z,w]",QQ[['y']]['z,w']),("LS(y)[z]",LaurentSeriesRing(QQ,'y')['z']),("QQ[y][[t]][z]",QQ['y'][['t']]['z']),("Frac(QQ[y])",Frac(QQ['y'])),("Frac(QQ[x])",Frac(QQ['x'])),("SR",SR),("RR",RR),("CC",CC),("QQbar",QQbar),("Zmod6",Zmod(6)),("Qp",Qp(5,6)),("RDF",RDF),("NF",QuadraticField(2,'s'))]:
    for sn,M in (("PS",PowerSeriesRing),("LS",LaurentSeriesRing)):
        s=M(C,'x',default_prec=4).gen()
        for rn,R in [("y][x",QQ['y']['x']),("x][y",QQ['x']['y']),("y][y",QQ['y']['y']),("x][x",QQ['x']['x']),("(y)[x",Frac(QQ['y'])['x']),("(y)[y",Frac(QQ['y'])['y']),("z][x",QQ['z']['x']),("Zy][x",ZZ['y']['x'])]:
            g=R.gen(); n="%s %s %s "%(cn,sn,rn)
            show(n+"s+g",lambda:s+g); show(n+"g*s",lambda:g*s); show(n+"s==g",lambda:s==g); show(n+"g==s",lambda:g==s); show(n+"S(g)",lambda:s.parent()(g)); show(n+"s-3",lambda:s-R(3)); show(n+"s==h",lambda:s==R(R.base_ring().gen()))
