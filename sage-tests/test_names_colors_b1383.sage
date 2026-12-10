# hue, heaviside, symbolic division by CDF, random_vector and random_matrix bounds against Sage (audit B1383 P1 items 2-6;
# item 1, Color's channels, is the interact Color's doctest: Color is not a public name here)
for a in [(0, 1), (0, 2), (0, 1.5), (0, -0.5), (0, 0.5), (0, 1, 1.5), (0, 1, 2), (0, 1, -0.25), (0, 3, 1), (0.5, 1, 1), (1.25, 0.5, 0.75), (0, 1, 1)]:
    print("hue", a, hue(*a))
print("heaviside RDF 0", heaviside(RDF(0)), heaviside(RDF(0)).parent())
print("heaviside RDF 2", heaviside(RDF(2)), heaviside(0), heaviside(-1))
print("SR/CDF imag", (SR(1) / CDF(-1)).imag(), (SR(1) / CDF(-1)))
print("SR/CDF 2", SR(3) / CDF(0, 2), (SR(3) / CDF(0, 2)).real())
set_random_seed(0)
print("random_vector x y", sorted(set(random_vector(ZZ, 60, x=2, y=5))), sorted(set(random_vector(ZZ, 60, 2, 5))))
print("random_vector x", sorted(set(random_vector(ZZ, 60, x=3))))
print("random_vector 1", random_vector(ZZ, 1, x=2, y=3))
print("random_matrix x y", sorted(set(random_matrix(ZZ, 8, 8, x=2, y=5).list())), random_matrix(ZZ, 1, 1, x=2, y=3)[0, 0])
print("random_matrix x", sorted(set(random_matrix(ZZ, 8, 8, x=3).list())))
