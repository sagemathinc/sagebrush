# An element of an order beside numbers, polynomials, series, matrices and rings answers as the field's element does,
# but for its parent (Sage 10.10 refuses some that the field takes).
import operator
x=polygen(QQ,'x'); K.<s>=QuadraticField(5); O=K.ring_of_integers(); N.<b>=NumberField(x^3-2); ON=N.ring_of_integers(); C=CyclotomicField(5); OC=C.ring_of_integers()
X=QQ['x,y'].gen(0)
P=[('int',3),('QQ',1/2),('rr',1.5),('RDF',RDF(2)),('CC',CC(1,1)),('float',float(2)),('AA',AA(5).sqrt()),('QQbar',QQbar(-1).sqrt()),('SR',sqrt(5)),('SRx',SR.var('z')),('x',x),('zx',ZZ['x'].gen()),('Kx',K['x'].gen()),('Kxc',K['x'](s)),('Ny',N['y'].gen()),('xy',X),('Kxy',K['u,v'].gen(0)),('frac',1/x),('Kfrac',1/K['x'].gen()),('quo',x.parent().quotient(x^2-5,'w').gen()),('quo3',x.parent().quotient(x^3-2,'w').gen()),('gf',GF(5)(2)),('gf9',GF(9,'g').gen()),('m6',Zmod(6)(2)),('ser',QQ[['t']].gen()),('Kser',K[['t']].gen()),('mat',matrix([[1,2],[3,4]])),('matK',matrix([[s,1],[0,1]])),('matRR',matrix([[1.5,1],[0,1]])),('matx',matrix([[x,1],[0,1]])),('vec',vector([1,2])),('vecK',vector([s,1])),('K',s+1),('N',b),('C',C.gen()),('O',O(s)),('ON',ON(b)),('RIF',RIF(2)),('padic',Qp(5)(3)),('gfx',GF(5)['x'].gen()),('list',[1,2]),('str','1'),('None',None),('Rrel',K.extension(polygen(K,'t')^2-3,'e').gen())]
R=[('ZZ',ZZ),('QQ',QQ),('RR',RR),('CC',CC),('AA',AA),('QQbar',QQbar),('SR',SR),('K',K),('N',N),('C',C),('O',O),('ON',ON),('Qx',QQ['x']),('Zx',ZZ['x']),('Kx',K['x']),('Ny',N['y']),('Qxy',QQ['x,y']),('Kxy',K['u,v']),('FQx',QQ['x'].fraction_field()),('FKx',K['x'].fraction_field()),('quo',x.parent().quotient(x^2-5,'w')),('quo3',x.parent().quotient(x^3-2,'w')),('GF5',GF(5)),('ser',QQ[['t']]),('Kser',K[['t']]),('rel',K.extension(polygen(K,'t')^2-3,'e')),('RIF',RIF),('MK',MatrixSpace(K,1)),('MQ',MatrixSpace(QQ,1)),('CDF',CDF),('RDF',RDF)]
ops=[operator.add,operator.sub,operator.mul,operator.truediv,operator.eq,operator.lt,operator.pow]
def t(f):
    try: return str(f()).replace('\n','/')
    except Exception as e: return 'ERR '+type(e).__name__
E3=[('1',K(1),O(1)),('s',s,O(s)),('b',b,ON(b)),('N2',N(2),ON(2)),('c',C.gen(),OC(C.gen())),('0',K(0),O(0))]
bad=n=0
def cmp_(l,f,e,o):
    global bad,n
    n+=1; u,v=t(lambda:f(e)),t(lambda:f(o))
    if u!=v: bad+=1; print(l,'| K:',u[:90],'| O:',v[:90])
for q,e,o in E3:
    for m,p in P:
        for op in ops:
            cmp_(q+' '+op.__name__+' '+m,lambda z:op(z,p),e,o); cmp_(m+' '+op.__name__+' '+q,lambda z:op(p,z),e,o)
    for m,r in R:
        cmp_(q+' in '+m,lambda z:z in r,e,o); cmp_(m+'('+q+')',lambda z:r(z),e,o)
    for m in sorted(x for x in dir(e) if not x.startswith('_')):
        cmp_(q+'.'+m+'()',lambda z:getattr(z,m)() if callable(getattr(z,m)) else 0,e,o)
    for m,f in [('hash',hash),('str',str),('latex',latex),('abs',abs),('float',float),('int',int),('complex',complex),('n',lambda z:z.n(50)),('sqrt',sqrt),('factor',factor),('vector',lambda z:vector([z,1])),('matrix',lambda z:matrix([[z,1]])),('mdet',lambda z:matrix([[z,1],[1,z]]).det()),('sum',lambda z:sum([z,z])),('exp',exp),('pol',lambda z:(x^2+x+1)(z)),('poly',lambda z:polygen(ZZ)(z)),('ideal',lambda z:z.parent().ideal(z) if False else K.ideal(z)),('gcd',lambda z:gcd(z,2)),('dict',lambda z:{e:1}.get(z)),('bool',bool),('copy',lambda z:__import__('copy').copy(z)),('pickle',lambda z:loads(dumps(z)) if False else 0),('sorted',lambda z:sorted([z,2]))]:
        cmp_(m+'('+q+')',f,e,o)
print(n,bad)
