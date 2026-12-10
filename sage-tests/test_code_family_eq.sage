# Equality of BCH, Hamming and Golay codes is by family and parameters, as Sage: a LinearCode of the same span
# is not equal to them, though they equal it (audit B1337 #4: BCH offsets and code families compared equal)
B = lambda *a, **k: codes.BCHCode(*a, **k)
K.<b> = GF(8)
cases = [("dd 3 vs 2", B(GF(2),7,3), B(GF(2),7,2)), ("dd 3 vs 4", B(GF(2),7,3), B(GF(2),7,4)), ("dd 3 vs 5", B(GF(2),7,3), B(GF(2),7,5)),
         ("jump", B(GF(2),7,3), B(GF(2),7,3,jump_size=2)), ("offset 1 vs 2 n7", B(GF(2),7,3,offset=1), B(GF(2),7,3,offset=2)),
         ("root", B(GF(2),7,3,primitive_root=b), B(GF(2),7,3,primitive_root=b^3)), ("root default vs explicit", B(GF(2),7,3), B(GF(2),7,3,primitive_root=GF(8).multiplicative_generator())),
         ("ham", codes.HammingCode(GF(2),3), codes.HammingCode(GF(2),3)), ("ham q", codes.HammingCode(GF(3),2), codes.HammingCode(GF(3),2)),
         ("golay ext", codes.GolayCode(GF(2)), codes.GolayCode(GF(2), False)), ("bch vs ham", B(GF(2),7,3), codes.HammingCode(GF(2),3)), ("ham vs bch", codes.HammingCode(GF(2),3), B(GF(2),7,3)),
         ("golay vs golay", codes.GolayCode(GF(3)), codes.GolayCode(GF(3)))]
for name, x, y in cases:
    try: print(name, x == y, x != y)
    except Exception as e: print(name, "ERR", type(e).__name__)
B1 = codes.BCHCode(GF(2),3,2,offset=1); B2 = codes.BCHCode(GF(2),3,2,offset=2)
print("bch n3 offsets", B1 == B2, B1.generator_matrix() == B2.generator_matrix())
H = codes.HammingCode(GF(2),2); L = LinearCode(H.generator_matrix()); print("ham vs lin", H == L, L == H, H != L)
G = codes.GolayCode(GF(2)); print("golay vs lin", G == LinearCode(G.generator_matrix()), LinearCode(G.generator_matrix()) == G)
R = codes.GeneralizedReedSolomonCode(GF(7).list()[:5], 2); print("grs vs lin", R == LinearCode(R.generator_matrix()), LinearCode(R.generator_matrix()) == R)
print("bch fields", codes.BCHCode(GF(2),3,2) == codes.BCHCode(GF(4),3,2), codes.BCHCode(GF(4),3,2) == codes.BCHCode(GF(2),3,2), codes.BCHCode(GF(2),5,2) == codes.BCHCode(GF(4),5,2))
