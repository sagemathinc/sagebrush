x=var('x'); K.<j>=NumberField(polygen(QQ)^2+1)
for v in [vector([0,0]),vector([0,1]),vector(QQ,[0,0]),vector(QQ,2),vector(SR,[0,x]),vector(SR,[sin(x)^2+cos(x)^2-1]),vector(RR,[0,0]),vector(RDF,[0,0]),vector(RDF,[0,1e-300]),vector(CDF,[0,I]),vector(K,[0,0]),vector(K,[0,j]),vector(GF(5),[0,5]),vector(QQ['t'],[0,0]),vector(QQ['t'],[0,QQ['t'].gen()]),vector(ZZ,0),vector([0.0]),vector(RR,[-0.0]),vector([1,2])*0, matrix(ZZ,2).row(0), matrix(2,[1,2,3,4]).row(1), vector(QQ,[1,2])-vector(QQ,[1,2]), vector(QQbar,[0,sqrt(2)]), vector(Zmod(6),[3])*2]:
    print(v, bool(v), not v, v.is_zero(), 'y' if v else 'n', v==0, any(v), v or 5)
print(vector(ZZ,[0,0]).norm(Infinity), vector(QQ,[0,0]).norm(), vector(ZZ,0).norm(), vector(QQ,[0,0]).norm(1))
