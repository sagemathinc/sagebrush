# rewritten from public sources: Sage 10.10 printed answers, Python Data model §§3.2.2 and 3.3.1
import sys, operator
sys.tracebacklimit = 0

def attempt(fn):
    try:
        return str(fn())
    except Exception as e:
        return type(e).__name__ + ' ' + str(e)

def row(a,b):
    ops = (operator.eq,operator.ne,operator.lt,operator.le,operator.gt,operator.ge)
    def pos(x):
        return 'a' if x is a else 'b' if x is b else '?'
    results = [attempt(lambda: op(a,b)) for op in ops]
    results += [attempt(lambda: ''.join(pos(x) for x in sorted([a,b]))),
                attempt(lambda: pos(min(a,b))), attempt(lambda: pos(max(a,b)))]
    return ','.join(results)

def pair(label,a,b):
    print(label, row(a,b), '|', row(b,a))

def hashes(label,a,b):
    print('hash',label,attempt(lambda: bool(a == b) and hash(a) == hash(b)))

def display(v):
    f = factor(v)
    return (str(f),str(latex(f)),list(f),f.unit(),parent(f.unit()),f.value(),parent(f.value()),
            hash(f)==hash((f.unit(),tuple(f))), f==factor(v), hash(f)==hash(factor(v)))

def exercise():
    x = ZZ['x'].gen()
    q = QQ['x'].gen()
    z = GF(5)['x'].gen()
    y = ZZ['y'].gen()
    K = GF(9,'v')
    v = K.gen()
    w = K['x'].gen()
    r = AA(2).sqrt()
    i = QQbar(-1).sqrt()
    A = NumberField(q^2-2,'a',embedding=r)
    a = A.gen()
    b = NumberField(q^2-2,'b',embedding=-r).gen()
    c = NumberField(q^2-2,'c',embedding=RR(2).sqrt()).gen()
    d = NumberField(q^3-2,'d',embedding=RR(2)^(1/3)).gen()
    h = NumberField(q^2-8,'h',embedding=RR(8).sqrt()).gen()
    u = NumberField(q^2-2,'u').gen()
    H = ComplexField(100)
    L = ComplexField(24)
    for p in [5,65537]:
        pair('prime',GF(p)(1),-1)
        pair('residue',GF(p)(-1),Zmod(2*p)(p-1))
        hashes('prime',GF(p)(1),GF(p)(p+1))
    for F in [K,GF(2^16,'e'),GF(251^2,'e'),GF(257^2,'e'),GF(3^11,'e'),GF(9,'e',impl='pari_ffelt')]:
        g = F.gen()
        pair('digits',g+1,2*g)
        pair('degree',g+2,g^2)
        pair('subfield',g,GF(F.characteristic())(1))
        hashes('extension',g+1,F(1)+g)
    pair('constant first',GF(3^11,'t')([0,2,1]),GF(3^11,'t')([1,0,1]))
    pair('mod extension',v,Zmod(6)(2))
    pair('prefix',GF(4).gen(),GF(8).gen())
    pair('prefix tie',GF(4).gen(),GF(16).gen()^5)
    pair('named',v,GF(9,'w').gen())
    pair('named constant',K(1),GF(9)(1))
    pair('characteristic',GF(5)(1),GF(7)(1))
    pair('QQ',K(1),QQ(1))
    pair('finite AA',GF(5)(1),AA(1))
    pair('finite float',v,CC(1))
    for C in [CC,CDF,H,L]:
        pair('complex real',C(-2,200),C(1))
        pair('complex imag',C(2,-1),C(2,2))
        pair('complex scalar',C(1,-1),1)
        pair('complex tie',C(1/3),1/3)
        pair('infinity',C(RR('-inf')),C(RR('+inf')))
        hashes('complex',C(-0.0,0),C(0,-0.0))
        hashes('complex',C(1,2),C(1)+C(0,2))
    pair('precise',H(1+2^-60),1)
    pair('coarser',H(1+2^-60),CC(1))
    pair('double',H(1,1+2^-60),CDF(1,1))
    pair('rounded integer',CC(2^70),2^70+1)
    pair('rounded root',a,CC(r))
    pair('algebraic real',r,3/2)
    pair('algebraic complex',QQbar(r)+i,r)
    pair('imaginary',-i,i)
    pair('opposite',a,-b)
    pair('sign',b,0)
    pair('generator change',h,2*c)
    pair('exact fields',a,NumberField(q^2-3,'s',embedding=AA(3).sqrt()).gen())
    pair('floating fields',c,d)
    pair('unembedded',u,r)
    print('signs',a.sign(),b.sign(),A(0).sign())
    hashes('field',a^2,A(2))
    hashes('AA',r,r+AA(0))
    hashes('QQbar',i,QQbar(-1).sqrt())
    for B in [ZZ,QQ,GF(5),K,Zmod(6),RR,RDF,CC,CDF,H,A,AA,QQbar]:
        P = B['t']
        t = P.gen()
        pair('zero',P(0),P(-1))
        pair('negative',P(0),-t)
        pair('degree',t^2,2*t+3)
        pair('tie',t+1,P([1,1]))
        pair('lower',t^3+t,t^3+1)
        pair('constant',t,1)
        hashes('poly',t+1,P([1,1]))
    for B in [RR,RDF,CC,CDF,H]:
        hashes('zero poly',B['x']([-0.0]),B['x']([0.0]))
        hashes('zero scalar',B(-0.0),B(0.0))
    pair('complex poly',CC['x']([CC(0,-1),1]),CC['x']([CC(0,1),1]))
    pair('algebraic poly',AA['x']([r,1]),QQbar['x']([r+i,1]))
    pair('extension poly',w+v,w+2)
    pair('modular poly',Zmod(12)['x']([7,6]),Zmod(6)['x'](1))
    pair('trim',5*x+1,z^0)
    pair('trim negative',5*x+1,GF(5)(2))
    pair('variables',x,y)
    pair('constants',x^0,y^0)
    pair('bases',q,z)
    pair('tower',x,ZZ['x']['y'].gen())
    pair('sparse',x^3+1,PolynomialRing(ZZ,'x',sparse=True)([1,0,0,1]))
    t = SR['t'].gen()
    s = var('s')
    pair('symbolic',t,t+s)
    pair('symbolic integer',t,t+1)
    pair('real nan',RR['x']([RR("NaN"),1]),RR['x']([0,1]))
    for item in [x,v,CC(1),r,a]:
        pair('None',item,None)
    pair('value',factor(8),factor(6))
    pair('negative value',factor(-12),factor(-2))
    pair('rational value',factor(-12/5),factor(-2/3))
    pair('unit',factor(2*x),factor(2*q))
    pair('factors',factor(x^2+1),factor(z^2+1))
    pair('factor equal',factor(12),factor(ZZ['x'](12)))
    pair('factor error',factor(x),factor(y))
    pair('unfactored',factor(2),2)
    pair('factor None',factor(2),None)
    pair('factor versus polynomial',factor(q),q)
    pair('factor versus rational',factor(2/3),QQ(1))
    pair('prime None',GF(5)(1),None)
    pair('modular scalar',q,GF(5)(1))
    pair('polynomial over AA',A['x'](a),AA['x'](r))
    pair('embedded polynomial',A['x'](a),RR['x'](r))
    pair('mixed exact',AA(1/2),RDF(1/2))
    pair('complex algebraic',QQbar(1/2)+i,CDF(1/2,1))
    pair('nan alias',RR['x']([RR("NaN"),1]),RR['x']([RR("NaN"),1]))
    pair('halfway',L(1),1+2^-24)
    pair('halfway even',L(1+2^-22),1+3*2^-24)
    pair('lower precision',L(1),RealField(100)(1+2^-40))
    hashes('tower',ZZ['x']['y']([x,1]),ZZ['x']['y'].gen()+x)
    hashes('SR',t+1,t+1)
    hashes('mod',Zmod(6)(1),Zmod(6)(7))
    for value in [1,-1,-12,-9/10,-1/1024,QQ(12),ZZ['x'](-12),-12*x,x+1,2*x+1,
                  (x-1)^12,x^2*(x-1)*(x+1),(2*x+1)*(x+20),q/2+1/2,(q+1/2)^2,
                  QQ['x'](12),2*z+2,GF(5)['x'](3),(w+v)*(w+1),v*w]:
        print('display',attempt(lambda: display(value)))
    for value in [0,QQ(0),0*x,0*q,0*z,0*w,Zmod(6)['x'].gen()]:
        print('error',attempt(lambda: factor(value)))
    for seq in [[],[x],[x+1,x,-x],[CC(1),CDF(1),H(1+2^-60)],[factor(8),factor(6),factor(-2)]]:
        print('sequence',attempt(lambda: sorted(seq)),attempt(lambda: min(seq)),attempt(lambda: max(seq)))
    pair('scalar reduction',5*x+1,GF(5)(1))
    pair('polynomial widening',RR['x']([1,1]),CC['x']([CC(1,1),1]))
    pair('AA polynomial meet',A['x']([a,1]),NumberField(q^2-3,'p',embedding=AA(3).sqrt())['x']([1,1]))
    pair('field constants',c^0,d^0)
    pair('different quadratic',c,NumberField(q^2-3,'e',embedding=RR(3).sqrt()).gen())
    pair('embedded scalar',a,1/2)
    pair('extension arithmetic',GF(2^4,'f',impl='ntl').gen()+1,GF(2^4,'f',impl='ntl').gen())
    pair('binary digits',GF(2^16,'n').gen()+1,GF(2^16,'n').gen()^2)
    pair('same object',a,a)
    pair('same polynomial',x,x)
    for value in [q+1/2,-q,-2*x-2,1/1024,(w+v)^2,(-z)^3*(z+1)]:
        print('display',attempt(lambda: display(value)))
    for B in (ZZ,QQ,GF(5),K,A,AA,QQbar):
        hashes('scalar',B(0),B(1)-B(1))
try:
    exercise()
except Exception as e:
    print('FATAL',type(e).__name__,str(e))

def second_round():
    q=QQ['q'].gen()
    a=NumberField(q^2-3,'a').gen()
    y=var('y')
    print('quadratic',attempt(lambda:(a>1,2>a,(-a).sign(),abs(a),a.floor())))
    print('relation',attempt(lambda:(CC(2)<y,q(y)<y+1,y==q)))
    print('rational',attempt(lambda:(AA(1/3)>RR(1/3),QQbar(1/3)==CC(1/3),QQ(1/3)==RR(1/3))))
    print('range',attempt(lambda:(AA(1)<RR(2)^10000000,AA(1)>RR(2)^-10000000,QQbar(2^4096)>CDF(1))))
    print('fields',attempt(lambda:QuadraticField(3,'g').gen()==CyclotomicField(12).gen()+CyclotomicField(12).gen()^-1))
    w=Qp(7,4)['w'].gen()
    print('padic',attempt(lambda:(w+1<w+2,w^2+w<w^2)))
    u,v=PolynomialRing(GF(7),'u,v').gens()
    print('finite',attempt(lambda:(u*(u+2*v)*(u+v)).factor()))
    F=Factorization([(-q,2),(q+1,1)],sort=False)
    print('powers',attempt(lambda:(F^2,~F,F*F,latex(F))))
    print('split',attempt(lambda:(AA['q'].gen()^2+1).factor()))
try:
    second_round()
except Exception as e:
    print('FATAL',type(e).__name__,str(e))
