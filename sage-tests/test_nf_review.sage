# Sage 10.10. Keep the two comparison directions independent.
import pickle
def probe(f):
    try: return f()
    except Exception as e: return type(e).__name__
x = polygen(QQ,'x')
K = NumberField(x^2+5,'a')
a = K.gen()
O = K.maximal_order()
U = K.unit_group()
D = NumberField(x^2-2,'d')
d = D.gen()
for v in [vector(QQ,[1,2]),vector(QQ,[]),vector(ZZ,[0,1])]:
    w = v*x
    print(probe(lambda: (w*x, w/x, w==v, (w+w).base_ring()==w.base_ring())))
    print(probe(lambda: ((w/x)*x, w/x==v, (w/x).base_ring()==x.parent().fraction_field(), w+w==2*w)))
for f,e in [(x^2-2,-1.4),(x^2-5,2.2),(x^2-8,-2.8),(x^2+1,-I)]:
    def images():
        B = NumberField(f,'q',embedding=e)
        M,i,j = B.optimized_representation()
        u,z = B.gen(),M.gen()
        return (u.n(),j(u).n(),i(j(u))==u,j(i(z))==z,abs(i(z).n()-z.n())<10^(-10))
    print(probe(images))
h = K.hom([a])
for g in [K.automorphisms()[0],K.galois_group().one().as_hom()]:
    print(probe(lambda: (g==h,h==g,g==K.hom([-a]),hash(g)==hash(h))))
# Sage 10.10 gives True, False for the identity vs the generator hom
# and their hash equality. Sagebrush deliberately uses True, True so
# equal maps are interchangeable as dictionary keys.
g = K.hom(K)
print(probe(lambda: (g==h,h==g,g==K.hom([-a]))))
if K.__class__.__module__ == '_sage_nf':
    assert {h:1}[g] == 1
for p in [3,11]:
    F = K.prime_above(p).residue_field()
    print(probe(lambda: 'a' in F),probe(lambda: 'abar' in F))
    y = F.lift_map()(F.gen())
    print(y.parent()==O, F.has_coerce_map_from(O), F.has_coerce_map_from(K), F(y)==F.gen())
    print(probe(lambda: ((y+1).parent()==O, y in O, y in F, F(y+1)==F.gen()+1)))
T = NumberField([x^2-3,x^2-2],'b,d')
L = D.extension(x^2-3,'b')
Y = D['y'].gen()
N = D.extension(Y^2-d,'c')
print(probe(lambda: (T is L,L==T,T.gen()+L.gen(),hash(T)==hash(L))))
print(probe(lambda: N==NumberField([Y^2-d,x^2-2],'c,d')))
for A in [T,L,N]:
    b,c = A.gens()
    z = b+c
    print(probe(lambda: (b*x,x*b,(b*x).base_ring()==A,b+x)))
    print(probe(lambda: (vector(z),vector(z).base_ring()==D,z.matrix().list(),z.matrix().base_ring()==D)))
    print(probe(lambda: (pickle.loads(pickle.dumps(A))==A,pickle.loads(pickle.dumps(z))==z)))
for P in [K,T,N,O,U,F,K.ideal(1)]:
    print([probe(lambda: t in P) for t in [1,1/2,x,x*0,[0,1],vector(QQ,[0,1]),'1',a,d,D(1),K(1),1.0]])
print(U.gen()==U.gen().value(),U.gen().value()==U.gen(),U.gen()==-1,K.S_unit_group(S=[])==U)
print(K.S_unit_group()==U,K.S_unit_group()==K.S_unit_group(S=[]))
for A in [D,K,NumberField(x^3-2,'r'),NumberField(x^3-2,'s',embedding=1.26),NumberField(x^4-2,'h')]:
    z = A.gen()
    # (z and z+1 without a real embedding: Sage has z < z+1 and z+1 < z both False,
    # test_nf_cyclo_better, D21)
    for t in [1,1/2,A(1),z,z+1][:4 if A.degree() > 2 and A.variable_name() != "s" else 5]:
        print(z<t,z<=t,z>t,z>=t,t<z,t<=z,t>z,t>=z)
print(probe(lambda: NumberField([x^2-3,x^2-2],'b,d',embedding=1.4)))
for name in [None,'a,b',[],['u'],['u','v']]:
    print([probe(f) for f in [lambda: NumberField(x^2-3,name),lambda: D.extension(x^2-3,name),
                               lambda: (x^2-3).root_field(name),lambda: QuadraticField(3,name)]])
# The rank-one basis is defined up to torsion. For x^3-2 Sage 10.10
# returns 1-r, Sagebrush r-1 (the positive real unit). Their quotient
# is -1, so they generate the same group together with the torsion.
C = NumberField(x^3-2,'r')
print(C.units()[0]^2 == (1-C.gen())^2)
for n in [5,8,10,12]:
    A = CyclotomicField(n)
    print(A.units(),A.unit_group().fundamental_units())
print(QuadraticField(3,'a').ideal(6).factor())
print(NumberField(x^2-2*x-1,'b').ideal(14).factor())
print(matrix(QQ,[[1,-4],[1,-1]]).eigenspaces_left(format='galois')[0])
