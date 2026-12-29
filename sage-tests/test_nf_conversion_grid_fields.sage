# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
# Every value into every parent: the image, whether it is 0, whether it equals None, and membership.

def s(f):
    try: return str(f()).replace('\n',';')
    except Exception as e: return type(e).__name__

try:
    t = polygen(QQ,'t')
    x,y = SR.var('x'), SR.var('y')
    K = QuadraticField(5,'s')
    J = QuadraticField(-1,'i')
    C = CyclotomicField(3)
    D = NumberField(t^3-2,'d')
    L = D.extension(t^2-7,'l')
    M = L.extension(t^2-11,'m')
    H = K.maximal_order()
    P = QQ[['q']]
    B = LaurentSeriesRing(QQ,'q')
    U = K['x']
    Q = K['x,y']
    z = U.gen()
    a = K.gen()
    b = J.gen()
    d = D.gen()
    values = [('I',I),('SR(I)',SR(I)),('2I+1',1+2*I),('sqrt5',sqrt(5)),('sqrt-3',sqrt(-3)),('pi',pi),('SR(2)',SR(2)),('Ix',I*x),('x+y',x+y),('s5x',sqrt(5)*x),('s-3y',sqrt(-3)*y),('AA2',AA(2)),('AA5r',AA(5).sqrt()),('QI',QQbar(I)),('Q2',QQbar(2)),('a',a),('b',b),('d',d),('zeta',C.gen()),('order',H(a)),('L(d)',L(d)),('M(l)',M(L.gen())),('l',L.gen()),('G',GF(7)(5)),('Z',Zmod(6)(4)),('padic',Zp(5)(3)),('P3',P(3)),('B3',B(3)),('Pcut',P(3)+O(P.gen()^2)),('q',P.gen()),('f',1/(z+1)),('f3',3*z/z),('v',vector(GF(7),[5,6])),('w',vector(ZZ,[1,2])),('mat',matrix(GF(7),1,2,[5,6])),('None',None),('text','0'),('list',[0,0]),('tuple',(0,0)),('point',RIF(3)),('wide',RIF(2,4)),('zero',0*I),('r',2/3),('s2x',sqrt(2)*x),('px',pi*x)]
    parents = [('K',K),('J',J),('C',C),('D',D),('L',L),('M',M),('H',H),('Jord',J.maximal_order()),('U',U),('Q',Q),('JU',J['x']),('JQ',J['x,y']),('CU',C['x']),('CQ',C['x,y']),('DU',D['x']),('DQ',D['x,y']),('LU',L['x']),('LQ',L['x,y']),('FU',U.fraction_field()),('FQ',Q.fraction_field()),('FJU',J['x'].fraction_field()),('FJQ',J['x,y'].fraction_field()),('PS',K[['q']]),('JS',J[['q']]),('LS',LaurentSeriesRing(K,'q')),('LJ',LaurentSeriesRing(J,'q')),('Mat',MatrixSpace(K,2)),('JMat',MatrixSpace(J,2)),('Vec',VectorSpace(K,2)),('JVec',VectorSpace(J,2)),('Free',lambda:FreeModule(D,2)),('FreeK',lambda:FreeModule(K,3))]
    for n,R in parents[:18]:
        S = R() if n in ('Free','FreeK') else R
        for k,v in values:
            try: u = S(v)
            except Exception as e: print(n,k,type(e).__name__,'|',s(lambda:v in S)); continue
            print(n,k,str(u).replace('\n',';'),s(lambda:u==0),s(lambda:u==None),s(lambda:None==u),'|',s(lambda:v in S))
except Exception as e: print('setup',type(e).__name__,str(e))
