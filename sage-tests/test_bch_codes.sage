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
