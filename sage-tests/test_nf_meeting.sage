# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
try:
    def show(f):
        try:
            print(f())
        except Exception as err:
            print(type(err).__name__)
    x = PolynomialRing(QQ, 'x').gen()
    A = NumberField(x^2-2, 'a', embedding=1.4)
    B = NumberField(x^2-2, 'b', embedding=-1.4)
    C = NumberField(x^3-2, 'c', embedding=1.26)
    D = NumberField(x^3-2, 'd', embedding=CC(-0.63,1.09))
    E = CyclotomicField(5,'w')
    F = QuadraticField(-1,'i')
    H = NumberField(x^2-2,'h')
    a,b,c,d,w,i,h = [K.gen() for K in (A,B,C,D,E,F,H)]
    try:
        from _sage_nf_numeric import meeting_field
    except ImportError:
        def meeting_field(K,P):
            try:
                return parent(K.gen()+P(1))
            except TypeError:
                return None
    for K,P in ((A,RR),(B,RealField(83)),(C,CDF),(D,RR),(E,RealField(100)),(F,RDF),(E,CC),(A,ComplexField(31)),(D,ComplexField(75)),(H,RR),(H,CDF)):
        show(lambda: meeting_field(K,P))
    show(lambda: vector([a,1])*RR(2))
    show(lambda: matrix([[a,RR(2)]]).base_ring())
    show(lambda: polygen(a.parent(),'Y')*RR(2))
    show(lambda: (polygen(RR,'Y') + a).base_ring())
    show(lambda: Sequence([w,RealField(100)(2)]).universe())
    show(lambda: Sequence([RR(1),d]).universe())
    show(lambda: Sequence([h,RDF(1)]).universe())
    show(lambda: Sequence([i,float(1)]).universe())
    show(lambda: Sequence([float(1),a]).universe())
    show(lambda: Sequence([i,complex(1,1)]).universe())
    show(lambda: Sequence([1,a,RR(3),i]).universe())
    show(lambda: vector([1,i,RR(2)]))
    show(lambda: (vector([i,2])+vector([RDF(3),1])).base_ring())
    show(lambda: (w*vector([RealField(80)(2),1])).base_ring())
    show(lambda: (vector([a,1])*complex(1,2)).base_ring())
    show(lambda: (matrix([[d,1]])*float(2)).base_ring())
    show(lambda: (E(3)*matrix([[RDF(1)]])).base_ring())
    show(lambda: vector([i,2])*matrix([[RR(2),1],[0,1]]))
    show(lambda: matrix([[i,2],[1,0]])*vector([RDF(2),1]))
    show(lambda: matrix([[i,1],[1,0]])*matrix([[RDF(3),0],[1,1]]))
    show(lambda: matrix([[i,1],[0,1]]).solve_right(vector([RR(2),1])))
    show(lambda: matrix([[RDF(2),0],[0,1]]).solve_right(vector([i,2])))
    show(lambda: matrix([[d,1],[0,1]]).solve_right(vector([CC(1,1),1])).base_ring())
    show(lambda: sum([w,RealField(89)(1),2]).parent())
    show(lambda: sum([RDF(1),i,1]))
    show(lambda: sum([h,RR(2)]))
    show(lambda: vector([h,RR(1)]))
    show(lambda: matrix([[h,CC(2)]]))
    show(lambda: (vector([H(1)])*RR(2)).base_ring())
    show(lambda: H(1)*matrix([[RR(2)]]))
except Exception as err:
    print(type(err).__name__,str(err))
