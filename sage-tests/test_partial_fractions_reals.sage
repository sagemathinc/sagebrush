# partial fractions over the reals, the denominator of any degree and not monic (each part was off by its leading coefficient)
for K in (RR, RealField(100)):
    y = K["y"].gen()
    for f in (1/(y^2-1), 1/(2*y^2-2), 1/(y*(y+1)), y/(y^2-2), 1/(y^2+1), (y^3+1)/(y^2-4), 1/((y-1)*(y-2)*(y-3)), 1/(y-1)^2, 1/(y^3-1), (2*y+3)/((y+1)^2*(y-2)), 3/(5*y^3-5*y), (y^5+1)/(3*y^2+y), 1/(-y^2+4), (y-1)/(y^2-1), 0*y/(y^2-1), (y^2-1)/(y^2-1), 1/(7*y^2+1), 1/(3*y-1)^2, y/((2*y+1)^2*(y^2+3)), 1/(2*y+4), y^2/(2*y+4), 1/(y^4+1)):
        q, p = f.partial_fraction_decomposition()
        print(q, p)
