# Scalars, entries and operations of vectors and matrices over SR.
var('x,y'); t=QQ['t'].gen(); S.<u>=QQ[[]]; K.<a>=QuadraticField(5); T=K['t'].gen(); q=1/(T-a); g=GF(5)(2); w6=Zmod(6)(2); G5=GF(5)['z'].gen(); U,V=QQ['u,v'].gens()
v=vector([x,2]); w=vector(SR,[1,2]); z=vector([1,2]); h=vector(QQ,[1/2,3]); M=matrix([[x,1],[2,y]]); N=matrix(SR,[[1,2],[3,4]]); P=matrix(QQ,[[1/2,1],[0,1]]); I2=matrix([[1,2],[3,4]])
c=dict(two=2,half=1/2,r=RR(1/2),f=RDF(0.5),cc=CC(1,2),s2=sqrt(2),x=x,t=t,qt=1/t,a=a,q=q,uv=U/V,U=U,g=g,w6=w6,G5=G5,qb=QQbar(2).sqrt(),aa=AA(3),I=I,true=True,pf=float(0.5),oo=oo,R200=RealField(200)(1/3),nf0=a-a,ser=u)
def s(f):
    try:
        r=f(); p='' if isinstance(r,bool) else 'Integer Ring' if isinstance(r,int) else r.parent() if hasattr(r,'parent') else ''
        return ('%s | %s'%(r,p)).replace(chr(10),';')
    except Exception as e: return type(e).__name__
for n,X in (('v',v),('w',w),('M',M),('N',N)):
    for k in c:
        C=c[k]
        print(n,k,'mul',s(lambda:X*C)); print(n,k,'rmul',s(lambda:C*X)); print(n,k,'div',s(lambda:X/C))
        if n in 'MN': print(n,k,'add',s(lambda:X+C)); print(n,k,'rsub',s(lambda:C-X))
for k in c:
    C=c[k]
    print('vec',k,s(lambda:vector([x,C]))); print('vecSR',k,s(lambda:vector(SR,[C,1]))); print('mat',k,s(lambda:matrix([[C,x]]))); print('matSR',k,s(lambda:matrix(SR,[[C,1]])))
    for n,X in (('z',z),('h',h),('I2',I2),('P',P)):
        if k in ('s2','x','I','oo','qb'): print(n,k,'mul',s(lambda:X*C)); print(n,k,'rmul',s(lambda:C*X)); print(n,k,'div',s(lambda:X/C))
for A in ('v','w','z','h'):
    for B in ('v','w','z','h','M','N','P','I2'):
        X,Y=eval(A),eval(B); print(A,B,s(lambda:X*Y),s(lambda:Y*X) if B in ('M','N','P','I2') else s(lambda:X+Y), s(lambda:X-Y))
for A in ('M','N','P','I2'):
    for B in ('M','N','P','I2'): X,Y=eval(A),eval(B); print(A,B,s(lambda:X*Y),s(lambda:X+Y),s(lambda:X.augment(Y)))
for e in ('v.norm()','w.norm()','v.dot_product(v)','v.pairwise_product(w)','w.pairwise_product(z)','v.cross_product(v)','v.subs(x=1)','v(x=1)','v.simplify_full()','v.diff(x)','v.integral(x)','v.n()' ,'w.n()','v.change_ring(QQ)','w.change_ring(QQ)','v==w','w==z','z==w','hash(w)==hash(w)','v[0].parent() is SR','w[0].parent() is SR','(w/3)[0].parent() is SR','v.is_zero()','(w-w).is_zero()','v.apply_map(lambda e:e**2)','v.list()','sum([v,w])','v+0','0+v','v+1','-v','v*"a"','"a"*v','v*[1,2]','[1,2]*v','v*None','v.inner_product(w)','v.outer_product(w)','w.column()','w.row()','v.stack(w)','v.dict()','v.degree()','len(v)','M*[1,2]','M.det()','N.eigenvalues()','M.inverse()','~N','M**2','M**-1','M.transpose()','M.subs(x=1,y=2)','M.trace()','N.rank()','M.apply_map(lambda e:e+1)','M/2','M.solve_right(v)','N.solve_right(w)','N.echelon_form()','M==M','M==N','N==I2','N.kernel().dimension()','M.change_ring(QQ)','N.change_ring(QQ)','M.list()','M[0]','M.columns()','M.rows()','M.stack(v)','M.augment(v)','identity_matrix(SR,2)*x','zero_vector(SR,2)','vector(SR,2)','vector(SR,{0:x,2:y})','vector(SR,3,{1:x})','matrix(SR,2)','matrix(SR,2,2,x)','matrix(2,2,x)','diagonal_matrix([x,y])','block_matrix([[M,N]])','jacobian([x*y,x],[x,y])' ):
    print(e,'=>',s(lambda:eval(e)))
