# optimized_representation: one field for one answer, the names, the embedding and the maps (values of Sage 10.10)
x = polygen(QQ, 'x')
def show(f):
    try:
        print(f())
    except (ValueError, IndexError) as e:
        print(type(e).__name__, e)

K = NumberField(x^2 + 16, 'a'); a = K.gen()
L, h, g = K.optimized_representation(); M, j, k = K.optimized_representation()
print(L is M, j(g(a)), g(h(L.gen())), len(K.optimized_representation(both_maps=False)))
W = NumberField(x - 3, 'w')
print(W.optimized_representation()[0] is W.optimized_representation()[0], W.optimized_representation()[2](W.gen()))
for f in [x, x + 3, x - 1/2, 2*x + 7]:
    print(NumberField(f, 'a').optimized_representation()[0])

for n in [None, 'z', 'a1', 'z9', 'zeta', ['b'], ('b',), ['b', 'c'], 'b,c', '', '1x', 'x y', 3]:
    show(lambda: K.optimized_representation(name=n)[0].gen())
print(len({K.optimized_representation(name=['b'])[0], K.optimized_representation(name='b')[0]}))

for D in [2, 5, 8, 13, 45, -1, -2, -3, -4, -163, 10^12 + 39, -10^14 - 31]:
    Q = QuadraticField(D, 'a'); L, h, g = Q.optimized_representation()
    print(L, h.im_gens(), g.im_gens())
for D in [10^28 + 1, -(10^28 + 1), 10^30 + 57, 2^100 + 1]:
    print(QuadraticField(D, 'a').optimized_representation()[0])
for n in [1, 2, 3, 4, 5, 8, 11, 12, 30]:
    L, h, g = CyclotomicField(n).optimized_representation(); print(L, h.im_gens(), g.im_gens())
L = QuadraticField(2, 'a').optimized_representation()[0]
print(L == NumberField(x^2 - 2, 'a1'), L == QuadraticField(2, 'a1'), L is QuadraticField(8, 'a').optimized_representation()[0])
print(latex(L), latex(QuadraticField(2, 'a1')), latex(L.gen()))
print(L.optimized_representation()[0])
print(RR.has_coerce_map_from(QuadraticField(5).optimized_representation()[0]), RR.has_coerce_map_from(QuadraticField(-3).optimized_representation()[0]))
print(QQ[-sqrt(2)].optimized_representation()[0], QQ[I].optimized_representation()[0])
