# A fraction of nested polynomials beside a polynomial whose variables are all in its ring, by name.
# Lines that differ from Sage are listed in test_mpoly_mixed_names.deviations.md.
def q(n, f):
    try:
        print(n, "|", f())
    except (TypeError, NotImplementedError):
        print(n, "| refused")
R=QQ['x,z']['y']; y=R.gen(); x=R(R.base_ring().gen(0)); f=x*y/y
a,b=QQ['y,x'].gens(); c,d=QQ['y,z'].gens(); e,g=RR['x,y'].gens(); Y=RR['x']['y'].gen()
q('f==x of QQ[y,x]',lambda:f==b); q('1/y+x of QQ[y,x]',lambda:1/y+b); q('1/y+z of QQ[y,z]',lambda:1/y+d); q('(1/y)*y of QQ[y,z]',lambda:1/y*c)
q('f==x of RR[x,y]',lambda:f==e); q('1/y+x of RR[x,y]',lambda:1/y+e); q('1/y+Y of RR[x][y]',lambda:1/y+Y)
q('no fraction x==',lambda:x==b); q('no fraction y+z',lambda:y+d); q('x+Y',lambda:x+Y)
R=QQ['x']['y']; y=R.gen(); t=RR['y,z'].gen(0)
q('QQ[x][y] 1/y+y of RR[y,z]',lambda:1/y+t); q('1/y+y of QQ[y,z]',lambda:1/y+c); q('y+y of RR[y,z]',lambda:y+t)
R=ZZ['x,z']['y']; y=R.gen(); q('ZZ 1/y+z of ZZ[y,z]',lambda:1/y+ZZ['y,z'].gen(1)); q('ZZ 1/y+z of QQ[y,z]',lambda:1/y+d)
R=QQ['x,z']['y']; x,z=R.base_ring().gens(); y=R.gen(); f=x*y/y; g=1/y
for F in (RR,RDF,QQ,AA):
    for S in ('x,y','y,x','y,z','x,z,y'):
        T=PolynomialRing(F,S)
        for i in range(T.ngens()):
            t=T.gen(i)
            for on,h in (('f==',lambda:f==t),('==f',lambda:t==f),('f+',lambda:f+t),('+f',lambda:t+f),('g+',lambda:g+t),('g*',lambda:g*t),('g/',lambda:g/t),('/g',lambda:t/g),('g==',lambda:g==t)): q((1,str(F)[:8],S,i,on),h)
R=QQ['x']['y']; x=R.base_ring().gen(); y=R.gen(); f=x*y/y; g=1/y
for F in (RR,RDF,QQ,AA):
    for S in ('x,y','y,x','y,z','x,z,y'):
        T=PolynomialRing(F,S)
        for i in range(T.ngens()):
            t=T.gen(i)
            for on,h in (('f==',lambda:f==t),('==f',lambda:t==f),('f+',lambda:f+t),('+f',lambda:t+f),('g+',lambda:g+t),('g*',lambda:g*t),('g/',lambda:g/t),('/g',lambda:t/g),('g==',lambda:g==t)): q((2,str(F)[:8],S,i,on),h)
