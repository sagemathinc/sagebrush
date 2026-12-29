# elliptic_exponential and height_pairing_matrix() without points (#26805)
E = EllipticCurve(QQ, [-13, 37])
for z in [0.3, -0.3, 1/3, 1, sqrt(2), 1e-5, 0]:
    print(E.elliptic_exponential(z))
for a in ['389a', '11a', '37a', [1,2,3,4,5], [1/2,1/3], [0,1]]:
    C = EllipticCurve(a)
    print(C.elliptic_exponential(0.01), C.elliptic_exponential(-0.3))
print(EllipticCurve([-10^6,10^9]).elliptic_exponential(0.01))
L = EllipticCurve('389a').period_lattice()
print(L.elliptic_exponential(0.3, to_curve=False), L.elliptic_exponential(0, to_curve=False))
print(L.elliptic_exponential(CC(0.3, 0.2), to_curve=False))
print(L.elliptic_exponential(RealField(100)(3)/10, to_curve=False))
# a real period is the point at infinity
print(L.elliptic_exponential(L.basis()[0]))
try:
    E.elliptic_exponential(RR(infinity))
except ValueError:
    print("ValueError")
# the map is a homomorphism
P, Q, S = [E.elliptic_exponential(z) for z in (0.25, 0.5, 0.75)]
print(all(abs(u - v) < 1e-9 for u, v in zip(P + Q, S)))
print(EllipticCurve('11a').height_pairing_matrix())
print(abs(EllipticCurve('37a').height_pairing_matrix()[0,0] - 0.0511114082399688) < 1e-12)
print(abs(E.height_pairing_matrix().det() - 0.0833497250159375) < 1e-12)
