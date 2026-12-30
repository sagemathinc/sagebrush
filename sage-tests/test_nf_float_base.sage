# a Python float to the power of an element of an imaginary field: answers printed by Sage 10.9, the parts of a power of 2 to
# 14 digits (Sage's last digit of 2^(1/2) is off by one)
K = QuadraticField(-1, 'i'); L = CyclotomicField(3)
for e in ("0", "2"):
    for name, F in (("K", K), ("L", L)):
        r = float(0) ** F(QQ(e))
        print("float(0) ** %s(%s) -> %s, %s" % (name, e, r, parent(r)))
def digits(r):
    return "%.14g %.14g, %s" % (r.real() + float(0), r.imag() + float(0), parent(r))
for e in ("-2", "0", "2", "1/2", "-1/2"):
    for name, F in (("K", K), ("L", L)):
        print("float(2) ** %s(%s) -> %s" % (name, e, digits(float(2) ** F(QQ(e)))))
for e in (K.gen(), K.gen() - 1):
    print("float(2) ** (%s) -> %s" % (e, digits(float(2) ** e)))
