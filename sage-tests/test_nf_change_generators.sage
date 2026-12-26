# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
def check(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

def cases():
    x = polygen(QQ,'x')
    P = NumberField(x^2-2,'a',embedding=1.4)
    check(lambda: P.change_names('b'))
    check(lambda: P.change_names('b') == NumberField(x^2-2,'b',embedding=1.4))
    check(lambda: P.change_generator(P.gen()+1))
    check(lambda: P.construction())
    check(lambda: P.absolute_field('b'))
    check(lambda: P.subfields())
    check(lambda: P.galois_closure('b'))
    check(lambda: P.change_names('b') is P.absolute_field('b'))
    check(lambda: P.change_names(('b','c')))
    check(lambda: P.change_names('b').structure()[1](P.gen()+1))
    check(lambda: P.change_names('b')(P.gen()))
    check(lambda: P.change_generator(P(2)))
    check(lambda: P.change_generator(-P.gen(),names='h')[0])
    check(lambda: P.construction()[0](QQ) is P)
    check(lambda: (P.construction()[0].rank,P.construction()[0].names,P.construction()[0].polys))
    check(lambda: [L.gen_embedding() for L,i,j in P.subfields()])
    check(lambda: P.subfields(1)[0][0].gen_embedding()==0)
    for K in [NumberField(x^2-2,'a'),NumberField(x^3-2,'c',embedding=1.2),NumberField(x^3-2,'c',embedding=CC(-1,1)),QuadraticField(3,embedding=-2),CyclotomicField(5),NumberField(2*x^2-3,'d',embedding=1)]:
        a = K.gen()
        L,i,j = K.change_generator(2*a-3,'s')
        b = L.gen()
        check(lambda: (L.polynomial(),i(b),j(a)))
        check(lambda: (i(j(a))==a,j(i(b))==b,i(b-b)==0,j(a)==None))
        check(lambda: (i.domain() is L,j.domain() is K,i.codomain() is K,j.codomain() is L))
        check(lambda: (K(b), L(a), L.gen_embedding() is None))
        check(lambda: K.change_names('r').coerce_embedding() is None)
    U = NumberField(x^2-2,'a')
    L,i,j = U.change_generator(U.gen()+1)
    check(lambda: (L.gen_embedding(),L.specified_complex_embedding(),L.coerce_embedding().codomain()==U))
    check(lambda: (U.has_coerce_map_from(L),L.has_coerce_map_from(U),L.gen()==U.gen()+1))
    check(lambda: (U.gen()+L.gen(),L.gen()+U.gen()))
    check(lambda: (U.gen() in L,L.gen() in U))
    for d in (4,6):
        for m in (2,5,2/3):
            A = NumberField(x^d-m,"t",embedding=1.1)
            check(lambda: [(F.polynomial(),i(F.gen()),F.gen_embedding() is None) for F,i,j in A.subfields()])

check(cases)
