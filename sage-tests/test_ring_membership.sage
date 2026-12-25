# Whether x in R: x is an element of R when it equals one. Sage 10.10.
import fractions
F=GF(4,'a'); a=F.gen(); G=GF(9,'b'); b=G.gen(); L=GF(2^17,'c'); c=L.gen(); H=GF(16,'d'); D=GF(5^10,'e')
N=NumberField(QQ['t']('t^2-2'),'s')
xs={'neg':lambda:-3,'big':lambda:10^40,'nan':lambda:float('nan'),'I':lambda:I,'sqrt2':lambda:sqrt(2),'QQbars2':lambda:QQbar(2).sqrt(),'QQbarI':lambda:QQbar(I),'Nhalf':lambda:N(1/2),'polyQ':lambda:QQ['x'](1/2),'polyQx':lambda:QQ['x'].gen(),'polyQy':lambda:QQ['y'].gen(),'polyRR':lambda:RR['x'].gen(),'polyN':lambda:N['x'](N.gen()),'mQx':lambda:QQ['x,y'].gen(),'mQ1':lambda:QQ['x,y'](1/2),'SRx':lambda:SR.var('x'),'SRxsq':lambda:SR.var('x')^2,'fr':lambda:1/QQ['x'].gen(),'frx':lambda:QQ['x'].gen()^2/QQ['x'].gen(),'vQ':lambda:vector(QQ,[1]),'mQ':lambda:matrix(QQ,2,[1,0,0,1]),'RIF1':lambda:RIF(1),'str12':lambda:'1/2','ps':lambda:QQ[['x']].gen(),'half':lambda:1/2,'third':lambda:1/3,'2':lambda:2,'7':lambda:7,'int3':lambda:int(3),'1.0':lambda:1.0,'float2':lambda:float(2),'RDF1':lambda:RDF(1),'CC1':lambda:CC(1),'1.5':lambda:1.5,'str1':lambda:'1','str7':lambda:'7','stra':lambda:'a','strb':lambda:'b','strc':lambda:'c','strx':lambda:'x','a':lambda:a,'b':lambda:b,'c':lambda:c,'GF4(1)':lambda:F(1),'GF16':lambda:H.gen(),'GF16^5':lambda:H.gen()^5,'GF2(1)':lambda:GF(2)(1),'GF3(1)':lambda:GF(3)(1),'GF5(1)':lambda:GF(5)(1),'Zmod6':lambda:Zmod(6)(1),'Zmod4':lambda:Zmod(4)(1),'Zmod10':lambda:Zmod(10)(3),'list':lambda:[1],'list01':lambda:[0,1],'tuple':lambda:(1,),'empty':lambda:[],'None':lambda:None,'vec':lambda:vector(GF(2),[0,1]),'vec3':lambda:vector(GF(3),[0,1]),'polyZ':lambda:ZZ['x'](1),'polyZx':lambda:ZZ['x'].gen(),'poly2':lambda:GF(2)['x'](1),'polyF':lambda:F['x'](a),'polyFx':lambda:F['x'].gen(),'polyG':lambda:G['x'](b),'poly5':lambda:GF(5)['x'](3),'mpoly2':lambda:GF(2)['x,y'](1),'SR1':lambda:SR(1),'SRh':lambda:SR(1/2),'pi':lambda:pi,'QQbar1':lambda:QQbar(1),'AA1':lambda:AA(1),'N1':lambda:N(1),'Ns':lambda:N.gen(),'True':lambda:True,'inf':lambda:oo,'frac':lambda:fractions.Fraction(1,2),'dict':lambda:{0:1},'mat':lambda:matrix(GF(2),1,[1]),'Qp5':lambda:Qp(5)(1),'Zp5':lambda:Zp(5)(1),'ratfun':lambda:F['x'].fraction_field()(1),'ring':lambda:GF(5),'complex':lambda:complex(1)}
Rs={'GF2':GF(2),'GF5':GF(5),'GF4':F,'GF9':G,'GF16':H,'GF2^17':L,'GF5^10':D,'Z6':Zmod(6),'Z4':Zmod(4),'Zbig':Zmod(10^30),'GF5x':GF(5)['x'],'GF4x':F['x'],'ZZx':ZZ['x'],'QQx':QQ['x'],'RRx':RR['x'],'Nx':N['x'],'ZZ':ZZ,'QQ':QQ,'N':N,'QQxy':QQ['x,y'],'GF5xy':GF(5)['x,y'],'Fxy':F['x,y'],'RR':RR,'CC':CC,'RDF':RDF,'AA':AA,'QQbar':QQbar,'SR':SR,'QQfx':QQ['x'].fraction_field(),'GF5fx':GF(5)['x'].fraction_field(),'Qp5':Qp(5),'QQps':QQ[['x']],'M2':MatrixSpace(QQ,2),'V1':QQ^1,'RIF':RIF}
skipR=('QQps','RIF','V1','Qp5')
skipx=('SRx','SRxsq','fr','frx','mQ','ps','RIF1','GF4(1)','polyFx','ratfun','complex','frac','stra','strb','strc','strx','QQbars2')
for m,R in Rs.items():
    if m not in skipR: print(m,[k for k,f in xs.items() if k not in skipx and f() in R])
def show(*fs):
    print(*[f() for f in fs])
M=MatrixSpace(QQ,2,3); S=QQ[['x']]; L=LaurentSeriesRing(QQ,'x'); K=QuadraticField(5,'s'); s=K.gen(); O=K.ring_of_integers()
show(lambda:0 in M, lambda:2 in M, lambda:zero_matrix(2,3) in M, lambda:matrix(ZZ,2,3) in M, lambda:matrix(QQ,3,2) in M,
     lambda:matrix(GF(5),2,3) in M, lambda:matrix(QQ,2,3,[1/2]*6) in MatrixSpace(ZZ,2,3), lambda:matrix(QQ,2,3,[2]*6) in MatrixSpace(ZZ,2,3), lambda:[[1,2,3],[4,5,6]] in M, lambda:vector(QQ,[1,2]) in M)
show(lambda:S.gen() in L, lambda:L.gen()^-1 in S, lambda:1/2 in S, lambda:ZZ[['x']].gen() in S, lambda:S.gen()/2 in ZZ[['x']],
     lambda:QQ[['y']].gen() in S, lambda:QQ['x'].gen() in S, lambda:QQ['y'].gen() in S)
show(lambda:s in O, lambda:(1+s)/2 in O, lambda:s/2 in O, lambda:1/2 in O, lambda:3 in O,
     lambda:1/3 in K, lambda:QuadraticField(5,'s').gen() in K, lambda:QuadraticField(2,'s').gen() in K, lambda:K(2) in ZZ, lambda:CyclotomicField(8).gen() in CyclotomicField(4))
Q=QQ['x'].quotient(QQ['x'].gen()^2+1,'z'); F=GF(5)['x'].quotient(GF(5)['x'].gen()^2+2,'z'); T=QQ['x,y'].quotient([QQ['x,y'].gen(0)^2])
show(lambda:Q.gen() in Q, lambda:1/2 in Q, lambda:QQ['x'].gen() in Q, lambda:"z" in Q, lambda:[1] in Q,
     lambda:F.gen() in F, lambda:1/2 in F, lambda:GF(3)(1) in F, lambda:QQ['x,y'].gen(0) in T, lambda:1/2 in T,
     lambda:"x" in T, lambda:GF(5)(1) in Q, lambda:QQ['y'].gen() in Q)
Z=Zp(5); P=Qp(5)
show(lambda:1/5 in Z, lambda:1/5 in P, lambda:P(1/5) in Z, lambda:P(5) in Z, lambda:Z(5) in P,
     lambda:Qp(7)(1) in P, lambda:"5" in Z, lambda:Zp(5,5)(7) in P, lambda:1/2 in Z, lambda:GF(5)(1) in Z,
     lambda:sqrt(2) in P)
show(lambda:RealField(100)(1/3) in RR, lambda:RR(1/3) in RealField(100), lambda:CC(1,1) in RR, lambda:CC(1,1) in CC, lambda:I in CC,
     lambda:I in CDF, lambda:RR(2) in CDF, lambda:"1" in CDF, lambda:GF(5)(1) in CDF, lambda:float('nan') in RDF,
     lambda:RDF('nan') in RDF, lambda:float('inf') in RR, lambda:oo in RDF, lambda:RIF(1,2) in RIF, lambda:RIF(1) in RR,
     lambda:x in RR, lambda:sin(1) in RR, lambda:sqrt(-1) in RR, lambda:[1] in CC, lambda:(1,2) in CDF,
     lambda:complex(1,2) in CDF, lambda:complex(1,2) in CC)
v=vector(GF(2),[0,1]); N5=NumberField(QQ['t']('t^3-2'),'c')
show(lambda:v in GF(4,'a'), lambda:N5.gen()^3 in ZZ, lambda:N5.gen()^3 in QQ, lambda:N5.gen() in QQ, lambda:QQ(3) in ZZ,
     lambda:QQ(3/2) in ZZ, lambda:3.0 in ZZ, lambda:3.5 in ZZ, lambda:3.5 in QQ, lambda:sqrt(4) in ZZ,
     lambda:sqrt(2) in QQ, lambda:SR(3) in ZZ, lambda:pi in QQ, lambda:oo in ZZ, lambda:oo in QQ,
     lambda:True in ZZ, lambda:"3" in ZZ, lambda:QQbar(3) in ZZ, lambda:sqrt(2) in QQbar, lambda:sqrt(2) in AA,
     lambda:I in AA, lambda:pi in QQbar, lambda:x in QQ, lambda:float('nan') in ZZ, lambda:[] in ZZ,
     lambda:GF(5)(3) in ZZ, lambda:Zmod(6)(5) in QQ, lambda:int in ZZ, lambda:ZZ in ZZ, lambda:len in QQ)
Z=ZZ['x'];x=Z.gen()
R=GF(7)['x']; Q=R.quotient(R.gen()^2+1,'z'); a=Q.gen(); q=GF(5)['x'].quotient(GF(5)['x'].gen()^2+2,'z')
show(lambda:x in Q, lambda:R.gen() in Q, lambda:x+1 in q, lambda:R.gen()^3 in Q, lambda:GF(49,'c')['x'](0) in Q,
     lambda:Q(x)==x, lambda:Q(R.gen())==R.gen(), lambda:Q(R.gen()^3)==R.gen()^3, lambda:ZZ['y'].gen() in Q, lambda:GF(7)['y'].gen() in Q,
     lambda:GF(5)['x'].gen() in Q, lambda:0 in Q, lambda:GF(5)['x'](0) in Q, lambda:GF(49,'c')['x'].gen() in Q)
Q2=QQ['x'].quotient(QQ['x'].gen()^2+1,'z')
show(lambda:x in Q2, lambda:GF(7)['x'](0) in Q2, lambda:GF(7)['x'].gen() in Q2, lambda:x/2 in Q2, lambda:GF(7)['x'](1) in Q2,
     lambda:QQ['x'](1) in Q2, lambda:QQ['x'].gen()^2 in Q2)
show(lambda:0.1 in QQ, lambda:RR(0.1) in QQ, lambda:float(0.1) in QQ, lambda:0.5 in QQ, lambda:RR(1/3) in QQ,
     lambda:RDF(1/3) in QQ, lambda:RealField(100)(1/3) in QQ, lambda:1e30 in ZZ, lambda:RR(pi) in QQ, lambda:float('inf') in QQ)
show(lambda:QQ['y'](1/2) in QQ['x'], lambda:QQ['y'](0) in QQ['x'], lambda:ZZ['y'](3) in ZZ['x'], lambda:GF(5)['y'](3) in GF(5)['x'], lambda:GF(5)['y'](0) in GF(5)['x'],
     lambda:GF(5)['y'](3) in ZZ['x'], lambda:GF(5)['x'](3) in ZZ['x'], lambda:GF(5)['x'](0) in ZZ['x'], lambda:QQ['y'](2) in QQ['x,y'], lambda:QQ['y'](2) in QQ['x,z'],
     lambda:QQ['x,y'](2) in QQ['z'], lambda:QQ['y'](1/2) in QQ, lambda:QQ['x'](1)==QQ['y'](1), lambda:QQ['x,y'](2) in QQ['x'], lambda:QQ['y'](2) in RR['x'],
     lambda:RR['y'](2) in RR['x'], lambda:QQ['y'](2) in QQ['x'].fraction_field(), lambda:QQ['y'](2) in QQ[['x']])
# Ramified extensions of the p-adic numbers.
for A in (Zp(5, 10), Qp(5, 10), Zp(2, 12)):
    p = A.prime(); W = A.extension(ZZ['t'].gen()^2 - p, names='w'); w = W.gen()
    print(A, [c in W for c in (0, 1, 1/7, 1/p, w, 1 + w, A(3), W(2), 0.5, RR(1), "1", [1])])
# (and polynomials: only constants, and those in several variables or fractions not at all)
for A in (Zp(5, 10), Qp(5, 10)):
    W = A.extension(ZZ['t'].gen()^2 - 5, names='w')
    P = A['t']; print([c in W for c in (P(1), P(A(1)), P(1/2), P.gen(), P.gen()^2, P.gen()^3 + 1, ZZ['x,y'](1), QQ['x,y'](2), QQ['x,y'](0), QQ['t'].fraction_field()(1), QQ['x'](2), QQ['s']['x'](2))],
                      [c in A for c in (P(1), P(1/2), P.gen(), P.gen()^2)], [c in GF(5) for c in (P(1), P.gen())], [c in RR for c in (P(1), P.gen())], [P(1) in R for R in (QQ['t'], QQ['x'], QQ['t,x'], QQ['x,y'], ZZ['x'].fraction_field())])
