K = QuadraticField(2, 's')
for A, B in ((K, RR), (K, CC), (K, AA), (QQ['a'].fraction_field(), RR)):
    y = PowerSeriesRing(B, 'x').gen()
    try:
        print(B, K.gen()*PowerSeriesRing(K, 'x').gen() == B(sqrt(2))*y)
    except Exception as e:
        print(B, type(e).__name__)
