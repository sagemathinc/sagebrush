# What converts into the polynomial rings over ZZ, QQ, GF(5), Zmod(8) and a number field.
def _r(s, f):
    try: v = f(); v = repr(v)+' | '+repr(v.parent())
    except Exception as e: v = type(e).__name__
    print(s + '  =>  ' + v)
x=polygen(QQ); K.<a>=NumberField(x^2+5); P2=QQ['s','t']; Rf=RR['s']
Rs={'ZZ':ZZ['s'],'QQ':QQ['s'],'GF5':GF(5)['s'],'Z8':Zmod(8)['s'],'K':K['s']}
Xs={'GF5(3)':GF(5)(3),'Z6(5)':Zmod(6)(5),'range':range(3),'None':None,'[None]':[None],'QQbar2':QQbar(2),'QQbar1/2':QQbar(1/2),'sqrt2':QQbar(2).sqrt(),'AA3':AA(3),'RR2':RR(2),'RR1.5':RR(1.5),'RDF2':RDF(2),'CC2':CC(2),'CDF2':CDF(2),
 'Rf':Rf([1,2]),'Rf.5':Rf([1/2,2]),'KS':K['s']([1,2]),'KSa':K['s']([1,a]),'KSh':K['s']([1/2,3]),'P2h':P2(1/2),'P2s':P2.gen(0)/2,'P2t':P2.gen(1),'P2z':P2(0),'P2sq':P2.gen(0)^2+2,'[Z2]':[ZZ['s'](2)],'[Zs]':[ZZ['s'].gen()],'[Q1/2]':[QQ['s'](1/2)],'[GF]':[GF(5)(3),1],'[x]':[[1]],'[str]':['3'],'[str2]':['1/3'],
 '4/3':'4/3','1/2s':'1/2','-4/2':'-4/2','2*s+1':'2*s+1','(1+2)/5':'(1+2)/5','s/3':'s/3','True':True,'[True]':[True,2],'K2':K(2),'Ka':a,'Kh':K(1/2),'SR2':SR(2),'SRpi':pi,'oo':oo,'Zp':Zp(5)(7),'Qp':Qp(5)(1/5),'set':{1,2},'iter':iter([1,2]),'frac':1/ZZ['s'].gen(),'frac1':ZZ['s'].fraction_field()(3),'gen':(i for i in [1,2]),'CF':CyclotomicField(4)(3)}
# (the rows left out are in the deviations file)
skip={('QQ','[Zs]'),('QQ','[x]'),('GF5','Qp'),('Z8','Qp'),('K','P2t')}
for rn,R in Rs.items():
    for n,v in Xs.items():
        if (rn,n) not in skip: _r(rn+' '+n, lambda: R(v))
