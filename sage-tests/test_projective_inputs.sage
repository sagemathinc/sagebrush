# Sage 10.10. Check cold arguments before constructing the integer parents.
def order_or_error(make, n, q):
    try:
        return make(n, q).order()
    except Exception as e:
        return type(e).__name__

for make in (PSL, PGL):
    print([order_or_error(make, 2, q) for q in (-2, "5.0", "0x5", 5.5, Zmod(6))])
    print(order_or_error(make, 2.0, 7), order_or_error(make, 2.5, 7))

S = PGL(2, "5")
print(S.order(), order_or_error(PGL, 2, 5.0))
print(S is PGL(2, "5"), S is PGL(2, 5), PGL(2, 5.0) is PGL(2, 5))
print('(1,2)' in S, PGL(2, 5).orbit(2))
print(PSL("2", 5) is PSL(2, 5), repr(PSL("2", 5).matrix_degree()))

G = PSL(2, 5)
x = G.gen(0)*G.gen(1)
print(G(x) is x, G.orbit(2))
print(G.gen(0) is G.gen(0), G.gens()[1] is G.gen(-1))
print(repr(G), str(G))
D = G.domain()
print(len({D, D}), D.is_finite(), D is G.domain())

# The first item distinguishes a sequence of cycles from a single cycle.
for p in [([1,2,5],[3,4,6]), ([1,2,5],), (None,), [(None,)],
          ((1,2,5),[3,4,6]), [[1,2,5],[3,4,6]], ['1'],
          [1.5,2,5,6,3,4], [(1.5,2,5),(3,4,6)],
          '(1,2,5)\t(3,4,6)', '(1,2,5)(3,4,6)()', '()(1,2,5)()(3,4,6)',
          '(1,2,5)(3,4,6)( )', '(1,2,5)(3,4,6)(7)']:
    try:
        print(p in G, G(p))
    except Exception as e:
        print(p in G, type(e).__name__)

# A membership test still checks even an element with this parent.
y = G('(1,2)', check=False)
print(G(y) is y, y in G, G.orbit(2))
G = PGL(2, 7)
print(PSL(2, 7).is_subgroup(G), G.orbit(2), PSL(2, 7).orbit(2))
G = PSL(2, 11)
r = G.random_element()
print(G.orbit(2))
for make in (PSL, PGL):
    G = make(2, 3)
    H = G.stabilizer(1)
    print(G.orbit(2))
G = PSL(2, 7)
H = G.stabilizer(2)
print(G.orbit(1), G.orbit(2))
G = PSL(3, 2)
H = G.stabilizer(3)
print(G.orbit(2))

# Repeated base changes transport the existing transversal. Earlier
# point queries keep their discovery order.
G = PGL(2, 11)
H = G.stabilizer(3)
print(G.orbit(2))
H = G.stabilizer(1)
print(G.orbit(4), G.orbit(2))
H = G.stabilizer(5)
print(G.orbit(3))
G = PSL(2, 13)
r = G.random_element()
H = G.stabilizer(2)
print(G.orbit(1))
print([order_or_error(PGL, 2, q) for q in ('5/1', '5/2', ' 05 ')])
G = PGL(2, 8)
print(SymmetricGroup(2).is_subgroup(G), G.orbit(2))
