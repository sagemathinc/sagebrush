# the factors over real and complex fields: by degree, then by coefficients, whatever the exponents
for K in (RR, CC, RealField(100), ComplexField(100)):
    y = K["y"].gen()
    for p in ((2*y-1)^3*(y+1), (y+1)^2*(y-2), (y+1)^2*(y-2)*(y+3), (y^2+1)^2*(y^2+3), (y^2+3)^2*(y^2+1)*(y+5)^3, (y-3)*(y+2)^2*(y-1), y^2*(y-1), y^2*(y+1)*(y^2+2)^2, (y-1)^2*(y+1)^2, 4*(y^2+1)*y^3, (y^2+2*y+2)*(y^2-4*y+7), (y^2-4*y+7)*(y^2+2*y+2)^2*(y^2+3)):
        F = p.factor(); print([([(round(float(real(c)), 9), round(float(imag(c)), 9)) for c in g.list()], e) for g, e in F], F.unit())
