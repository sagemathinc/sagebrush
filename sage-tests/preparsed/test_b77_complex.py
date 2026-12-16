# Generated from ../test_b77_complex.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5); _sage_const_7 = Integer(7); _sage_const_24 = Integer(24); _sage_const_8 = Integer(8); _sage_const_4 = Integer(4); _sage_const_33 = Integer(33); _sage_const_32 = Integer(32); _sage_const_31 = Integer(31); _sage_const_3 = Integer(3)# Sage 10.10. Compare exact components, including signed zero and specials.
from math import copysign, isinf, isnan

def component(x):
    f = float(x)
    if isnan(f):
        return "NaN"
    if isinf(f):
        return "-inf" if f < _sage_const_0  else "+inf"
    if x == _sage_const_0 :
        return "-0" if copysign(_sage_const_1 , f) < _sage_const_0  else "+0"
    if hasattr(x, "exact_rational"):
        return str(x.exact_rational())
    return repr(f)

def show(label, z):
    print(label, z.parent().precision(), component(z.real()), component(z.imag()))

C2 = ComplexField(_sage_const_2 )
C5 = ComplexField(_sage_const_5 )
C7 = ComplexField(_sage_const_7 )
C24 = ComplexField(_sage_const_24 )

show("9 complex zero exponent", CC(_sage_const_0 )**CC(_sage_const_0 ))
show("9 complex positive exponent at zero", CC(_sage_const_0 )**CC(_sage_const_1 ))
show("9 integer zero exponent", CC(_sage_const_0 )**_sage_const_0 )
show("9 rational zero exponent", CC(_sage_const_0 )**QQ(_sage_const_0 ))
show("9 negative integer at zero", CC(_sage_const_0 )**(-_sage_const_1 ))
show("9 finite complex exponent", CC(_sage_const_1 , _sage_const_2 )**CC(_sage_const_2 ))
show("9 finite integer exponent", CC(_sage_const_1 , _sage_const_2 )**_sage_const_2 )
show("9 finite negative integer exponent", CC(_sage_const_1 , _sage_const_2 )**(-_sage_const_2 ))
show("9 coarse real exponent", C7(_sage_const_1 , _sage_const_2 )**RealField(_sage_const_5 )(_sage_const_2 ))
show("9 integer exponent one", CC("inf", _sage_const_1 )**_sage_const_1 )
show("9 integer exponent seven", C7(_sage_const_7 /_sage_const_8 , _sage_const_1 /_sage_const_4 )**_sage_const_7 )

show("10 both NaN", CC("inf", "inf") * CC(_sage_const_0 , _sage_const_1 ))
show("10 one NaN", CC("inf", _sage_const_1 ) * CC(_sage_const_0 , _sage_const_1 ))
show("10 multiply by scalar one", CC("inf", _sage_const_0 ) * _sage_const_1 )
show("10 NaN input", C7("nan", _sage_const_1 ) * C7(_sage_const_1 , _sage_const_2 ))

show("14 rounded products", C7(_sage_const_33 /_sage_const_32 , _sage_const_1 ) * C7(_sage_const_31 /_sage_const_32 , _sage_const_1 ))
show("14 coarse complex operand", C7(_sage_const_1 , _sage_const_2 ) * C5(_sage_const_3 , _sage_const_4 ))
show("14 coarse real operand", CC(_sage_const_1 , _sage_const_2 ) * RealField(_sage_const_5 )(_sage_const_1 /_sage_const_3 ))

show("15 2-bit sin", C2(_sage_const_1 , _sage_const_1 ).sin())
show("15 2-bit cos", C2(_sage_const_1 , _sage_const_1 ).cos())
show("15 2-bit exp", C2(_sage_const_1 , _sage_const_2 ).exp())
show("15 7-bit log", C7(_sage_const_1 , _sage_const_1 ).log())
show("15 rounded squared norm", C2(_sage_const_1 /_sage_const_8 , _sage_const_3 /_sage_const_4 ).log())
show("15 rounded hyperbolic factor", C24(_sage_const_0 , _sage_const_1 ).cos())
show("15 signed sin", C7("-0", "-0").sin())
show("15 signed cos", C7("-0", "-0").cos())
show("15 log below the cut", CC(-_sage_const_1 , "-0").log())
show("15 log of two signed zeros", C7("-0", "-0").log())
show("15 log of two infinities", C7("-inf", "-inf").log())
show("15 log of NaN and infinity", C7("nan", "inf").log())
show("15 exp of infinite real", CC("inf", _sage_const_0 ).exp())
show("15 sin of infinite imaginary", CC(_sage_const_0 , "inf").sin())

show("16 decimal divisor", CC("0.1", "0.2") / CC("0.1"))
show("16 coarse divisor", C7(_sage_const_1 , _sage_const_2 ) / C5(_sage_const_3 , _sage_const_4 ))
show("16 reflected division", _sage_const_1  / CC(_sage_const_1 , _sage_const_2 ))
show("16 zero divisor", CC(_sage_const_1 ) / CC(_sage_const_0 ))
show("16 infinite divisor", CC(_sage_const_1 , _sage_const_2 ) / CC("inf", _sage_const_1 ))
show("16 infinite numerator", CC("inf", _sage_const_1 ) / CC(_sage_const_1 , _sage_const_2 ))
show("16 signed zero quotient", C7(_sage_const_0 ) / C7(-_sage_const_2 , "-0"))

R = RealField(_sage_const_7 )
show("log negative RR", log(RR(-_sage_const_2 ), _sage_const_2 ))
show("log negative keyword", log(RR(-_sage_const_2 ), base=_sage_const_2 ))
show("log negative RR method", RR(-_sage_const_2 ).log(_sage_const_2 ))
show("log negative coarse base", log(R(-_sage_const_2 ), RealField(_sage_const_2 )(_sage_const_2 )))
show("log negative real method", R(-_sage_const_2 ).log(_sage_const_3 ))
show("log negative base zero", log(R(-_sage_const_1 /_sage_const_4 ), _sage_const_0 ))
show("log negative base one", log(R(-_sage_const_1 ), _sage_const_1 ))
show("log negative infinity", log(R("-inf"), _sage_const_2 ))
show("log negative double", log(RDF(-_sage_const_2 ), _sage_const_2 ))
show("log negative double base one", log(RDF(-_sage_const_2 ), _sage_const_1 ))
show("log negative real complex base", log(R(-_sage_const_2 ), CC(_sage_const_2 )))
show("log negative imaginary complex base", log(RR(-_sage_const_2 ), CC(_sage_const_0 , _sage_const_1 )))
show("log negative double imaginary base", log(RDF(-_sage_const_2 ), CDF(_sage_const_0 , _sage_const_1 )))
symbolic_log = I*pi + log(_sage_const_2 )
print("log negative exact base", bool(log(RR(-_sage_const_2 ), -_sage_const_2 ) == SR(CC(-_sage_const_2 ).log()) / symbolic_log))
print("log negative exact input", bool(log(-_sage_const_2 , _sage_const_2 ) == symbolic_log / log(_sage_const_2 )))
show("log negative Python float and coarse base", log(-2.0 , R(_sage_const_2 )))
z = log(-2.0 , 2.0 )
print("log negative Python float", type(z).__name__, component(z.real), component(z.imag))
print("9 symbolic exponent", CC(_sage_const_1 , _sage_const_2 )**pi)