# Series over SR beside polynomials over QQ, ZZ and GF(5) (the generator's name inside, outside, twice): sums, products, quotients, ==, S(p).
def show(n,f):
    try: r=f(); print(n,'->',str(r)[:150],'|',str(parent(r))[:110])
    except Exception as e: print(n,'->',type(e).__name__)
a=var('a'); S=PowerSeriesRing(SR,'x',default_prec=4); L=LaurentSeriesRing(SR,'x',default_prec=4)
for k in (QQ,ZZ,GF(5)):
    for nm,R in [("y][x",k['y']['x']),("x][y",k['x']['y']),("z][y",k['z']['y']),("(y)[x",k['y'].fraction_field()['x']),("x,y",k['x,y']),("a][x",k['a']['x']),("x",k['x']),("x][x",k['x']['x'])]:
        g=R.gen(); h=R(R.base_ring().gen()) if R.base_ring() is not k else R(2); p=g*h+1
        for sn,s in (("S",S.gen()),("S1",1/(1-a*S.gen())),("L",1/L.gen())):
            n=str(k)[:8]+" "+nm+" "+sn+" "
            show(n+"p+s",lambda:p+s); show(n+"s+p",lambda:s+p); show(n+"s*p",lambda:s*p); show(n+"s==p",lambda:s==p); show(n+"s==g",lambda:s==g); show(n+"s-g",lambda:s-g); show(n+"s/p",lambda:s/p); show(n+"p/s",lambda:p/s); show(n+"S(p)",lambda:s.parent()(p)); show(n+"s+p/h",lambda:s+p/h); show(n+"const",lambda:s+R(3)); show(n+"h*s",lambda:h*s)
