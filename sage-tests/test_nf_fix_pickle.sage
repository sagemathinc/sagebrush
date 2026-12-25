# Sage 10.10 supplies the observable values. Sagebrush reads the same
# inputs serialized by fff97eb0bb, before the ideal and order split.
import pickle
x = polygen(QQ,'x')
K = NumberField(x^2+5,'a')
L = NumberField(x^2-2,'a')
U = NumberField(x^2+5,'u')
data = (K,K.gen(),K.ideal(3),K.prime_above(2),K.maximal_order(),L,U)
if K.__class__.__module__ == '_sage_nf':
    payload = bytes.fromhex(
        '800595ec02000000000000288c085f736167655f6e66948c144e756d6265724669656c645f616273'
        '6f6c7574659493942981947d94288c045f766172948c0178948c035f7566948c096672616374696f'
        '6e73948c084672616374696f6e9493948c0a5f736167655f6c616e67948c0c5f43616c6c61626c65'
        '496e749493944b0585948194680d4b018594819486945294680a680d4b0085948194680d4b018594'
        '819486945294680a680d4b0185948194680d4b01859481948694529487948c025f66945d94284b05'
        '4b004b01658c025f64944b018c055f6e616d65948c0161948c025f6e944b028c045f656d62944e8c'
        '055f64617461944e8c045f626e66944e8c105f626e665f756e636572746966696564944e75626800'
        '8c124e756d6265724669656c64456c656d656e749493942981944e7d94288c025f4b9468038c025f'
        '63945d9428680a4b004b0186945294680a4b014b0186945294657586946268008c104e756d626572'
        '4669656c64496465616c9493942981947d9428682f680368264b03756268008c0a5072696d654964'
        '65616c9493942981947d9428682f68038c025f70944b028c025f65944b0268214b018c035f706994'
        '682c2981944e7d9428682f680368305d9428680a4b014b0186945294680a4b014b01869452946575'
        '869462756268008c054f726465729493942981947d94682f6803736268022981947d942868056806'
        '6807680a680d4afeffffff85948194680d4b018594819486945294680a680d4b0085948194680d4b'
        '018594819486945294680a680d4b0185948194680d4b018594819486945294879468215d94284afe'
        'ffffff4b004b016568234b016824682568264b0268274e68284e68294e682a4e756268022981947d'
        '9428680568066807680a680d4b0585948194680d4b018594819486945294680a680d4b0085948194'
        '680d4b018594819486945294680a680d4b0185948194680d4b018594819486945294879468215d94'
        '284b054b004b016568234b0168248c01759468264b0268274e68284e68294e682a4e756274942e'
    )
else:
    payload = pickle.dumps(data)
K,a,I,P,O,L,U = pickle.loads(payload)
def probe(f):
    try: print(f())
    except Exception as e: print(type(e).__name__)
probe(lambda: hash(K)==hash(K))
probe(lambda: (a.parent() is K, a^2, (a+1).norm()))
probe(lambda: (I.norm(), I.number_field() is K))
probe(lambda: (P, P.norm(), P.ramification_index()))
probe(lambda: (O.discriminant(), O.is_maximal()))
probe(lambda: pickle.loads(pickle.dumps(I)).norm())
# The old build could serialize the base, but had no tower constructor.
T = NumberField([x^2-3,L.polynomial()],'b,a')
A = T.absolute_field('z')
B = pickle.loads(pickle.dumps(A))
print(B==A, hash(A)==hash(B), B.gen()==A.gen(), A==NumberField(A.polynomial(),'z'))
c = T.base_field().gen()
a = T.gen(1)
print(a==c, hash(a)==hash(c), len({a,c}), hash(T(2))==hash(2))
G = U.galois_group()
probe(lambda: pickle.loads(pickle.dumps(U))==U)
probe(lambda: pickle.loads(pickle.dumps(U)).galois_group().order())
def rt(obj):
    return pickle.loads(pickle.dumps(obj))
# Compare with the originals, including the parent shared by legacy objects.
H,h,J,R,S = data[:5]
print(K is H, I.number_field() is H, I==J, P==R, O==S, I==H(3))
print(rt(J)==J, rt(R)==R, rt(S)==S, rt(J)==3, rt(J)==H(3))
probe(lambda: rt(h)+h)
probe(lambda: rt(A.gen())+A.gen())
Q = QuadraticField(5,'s')
if Q.__class__.__module__ == '_sage_nf':
    payload = bytes.fromhex(
        '8005952f010000000000008c085f736167655f6e66948c144e756d6265724669656c645f6162736f'
        '6c7574659493942981947d94288c045f766172948c0178948c035f7566948c096672616374696f6e'
        '73948c084672616374696f6e9493944afbffffff4b0186945294680a4b004b0186945294680a4b01'
        '4b018694529487948c025f66945d94284afbffffff4b004b01658c025f64944b018c055f6e616d65'
        '948c0173948c025f6e944b028c045f656d62948c12322e3233363036373937373439393739303f94'
        '8c055f64617461944e8c045f626e66944e8c105f626e665f756e636572746966696564944e756268'
        '008c124e756d6265724669656c64456c656d656e749493942981944e7d94288c025f4b9468038c02'
        '5f63945d9428680a4b004b0186945294680a4b014b0186945294657586946286942e'
    )
else:
    payload = pickle.dumps((Q,Q.gen()))
for B,b in [pickle.loads(payload),rt((Q,Q.gen()))]:
    print(B==Q, b==Q.gen(), b^2, B is Q, b.parent() is Q)
    probe(lambda: b+Q.gen())
