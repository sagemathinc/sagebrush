# Sage 10.10. Compare exact components, including signed zero and specials.
from math import copysign, isinf, isnan

def component(x):
    f = float(x)
    if isnan(f):
        return "NaN"
    if isinf(f):
        return "-inf" if f < 0 else "+inf"
    if x == 0:
        return "-0" if copysign(1, f) < 0 else "+0"
    if hasattr(x, "exact_rational"):
        return str(x.exact_rational())
    return repr(f)

def show(label, z):
    print(label, z.parent().precision(), component(z.real()), component(z.imag()))

C2 = ComplexField(2)
C5 = ComplexField(5)
C7 = ComplexField(7)
C24 = ComplexField(24)

show("9 complex zero exponent", CC(0)^CC(0))
show("9 complex positive exponent at zero", CC(0)^CC(1))
show("9 integer zero exponent", CC(0)^0)
show("9 rational zero exponent", CC(0)^QQ(0))
show("9 negative integer at zero", CC(0)^(-1))
show("9 finite complex exponent", CC(1, 2)^CC(2))
show("9 finite integer exponent", CC(1, 2)^2)
show("9 finite negative integer exponent", CC(1, 2)^(-2))
show("9 coarse real exponent", C7(1, 2)^RealField(5)(2))
show("9 integer exponent one", CC("inf", 1)^1)
show("9 integer exponent seven", C7(7/8, 1/4)^7)

show("10 both NaN", CC("inf", "inf") * CC(0, 1))
show("10 one NaN", CC("inf", 1) * CC(0, 1))
show("10 multiply by scalar one", CC("inf", 0) * 1)
show("10 NaN input", C7("nan", 1) * C7(1, 2))

show("14 rounded products", C7(33/32, 1) * C7(31/32, 1))
show("14 coarse complex operand", C7(1, 2) * C5(3, 4))
show("14 coarse real operand", CC(1, 2) * RealField(5)(1/3))

show("15 2-bit sin", C2(1, 1).sin())
show("15 2-bit cos", C2(1, 1).cos())
show("15 2-bit exp", C2(1, 2).exp())
show("15 7-bit log", C7(1, 1).log())
show("15 rounded squared norm", C2(1/8, 3/4).log())
show("15 rounded hyperbolic factor", C24(0, 1).cos())
show("15 signed sin", C7("-0", "-0").sin())
show("15 signed cos", C7("-0", "-0").cos())
show("15 log below the cut", CC(-1, "-0").log())
show("15 log of two signed zeros", C7("-0", "-0").log())
show("15 log of two infinities", C7("-inf", "-inf").log())
show("15 log of NaN and infinity", C7("nan", "inf").log())
show("15 exp of infinite real", CC("inf", 0).exp())
show("15 sin of infinite imaginary", CC(0, "inf").sin())

show("16 decimal divisor", CC("0.1", "0.2") / CC("0.1"))
show("16 coarse divisor", C7(1, 2) / C5(3, 4))
show("16 reflected division", 1 / CC(1, 2))
show("16 zero divisor", CC(1) / CC(0))
show("16 infinite divisor", CC(1, 2) / CC("inf", 1))
show("16 infinite numerator", CC("inf", 1) / CC(1, 2))
show("16 signed zero quotient", C7(0) / C7(-2, "-0"))

R = RealField(7)
show("log negative RR", log(RR(-2), 2))
show("log negative keyword", log(RR(-2), base=2))
show("log negative RR method", RR(-2).log(2))
show("log negative coarse base", log(R(-2), RealField(2)(2)))
show("log negative real method", R(-2).log(3))
show("log negative base zero", log(R(-1/4), 0))
show("log negative base one", log(R(-1), 1))
show("log negative infinity", log(R("-inf"), 2))
show("log negative double", log(RDF(-2), 2))
show("log negative double base one", log(RDF(-2), 1))
show("log negative real complex base", log(R(-2), CC(2)))
show("log negative imaginary complex base", log(RR(-2), CC(0, 1)))
show("log negative double imaginary base", log(RDF(-2), CDF(0, 1)))
symbolic_log = I*pi + log(2)
print("log negative exact base", bool(log(RR(-2), -2) == SR(CC(-2).log()) / symbolic_log))
print("log negative exact input", bool(log(-2, 2) == symbolic_log / log(2)))
show("log negative Python float and coarse base", log(-2.0r, R(2)))
z = log(-2.0r, 2.0r)
print("log negative Python float", type(z).__name__, component(z.real), component(z.imag))
print("9 symbolic exponent", CC(1, 2)^pi)
