# Ranges: [a,b..c], ellipsis_range, ellipsis_iter, srange, xsrange over many rings. Each row: the call and its answer (or the type of its error).
from itertools import islice
import fractions
x=var('x'); s2=NumberField(x^2-2,'s2',embedding=1.4).gen(); z=QQ['z'].gen()
E=dict(x=x,s2=s2,z=z,R200=RealField(200),islice=islice,int=int,float=float,list=list,next=next,len=len,type=type,bool=bool,
       NaN=SR(RR('nan')),D=Ellipsis,Fraction=lambda a,b=1: fractions.Fraction(int(a),int(b)))
E.update(xs=lambda *a,**k: list(islice(xsrange(*a,**k),8)),it=lambda *a,**k: list(islice(ellipsis_iter(*a,**k),8)))
K2=QuadraticField(2,'c'); Ki=QuadraticField(-1,'c'); K5=QuadraticField(5,'c'); K3=NumberField(x^3-2,'e'); d=QuadraticField(5,'d').gen()
O2=K2.maximal_order(); Oi=Ki.maximal_order(); T=QQ['s']['t']
E.update(c2=K2.gen(),ci=Ki.gen(),c5=K5.gen(),O2=O2,Oi=Oi,O5=K5.maximal_order(),O7=K2.order(2*K2.gen()),o2=O2(K2.gen()),oi=Oi(Ki.gen()),
         b=NumberField(x^2-2,'b').gen(),e3=K3.gen(),o3=K3.maximal_order()(K3.gen()),w=NumberField(x^2+3,'w').gen(),d=d,
         g5=d.parent().maximal_order()((1+d)/2),t=ZZ['t'].gen(),q=QQ['t'].gen(),g=GF(5)['t'].gen(),a=AA['t'].gen(),
         y=QQ['x,y'].gen(0),u=T.gen(),s=T.base_ring().gen())
y1=var('y1')
E3=dict(E,y1=y1,z=ZZ['t'].gen(),w=QQ['t'].gen(),t=QQ['t'].gen(),C80=ComplexField(80),C20=ComplexField(20),C200=ComplexField(200),R20=RealField(20),
        y=QQ['x,y'].gen(0),o2=(lambda K:K.maximal_order()(K.gen()))(QuadraticField(2,'c')),oi=(lambda K:K.maximal_order()(K.gen()))(QuadraticField(-1,'c')))
def ring(f):
    try: return f()
    except NotImplementedError: return QQ['r']
R=QQ['s']['t']; M=QQ['x,y']
E5=dict(E,w=R.gen(),s=R(R.base_ring().gen()),s0=R.base_ring().gen(),y=M.gen(1),v=ZZ['x,y'].gen(1),m=M.gen(0)*M.gen(1)+1,q=ring(lambda: ZZ['s']['t']).gen(),
        p=ring(lambda: QQ['x,y']['t']).gen(),a=ring(lambda: AA['t']).gen(),b=ring(lambda: QQbar['t']).gen(),k=R(3),g=ring(lambda: GF(5)['s']['t']).gen())
def ask(calls, names):
    for c in calls.strip().splitlines():
        try:
            print(c, "->", sage_eval(c, locals=names))
        except Exception as e:
            print(c, "->", type(e).__name__)

# ranges with ... and their iterator
ask(r"""
list(islice(ellipsis_iter(10,Ellipsis,5,Ellipsis,8), 40))
ellipsis_range(5,7,Ellipsis,5,Ellipsis,8, step=1)
list(islice(ellipsis_iter(10,Ellipsis,1), 40))
list(islice(ellipsis_iter(5,Ellipsis,5), 40))
ellipsis_range(1,1,Ellipsis,5)
list(islice(ellipsis_iter(1,Ellipsis,5,Ellipsis, step=0), 40))
list(islice(ellipsis_iter(1,Ellipsis,6, step=0.5), 40))
ellipsis_range(Ellipsis,5,Ellipsis,8)
ellipsis_range(1,Ellipsis,Ellipsis,5)
list(islice(ellipsis_iter(1,Ellipsis,Ellipsis), 40))
ellipsis_range(Ellipsis,Ellipsis,5)
ellipsis_range(1,Ellipsis,3,4,Ellipsis,Ellipsis,5)
list(islice(ellipsis_iter(1,Ellipsis,7/2), 40))
list(islice(ellipsis_iter(1.0,Ellipsis,SR(4)), 40))
list(islice(ellipsis_iter(x,Ellipsis,5), 40))
ellipsis_range(s2,Ellipsis,5)
list(islice(ellipsis_iter(Zmod(8)(1),Zmod(8)(3),Ellipsis,Zmod(8)(6)), 40))
list(islice(ellipsis_iter(GF(7)(1),Ellipsis,4/3), 40))
ellipsis_range('a',Ellipsis,'e')
ellipsis_range(None,Ellipsis,5)
ellipsis_range(1,Ellipsis,oo)
ellipsis_range(1,Ellipsis,RR('inf'))
list(islice(ellipsis_iter(1,Ellipsis,oo,Ellipsis,5), 40))
ellipsis_range(1,Ellipsis,5, step=RR('inf'))
list(islice(ellipsis_iter(1,Ellipsis,3.000001), 40))
list(islice(ellipsis_iter(1,Ellipsis,2.999999), 40))
list(islice(ellipsis_iter(1,Ellipsis,RR(4)+1.01e-5), 40))
ellipsis_range(QQ['z'](1),Ellipsis,7/2)
ellipsis_range(vector([0,0]),vector([1,1]),Ellipsis,vector([3,3]))
ellipsis_range(True,Ellipsis,3)
ellipsis_range(1,Ellipsis,3,universe=QQ)
[parent(t) for t in ellipsis_range(1,Ellipsis,4)[:2]]
[parent(t) for t in ellipsis_range(1,Ellipsis,SR(4))[:2]]
ellipsis_range(1,Ellipsis,SR(4))
[parent(t) for t in ellipsis_range(1/2,Ellipsis,s2+3)[:2]]
[parent(t) for t in ellipsis_range(0.1,Ellipsis,4.0)[:2]]
[parent(t) for t in ellipsis_range(0.1,Ellipsis,float(4))[:2]]
ellipsis_range(0.1,Ellipsis,GF(7)(4))
[parent(t) for t in ellipsis_range(RealField(200)(1/3),Ellipsis,RealField(200)(4))[:2]]
[parent(t) for t in ellipsis_range(RDF(0.3),Ellipsis,4)[:2]]
[parent(t) for t in ellipsis_range(RDF(0.3),Ellipsis,4.0)[:2]]
ellipsis_range(RDF(0.3),Ellipsis,QQbar(13/3))
[parent(t) for t in ellipsis_range(RDF(0.3),Ellipsis,GF(7)(4))[:2]]
ellipsis_range(float(2.5),Ellipsis,7/2)
ellipsis_range(float(2.5),Ellipsis,RealField(200)(4))
ellipsis_range(AA(2).sqrt(),Ellipsis,4)
ellipsis_range(AA(2).sqrt(),Ellipsis,RealField(200)(4))
ellipsis_range(QQbar(1/3),Ellipsis,4.0)
[parent(t) for t in ellipsis_range(s2,Ellipsis,RDF(4))[:2]]
[parent(t) for t in ellipsis_range(SR(1),Ellipsis,GF(7)(4))[:2]]
ellipsis_range(GF(7)(1),Ellipsis,4.0)
ellipsis_range(GF(7)(1),Ellipsis,RDF(4))
ellipsis_range(GF(7)(1),Ellipsis,AA(4))
ellipsis_range(GF(7)(1),Ellipsis,GF(7)(4))
[parent(t) for t in ellipsis_range(GF(7)(1),Ellipsis,CC(4))[:2]]
ellipsis_range(GF(7)(1),Ellipsis,CC(4))
[parent(t) for t in ellipsis_range(CC(1),Ellipsis,4)[:2]]
ellipsis_range(CC(1),Ellipsis,7/2)
[parent(t) for t in ellipsis_range(CC(1),Ellipsis,float(4))[:2]]
ellipsis_range(CC(1),Ellipsis,SR(4))
ellipsis_range(True,Ellipsis,RealField(200)(4))
[parent(t) for t in ellipsis_range(True,Ellipsis,float(4))[:2]]
[parent(t) for t in ellipsis_range(1,Ellipsis,4,step=RDF(0.3))[:2]]
[parent(t) for t in ellipsis_range(1,Ellipsis,4,step=CC(1))[:2]]
ellipsis_range(-9,Ellipsis,-7/3,Ellipsis,-5,1/3, step=-1)
ellipsis_range(1/2,-10,Ellipsis,-11,Ellipsis,4,Ellipsis,-1,2,10, step=2)
ellipsis_range(8,Ellipsis,-8,Ellipsis,-6,-10,1, step=1/2)
ellipsis_range(-7,2,Ellipsis,2,-3/2,Ellipsis,6,10/3,Ellipsis,-1/3,-7, step=1)
ellipsis_range(-6,2,Ellipsis,-12,Ellipsis,11, step=2)
ellipsis_range(-4/3,-6,Ellipsis,6)
list(islice(ellipsis_iter(-3,-7/2,Ellipsis,-5,2,6,Ellipsis,4, step=1), 40))
list(islice(ellipsis_iter(4,-9,Ellipsis,-3,Ellipsis,5,Ellipsis,-1, step=2), 40))
ellipsis_range(8,Ellipsis,1, step=1)
list(islice(ellipsis_iter(-7/3,0,Ellipsis,1,-7/3,-6,Ellipsis,-8, step=1/2), 40))
ellipsis_range(-7/2,-10,Ellipsis,-7/2,Ellipsis,6, step=2)
ellipsis_range(-9,9,Ellipsis,1,Ellipsis,9,6,Ellipsis,-6,0, step=-1)
list(islice(ellipsis_iter(0,-2/3,Ellipsis,-8, step=2), 40))
list(islice(ellipsis_iter(-3,Ellipsis,5,Ellipsis,-3/2,2,Ellipsis,2), 40))
ellipsis_range(0,Ellipsis,-12,Ellipsis,-11/2,-11/3,Ellipsis,-1,4,4, step=1)
ellipsis_range(-1,-12,Ellipsis,-4,-8/3,-12, step=-1)
list(islice(ellipsis_iter(-12,5,Ellipsis,-10, step=1), 40))
ellipsis_range(-3,3,Ellipsis,-10/3, step=-1)
ellipsis_range(2,3/2,Ellipsis,11/2,Ellipsis,-12)
ellipsis_range(11/2,2,Ellipsis,-12,Ellipsis,10,-1,Ellipsis,6)
list(islice(ellipsis_iter(11/2,2,Ellipsis,-12,Ellipsis,10,-1,Ellipsis,6), 40))
ellipsis_range(-5,Ellipsis,-1,-1,Ellipsis,-6,Ellipsis,-7/2, step=-1)
ellipsis_range(4,Ellipsis,12,-5, step=2)
ellipsis_range(4,6,Ellipsis,6,Ellipsis,7/3,10,-1, step=2)
ellipsis_range(8,Ellipsis,6)
list(islice(ellipsis_iter(0,7,Ellipsis,0,Ellipsis,-3, step=2), 40))
ellipsis_range(-6,7/3,Ellipsis,-5,Ellipsis,7,Ellipsis,1,12, step=1/2)
ellipsis_range(10,-7/2,Ellipsis,-3,6,3)
ellipsis_range(11,5/3,Ellipsis,1,7/3,0,Ellipsis,7,-1/3, step=2)
list(islice(ellipsis_iter(-4/3,-3/2,Ellipsis,-7, step=2), 40))
ellipsis_range(-11,4,Ellipsis,-1,-2,0,Ellipsis,8)
ellipsis_range(11/3,11/3,Ellipsis,-11/2,-7/3,0,Ellipsis,8, step=1)
ellipsis_range(4,Ellipsis,6,Ellipsis,-3,Ellipsis,7, step=-1)
ellipsis_range(-12,Ellipsis,1,Ellipsis,12, step=-1)
ellipsis_range(-8,Ellipsis,-2)
ellipsis_range(10,Ellipsis,5/2,-7/3,-3,Ellipsis,5,Ellipsis,-1,5/3, step=-1)
list(islice(ellipsis_iter(-4,1,Ellipsis,5,Ellipsis,-6,Ellipsis,-1, step=1/2), 40))
ellipsis_range(2,11/3,Ellipsis,-6,Ellipsis,-4/3, step=2)
ellipsis_range(4/3,3/2,Ellipsis,11, step=1/2)
ellipsis_range(2/3,-7,Ellipsis,-1/3, step=2)
ellipsis_range(-9/2,Ellipsis,2,3,Ellipsis,3,Ellipsis,4, step=2)
list(islice(ellipsis_iter(-8/3,-8,Ellipsis,-8), 40))
ellipsis_range(-8/3,-8/3,Ellipsis,9,Ellipsis,1,Ellipsis,-9/2, step=1)
ellipsis_range(-6,-10,Ellipsis,-1/3, step=1/2)
ellipsis_range(-7/2,2/3,Ellipsis,9,Ellipsis,-9,Ellipsis,-1/3,-7, step=2)
list(islice(ellipsis_iter(0,-3,Ellipsis,-11, step=-1), 40))
list(islice(ellipsis_iter(-8,Ellipsis,1, step=-1), 40))
ellipsis_range(4,Ellipsis,-7,Ellipsis,0,1,9,Ellipsis,-5/3, step=1)
ellipsis_range(-2/3,1,Ellipsis,11)
list(islice(ellipsis_iter(-3,Ellipsis,7/3,Ellipsis,-4), 40))
ellipsis_range(-3,-10/3,Ellipsis,5, step=2)
ellipsis_range(-2,-10,Ellipsis,-11,-3,-5,Ellipsis,-9,Ellipsis,-1, step=2)
ellipsis_range(-2,2,Ellipsis,7/3,3,Ellipsis,2/3,Ellipsis,-6,-3,1, step=2)
ellipsis_range(-8,-3,Ellipsis,3,3/2,-11/3)
list(islice(ellipsis_iter(-11,Ellipsis,2/3,5,Ellipsis,1/2, step=1), 40))
ellipsis_range(5/3,Ellipsis,0, step=2)
ellipsis_range(7,Ellipsis,7,12,-12,Ellipsis,-2,Ellipsis,-6)
list(islice(ellipsis_iter(-1,-6,Ellipsis,-5/3), 40))
list(islice(ellipsis_iter(-7,-7,Ellipsis,3, step=1/2), 40))
ellipsis_range(-1,Ellipsis,11/2)
ellipsis_range(6,-3,Ellipsis,1,Ellipsis,6, step=-1)
list(islice(ellipsis_iter(-4/3,-1/3,Ellipsis,7,5,-8,Ellipsis,11/3), 40))
ellipsis_range(-6,10,Ellipsis,-7/2,Ellipsis,5, step=-1)
ellipsis_range(-1/3,Ellipsis,-4/3,-1,2/3, step=2)
ellipsis_range(-10,-5,Ellipsis,9/2,Ellipsis,4/3, step=1)
ellipsis_range(-3,1,Ellipsis,-7,Ellipsis,1,-4,3)
ellipsis_range(-11,Ellipsis,-6)
ellipsis_range(-8,2,Ellipsis,-7,4,-12,Ellipsis,-4,Ellipsis,4/3,-4,2, step=1)
ellipsis_range(-2,Ellipsis,1/2,Ellipsis,11/3,Ellipsis,-9,-6, step=-1)
ellipsis_range(-3,Ellipsis,-3,-2,Ellipsis,7,Ellipsis,-3, step=1)
list(islice(ellipsis_iter(-11,Ellipsis,9), 40))
ellipsis_range(-4,Ellipsis,3, step=2)
list(islice(ellipsis_iter(-4,Ellipsis,3, step=2), 40))
list(islice(ellipsis_iter(-10,Ellipsis,0,Ellipsis,-5/3,Ellipsis,-3, step=1/2), 40))
list(islice(ellipsis_iter(-1,-9,Ellipsis,7), 40))
ellipsis_range(3,Ellipsis,8,1/3,1,Ellipsis,-10, step=-1)
list(islice(ellipsis_iter(3,Ellipsis,8,1/3,1,Ellipsis,-10, step=-1), 40))
ellipsis_range(-3,-7,Ellipsis,8/3,Ellipsis,0,11/2,Ellipsis,-1/3,1,-5/2, step=1/2)
ellipsis_range(-2,Ellipsis,-12,2,-4,Ellipsis,-2,-11/2, step=2)
ellipsis_range(3,8,Ellipsis,-9,Ellipsis,4,Ellipsis,-1, step=1/2)
list(islice(ellipsis_iter(4,Ellipsis,0,-4,-11,Ellipsis,-2, step=-1), 40))
ellipsis_range(-8/3,Ellipsis,-1,10,Ellipsis,-10,2,Ellipsis,-3,12, step=1)
ellipsis_range(9,-10,Ellipsis,0,3/2,0,Ellipsis,12, step=-1)
ellipsis_range(-7,1,Ellipsis,1,-11,-9/2,Ellipsis,8,-1,5, step=1/2)
ellipsis_range(8/3,Ellipsis,11,4,1/3,Ellipsis,10)
ellipsis_range(RealField(24)(-5.481),Ellipsis,RealField(24)(-14.973000452),step=RealField(24)(-0.452))
ellipsis_range(RealField(10)(-0.174),Ellipsis,RealField(10)(-1.231999471),step=RealField(10)(-0.529))
ellipsis_range(float(-5.031),Ellipsis,float(-12.819000354),step=float(-0.354))
ellipsis_range(RealField(53)(3.035),Ellipsis,RealField(53)(3.580000109),step=RealField(53)(0.109))
ellipsis_range(float(8.629),Ellipsis,float(17.889009260),step=float(0.463))
ellipsis_range(RealField(24)(1.532),Ellipsis,RealField(24)(1.771999040),step=RealField(24)(0.048))
ellipsis_range(RealField(10)(-7.967),Ellipsis,RealField(10)(-9.240999181),step=RealField(10)(-0.091))
ellipsis_range(float(-1.231),Ellipsis,float(-4.311000000),step=float(-0.550))
ellipsis_range(RealField(53)(4.376),Ellipsis,RealField(53)(4.156000220),step=RealField(53)(-0.011))
ellipsis_range(RealField(20)(2.599),Ellipsis,RealField(20)(-5.337000000),step=RealField(20)(-0.512))
ellipsis_range(RealField(53)(1.771),Ellipsis,RealField(53)(16.551000739),step=RealField(53)(0.739))
ellipsis_range(RealField(53)(-2.021),Ellipsis,RealField(53)(3.587000701),step=RealField(53)(0.701))
ellipsis_range(RDF(-0.166),Ellipsis,RDF(4.933994000),step=RDF(0.300))
ellipsis_range(RealField(24)(1.029),Ellipsis,RealField(24)(-0.726000000),step=RealField(24)(-0.135))
ellipsis_range(RealField(10)(-1.354),Ellipsis,RealField(10)(-1.501500000),step=RealField(10)(-0.295))
ellipsis_range(RealField(24)(-2.105),Ellipsis,RealField(24)(7.796500000),step=RealField(24)(0.483))
ellipsis_range(RealField(53)(-6.886),Ellipsis,RealField(53)(-7.995996670),step=RealField(53)(-0.370))
ellipsis_range(RealField(24)(-6.121),Ellipsis,RealField(24)(-2.975987420),step=RealField(24)(0.629))
ellipsis_range(RealField(24)(8.441),Ellipsis,RealField(24)(9.280500000),step=RealField(24)(0.115))
ellipsis_range(RealField(10)(-3.129),Ellipsis,RealField(10)(-2.424999936),step=RealField(10)(0.064))
ellipsis_range(RealField(20)(6.961),Ellipsis,RealField(20)(-0.806000863),step=RealField(20)(-0.863))
ellipsis_range(RDF(4.902),Ellipsis,RDF(-2.701200000),step=RDF(-0.432))
ellipsis_range(RealField(24)(3.522),Ellipsis,RealField(24)(10.045011860),step=RealField(24)(0.593))
ellipsis_range(RealField(20)(2.281),Ellipsis,RealField(20)(3.051500000),step=RealField(20)(0.335))
ellipsis_range(RealField(20)(-1.005),Ellipsis,RealField(20)(-5.115000000),step=RealField(20)(-0.137))
ellipsis_range(RealField(24)(-8.792),Ellipsis,RealField(24)(-13.423999228),step=RealField(24)(-0.772))
ellipsis_range(Fraction(0),Ellipsis,Fraction(3))
ellipsis_range(SR(0),Ellipsis,SR(2+1/10^5+1/10^9))
list(islice(ellipsis_iter(SR(0),Ellipsis,SR(2+1/10^5+1/10^9)), 40))
ellipsis_range(SR(0),Ellipsis,SR(2-1/10^5-1/10^9))
list(islice(ellipsis_iter(SR(0),Ellipsis,SR(2-1/10^5-1/10^9)), 40))
list(islice(ellipsis_iter(SR(0),Ellipsis,SR(2-1/10^5+1/10^9)), 40))
ellipsis_range(SR(0),Ellipsis,sqrt(2))
list(islice(ellipsis_iter(0,sqrt(2),Ellipsis,3*sqrt(2)), 40))
ellipsis_range(0,sqrt(2),Ellipsis,3*sqrt(2)+1/10^6)
list(islice(ellipsis_iter(0,sqrt(2),Ellipsis,3*sqrt(2)+1/10^6), 40))
ellipsis_range(0,sqrt(2),Ellipsis,3*sqrt(2)-1/10^6)
list(islice(ellipsis_iter(0,sqrt(2),Ellipsis,3*sqrt(2)-1/10^6), 40))
list(islice(ellipsis_iter(0,pi,Ellipsis,10^20*pi), 40))
list(islice(ellipsis_iter(pi,Ellipsis,10^20), 40))
ellipsis_range(pi,Ellipsis,-pi,step=-1)
list(islice(ellipsis_iter(pi,Ellipsis,-pi,step=-1), 40))
ellipsis_range(0,-pi,Ellipsis,-10)
list(islice(ellipsis_iter(0,-pi,Ellipsis,-10), 40))
ellipsis_range(1,Ellipsis,RR(4)+10^-5)
list(islice(ellipsis_iter(1,Ellipsis,RR(4)+10^-5), 40))
list(islice(ellipsis_iter(1,Ellipsis,CC(5),step=CC(1/2)), 40))
ellipsis_range(CC(0),Ellipsis,CC(3,1/10^9))
list(islice(ellipsis_iter(CC(0),Ellipsis,CC(3,1/10^9)), 40))
ellipsis_range(CC(1),Ellipsis,CC(RR('nan')))
list(islice(ellipsis_iter(CC(1),Ellipsis,CC(RR('nan'))), 40))
ellipsis_range(0,2/3,Ellipsis,4,1/2,Ellipsis,-1)
list(islice(ellipsis_iter(0,2/3,Ellipsis,4,1/2,Ellipsis,-1), 40))
list(islice(ellipsis_iter(1,Ellipsis,10^30,Ellipsis,2), 40))
ellipsis_range(2,Ellipsis,2+1/10^6,Ellipsis,4.0)
ellipsis_range(4.0,Ellipsis,4-1/10^6,Ellipsis,1,step=-1)
list(islice(ellipsis_iter(7,5,Ellipsis,1,4,4,Ellipsis,-1), 40))
ellipsis_range(s2,Ellipsis,3*s2,Ellipsis,7)
ellipsis_range(1,Ellipsis,s2,Ellipsis,s2+2)
ellipsis_range(AA(2).sqrt(),Ellipsis,AA(2).sqrt()+3-1/10^9)
list(islice(ellipsis_iter(AA(2).sqrt(),Ellipsis,AA(2).sqrt()+3-1/10^9), 40))
ellipsis_range(AA(2).sqrt(),Ellipsis,AA(2).sqrt()-1)
ellipsis_range(0,AA(2).sqrt(),Ellipsis,5*AA(2).sqrt())
ellipsis_range(GF(5)(3),GF(5)(2),Ellipsis,GF(5)(1))
ellipsis_range(GF(5)(3),Ellipsis,GF(5)(3),Ellipsis,GF(5)(1))
ellipsis_range('x',Ellipsis)
list(islice(ellipsis_iter('x',Ellipsis), 40))
ellipsis_range(1,'x',Ellipsis,4)
list(islice(ellipsis_iter(1,'x',Ellipsis,4), 40))
ellipsis_range(1,Ellipsis,3,'x',Ellipsis,4)
list(islice(ellipsis_iter(1,Ellipsis,3,'x',Ellipsis,4), 40))
list(islice(ellipsis_iter(RealField(200)(0),1/10,Ellipsis,1/2), 40))
list(islice(ellipsis_iter(10^30,Ellipsis,10^30+2), 40))
ellipsis_range(RR(10)^400,Ellipsis,RR(10)^400*2,step=RR(10)^400)
list(islice(ellipsis_iter(RR(10)^400,Ellipsis,RR(10)^400*2,step=RR(10)^400), 40))
ellipsis_range(1,Ellipsis,3,step=None)
""", E)

# srange, xsrange beside [a..b]
ask(r"""
srange(0, 1, 2, include_endpoint=True)
srange(0, 1, RDF(0.25))
ellipsis_range(0, Ellipsis, -7/3, step=RDF(0.25))
srange(0, float(2.5), RDF(0.25), include_endpoint=True)
srange(0, AA(2).sqrt(), 1/3)
srange(1, 1, pi/4, include_endpoint=True)
srange(1, 1/2, float(0.5), include_endpoint=True)
srange(1, 1/2, AA(2).sqrt()/4)
ellipsis_range(1, Ellipsis, -7/3, step=1/3)
ellipsis_range(1, Ellipsis, 7.25, step=2)
srange(1, float(2.5), 2, include_endpoint=True)
srange(1, float(2.5), -1/2, include_endpoint=True)
srange(1, AA(2).sqrt())
srange(1, SR(1), 0.1, include_endpoint=True)
srange(7, RDF(0.3), -1)
srange(-3, 7, -1/2, include_endpoint=True)
ellipsis_range(-3, Ellipsis, 7, step=-1/2)
ellipsis_range(-3, Ellipsis, 7, step=-0.7)
srange(-3, -3)
ellipsis_range(-3, Ellipsis, -3, step=float(0.5))
srange(-3, -7/3, include_endpoint=True)
ellipsis_range(-3, Ellipsis, 0.1, step=-0.7)
ellipsis_range(-3, Ellipsis, RDF(0.3), step=-0.7)
srange(-3, float(2.5), -1, include_endpoint=True)
srange(1/2, 0.1, float(0.5))
ellipsis_range(1/2, Ellipsis, 1.0, step=-1)
srange(1/2, 7.25)
srange(1/2, 7.25, include_endpoint=True)
ellipsis_range(1/2, Ellipsis, float(2.5))
srange(1/2, float(2.5), 1/3)
srange(1/2, float(2.5), -0.7, include_endpoint=True)
ellipsis_range(1/2, Ellipsis, AA(2).sqrt(), step=-0.7)
srange(1/2, AA(2).sqrt(), float(0.5), include_endpoint=True)
srange(1/2, pi, -1/2)
ellipsis_range(-7/3, Ellipsis, 7, step=-1)
srange(-7/3, 1/2, AA(2).sqrt()/4)
srange(-7/3, 1/2, AA(2).sqrt()/4, include_endpoint=True)
srange(-7/3, -7/3, RDF(0.25))
srange(-7/3, pi, -1/2, include_endpoint=True)
srange(0.1, 0, include_endpoint=True)
srange(0.1, 1, -1/2)
srange(0.1, 1, pi/4)
srange(0.1, -3, 0.1)
srange(0.1, -3, RDF(0.25))
ellipsis_range(0.1, Ellipsis, -7/3, step=float(0.5))
srange(0.1, 1.0)
ellipsis_range(0.1, Ellipsis, 1.0, step=2)
srange(0.1, RDF(0.3), float(0.5))
srange(0.1, float(2.5), 1/3)
ellipsis_range(0.1, Ellipsis, GF(7)(5), step=RDF(0.25))
srange(0.1, GF(7)(5), AA(2).sqrt()/4, include_endpoint=True)
srange(1.0, 0, 0, include_endpoint=True)
srange(1.0, 1, include_endpoint=True)
srange(1.0, 1, 2)
srange(1.0, -3, 1/3, include_endpoint=True)
srange(1.0, -3, 0)
ellipsis_range(1.0, Ellipsis, 1/2, step=0.1)
srange(1.0, 1.0, pi/4, include_endpoint=True)
ellipsis_range(1.0, Ellipsis, x+3, step=2)
srange(1.0, GF(7)(5), -1, include_endpoint=True)
ellipsis_range(7.25, Ellipsis, 7, step=-1)
ellipsis_range(7.25, Ellipsis, -3, step=-1/2)
srange(7.25, -7/3, 0.1, include_endpoint=True)
srange(7.25, 0.1, 1/3, include_endpoint=True)
srange(7.25, 0.1, -0.7, include_endpoint=True)
ellipsis_range(7.25, Ellipsis, 0.1, step=pi/4)
srange(7.25, 1.0, float(0.5))
ellipsis_range(7.25, Ellipsis, R200(1)/3, step=pi/4)
srange(7.25, RDF(0.3), AA(2).sqrt()/4, include_endpoint=True)
ellipsis_range(7.25, Ellipsis, int(2), step=float(0.5))
srange(7.25, float(2.5), 1/3, include_endpoint=True)
srange(7.25, float(2.5), AA(2).sqrt()/4, include_endpoint=True)
srange(7.25, AA(2).sqrt(), 2, include_endpoint=True)
srange(R200(1)/3, 1, pi/4, include_endpoint=True)
ellipsis_range(R200(1)/3, Ellipsis, 1.0, step=pi/4)
srange(R200(1)/3, float(2.5), -1, include_endpoint=True)
ellipsis_range(R200(1)/3, Ellipsis, float(2.5), step=-1)
ellipsis_range(RDF(0.3), Ellipsis, 0, step=float(0.5))
srange(RDF(0.3), 0, pi/4)
ellipsis_range(RDF(0.3), Ellipsis, 1, step=pi/4)
ellipsis_range(RDF(0.3), Ellipsis, -3, step=RDF(0.25))
ellipsis_range(RDF(0.3), Ellipsis, 1/2)
srange(RDF(0.3), 1/2, 2, include_endpoint=True)
srange(RDF(0.3), -7/3, 0, include_endpoint=True)
srange(RDF(0.3), 0.1, pi/4, include_endpoint=True)
ellipsis_range(RDF(0.3), Ellipsis, 1.0)
ellipsis_range(RDF(0.3), Ellipsis, 7.25, step=pi/4)
srange(RDF(0.3), float(2.5), RDF(0.25), include_endpoint=True)
ellipsis_range(RDF(0.3), Ellipsis, AA(2).sqrt(), step=RDF(0.25))
srange(RDF(0.3), SR(1), float(0.5))
ellipsis_range(int(2), Ellipsis, -3, step=0.1)
ellipsis_range(int(2), Ellipsis, 1/2, step=-1)
ellipsis_range(int(2), Ellipsis, 0.1, step=1/3)
ellipsis_range(int(2), Ellipsis, 1.0, step=AA(2).sqrt()/4)
srange(int(2), int(2), -0.7, include_endpoint=True)
srange(int(2), float(2.5), -1/2)
srange(int(2), x, float(0.5))
srange(float(2.5), 0, RDF(0.25))
srange(float(2.5), 1, -1/2)
ellipsis_range(float(2.5), Ellipsis, 7, step=RDF(0.25))
ellipsis_range(float(2.5), Ellipsis, 1/2, step=RDF(0.25))
ellipsis_range(float(2.5), Ellipsis, -7/3, step=1/3)
srange(float(2.5), -7/3, 0.1, include_endpoint=True)
srange(float(2.5), -7/3, -0.7)
srange(float(2.5), 0.1, float(0.5))
srange(float(2.5), 7.25, -1/2, include_endpoint=True)
ellipsis_range(float(2.5), Ellipsis, pi, step=-1/2)
srange(float(2.5), GF(7)(5), -1)
srange(AA(2).sqrt(), 0, float(0.5), include_endpoint=True)
ellipsis_range(AA(2).sqrt(), Ellipsis, 1.0, step=float(0.5))
ellipsis_range(AA(2).sqrt(), Ellipsis, R200(1)/3, step=-1)
srange(SR(1), 0, 1/3, include_endpoint=True)
ellipsis_range(SR(1), Ellipsis, 0, step=RDF(0.25))
ellipsis_range(SR(1), Ellipsis, 1, step=-1)
srange(SR(1), 1, pi/4)
srange(SR(1), 7)
ellipsis_range(SR(1), Ellipsis, -3, step=-1)
srange(SR(1), -3, float(0.5))
srange(SR(1), -7/3, RDF(0.25))
srange(SR(1), 0.1, pi/4)
ellipsis_range(SR(1), Ellipsis, 1.0, step=RDF(0.25))
srange(SR(1), 7.25, 2, include_endpoint=True)
ellipsis_range(SR(1), Ellipsis, R200(1)/3, step=-1)
srange(SR(1), SR(1), pi/4, include_endpoint=True)
ellipsis_range(SR(1), Ellipsis, x, step=pi/4)
srange(pi, 1.0, 2, include_endpoint=True)
srange(pi, RDF(0.3), -1/2)
srange(pi, RDF(0.3), 0.1, include_endpoint=True)
srange(pi, int(2), include_endpoint=True)
srange(pi, SR(1), RDF(0.25))
srange(pi, SR(1), float(0.5))
srange(x, R200(1)/3, 2)
srange(x, x+3, 2, include_endpoint=True)
ellipsis_range(x+3, Ellipsis, 1.0)
srange(x+3, float(2.5), -1/2)
ellipsis_range(x+3, Ellipsis, x+3, step=RDF(0.25))
srange(GF(7)(5), 7.25, -0.7, include_endpoint=True)
srange(GF(7)(5), int(2), include_endpoint=True)
ellipsis_range(GF(7)(5), Ellipsis, x+3, step=-0.7)
srange(0, 7/2, include_endpoint=True, endpoint_tolerance=0.1)
srange(0, 3.3, include_endpoint=True, endpoint_tolerance=0.4)
srange(0, 3.0005, include_endpoint=True, endpoint_tolerance=1)
srange(0, 0.3, include_endpoint=False, endpoint_tolerance=1/1000)
srange(0, 2.95, include_endpoint=False, endpoint_tolerance=1e-20)
srange(1, 10, universe=RDF)
""", E)

# conversions, tolerances, infinite and undefined ends
ask(r"""
[0.1,0.2..0.4]
ellipsis_range(0.1,0.2,D,0.4)
srange(0.1,0.4,0.1,include_endpoint=True)
srange(0.1,0.4,1/10)
srange(0.1,0.41,0.1)
list((0.1,0.2..0.4))
len([0.1,0.2..0.4])
srange(0.1,0.5,0.1)
srange(True,False)
srange(False,True,include_endpoint=True)
ellipsis_range(False,D,True,step=True)
xs(1,RDF('inf'))
srange(0,1,float('inf'))
srange(0,1,RDF('inf'),include_endpoint=True)
srange(0,1,RealField(200)('inf'),include_endpoint=True)
ellipsis_range(1,D,5,D,8,step=RR('inf'))
it(1,2,D,5,step=float('inf'))
srange(RDF('inf'),1)
srange(0,3,endpoint_tolerance=oo)
srange(0,3.0,endpoint_tolerance=None)
ellipsis_range(1,D,3,RR('inf'))
len(ellipsis_range(1.0,D,QQbar(3)))
srange(1,float(3),AA(1))
srange(1,RealField(100)(3),AA(1))
srange(1,RealField(100)(3),QQbar(1))
[parent(t) for t in srange(1,RealField(100)(3),AA(1))]
ellipsis_range(O7(1),D,5)
ellipsis_range(CyclotomicField(5).gen(),D,CyclotomicField(5).gen()+2)
ellipsis_range(ZZ['t'].gen(),D,ZZ['t'].gen()+3)
srange(0,ZZ['t'](3),include_endpoint=True)
srange(ZZ['t'](3))
srange(0,ZZ['t'](-2))
srange(ZZ['t'].gen(),ZZ['t'].gen()-1)
srange(QQ['t'](3),0,-1)
srange(QQ['t'](3))
srange(0,QQ['t'](5),QQ['t'](2))
srange(QQ['t'].gen(),QQ['t'].gen()-1)
ellipsis_range(GF(5)['t'].gen(),D,GF(5)['t'].gen()+3)
srange(0,GF(5)['t'](3),include_endpoint=True)
srange(GF(5)['t'](3),0,-1)
srange(0,7/2,GF(5)['t'](1))
srange(0,GF(5)['t'].gen(),3)
srange(0,GF(5)['t'](5),GF(5)['t'](2))
srange(GF(5)['t'].gen(),GF(5)['t'].gen()-1)
srange(0,GF(9,'a')['t'](3),include_endpoint=True)
srange(GF(9,'a')['t'](3),0,-1)
srange(Zmod(6)['t'](3),0,-1)
srange(0,Zmod(6)['t'](5),Zmod(6)['t'](2))
srange(0,3,RR['t'].gen())
srange(0,RDF['t'](3),include_endpoint=True)
srange(0,5,RealField(200)['t'](0))
srange(0,SR['t'](5),SR['t'](2))
srange(0,AA['t'](3),include_endpoint=True)
srange(AA['t'](3))
srange(0,3*AA['t'].gen(),AA['t'].gen())
srange(AA['t'].gen(),AA['t'].gen()-1)
ellipsis_range(QQbar['t'].gen(),D,QQbar['t'].gen()+3)
srange(0,QQbar['t'](-2))
srange(0,QuadraticField(2,'d')['t'](3))
srange(0,7/2,QuadraticField(2,'d')['t'](1))
srange(0,3*QuadraticField(2,'d')['t'].gen(),QuadraticField(2,'d')['t'].gen())
srange(0,3,QuadraticField(2,'d')['t'].gen())
srange(0,QuadraticField(-1,'i')['t'](3),include_endpoint=True)
srange(0,QuadraticField(-1,'i')['t'](-2))
srange(0,QuadraticField(-1,'i')['t'].gen(),3)
srange(0,QuadraticField(-1,'i')['t'](4),QuadraticField(-1,'i')['t'](2))
srange(QuadraticField(-1,'i')['t'].gen(),QuadraticField(-1,'i')['t'].gen()-1)
ellipsis_range(NumberField(x^3-2,'b')['t'].gen(),D,NumberField(x^3-2,'b')['t'].gen()+3)
srange(0,NumberField(x^3-2,'b')['t'](3))
srange(0,NumberField(x^3-2,'b')['t'](3),include_endpoint=True)
srange(0,7/2,NumberField(x^3-2,'b')['t'](1))
srange(0,NumberField(x^3-2,'b')['t'](5),NumberField(x^3-2,'b')['t'](2))
srange(NumberField(x^3-2,'b')['t'].gen(),NumberField(x^3-2,'b')['t'].gen()-1)
srange(QQ['s']['t'](3))
srange(0,7/2,QQ['s']['t'](1))
srange(0,QQ['s']['t'](4),QQ['s']['t'](2))
srange(GF(5)['s']['t'](3),0,-1)
srange(0,GF(5)['s']['t'](5),GF(5)['s']['t'](2))
srange(0,GF(5)['s']['t'](4),GF(5)['s']['t'](2))
srange(Zp(3)['t'](3),0,-1)
srange(0,Zp(3)['t'](-2))
ellipsis_range(Qp(3)['t'].gen(),D,Qp(3)['t'].gen()+3)
srange(ZZ['s']['t'](3),0,-1)
srange(0,7/2,ZZ['s']['t'](1))
srange(0,3,ZZ['s']['t'].gen())
srange(0,ZZ['s']['t'](4),ZZ['s']['t'](2))
ellipsis_range(QQ['s'].fraction_field()['t'].gen(),D,QQ['s'].fraction_field()['t'].gen()+3)
srange(0,QQ['s'].fraction_field()['t'](3),include_endpoint=True)
srange(0,QQ['s'].fraction_field()['t'](4),QQ['s'].fraction_field()['t'](2))
srange(QQ['s'].fraction_field()['t'].gen(),QQ['s'].fraction_field()['t'].gen()-1)
ellipsis_range(QQ['x,y'].gen(0),D,QQ['x,y'].gen(0)+3)
srange(0,QQ['x,y'](3))
srange(0,3*ZZ['x,y'].gen(0),ZZ['x,y'].gen(0))
srange(0,GF(5)['x,y'](3))
srange(0,7/2,GF(5)['x,y'](1))
srange(0,QQ['x'].fraction_field()(3))
srange(0,3*QQ['x'].fraction_field().gen(0),QQ['x'].fraction_field().gen(0))
srange(0,PowerSeriesRing(ZZ,'t')(3))
srange(0,AA(2).sqrt()*QQ['t'].gen(),QQ['t'].gen())
srange(0,AA['t'](AA(2).sqrt()))
ellipsis_range(1,D,ZZ['t'](4))
srange(0,GF(9,'a')['t'].gen()*2,GF(9,'a')['t'].gen())
ellipsis_range(-3,D,-1,oo)
ellipsis_range(SR(1),D,5,oo)
ellipsis_range(AA(1),D,5,oo)
ellipsis_range(1,D,3,D,oo)
srange(GF(7)(1),oo)
srange(I,oo)
srange(QQbar(1),oo)
srange(0,pi,endpoint_tolerance=-0.5)
srange(0,3.0,-1,endpoint_tolerance=-3.5)
srange(0,3.0,endpoint_tolerance=True)
srange(0*t,t^2+1,0*t+(t))
srange(0*t,2*t^2+t,0*t+(t^2) ,include_endpoint=True)
srange(0*t,-2*t+1,0*t+(t) ,include_endpoint=True)
srange(0*t,-t,0*t+(t^2))
srange(0*t,-t,0*t+(3))
srange(0*t,-t,0*t+(3) ,include_endpoint=True)
srange(0*t,t+5,0*t+(3))
srange(0*t,5,0*t+(t+1) ,include_endpoint=True)
srange(0*t,2*t+3,0*t+(t+1))
srange(0*t,5,0*t+(3))
srange(0*t,-5,0*t+(3))
srange(0*t,-5,0*t+(3) ,include_endpoint=True)
srange(0*t,0,0*t+(t))
srange(0*t,3*t+3,0*t+(t) ,include_endpoint=True)
srange(0*q,q+1,0*q+(q^2))
srange(0*q,-q,0*q+(q^2))
srange(0*q,q+5,0*q+(3))
srange(0*q,5,0*q+(q+1))
srange(0*q,5,0*q+(q+1) ,include_endpoint=True)
srange(0*q,2*q+2,0*q+(q+1))
srange(0*q,2*q+2,0*q+(q+1) ,include_endpoint=True)
srange(0*q,0,0*q+(q))
srange(0*q,3*q+3,0*q+(q) ,include_endpoint=True)
srange(0*g,2*g^2+g,0*g+(g^2) ,include_endpoint=True)
srange(0*g,-2*g+1,0*g+(g) ,include_endpoint=True)
srange(0*g,g+1,0*g+(g^2))
srange(0*g,-g,0*g+(g^2))
srange(0*g,5*g,0*g+(3))
srange(0*g,2*g+2,0*g+(g+1) ,include_endpoint=True)
srange(0*g,4*g+4,0*g+(2*g+2) ,include_endpoint=True)
srange(0*g,-5,0*g+(3) ,include_endpoint=True)
srange(0*g,0,0*g+(g) ,include_endpoint=True)
srange(0*g,3*g+3,0*g+(g) ,include_endpoint=True)
srange(0*a,3*a+1,0*a+(a))
srange(0*a,3*a+1,0*a+(a) ,include_endpoint=True)
srange(0*a,a^2+1,0*a+(a) ,include_endpoint=True)
srange(0*a,a,0*a+(a+1) ,include_endpoint=True)
srange(0*a,a+1,0*a+(a^2))
srange(0*a,-a,0*a+(a^2) ,include_endpoint=True)
srange(0*a,a+5,0*a+(3) ,include_endpoint=True)
srange(0*a,2*a+3,0*a+(a+1))
srange(0*a,2*a+3,0*a+(a+1) ,include_endpoint=True)
srange(0*a,3*a+3,0*a+(a))
srange(0*a,3*a+3,0*a+(a) ,include_endpoint=True)
srange(CC(0,1),CC(3,1))
srange(ComplexField(20)(1),4)
srange(vector([1,1]),vector([3,3]),vector([1,1]))
srange(3,None,2)
ellipsis_range(1,D,5.0,D,5.000001)
ellipsis_range(1.0,D,1.000001,D,1)
ellipsis_range(1,D,5,D,8,step=10.0^5)
ellipsis_range(oi,D,oi+2)
ellipsis_range(Oi(1),D,Oi(3))
srange(oi,3)
srange(Oi(0),Oi(3))
srange(1,Oi(7/1),Oi(2))
ellipsis_range(o3,D,o3+2)
ellipsis_range(g5,D,5)
ellipsis_range(O2(1),D,o2)
srange(0,4.5,endpoint_tolerance=-0.25)
srange(0,4.875,endpoint_tolerance=-0.25)
srange(0,-0.875,endpoint_tolerance=-1)
srange(0,SR(9/2),endpoint_tolerance=-0.75)
srange(0,RealField(200)(4),endpoint_tolerance=-2)
srange(4.0,0,-1,endpoint_tolerance=-2)
srange(True,True,True,include_endpoint=True)
srange(False,1,True)
ellipsis_range(u,D,u+2)
ellipsis_range(0,u,D,3*u)
ellipsis_range(0,s*u,D,3*s*u)
ellipsis_range(0,s,D,3*s)
ellipsis_range(0,1/2,D,QQ['t'](2))
srange(CC(1),4,1/2)
ellipsis_range(0,D,AA(2).sqrt()*3)
srange(SR(1),oo)
srange(0,oo,1/2)
ellipsis_range(pi,D,I)
ellipsis_range(I*pi,D,3)
""", E)

# I, real and complex fields of several precisions, polynomials, infinity
ask(r"""
ellipsis_range(0,1,2,3,z,oo)
srange(CC(0),3+3*I,1+I)
srange(I,I+3)
[1..3,I,oo]
[1..3,1.5,I]
srange(I,I+3,1)
[1,pi]
[1/2,oo]
[1/2,pi]
srange(I,I+3,1.5)
[1.5,I,oo]
srange(float(1.5),float(1.5)+3*I,I)
[float(1.5),pi]
[RDF(1.5),I,oo]
[R20(1.5),I]
[0..2,R20(1.5),oo]
[CC(1),I]
srange(CC(1),pi*CC(1),CC(1))
[CDF(1),CDF(1)+I..CDF(1)+3*I]
[C80(1)..I]
srange(C80(1),pi*C80(1),C80(1))
[QQbar(1),I,oo]
[0..2,QQbar(1),I,pi]
srange(0,AA(1),I)
[I,AA(2).sqrt()]
[AA(2).sqrt()..AA(2).sqrt()+2,oo]
[I,QQbar(2).sqrt()]
[s2..s2+2,oo]
[0..2,ci,I,pi]
srange(0,x,I)
[0..2,x,oo]
[I,pi]
[pi..I]
[0..2,SR(1),I,pi]
[I,SR(1.5)]
[0..2,SR(1.5),oo]
srange(SR(1.5),pi*SR(1.5),SR(1.5))
srange(GF(5)(1),GF(5)(1)+3+3*I,1+I)
srange(0,GF(5)(1),I)
srange(GF(5)(1),pi*GF(5)(1),GF(5)(1))
[GF(5)(1),I,oo]
[0..2,GF(5)(1),I,pi]
[I,GF(7)(1)]
[GF(7)(1),oo]
srange(0,Zmod(8)(1),I)
[w,I]
srange(0,w,I)
srange(I,I+3,g)
[y..y+2,oo]
[0..2,y,oo]
srange(0,CC['t'].gen(),I)
srange(RIF(1),pi*RIF(1),RIF(1))
[int(1)*1.0,oo]
[int(1)*1.0,I,oo]
[complex(1,0),pi]
[True,I]
srange(0,True,I)
[0..2,True,I,pi]
[ZZ['t'](1),oo]
[ZZ['t'](1),pi]
[0..2,QQ['s']['t'].gen(),oo]
srange(QQ['t'].gen()/1,pi*QQ['t'].gen()/1,QQ['t'].gen()/1)
srange(RR(1)*x,RR(1)*x+3+3*I,1+I)
[0..2,RR(1)*x,oo]
[Zp(5)(1),2*Zp(5)(1)..3*Zp(5)(1),oo]
[1.5,z,I]
[float(1.5),1,I]
[RDF(1.5),float(1.5),I]
[RDF(1.5),CDF(1),I]
[R200(1.5),1,I]
[R20(1.5),C20(1),I]
[CC(1),z,I]
[CDF(1),R20(1.5),I]
[CDF(1),QQbar(1),I]
[C80(1),AA(1),I]
[C20(1),CDF(1),I]
[C20(1),QQbar(1),I]
[QQbar(1),CDF(1),I]
[QQbar(1),AA(1),I]
[AA(1),1,I]
[AA(1),1.5,I]
[AA(1),R20(1.5),I]
[AA(1),CDF(1),I]
[AA(1),C20(1),I]
[AA(1),z,I]
[z,AA(1),I]
srange(CC(0),R200(3),R20(1))
srange(CC(0),RDF(3),C20(1))
srange(CDF(0),3.0,1)
srange(CDF(0),3.0,R20(1))
srange(CDF(0),R20(3),float(1))
srange(CDF(0),float(3),1.0)
srange(CDF(0),CDF(3),float(1))
srange(C80(0),R200(3),RDF(1))
srange(C80(0),RDF(3),float(1))
srange(C80(0),float(3),R200(1))
srange(C80(0),C80(3),R20(1))
srange(C80(0),CDF(3),R200(1))
srange(C20(0),3,float(1))
srange(C20(0),R20(3),C20(1))
srange(C20(0),R200(3),C20(1))
srange(C20(0),CDF(3),1.0)
srange(C20(0),CDF(3),C20(1))
ellipsis_range(I,1.5,1.5)
ellipsis_range(I,1.5,float(1.5))
ellipsis_range(1.5,D,R200(1.5),I)
ellipsis_range(1.5,I,D,CDF(1))
ellipsis_range(1.5,D,C80(1))
ellipsis_range(1.5,D,C20(1),I)
srange(1.5,C200(1),I)
srange(float(1.5),R20(1.5),I)
ellipsis_range(float(1.5),I,D,C80(1))
ellipsis_range(I,float(1.5),C20(1))
ellipsis_range(I,RDF(1.5),float(1.5))
ellipsis_range(RDF(1.5),I,D,RDF(1.5))
ellipsis_range(RDF(1.5),D,R20(1.5),I)
srange(RDF(1.5),CDF(1),I)
ellipsis_range(R200(1.5),D,1.5)
srange(R200(1.5),1.5,I)
srange(R200(1.5),RDF(1.5),I)
srange(R200(1.5),R200(1.5),I)
ellipsis_range(R200(1.5),D,CC(1),I)
ellipsis_range(R200(1.5),D,CDF(1))
ellipsis_range(I,R200(1.5),C200(1))
ellipsis_range(R20(1.5),D,RDF(1.5),I)
ellipsis_range(I,R20(1.5),RDF(1.5))
ellipsis_range(CC(1),I,D,RDF(1.5))
srange(CC(1),R20(1.5),I)
ellipsis_range(CC(1),D,CDF(1),I)
srange(CC(1),CDF(1),I)
ellipsis_range(CDF(1),I,D,RDF(1.5))
ellipsis_range(I,CDF(1),R200(1.5))
ellipsis_range(CDF(1),D,C200(1))
ellipsis_range(C80(1),D,1.5,I)
ellipsis_range(C80(1),D,RDF(1.5))
ellipsis_range(C80(1),I,D,RDF(1.5))
srange(C80(1),R200(1.5),I)
ellipsis_range(I,C80(1),CC(1))
ellipsis_range(C80(1),D,C20(1))
ellipsis_range(I,C20(1),float(1.5))
ellipsis_range(I,C20(1),R200(1.5))
ellipsis_range(C20(1),D,CC(1),I)
ellipsis_range(C200(1),I,D,1.5)
ellipsis_range(C200(1),I,D,float(1.5))
ellipsis_range(C200(1),I,D,R200(1.5))
srange(C200(1),C80(1),I)
ellipsis_range(C200(1),D,C20(1))
ellipsis_range(CC(1),float(1.5),1.5)
ellipsis_range(RDF(1.5),CC(1),CDF(1))
ellipsis_range(1.5,CC(1),C80(1))
ellipsis_range(CC(1),R20(1.5),1.5)
ellipsis_range(CDF(1),CC(1),RDF(1.5))
ellipsis_range(CC(1),CDF(1),C80(1))
ellipsis_range(CDF(1),CC(1),C80(1))
ellipsis_range(CDF(1),CC(1),C200(1))
ellipsis_range(CC(1),C80(1),1.5)
ellipsis_range(C80(1),CC(1),1.5)
ellipsis_range(CC(1),C80(1),C200(1))
ellipsis_range(C80(1),CC(1),C200(1))
ellipsis_range(CDF(1),float(1.5),CDF(1))
ellipsis_range(float(1.5),CDF(1),C200(1))
ellipsis_range(CDF(1),R20(1.5),CDF(1))
ellipsis_range(CDF(1),R20(1.5),C200(1))
ellipsis_range(float(1.5),C80(1),RDF(1.5))
ellipsis_range(float(1.5),C80(1),CDF(1))
ellipsis_range(float(1.5),C80(1),C80(1))
ellipsis_range(C80(1),1.5,C80(1))
ellipsis_range(C80(1),R20(1.5),1.5)
ellipsis_range(R20(1.5),C80(1),1.5)
ellipsis_range(float(1.5),C20(1),1.5)
ellipsis_range(C20(1),float(1.5),C80(1))
ellipsis_range(C20(1),float(1.5),C200(1))
ellipsis_range(CDF(1),C20(1),RDF(1.5))
ellipsis_range(C20(1),CDF(1),1.5)
ellipsis_range(CDF(1),C20(1),1.5)
ellipsis_range(CDF(1),C20(1),C80(1))
ellipsis_range(CC(1),C20(1),1.5)
ellipsis_range(C20(1),CC(1),C200(1))
ellipsis_range(QQbar(1),R200(1.5),I)
ellipsis_range(I,QQbar(1),R20(1.5))
ellipsis_range(AA(1),float(1.5))
ellipsis_range(I,AA(1),CC(1))
ellipsis_range(AA(1),CDF(1))
ellipsis_range(I,AA(2).sqrt(),float(1.5))
ellipsis_range(AA(2).sqrt(),R200(1.5))
ellipsis_range(AA(2).sqrt(),R20(1.5),I)
ellipsis_range(s2,R200(1.5))
ellipsis_range(I,s2,R20(1.5))
ellipsis_range(ci,1.5)
ellipsis_range(I,ci,CDF(1))
ellipsis_range(float(1.5),e3)
ellipsis_range(R200(1.5),e3,I)
ellipsis_range(I,e3,CC(1))
ellipsis_range(CC(1),e3)
ellipsis_range(b,R20(1.5),I)
ellipsis_range(I,b,CDF(1))
ellipsis_range(CC(1),D,7/2,oo)
ellipsis_range(CC(1),D,oo)
srange(0,pi*x,x)
srange(CC(0),3*I,1.0*I)
""", E3)

# polynomials over polynomials and in several variables beside symbols
ask(r"""
list(xsrange(w,pi*w,w))
list(ellipsis_iter(w,2*w,D,pi*w))
srange(0,pi*w,w)
srange(w,w+3,SR(1))
[w,pi]
ellipsis_range(1,D,3,w,sqrt(2))
srange(w,sqrt(2)*3*w,w)
srange(w,3*w+0*x,w)
ellipsis_range(1,D,3,w,pi,oo)
ellipsis_range(w,I)
srange(s,s+3,SR(1))
ellipsis_range(s,pi)
ellipsis_range(pi,s)
srange(s,x*s,x)
ellipsis_range(1,D,3,s,pi,oo)
list(xsrange(s0,pi*s0,s0))
ellipsis_range(s0,pi)
ellipsis_range(pi,s0)
srange(s0,x*s0,x)
ellipsis_range(1,D,3,s0,oo)
srange(s0,s0+3+pi-pi,1)
srange(y,y+3,1)
srange(y,x*y,x)
srange(y,3*y+0*x,y)
ellipsis_range(y,1.5,x)
ellipsis_range(y,CC(1),x)
srange(y,y+3+pi-pi,1)
srange(v,pi*v,v)
list(xsrange(v,pi*v,v))
srange(v,v+3,SR(1))
ellipsis_range(pi,v)
ellipsis_range(1,D,3,v,x)
srange(v,x*v,x)
srange(v,3*v+0*x,v)
ellipsis_range(v,1.5,x)
ellipsis_range(1,D,3,v,pi,oo)
srange(m,pi*m,m)
list(xsrange(m,pi*m,m))
list(ellipsis_iter(m,2*m,D,pi*m))
ellipsis_range(pi,m)
ellipsis_range(m,D,m+2,pi)
srange(m,sqrt(2)*3*m,m)
srange(m,x*m,x)
ellipsis_range(m,1.5,x)
ellipsis_range(1,D,3,m,pi,oo)
ellipsis_range(m,I)
srange(m,m+3+pi-pi,1)
srange(q,pi*q,q)
list(ellipsis_iter(q,2*q,D,pi*q))
srange(q,q+3,SR(1))
srange(q,q+3,1)
ellipsis_range(1,D,3,q,sqrt(2))
srange(q,3*q+0*x,q)
srange(u,x*u,x)
[p,pi]
ellipsis_range(p,pi)
ellipsis_range(1,D,3,p,pi)
ellipsis_range(1,D,3,p,x)
ellipsis_range(1,D,3,p,sqrt(2))
srange(p,3*p+0*x,p)
ellipsis_range(p,CC(1),x)
srange(a,pi*a,a)
[a,2*a..pi*a]
srange(a,a+3,1)
ellipsis_range(pi,a)
ellipsis_range(a,D,a+2,pi)
ellipsis_range(1,D,3,a,sqrt(2))
ellipsis_range(a,1.5,x)
ellipsis_range(a,I)
srange(a,a+3+pi-pi,1)
[b,2*b..pi*b]
list(xsrange(b,pi*b,b))
ellipsis_range(b,D,b+2,pi)
ellipsis_range(1,D,3,b,pi)
ellipsis_range(1,D,3,b,sqrt(2))
srange(b,sqrt(2)*3*b,b)
srange(b,x*b,x)
ellipsis_range(1,D,3,b,oo)
ellipsis_range(1,D,3,k,pi)
srange(k,x*k,x)
srange(k,3*k+0*x,k)
ellipsis_range(k,CC(1),x)
ellipsis_range(1,D,3,k,pi,oo)
srange(g,pi*g,g)
[g,2*g..pi*g]
list(xsrange(g,pi*g,g))
list(ellipsis_iter(g,2*g,D,pi*g))
srange(0,pi*g,g)
ellipsis_range(g,pi)
ellipsis_range(g,D,g+2,pi)
ellipsis_range(1,D,3,g,pi)
ellipsis_range(1,D,3,g,sqrt(2))
srange(g,sqrt(2)*3*g,g)
srange(g,3*g+0*x,g)
ellipsis_range(g,CC(1),x)
ellipsis_range(1,D,3,g,oo)
ellipsis_range(w,y,pi)
ellipsis_range(w,s0,pi)
srange(w+s0,pi*(w+s0),w+s0)
srange(w,(pi+1)*w,w)
""", E5)

# more kinds of numbers: precisions, tolerances, infinite ends, zero polynomials, I beside complex numbers
E6=dict(E,n2=NumberField(x^2-2,'n2',embedding=1.4).gen(),s2=AA(2).sqrt(),r=RR['t'].gen(),z6=Zmod(6)['t'].gen(),y=QQ['x,y'].gen(1),w=QQ['s']['t'].gen(),F=RealField(200),
        R20=RealField(20),R400=RealField(400),C80=ComplexField(80),Fr=E['Fraction'],pf=float,NaN=RR('nan'),inf=float('inf'),complex=complex,parent=parent,str=str,
        it=lambda *a,**k: list(islice(ellipsis_iter(*a,**k),6)),xs=lambda *a,**k: list(islice(xsrange(*a,**k),6)))
ask(r"""
len(srange(0,F(5/4),endpoint_tolerance=F(1/4)-F(2)^(-100)))
srange(0,1.0e-400,endpoint_tolerance=1.0e-350)
list(xsrange(0,1.0e-400,endpoint_tolerance=1.0e-350))
srange(0,1.0,endpoint_tolerance=1.0e400)
[parent(v)==QQ['t'] for v in [0*t,q..3*q]]
srange(0*q,3*t+1,t)
srange(t,t+3,1,coerce=False)
srange(0,ZZ['t'](5),2,coerce=False)
srange(pi,oo,pi)
[pi,2*pi..oo]
srange(I,oo,I)
srange(x,oo,x)
srange(t,oo,t)
srange(0,3*I,I,endpoint_tolerance=None)
srange(0,5*I,I,include_endpoint=True,endpoint_tolerance=None)
srange(0,2000001/1000000*I,I)
srange(vector([0,0]),vector([2,4]),vector([1,3]))
srange(0,3.0,endpoint_tolerance=RIF(0.1))
srange(0,oo,CC(1))
srange(0,oo,SR(1))
srange(0,oo,t)
[I,CC(2,1)..CC(6,1)]
[parent(v)==CC for v in [I,CC(2,1)..CC(6,1)]]
[I,CDF(2,1)..CDF(6,1)]
[parent(v)==CDF for v in [I,CDF(2,1)..CDF(6,1)]]
[CC(1,1),I..CC(-3,1)]
[I,CC(2,1)..CC(2,1),1/2]
it(I,CC(2,1),D,CC(6,1))
[2*I,CC(0,3)..CC(0,6)]
[I..CC(3,1)]
srange(oo,0,-1)
[-oo..1]
[oo..5]
srange(0,oo,oo)
[oo,5..1]
srange(2,1,oo)
[1,-oo..5]
it(2.5,0.001,D)
""", E6)
ask(r"""
srange(0,1.0e-400,endpoint_tolerance=1.0e-350)
srange(0,2.9,endpoint_tolerance=1/10)
srange(0,3.0,endpoint_tolerance=-F(1/2))
[(0*t),1,3/2,5]
[-1,(0*t)..2]
srange((0*q),(0*q),q)
[(0*q),q..3*q,oo]
[(0*g),1/2]
[-1..(0*g),5]
[(0*y)..3]
[-1,(0*y)..2]
[1..3,(0*w)]
[(0*q),t..3*t,oo]
[1..3,(0*z6)]
[(0*z6),z6..3*z6,oo]
srange(QQ(0),3*(1/2),(1/2))
[RR(0),RR(0)]
srange((-RR(0)),3*1.5+1,1.5)
[-1,(-RR(0))..2]
[F(0)..3]
it(F(0),F(1.5),D)
[1..3,SR(0),x]
srange(AA(0),3)
[-1..AA(0),5]
srange(CC(0),3*CC(1.5),CC(1.5))
srange(CC(0),CC(0),CC(1.5),include_endpoint=True)
[CC(0),CC(0)]
[CC(0),1/2]
it(CC(0),D)
srange(3,Zmod(6)(0),-1)
srange(Zmod(6)(0),Zmod(6)(0),Zmod(6)(5))
[(0*I),1/2]
srange(RIF(0),RIF(0),RIF(3/2))
srange(1,3,1,coerce=False)
srange(1.5,5*1.5,RR(1),coerce=False)
srange(0,RDF(1.5),1,coerce=False)
srange(1/2,3*RDF(1.5),RDF(1.5),coerce=False)
srange(0,F(1.5),1,coerce=False)
srange(0,3,F(1.5),coerce=False)
srange(t,t+3,1/2,coerce=False)
srange(s2,3,1,coerce=False)
srange(0,3*CC(1),CC(1),coerce=False)
srange(1/2,3*CDF(1),CDF(1),coerce=False)
srange(0,3,QQbar(1),coerce=False)
srange(0,ZZ['t'](1),1,coerce=False)
xs(0,3*ZZ['t'](1),ZZ['t'](1),coerce=False)
srange(0.0,3*QQ['t'](1/2),QQ['t'](1/2),coerce=False)
xs(0,3*a,a,coerce=False)
srange(t,q+3,1,coerce=False)
srange((0),(0),-oo)
it(t,oo,D)
srange(-oo,t,t)
[q,2*q..oo]
srange(q,q,-oo)
it(-oo,q,D)
srange(oo,-oo,1.5)
[1,-oo..s2]
srange(CC(0,1),CC(0,1),oo)
srange(CC(0,1),2*CC(0,1),-oo)
srange(oo,CDF(1),CDF(1))
[1,-oo..CDF(1)]
srange(QQbar(1),oo,QQbar(1))
srange(QQbar(1),-oo)
it(QQbar(I),-oo,D)
[(2+I),oo..5]
srange((0*t),(0*t),oo)
srange(ZZ['t'](1),ZZ['t'](1),oo)
srange(oo,-oo,ZZ['t'](1))
srange(ZZ['t'](1),-oo,ZZ['t'](1))
srange(ZZ['t'](1),-oo)
it(ZZ['t'](1),-oo,D)
it(oo,sqrt(2),D)
[oo..y]
srange(w,oo)
srange(w,w,-oo)
srange(2*w,w,-oo)
srange(None,-oo,-oo)
srange((x^2+1),-oo)
srange(0,oo,oo)
srange(x,oo,2*x)
srange(0,oo,-pi)
srange(pi,oo,I)
srange(0,3*I,I,endpoint_tolerance=None)
srange(0,3*t,t,endpoint_tolerance=1/3)
srange(0,3,1/2,endpoint_tolerance=oo)
srange(0,3*I,I,endpoint_tolerance=RR('nan'))
srange(0,3*pi,pi,endpoint_tolerance=RR('nan'))
srange(0,(2000001/1000000)*x,x)
[0,I..(5/2)*I]
srange(1+I,1+I+(5/2)*(2+I),2+I)
[I..I+(5/2)]
srange(0,(200001/100000)*pi,pi)
srange(I,I+(199999/100000),1)
srange(I,I+(199999/100000))
srange(SR(0),SR((0)))
[I..I+(0)]
srange(0,(0)*I*pi,I*pi)
[(CC(2,1)),(I)..(CC(2,1))-4]
[(CC(2,1)),(1+I)..(CC(2,1))-4]
[(I/2),(CC(2,1))..3*(CC(2,1))-2*(I/2)]
it((I/2),(CC(2,1)),D)
[(I+pi),1,(CC(2,1))..(CC(2,1))+4]
[(I+pi),(CC(2,1))]
it((1+I),(CC(2,1/2)),D)
[(1+I),(CDF(2,1))..3*(CDF(2,1))-2*(1+I)]
[(1+I)..(CDF(2,1))]
[(I),(C80(2,1))..(C80(2,1))+4]
[(2*I),(C80(2,1))]
[(pi),(C80(2,1))..(C80(2,1))+4,step=1]
it((I),(CC(3)),D,(CC(3))+4)
[1,(2*I),(CC(3))..(CC(3))+4,1/2]
[(I+pi),(CC(3))..(CC(3))+4,step=1]
[(CC(0,3)),(I)..3*(I)-2*(CC(0,3))]
[(2*I),(CC(0,3))..(CC(0,3)),1/2]
[(I),1,(I+1.5)..(I+1.5)+4]
[(I),(I+1.5)]
[(pi),(I+1.5)..(I+1.5),1/2]
[(pi),(I+1.5)]
[(pi),(I+1.5)..(I+1.5)+4,step=1]
it((I+pi),(I+1.5),D,(I+1.5)+4)
[(pi),(2+I)..(2+I),1/2]
[(pi),1,(2+I)..(2+I)+4]
[(1.5),(pi)..(1.5)-4]
[I,CDF(2,1)..CDF(6,1)]
[I,QQbar(2+I)..CC(6,1)]
srange(vector([0.0,0]),vector([2,4]),vector([1,2]))
it(2.5,0.001,D,step=-1)
srange(2.5,-7,0.001-2.5)
srange(0,F(3)-F(1/10)-F(2)^-56,endpoint_tolerance=RDF(0.1),include_endpoint=True)[-1]==3-F(1/10)-F(2)^-56
srange(0,F(3)-F(1/10)+F(2)^-120,endpoint_tolerance=RDF(0.1),include_endpoint=True)[-1]==3-F(1/10)+F(2)^-120
len(srange(0,F(3)-F(1/10)+F(2)^-120,endpoint_tolerance=F(1/10)))
len(srange(0,F(3)-F(1/10)-F(2)^-200,endpoint_tolerance=F(1/10)))
srange(0,F(3)-F(1/10)-F(2)^-200,endpoint_tolerance=F(1/10),include_endpoint=True)[-1]==3-F(1/10)-F(2)^-200
len(srange(0,F(3)+F(1/10^5)+F(2)^-150,1,include_endpoint=True,endpoint_tolerance=0.00001))
it((pi),1,oo,D)
[(I),1,2..oo]
[(CC(1)),oo..5]
[(CC(1))..0,step=oo]
[(t),1,oo..5]
srange(1/2,5,oo,include_endpoint=True)
[-s2..-1/2,step=oo]
ellipsis_range((pi),(s2))
it((pi),D,(s2)*10)
[(pi)..(s2)*3,step=(pi)]
srange((pi^2),(s2),1)
[(pi^2),(s2)..2]
srange((1),(s2)*10,1)
srange((s2),(sqrt(2))*9,(s2))
it((SR(1)),D,(s2)*10)
[1..3,(log(5)),(s2)]
it((s2),D,(-1)*3)
[(-1)..(s2)*3,step=(-1)]
[(s2)..(pi/4)*3]
ellipsis_range((pi/4),(s2))
[(0)..(s2)*3,step=(0)]
srange((0),2*(s2),(0),include_endpoint=True)
srange((AA(3)),(SR(1)),1)
[(log(5))..(log(5))+3,(AA(3))]
srange((1/7),(AA(3))*7,(AA(3)))
[(-1),(AA(3))..2]
[(pi)..(AA(3).sqrt())*3,step=(pi)]
[1..3,(pi^2),(AA(3).sqrt())]
it((AA(3).sqrt()),D,(pi^2)*3)
ellipsis_range((1),(AA(3).sqrt()))
[(1)..(AA(3).sqrt())*3,step=(1)]
srange((SR(1)),(AA(3).sqrt())*7,(AA(3).sqrt()))
srange((SR(1)),1/7,(AA(3).sqrt()))
[1..3,(SR(1)),(AA(3).sqrt())]
it((SR(1)),D,(AA(3).sqrt())*10)
srange((log(5)),1/7,(AA(3).sqrt()))
[(1/7)..(AA(3).sqrt()),oo]
[1..3,(0),(AA(3).sqrt())]
srange((SR(1)),(SR(1))+4,(QQbar(2).sqrt()))
srange((SR(1)),0,-(QQbar(2).sqrt()))
[(SR(1)),(QQbar(2).sqrt())..2]
[(SR(5))..(QQbar(2).sqrt())*3,step=(SR(5))]
srange((log(5)),(QQbar(2).sqrt()),1)
it((QQbar(2).sqrt()),D,(pi/4)*3)
srange((QQbar(-2).sqrt()),(0)*9,(QQbar(-2).sqrt()))
it((0),D,step=(QQbar(-2).sqrt()))
srange((pi),(n2)*7,(n2))
[(pi),(n2)..2]
srange((pi^2),(n2)*10,1)
[(pi^2)..(n2)*3,step=(pi^2)]
[(n2)..(sqrt(2))*3]
[1..3,(sqrt(2)),(n2)]
[(SR(1))..(n2)*3,step=(SR(1))]
[(SR(1))..(n2),oo]
[(log(5))..(n2),oo]
srange((1/7),(1/7)+4,(n2))
[(1/7)..(1/7)+3,(n2)]
srange((-1),(n2),1)
it((n2),D,(-1)*3)
it((n2),D,step=(-1))
srange((0),0,-(n2))
[(0)..(n2)*3,step=(0)]
srange((SR(5)),0,-(AA(2).sqrt()*5))
it((SR(5)),D,(AA(2).sqrt()*5)*10)
srange((x),(x)+4,(AA(2).sqrt()*5))
srange((log(5)),0,-(AA(2).sqrt()*5))
[1..3,(1/7),(AA(2).sqrt()*5)]
srange((-1),(AA(2).sqrt()*5),1)
[(0)..(AA(2).sqrt()*5)*10]
[(pi^2)..(AA(1/2)),oo]
srange((1),(AA(1/2))*10,1)
srange((1),(AA(1/2))*7,(AA(1/2)))
ellipsis_range((SR(5)),(AA(1/2)))
srange((SR(5)),2*(AA(1/2)),(SR(5)),include_endpoint=True)
[(SR(5))..(AA(1/2)),oo]
[(AA(1/2))..(log(5))*3]
[(pi/4)..(AA(1/2)),oo]
srange((0),1/7,(AA(1/2)))
[(SR(5))..(QQbar(I))*3,step=(SR(5))]
ellipsis_range((x),(QQbar(I)))
[(1/7)..(1/7)+3,(QQbar(I))]
srange((0),(0)+4,(QQbar(I)))
srange(0,pi*I,pi)
[x,I,I+1..I+(1999999/1000000)]
[0,I..(2)*I,-oo]
it(vector([0,0]),vector([1,2]),D)
[(3*t),(1)]
srange((3*pi),x,(3*pi))
srange((CC(0)),(s2),(1),coerce=False)
srange(((x-x)),(True),(CDF(0)),endpoint_tolerance=0*t)
it((CDF(1.5)),D,step=(1+I))
srange(oo,(0.0),(5))
it((QQbar(0)),s2,D)
srange((-pi),pi,(-pi))
[(CC(0))..I,I..I]
srange(q,(RR(0)),(RR(0)))
it(t,w,D)
srange((-2),(RR(0)),(0*q),include_endpoint=True)
it(w,(-oo),D)
srange((-2),(2))
srange((t+1),(-RR(0)),(q),include_endpoint=True)
it(t,D,step=t)
[(F(0)),(3)..((x-x))]
[x,(0*t)..(0),(2)]
[oo,x..(-oo),(2)]
srange(I,y)
it((AA(0)),D,step=(0))
[(-pi)..(4),(-pi)]
srange((2.5),(CC(0)),(2.5))
[(0*t)..(3*x)]
[(QQ(0))..(CC(0)),(1/2)..(1/2)]
it((F(1/3)),(2),D)
[y,(0*t),s2]
srange((1/2),(x),(SR(0)),coerce=False)
it(y,D,step=(t+1))
it((0*t),q,D,(0))
[(1.5),(t+1)..(-pi)]
it((1/3),D,(1/3),(2),D,(0.5))
srange((4*I),(pf(0)),y)
[(4*I),(0*g)]
srange((CDF(0)),((x-x)),w)
[(ZZ['t'](2)),(0*t)..(-pi),(1+I)]
[(CC(0)),(1/2)]
[(1/2)..(QQ(0))]
it((t+1),D,step=False)
srange((2.5),I,(CC(3)))
it((CC(0,1)),D,((x-x)),(CC(0,1)),D,(RDF(0)))
it((4*t),(4*t),D,t)
[(1),(AA(0)),(0*I)]
it((1/2),(3),D,(1/2))
[(-oo)..(2)]
srange((-1),(3),(1/2),endpoint_tolerance=3)
[(1/2)..s2]
srange((0.5),(2),(0.5),endpoint_tolerance=2)
[(1.5)..(CDF(0)),g]
it((0),D,step=False)
srange((3*q+1),(3*q+1))
it((-pi),D,(5*t),(2),D,(5*t))
[(3),(3)..(4*t),(2*t)]
[s2,(1/2),(3)]
srange((QQ(0)),(1/2),(-1))
[(-1.5)..(1.5),(RR(0))..(1.5)]
srange(t,(CC(0)),w)
it((3*w),(3*w),D)
srange((s2),(pi),(4*s2),coerce=False)
srange((0),(0),(5),endpoint_tolerance=5)
srange(I,1+I,-oo)
[0,I..2000001/1000000*I,GF(7)(1)]
srange(x,(3*pi))
it((0*w),D,(0*w),pi,D,(0*w))
[(0*I)..(1+I),step=(1+I)]
[(AA(0))..(AA(0))]
[x,(2)]
[(pf(1.5))..(0*y),(3)..(3*t)]
it((2),True,D)
[(pf(0))..(SR(0)),step=(1/2)]
srange((-pi),(4),(-pi),include_endpoint=True)
it((2),D,(2),(1.5),D,(RR(0)))
srange((0*t),(3),(4*t))
srange((RDF(0)),(-pi),(CC(0)),endpoint_tolerance=CC(0,1))
[(1/2)..(CC(0)),step=(CC(0))]
it((-1),D,(0.0),(-1),D,oo)
[(CC(1.5)),(0),s2]
[(0*t),(4*t),(3)]
[(SR(0)),(4)]
srange((QQ(0)),s2,(0))
[oo..(1)]
srange((CC(0)),(CC(3)),(CC(0)))
it((F(1/3)),D,step=(0.5))
it((-2),pi,D)
[(0*t)..(SR(2)),q]
it((1),(CC(0,1)),D,s2)
it((pf(0)),x,D,(F(0)))
[(CDF(1.5)),(RDF(1.5)),(GF(7)(0))]
[(3),(3)..(3),(1/2)]
srange((0*I),(CC(0,3)),(I),coerce=False)
[(RDF(1.5)),(0*q)..(0*g),pi]
[(3*w),t]
it((2),(1+I),D)
srange((-2),(pf(0)))
it((RR(0)),D,step=(-1.5))
[(RDF(1.5)),(4*I)..(RR(0))]
srange((SR(0)),oo,(0))
[s2,(4*s2)..(3),(4*s2)]
[(4*I),(CC(0,3))..(4*I)]
[(QQ(0))..(-1),step=(3)]
[(-t)..(-t),(2*t)..(2*t)]
it((0*t),(2*t),D)
it((SR(0)),(-1),D)
[(2)..(1),s2..(3*x)]
[(SR(2))..y,True..(F(1.5))]
srange((3*q+1),(2),(q),coerce=False)
[(2),(4*I)]
srange((2*q),(ZZ['t'](2)),(F(1/3)),coerce=False)
[(1/3)..(2),step=(F(1/3))]
[((x-x))..(0*I)]
srange((2),t,(RDF(1.5)))
it(g,D,step=(0*t))
srange((2.5),(CC(3)),(CC(0)))
srange((2),(2),(oo),endpoint_tolerance=2)
[(AA(0))..s2,step=(1/2)]
[(2)..(2),step=(CC(0,3))]
srange((2),(CC(0)),(CDF(1.5)),include_endpoint=True)
[(1/3)..(t+1),step=(F(1/3))]
[(0.5),(1/3)..(1/3),(F(0))]
[(4*s2),(AA(0))]
srange((3),(-1),(-1))
srange((1.5),(1.5),(4.5),coerce=False)
[(-pi)..((x-x)),step=q]
srange((3),(QQbar(0)))
it((1/2),D,(QQ(0)),(QQ(0)),D,(1/2))
it(pi,False,D)
srange(0*t,5*t+-5,-2)
srange(0*t,2*t+-5,-3)
srange(0*t,0*t+-4,1)
srange(0*t,0*t+-5,2*t)
srange(0*t,1*t+3,2*t)
srange(0*t,-1*t+-5,2*t)
srange(0*t,-1*t+7,2*t)
srange(0*t,1*t+3,-2*t)
srange(0*t,0*t+3,3*t+1)
srange(0*t,1*t+3,3*t+1)
srange(0*t,-t^2-7*t-5,-2)
srange(0*t,t^2+7*t,2*t)
it((2),I,D)
[(1/2),(QQ(0))..(-1)]
it((1+I),(0*q),D)
[(RR(0)),(-1.5)..(4.5)]
[(3)..(4*s2),(3)]
[(-1.5)..(2),True]
it(g,(0.0),D)
srange((CC(1.5)),(CC(1.5)))
srange(I,(CDF(0)),(ZZ['t'](2)))
srange((1/3),(1/3),(F(0)))
srange((-oo),(QQbar(0)),(RDF(0)),coerce=False)
srange((2*t),(t),(4*t),include_endpoint=True)
[t..(GF(7)(0)),step=(1.5)]
[(RR(0)),y]
srange(g,s2,(CDF(1.5)))
[(3*t),(0*I),(1.5)]
[x,(0*t)..(-oo)]
[(QQ(0)),(3)]
[pi..(-pi),(4)..(SR(0))]
[(3)..(3),(1/2)]
it((0.0),D,(0.0),(SR(0)),D,(0.0))
[(1.5)..(CDF(1.5)),step=(GF(7)(0))]
[(4.5)..(-1.5),(1.5)..(RR(0))]
srange((CC(3)),(1/2),(2.5),coerce=False)
it((AA(0)),D,(RR(0)),(1.5),D,(RR(0)))
srange((0),(SR(0)),(5))
srange((2),(4*I),(I),include_endpoint=True)
srange((-t),(3),(-t),include_endpoint=True)
[(pf(0)),(-2),(pf(0))]
it((0*y),(1/2),D)
[(4*s2)..s2,s2]
[(SR(2))..(0),(CC(1.5))]
srange((4*I),(-1.5))
[(0.0)..False,(pf(1.5))]
it((0.0),D,(0.0),(0),D,(5))
srange((1/3),(F(0)))
[(CC(0))..(1/2)]
[(t+1)..(RDF(1.5)),((x-x))]
it((SR(2)),(CC(0)),D)
[(3),(4*s2),(AA(0))]
srange((0*q),(1.5),(3*t),endpoint_tolerance=-RR(0))
it((pf(1.5)),(-oo),D,(F(1.5)))
[(1),(0*g),(ZZ['t'](2))]
srange((F(1.5)),oo,(RDF(1.5)))
[pi,q..(RDF(1.5))]
[(2.5)..(1/2),I..I]
srange((3),(3),(AA(0)))
[(RR(0))..(2)]
srange((CC(0)),(CC(0)),(2.5),coerce=False)
srange((0*w),(t),(2),coerce=False)
srange((SR(0)),(-1),(SR(0)))
srange((ZZ['t'](2)),(QQbar(0)),(1.5))
[(1/3),(2)..(1/3),(F(1/3))]
[pi..pi,(4)]
it((3),(-2),D)
[(2),(2)..(0*w)]
[(4*I),(3*t),y]
[(2),(3*w),(QQ(0))]
srange((2),(0.5),(0.5),endpoint_tolerance=0.5)
[(pf(1.5)),False..(pf(0)),g]
[(0)..(-oo),step=False]
srange((4*I),(CC(0)),(QQbar(0)))
[(2*q),(0*y)]
srange((F(0)),(0.5),(1/3),endpoint_tolerance=1/3)
[True..(3),(-t)..t]
[(F(1/3)),(2)..(0.5)]
[(2)..(4.5)]
it((AA(0)),(QQ(0)),D)
[(2),g,oo]
it((-oo),D,(1),(0*t),D,(-1.5))
srange((1.5),(-1.5),(2))
[(1.5),(-1.5)]
[(-1.5)..(RR(0))]
srange((oo),(0*g),(CC(0)),include_endpoint=True)
srange(I,(SR(0)),(0))
it((0),D,step=(0*t))
srange((SR(0)),(CDF(0)))
it(x,D,step=(4))
srange((2),(-oo),(2))
[CDF(1.5),2..8,x]
[pi,CC(0)..-9]
[C80(1.5),SR(1)..4]
""", E6)
