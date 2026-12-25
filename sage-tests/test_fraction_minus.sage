# The numerator of a fraction that starts with a minus sign is in parentheses over a number field, QQbar and the
# complex fields only, as Sage 10.10 prints it.
for n, B in [("QQ",QQ),("K",QuadraticField(2)),("K-1",QuadraticField(-1)),("C5",CyclotomicField(5)),("AA",AA),("QQbar",QQbar),("RR",RR),("CC",CC),("RDF",RDF),("CDF",CDF),("GF25",GF(25,'b')),("GF5",GF(5))]:
    x=B['x'].gen()
    print(n,[-1/x,-x/(x+1),2/x,-2*x^2/(x-1),(x-1)/x,1/(-x+B(1)/3),(-x-1)/x^2,3*x/(x+1),x^2/(x+1)])
