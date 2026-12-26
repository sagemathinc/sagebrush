# BCH codes (generator and check polynomials, offsets, jump sizes, roots), their decoding through Reed-Solomon codes, decoding
# errors and erasures, systematic generator matrices. The answers are Sage 10.10's; of an error only its type is compared.
def T(n, f):
    try:
        print(n, '->', str(f()).replace('\n', ' '))
    except Exception as e:
        print(n, '->', type(e).__name__)

B = codes.BCHCode; Dec = codes.decoders.BCHUnderlyingGRSDecoder; Z = codes.GeneralizedReedSolomonCode

def words(F, n, count, x):
    p = int(F.characteristic()); d = int(F.degree()); g = F.gen(); out = []
    for _ in range(count):
        w = []
        for _ in range(n):
            s = F(0)
            for _ in range(d):
                x = (x * 1103515245 + 12345) % 2147483648
                s = s * g + F((x // 65536) % p)
            w.append(s)
        out.append(vector(F, w))
    return out

F4 = GF(4, 'a'); F8 = GF(8, 'a'); F9 = GF(9, 'a')
made = [(GF(2),7,3), (GF(2),15,5), (GF(2),15,7), (GF(2),31,11), (GF(2),21,5), (GF(2),7,1), (GF(2),1,1), (GF(3),8,3), (GF(3),13,4), (GF(5),24,5),
        (GF(7),3,1), (F4,15,4), (F4,5,3), (F4,3,3), (F8,7,5), (F8,9,3), (F9,8,2), (F9,10,5), (GF(2),6,3), (GF(2),7,8), (GF(2),0,1), (GF(4,'a'),5,1)]
for a in made:
    def f():
        C = B(*a)
        return (C, C.dimension(), C.designed_distance(), C.offset(), C.jump_size(), C.defining_set(), C.generator_polynomial(), C.primitive_root())
    T(a, f)
for a in [(GF(2),15,5), (GF(3),8,3), (F4,15,4), (F9,8,3)]:
    for k in [{'offset': 0}, {'offset': 1}, {'offset': 3}, {'offset': -2}, {'offset': 0, 'jump_size': 2}, {'jump_size': 7}, {'jump_size': 3}, {'jump_size': 0}, {'offset': 20}]:
        def f():
            C = B(*a, **k)
            return (C.dimension(), C.offset(), C.jump_size(), C.defining_set(), C.generator_polynomial(), C.generator_matrix().rows()[:1])
        T((a, sorted(k.items())), f)
R = GF(16, 'z').gen()
T('root', lambda: [B(GF(2),15,5,primitive_root=R^i).generator_polynomial() for i in (1, 2, 4, 7, 11)])
for i in (0, 3, 5): T(('no root', i), lambda: B(GF(2),15,5,primitive_root=R^i))
T('root of a larger field', lambda: B(GF(2),7,3,primitive_root=GF(64,'z').gen()^9))
T('root in the field', lambda: (B(F9,8,2,primitive_root=F9.gen()).generator_polynomial(), B(F9,8,2).generator_polynomial(), B(F9,8,2) == B(F9,8,2,primitive_root=GF(9).gen())))
T('equal', lambda: (B(GF(2),15,3) == B(GF(2),15,3), B(GF(2),15,3) == B(GF(2),15,3,offset=2), B(GF(2),7,3) == codes.HammingCode(GF(2),3)))
T('empty', lambda: [(M.dimensions(), M.base_ring()) for C in (B(GF(2),3,3,offset=0), B(GF(2),7,1)) for M in (C.generator_matrix(), C.parity_check_matrix())])
for x in (0, -1, 1/2, '3', None): T(('bad', x), lambda: B(GF(2),7,x))
T('no field', lambda: B(ZZ,7,3)); T('infinite field', lambda: B(QQ,7,3))
# decoding: a codeword with e errors, all decoders of the Reed-Solomon code; words anywhere
for a, names in [((GF(2),15,5), ("KeyEquationSyndrome", "Gao", "BerlekampWelch", "GuruswamiSudan")), ((GF(3),8,3), ("KeyEquationSyndrome", "Gao")), ((F4,15,5), ("KeyEquationSyndrome",)), ((F9,8,3), ("BerlekampWelch",))]:
    C = B(*a); F = C.base_field(); n = C.length(); g = C.generator_matrix(); ms = words(F, C.dimension(), 4, 7); es = words(F, n, 4, 11)
    T((a, 'grs'), lambda: (C.bch_to_grs(), Dec(C), Dec(C).grs_code(), Dec(C).decoding_radius(), Dec(C).grs_decoder()))
    for name in names:
        D = Dec(C, name, tau=2) if name == "GuruswamiSudan" else Dec(C, name)
        for m, e in zip(ms, es):
            for t in (0, 1, (a[2]-1)//2):
                r = m*g + vector(F, [x if i in [(5*j + 2) % n for j in range(t)] else F(0) for i, x in enumerate(e)])
                T((a, name, t, r), lambda: D.decode_to_code(r) if name == "GuruswamiSudan" else (D.decode_to_code(r) == m*g, D.decode_to_message(r)))
C = B(GF(2),15,5)
T('length', lambda: Dec(C).decode_to_code(vector(GF(2),[1]*14)))
T('default', lambda: (C.decoder(), C.encoder(), C.decode_to_code(vector(GF(2), [1]*15))))
T('grs word', lambda: (Dec(C).bch_word_to_grs(vector(GF(2),[1,0]*7+[1])), Dec(C).grs_word_to_bch(vector(GF(16),[1,0]*7+[1]))))
# errors and erasures
G = Z(GF(7).list()[1:], 2); E = G.decoder("ErrorErasure"); c = G.encode(vector(GF(7), [3, 4]))
T('radius', lambda: [E.decoding_radius(i) for i in (0, 1, 2, 3, 4, -1)]); T('radius 5', lambda: E.decoding_radius(5)); T('radius 1/2', lambda: E.decoding_radius(1/2))
for er in ([], [0], [0,5], [1,2,3], [0,1,2,3], [0,1,2,3,4]):
    for wrong in ([], [4], [4,5]):
        y = vector(GF(7), [0 if i in er else (x+1 if i in wrong else x) for i, x in enumerate(c)]); v = vector(GF(2), [1 if i in er else 0 for i in range(6)])
        T(('erasures', er, wrong), lambda: (E.decode_to_code((y, v)), E.decode_to_message((y, v))))
T('no pair', lambda: E.decode_to_code(c)); T('short', lambda: E.decode_to_code((c, vector(GF(2), [0]*5))))
T('names', lambda: (E, G.decoder("ErrorErasure") == E))
# systematic generator matrices
C = LinearCode(matrix(GF(2), [[1,0,1,1],[0,1,1,0]]))
for p in [(float(1),2), None, (0,1), (1,0), (3,1), [3,1], (0,2), (1,2), (Zmod(7)(1),2), (QQ(1),2), (True,2), (0.5,1), ('0','1'), (-1,1), (0,0), (0,4), (0,), (0,1,2), 5]:
    T(('systematic', p), lambda: C.systematic_generator_matrix(p).rows())
G3 = LinearCode(matrix(GF(3), [[1,2,1,0],[2,1,1,1]]))
S = codes.encoders.LinearCodeSystematicEncoder
T('encoder', lambda: (S(G3), S(G3).generator_matrix(), S(G3).systematic_positions(), S(G3).systematic_permutation(), S(G3, (3,2)).generator_matrix(), S(G3).encode(vector(GF(3),[1,2]))))
for i, H in enumerate([codes.HammingCode(GF(3),2), codes.GolayCode(GF(3))]):
    T(('systematic code', i), lambda: (H.systematic_generator_matrix(), S(H).systematic_positions()))

# words over other rings, systematic matrices, names of arguments, parameters, kinds of decoders, radius, erasures, embeddings
F=GF(2); B=codes.BCHCode; C=B(F,7,3); D=codes.decoders.BCHUnderlyingGRSDecoder; S=codes.encoders.LinearCodeSystematicEncoder; w=vector(F,[1]*7); m=vector(F,[1]*4)
def row(l,f):
    try: r="=> "+str(f()).replace("\n"," / ")
    except Exception as e: r="=> "+type(e).__name__
    print(l,r,flush=True)
from sage.coding.linear_code import AbstractLinearCode
class Rep(AbstractLinearCode):
    def generator_matrix(self,*args,**kw): return matrix(GF(2),[[1,1,1]])
C5=B(F,15,5); v=[1]*3+[0]*12
for n,R in [("RR",RR),("RDF",RDF),("QQbar",QQbar),("SR",SR),("Zmod4",Zmod(4)),("Zmod6",Zmod(6)),("ZZx",ZZ['x']),("GF2x",GF(2)['x'])]:
    row("word "+n,lambda:(C5.decode_to_code(vector(R,v)),C5.decode_to_message(vector(R,v))))
row("word floats",lambda:(C5.decode_to_code([1.0]*15),C5.decode_to_message([1.0]*15))); row("word 2.0",lambda:C5.decode_to_code(vector(RR,[2.0]*15)))
row("word 0.5",lambda:C5.decode_to_code(vector(RR,[0.5]*15))); row("word CC",lambda:C5.decode_to_code(vector(CC,v))); row("word x",lambda:C5.decode_to_code(vector(QQ['x'],[QQ['x'].gen()]*15)))
row("sgm bch",lambda:C.systematic_generator_matrix()); row("sgm ham",lambda:codes.HammingCode(F,3).systematic_generator_matrix())
row("spos",lambda:(S(C).systematic_positions(),S(C).systematic_permutation(),S(C,[6,1,3,0]).generator_matrix()))
row("sgm gf4",lambda:B(GF(4,'a'),15,5).systematic_generator_matrix([14,0,3,2,7,8,9,10])); row("sgm GF7",lambda:LinearCode(matrix(GF(7),[[2,4,1],[4,1,3]])).systematic_generator_matrix((2,1)))
row("sgm QQ",lambda:LinearCode(matrix(QQ,[[2,4,1],[4,1,3]])).systematic_generator_matrix((2,1))); row("sgm QQ first",lambda:LinearCode(matrix(QQ,[[2,4,1],[4,1,3]])).systematic_generator_matrix())
row("sgm QQ half",lambda:LinearCode(matrix(QQ,[[1/2,1,0,3],[1,2,1,1],[0,0,1/3,5]])).systematic_generator_matrix([3,0,2]))
row("gme",lambda:codes.encoders.LinearCodeGeneratorMatrixEncoder(C).encode(m)); row("Rep",lambda:Rep(F,3,"Systematic","Syndrome").systematic_generator_matrix())
row("r=",lambda:C.decoder().decode_to_message(r=w)); row("m=",lambda:S(C)(m=m))
for n,x in [("float",float(2)),("Mod",Mod(2,7)),("RR",RR(2)),("QQ",QQ(2)),("ZZx",ZZ['x'](2)),("RDF",RDF(2)),("Mod15",Mod(2,15))]:
    row("off "+n,lambda:B(F,7,3,offset=x).generator_polynomial()); row("jump "+n,lambda:B(F,7,3,jump_size=x).generator_polynomial()); row("delta "+n,lambda:B(F,7,x)); row("given "+n,lambda:(B(F,7,3,offset=x).offset(),B(F,7,3,jump_size=x).jump_size()))
row("jump 3 of 5",lambda:B(F,5,3,jump_size=3)); row("jump 7 of 9",lambda:B(F,9,3,jump_size=7)); row("jump 11 of 9",lambda:B(F,9,3,jump_size=11).defining_set())
T=B(F,3,3)
for n,kw in [("Syndrome",{}),("Syndrome",{"maximum_error_weight":1}),("NearestNeighbor",{}),("InformationSet",{"number_errors":1}),("Gao",{}),("BerlekampWelch",{}),("KeyEquationSyndrome",{}),("ErrorErasure",{}),("GuruswamiSudan",{"tau":1})]: row("type %s %s"%(n,sorted(kw)),lambda:sorted(D(T,n,**kw).decoder_type()))
E=codes.GeneralizedReedSolomonCode(GF(7).list()[1:],2).decoder("ErrorErasure")
for n,x in [("0.5",float(0.5)),("GF7",GF(7)(1)),("RDF",RDF(1)),("RR",RR(1)),("ZZx",ZZ['x'](1)),("QQx",QQ['x'].gen()),("CC",CC(1,1)),("Z4",Zmod(4)(1)),("neg",float(-1)),("big",float(9))]: row("radius "+n,lambda:E.decoding_radius(x))
G4=codes.GeneralizedReedSolomonCode(GF(7).list()[1:],2); y=G4.encoder("EvaluationVector").encode(vector(GF(7),[1,1])); DE=G4.decoder("ErrorErasure")
for e in [[0,1,0,0,0,0],[0,3,0,0,0,0],[2,2,0,0,0,0],[0,-1,0,0,0,0],[2,0,0,0,0,0]]: row("erasures %s"%(e,),lambda:DE.decode_to_code((y,vector(ZZ,e))))
# the implementation of the splitting field shows in the embedding, for odd p from 2^16 elements on
def image(C): return D(C).bch_word_to_grs(vector(C.base_field(),[C.base_field().gen()]*int(C.length())))[0]
R.<x>=GF(3)[]
for f,q,N in [(x^2+1,9^6,35),(x^2+x+2,9^6,35),(x^2+2*x+2,9^6,35),(x^2+1,9,8)]:
    K=GF(9,'a',modulus=f); row("embedding %s %s"%(f,q),lambda:image(B(K,N,2)))
    T1=GF(q,'c',modulus=GF(q).modulus()); row("given root %s %s"%(f,q),lambda:image(B(K,N,2,primitive_root=T1.gen()^((q-1)//N))))
R5.<x>=GF(5)[]
for f in [x^2+2,x^2+x+1,x^2+3]:
    K=GF(25,'a',modulus=f); row("embedding5 %s"%f,lambda:image(B(K,32,2))); row("embedding5g %s"%f,lambda:B(K,32,2).generator_polynomial())
