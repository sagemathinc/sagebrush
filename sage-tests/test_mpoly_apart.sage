# A fraction over QQ[x,z][y] beside a polynomial or fraction over K[..][y] whose coefficient ring has the same
# variables in other places, by name. Lines that differ from Sage are listed in test_mpoly_apart.deviations.md.
def q(n, f):
    try:
        print(n, "|", f())
    except (TypeError, NotImplementedError):
        print(n, "| refused")
for S in ('x,z','z,x'):
    y=QQ[S]['y'].gen(); X=y.parent()(QQ[S]('x')); f=(X*y+1)/(y+X)
    for K in (RR,CC,RDF,CDF,QQ,ZZ,AA,QQbar):
        for T,v in (('z,w','z'),('w,x','x'),('x,z,w','z'),('w,z,t','t')):
            Y=K[T]['y'].gen(); z=K[T]['y'](v); n=(S,str(K)[:9],T)
            for on,h in (('*',lambda:(1/y)*z),('r*',lambda:z*(1/y)),('+',lambda:1/y+z),('r+',lambda:z+1/y),('-',lambda:1/y-z),('r-',lambda:z-1/y),('/',lambda:(1/y)/z),('r/',lambda:z/(1/y)),('==',lambda:1/y*z*y==z),('r==',lambda:z==1/y*z*y),('1/y==z',lambda:1/y==z),('1/y==1/Y',lambda:1/y==1/Y),('z/y==z/Y',lambda:z*(1/y)==z/Y),('f*Y',lambda:f*Y),('Y-f',lambda:Y-f)): q(n+(on,),h)
