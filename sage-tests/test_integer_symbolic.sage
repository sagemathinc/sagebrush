# Integers from exact symbolic constants (Sage 10.10).  The inputs Sage refuses
# and Sagebrush proves are in test_integer_symbolic.deviations.md.
def show(label, f):
    try:
        v = f()
        print(label, "->", v)
    except Exception as e:
        print(label, "!!", type(e).__name__)

# k from log(b^k)/log(b)
powers = {2: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
          3: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
          4: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
          5: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
          6: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
          7: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
          8: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
          9: [1, 2, 3, 4, 5, 6, 7, 8, 9],
          10: [1, 2, 3, 4, 5, 6, 7, 8, 9],
          11: [1],
          12: [1]}
for b in sorted(powers):
    print(b, [Integer(log(b^k)/log(b)) == k for k in powers[b]])

show("Integer(4*sinh(log(2)))", lambda: Integer(4*sinh(log(2))))
show("Integer(4*cosh(log(2)))", lambda: Integer(4*cosh(log(2))))
show("Integer(5*tanh(log(2)))", lambda: Integer(5*tanh(log(2))))
show("Integer(5*tanh(log(3)))", lambda: Integer(5*tanh(log(3))))
show("DihedralGroup(log(243)/log(3)).order()", lambda: DihedralGroup(log(243)/log(3)).order())
show("ZZ(log(243)/log(3))", lambda: ZZ(log(243)/log(3)))
show("ZZ(SR(2.0))", lambda: ZZ(SR(2.0)))
show("Integer(SR(2.5))", lambda: Integer(SR(2.5)))
show("Integer(3*log(4)/log(8))", lambda: Integer(3*log(4)/log(8)))
show("Integer(log(4)/log(8))", lambda: Integer(log(4)/log(8)))
show("Integer(log(10)/log(3))", lambda: Integer(log(10)/log(3)))
show("Integer(log(3^40+1)/log(3))", lambda: Integer(log(3^40+1)/log(3)))
show("Integer(log(2^1000+1)/log(2))", lambda: Integer(log(2^1000+1)/log(2)))
show("Integer(-log(243)/log(3))", lambda: Integer(-log(243)/log(3)))
show("Integer(log(243)/log(3)+1)", lambda: Integer(log(243)/log(3)+1))
show("Integer(10^20*log(243)/log(3))", lambda: Integer(10^20*log(243)/log(3)))
show("Integer(2^(log(5)/log(2)))", lambda: Integer(2^(log(5)/log(2))))
show("Integer(exp(2*log(5)))", lambda: Integer(exp(2*log(5))))
show("Integer(log(8.0)/log(2))", lambda: Integer(log(8.0)/log(2)))
show("Integer(pi*10^20)", lambda: Integer(pi*10^20))
show("Integer(exp(pi*sqrt(163)))", lambda: Integer(exp(pi*sqrt(163))))
show("Integer(3+exp(SR(-300)))", lambda: Integer(3+exp(SR(-300))))
show("Integer(tanh(SR(100)))", lambda: Integer(tanh(SR(100))))
show("Integer(euler_gamma)", lambda: Integer(euler_gamma))
show("Integer(I)", lambda: Integer(I))
show("Integer(SR(oo))", lambda: Integer(SR(oo)))
show("Integer(SR(x))", lambda: Integer(SR(x)))
show("Integer(sqrt(2)*sqrt(8))", lambda: Integer(sqrt(2)*sqrt(8)))
show("GF(log(243)/log(3)).order()", lambda: GF(log(243)/log(3)).order())
show("Mod(2,6) % (log(243)/log(3)-2)", lambda: Mod(2,6) % (log(243)/log(3)-2))

# The order of a residue ring or finite field is decided, not truncated.
show("Zmod(log(1000)/log(10))", lambda: Zmod(log(1000)/log(10)))
show("Zmod(log(243)/log(3))", lambda: Zmod(log(243)/log(3)))
show("Zmod(pi)", lambda: Zmod(pi))
show("Zmod(sqrt(2))", lambda: Zmod(sqrt(2)))
show("Zmod(SR(7)/2)", lambda: Zmod(SR(7)/2))
show("Zmod(QQ(7)/2)", lambda: Zmod(QQ(7)/2))
show("Zmod(2.5)", lambda: Zmod(2.5))
show("Zmod(7.0)", lambda: Zmod(7.0))
show("GF(pi)", lambda: GF(pi))
show("GF(2.5)", lambda: GF(2.5))
show("GF(5.0)", lambda: GF(5.0))
show("GF(SR(5.0))", lambda: GF(SR(5.0)))

# Nested forms: each decided part is replaced by its value, and values that
# are only close to an integer are refused.
def integers(rows):
    for label, f in rows:
        try:
            print(label, "->", Integer(f()))
        except Exception as e:
            print(label, "!!", type(e).__name__)

integers([
    ("(log(8)/log(2))", lambda: (log(8)/log(2))),
    ("sqrt((log(8)/log(2))^2)", lambda: sqrt((log(8)/log(2))^2)),
    ("1/(log(8)/log(2))", lambda: 1/(log(8)/log(2))),
    ("ceil((log(8)/log(2))/2)", lambda: ceil((log(8)/log(2))/2)),
    ("sgn((log(8)/log(2))-7)", lambda: sgn((log(8)/log(2))-7)),
    ("factorial(log(8)/log(2))", lambda: factorial(log(8)/log(2))),
    ("sin(pi*(log(8)/log(2)))", lambda: sin(pi*(log(8)/log(2)))),
    ("sinh(arcsinh(log(8)/log(2)))", lambda: sinh(arcsinh(log(8)/log(2)))),
    ("(log(8)/log(2))+floor(e)", lambda: (log(8)/log(2))+floor(e)),
    ("(log(9)/log(3))^2", lambda: (log(9)/log(3))^2),
    ("(log(9)/log(3))^3-1", lambda: (log(9)/log(3))^3-1),
    ("ceil(log(9)/log(3))", lambda: ceil(log(9)/log(3))),
    ("ceil((log(9)/log(3))-1/3)", lambda: ceil((log(9)/log(3))-1/3)),
    ("exp(log(log(9)/log(3)))", lambda: exp(log(log(9)/log(3)))),
    ("2^(log(9)/log(3))", lambda: 2^(log(9)/log(3))),
    ("cos(pi*(log(9)/log(3))/2)", lambda: cos(pi*(log(9)/log(3))/2)),
    ("binomial(log(9)/log(3),2)", lambda: binomial(log(9)/log(3),2)),
    ("floor(pi*(log(9)/log(3)))", lambda: floor(pi*(log(9)/log(3)))),
    ("(log(243)/log(3))", lambda: (log(243)/log(3))),
    ("sqrt((log(243)/log(3))^2)", lambda: sqrt((log(243)/log(3))^2)),
    ("1/(log(243)/log(3))", lambda: 1/(log(243)/log(3))),
    ("ceil((log(243)/log(3))/2)", lambda: ceil((log(243)/log(3))/2)),
    ("sgn((log(243)/log(3))-7)", lambda: sgn((log(243)/log(3))-7)),
    ("factorial(log(243)/log(3))", lambda: factorial(log(243)/log(3))),
    ("sin(pi*(log(243)/log(3)))", lambda: sin(pi*(log(243)/log(3)))),
    ("sinh(arcsinh(log(243)/log(3)))", lambda: sinh(arcsinh(log(243)/log(3)))),
    ("(log(243)/log(3))+floor(e)", lambda: (log(243)/log(3))+floor(e)),
    ("(log(125)/log(5))^2", lambda: (log(125)/log(5))^2),
    ("(log(125)/log(5))^3-1", lambda: (log(125)/log(5))^3-1),
    ("ceil(log(125)/log(5))", lambda: ceil(log(125)/log(5))),
    ("ceil((log(125)/log(5))-1/3)", lambda: ceil((log(125)/log(5))-1/3)),
    ("exp(log(log(125)/log(5)))", lambda: exp(log(log(125)/log(5)))),
    ("2^(log(125)/log(5))", lambda: 2^(log(125)/log(5))),
    ("cos(pi*(log(125)/log(5))/2)", lambda: cos(pi*(log(125)/log(5))/2)),
    ("binomial(log(125)/log(5),2)", lambda: binomial(log(125)/log(5),2)),
    ("floor(pi*(log(125)/log(5)))", lambda: floor(pi*(log(125)/log(5)))),
    ("(log(4)/log(8))", lambda: (log(4)/log(8))),
    ("sqrt((log(4)/log(8))^2)", lambda: sqrt((log(4)/log(8))^2)),
    ("1/(log(4)/log(8))", lambda: 1/(log(4)/log(8))),
    ("ceil((log(4)/log(8))/2)", lambda: ceil((log(4)/log(8))/2)),
    ("sgn((log(4)/log(8))-7)", lambda: sgn((log(4)/log(8))-7)),
    ("factorial(log(4)/log(8))", lambda: factorial(log(4)/log(8))),
    ("sin(pi*(log(4)/log(8)))", lambda: sin(pi*(log(4)/log(8)))),
    ("sinh(arcsinh(log(4)/log(8)))", lambda: sinh(arcsinh(log(4)/log(8)))),
    ("(log(4)/log(8))*(sqrt(2)+1)*(sqrt(2)-1)", lambda: (log(4)/log(8))*(sqrt(2)+1)*(sqrt(2)-1)),
    ("(log(4)/log(8))+floor(e)", lambda: (log(4)/log(8))+floor(e)),
    ("(log(8)/log(4))^2", lambda: (log(8)/log(4))^2),
    ("(log(8)/log(4))^3-1", lambda: (log(8)/log(4))^3-1),
    ("ceil(log(8)/log(4))", lambda: ceil(log(8)/log(4))),
    ("ceil((log(8)/log(4))-1/3)", lambda: ceil((log(8)/log(4))-1/3)),
    ("exp(log(log(8)/log(4)))", lambda: exp(log(log(8)/log(4)))),
    ("2^(log(8)/log(4))", lambda: 2^(log(8)/log(4))),
    ("cos(pi*(log(8)/log(4))/2)", lambda: cos(pi*(log(8)/log(4))/2)),
    ("floor(pi*(log(8)/log(4)))", lambda: floor(pi*(log(8)/log(4)))),
    ("1/(log(1/8)/log(2))", lambda: 1/(log(1/8)/log(2))),
    ("ceil((log(1/8)/log(2))/2)", lambda: ceil((log(1/8)/log(2))/2)),
    ("sgn((log(1/8)/log(2))-7)", lambda: sgn((log(1/8)/log(2))-7)),
    ("factorial(log(1/8)/log(2))", lambda: factorial(log(1/8)/log(2))),
    ("(4*sinh(log(2)))^2", lambda: (4*sinh(log(2)))^2),
    ("(4*sinh(log(2)))^3-1", lambda: (4*sinh(log(2)))^3-1),
    ("ceil(4*sinh(log(2)))", lambda: ceil(4*sinh(log(2)))),
    ("ceil((4*sinh(log(2)))-1/3)", lambda: ceil((4*sinh(log(2)))-1/3)),
    ("exp(log(4*sinh(log(2))))", lambda: exp(log(4*sinh(log(2))))),
    ("2^(4*sinh(log(2)))", lambda: 2^(4*sinh(log(2)))),
    ("cos(pi*(4*sinh(log(2)))/2)", lambda: cos(pi*(4*sinh(log(2)))/2)),
    ("binomial(4*sinh(log(2)),2)", lambda: binomial(4*sinh(log(2)),2)),
    ("floor(pi*(4*sinh(log(2))))", lambda: floor(pi*(4*sinh(log(2))))),
    ("(exp(log(7)/log(2)*log(2)))", lambda: (exp(log(7)/log(2)*log(2)))),
    ("sqrt((exp(log(7)/log(2)*log(2)))^2)", lambda: sqrt((exp(log(7)/log(2)*log(2)))^2)),
    ("1/(exp(log(7)/log(2)*log(2)))", lambda: 1/(exp(log(7)/log(2)*log(2)))),
    ("ceil((exp(log(7)/log(2)*log(2)))/2)", lambda: ceil((exp(log(7)/log(2)*log(2)))/2)),
    ("sgn((exp(log(7)/log(2)*log(2)))-7)", lambda: sgn((exp(log(7)/log(2)*log(2)))-7)),
    ("factorial(exp(log(7)/log(2)*log(2)))", lambda: factorial(exp(log(7)/log(2)*log(2)))),
    ("sin(pi*(exp(log(7)/log(2)*log(2))))", lambda: sin(pi*(exp(log(7)/log(2)*log(2))))),
    ("sinh(arcsinh(exp(log(7)/log(2)*log(2))))", lambda: sinh(arcsinh(exp(log(7)/log(2)*log(2))))),
    ("(exp(log(7)/log(2)*log(2)))+floor(e)", lambda: (exp(log(7)/log(2)*log(2)))+floor(e)),
    ("(sqrt(log(16)/log(2)))^2", lambda: (sqrt(log(16)/log(2)))^2),
    ("(sqrt(log(16)/log(2)))^3-1", lambda: (sqrt(log(16)/log(2)))^3-1),
    ("ceil(sqrt(log(16)/log(2)))", lambda: ceil(sqrt(log(16)/log(2)))),
    ("ceil((sqrt(log(16)/log(2)))-1/3)", lambda: ceil((sqrt(log(16)/log(2)))-1/3)),
    ("exp(log(sqrt(log(16)/log(2))))", lambda: exp(log(sqrt(log(16)/log(2))))),
    ("2^(sqrt(log(16)/log(2)))", lambda: 2^(sqrt(log(16)/log(2)))),
    ("cos(pi*(sqrt(log(16)/log(2)))/2)", lambda: cos(pi*(sqrt(log(16)/log(2)))/2)),
    ("binomial(sqrt(log(16)/log(2)),2)", lambda: binomial(sqrt(log(16)/log(2)),2)),
    ("floor(pi*(sqrt(log(16)/log(2))))", lambda: floor(pi*(sqrt(log(16)/log(2))))),
    ("(floor(log(1000)/log(10)))", lambda: (floor(log(1000)/log(10)))),
    ("sqrt((floor(log(1000)/log(10)))^2)", lambda: sqrt((floor(log(1000)/log(10)))^2)),
    ("1/(floor(log(1000)/log(10)))", lambda: 1/(floor(log(1000)/log(10)))),
    ("ceil((floor(log(1000)/log(10)))/2)", lambda: ceil((floor(log(1000)/log(10)))/2)),
    ("sgn((floor(log(1000)/log(10)))-7)", lambda: sgn((floor(log(1000)/log(10)))-7)),
    ("factorial(floor(log(1000)/log(10)))", lambda: factorial(floor(log(1000)/log(10)))),
    ("sin(pi*(floor(log(1000)/log(10))))", lambda: sin(pi*(floor(log(1000)/log(10))))),
    ("sinh(arcsinh(floor(log(1000)/log(10))))", lambda: sinh(arcsinh(floor(log(1000)/log(10))))),
    ("(floor(log(1000)/log(10)))+floor(e)", lambda: (floor(log(1000)/log(10)))+floor(e)),
    ("(log(8)/log(2))*(log(8)/log(2))", lambda: (log(8)/log(2))*(log(8)/log(2))),
    ("(log(8)/log(2))*(log(9)/log(3))", lambda: (log(8)/log(2))*(log(9)/log(3))),
    ("(log(8)/log(2))*(log(243)/log(3))", lambda: (log(8)/log(2))*(log(243)/log(3))),
    ("(log(8)/log(2))*(log(125)/log(5))", lambda: (log(8)/log(2))*(log(125)/log(5))),
    ("(log(8)/log(2))*(log(4)/log(8))", lambda: (log(8)/log(2))*(log(4)/log(8))),
    ("(log(8)/log(2))*(log(8)/log(4))", lambda: (log(8)/log(2))*(log(8)/log(4))),
    ("(log(8)/log(2))*(4*sinh(log(2)))", lambda: (log(8)/log(2))*(4*sinh(log(2)))),
    ("(log(9)/log(3))*(log(9)/log(3))", lambda: (log(9)/log(3))*(log(9)/log(3))),
    ("(log(9)/log(3))*(log(243)/log(3))", lambda: (log(9)/log(3))*(log(243)/log(3))),
    ("(log(9)/log(3))*(log(125)/log(5))", lambda: (log(9)/log(3))*(log(125)/log(5))),
    ("(log(9)/log(3))*(log(4)/log(8))", lambda: (log(9)/log(3))*(log(4)/log(8))),
    ("(log(9)/log(3))*(log(8)/log(4))", lambda: (log(9)/log(3))*(log(8)/log(4))),
    ("(log(9)/log(3))*(4*sinh(log(2)))", lambda: (log(9)/log(3))*(4*sinh(log(2)))),
    ("(log(243)/log(3))*(log(243)/log(3))", lambda: (log(243)/log(3))*(log(243)/log(3))),
    ("(log(243)/log(3))*(log(125)/log(5))", lambda: (log(243)/log(3))*(log(125)/log(5))),
    ("(log(243)/log(3))*(log(4)/log(8))", lambda: (log(243)/log(3))*(log(4)/log(8))),
    ("(log(243)/log(3))*(log(8)/log(4))", lambda: (log(243)/log(3))*(log(8)/log(4))),
    ("(log(243)/log(3))*(4*sinh(log(2)))", lambda: (log(243)/log(3))*(4*sinh(log(2)))),
    ("(log(125)/log(5))*(log(125)/log(5))", lambda: (log(125)/log(5))*(log(125)/log(5))),
    ("(log(125)/log(5))*(log(4)/log(8))", lambda: (log(125)/log(5))*(log(4)/log(8))),
    ("(log(125)/log(5))*(log(8)/log(4))", lambda: (log(125)/log(5))*(log(8)/log(4))),
    ("(log(125)/log(5))*(4*sinh(log(2)))", lambda: (log(125)/log(5))*(4*sinh(log(2)))),
    ("(log(4)/log(8))*(log(4)/log(8))", lambda: (log(4)/log(8))*(log(4)/log(8))),
    ("(log(4)/log(8))*(log(8)/log(4))", lambda: (log(4)/log(8))*(log(8)/log(4))),
    ("(log(4)/log(8))*(4*sinh(log(2)))", lambda: (log(4)/log(8))*(4*sinh(log(2)))),
    ("(log(8)/log(4))*(log(8)/log(4))", lambda: (log(8)/log(4))*(log(8)/log(4))),
    ("(log(8)/log(4))*(log(1/8)/log(2))", lambda: (log(8)/log(4))*(log(1/8)/log(2))),
    ("(log(8)/log(4))*(4*sinh(log(2)))", lambda: (log(8)/log(4))*(4*sinh(log(2)))),
    ("(4*sinh(log(2)))*(4*sinh(log(2)))", lambda: (4*sinh(log(2)))*(4*sinh(log(2)))),
    ("(log(8)/log(2))*(log(8)/log(2))-floor(log(8)/log(2))", lambda: (log(8)/log(2))*(log(8)/log(2))-floor(log(8)/log(2))),
    ("sqrt((log(8)/log(2))^2*(log(9)/log(3))^2)", lambda: sqrt((log(8)/log(2))^2*(log(9)/log(3))^2)),
    ("factorial(log(8)/log(2))/(log(9)/log(3))", lambda: factorial(log(8)/log(2))/(log(9)/log(3))),
    ("(log(8)/log(2))*(log(243)/log(3))-floor(log(8)/log(2))", lambda: (log(8)/log(2))*(log(243)/log(3))-floor(log(8)/log(2))),
    ("sqrt((log(9)/log(3))^2*(log(8)/log(2))^2)", lambda: sqrt((log(9)/log(3))^2*(log(8)/log(2))^2)),
    ("factorial(log(9)/log(3))/(log(8)/log(2))", lambda: factorial(log(9)/log(3))/(log(8)/log(2))),
    ("log((2^(log(9)/log(3)))^(log(9)/log(3)))/log(2)", lambda: log((2^(log(9)/log(3)))^(log(9)/log(3)))/log(2)),
    ("floor((log(9)/log(3))*(log(243)/log(3))/4)", lambda: floor((log(9)/log(3))*(log(243)/log(3))/4)),
    ("(log(243)/log(3))^(log(8)/log(2))", lambda: (log(243)/log(3))^(log(8)/log(2))),
    ("log((2^(log(243)/log(3)))^(log(8)/log(2)))/log(2)", lambda: log((2^(log(243)/log(3)))^(log(8)/log(2)))/log(2)),
    ("floor((log(243)/log(3))*(log(9)/log(3))/4)", lambda: floor((log(243)/log(3))*(log(9)/log(3))/4)),
    ("sqrt((log(243)/log(3))^2*(log(243)/log(3))^2)", lambda: sqrt((log(243)/log(3))^2*(log(243)/log(3))^2)),
    ("factorial(log(243)/log(3))/(log(243)/log(3))", lambda: factorial(log(243)/log(3))/(log(243)/log(3))),
    ("log(log(e^e))", lambda: log(log(e^e))),
    ("log(log(exp(exp(SR(1)))))", lambda: log(log(exp(exp(SR(1)))))),
    ("sin(arcsin(SR(1)/3))*3", lambda: sin(arcsin(SR(1)/3))*3),
    ("cos(arccos(SR(1)/3))*3", lambda: cos(arccos(SR(1)/3))*3),
    ("tan(arctan(SR(1)/3))*3", lambda: tan(arctan(SR(1)/3))*3),
    ("cos(arcsin(SR(3)/5))*5", lambda: cos(arcsin(SR(3)/5))*5),
    ("sin(arccos(SR(3)/5))*5", lambda: sin(arccos(SR(3)/5))*5),
    ("tan(arcsin(SR(3)/5))*4", lambda: tan(arcsin(SR(3)/5))*4),
    ("sin(arctan(SR(3)/4))*5", lambda: sin(arctan(SR(3)/4))*5),
    ("cos(arctan(SR(3)/4))*5", lambda: cos(arctan(SR(3)/4))*5),
    ("cosh(arccosh(SR(3)))", lambda: cosh(arccosh(SR(3)))),
    ("cosh(arcsinh(SR(3)/4))*4", lambda: cosh(arcsinh(SR(3)/4))*4),
    ("sinh(arccosh(SR(5)/3))*3", lambda: sinh(arccosh(SR(5)/3))*3),
    ("1/cos(arccos(SR(1)/3))", lambda: 1/cos(arccos(SR(1)/3))),
    ("cot(arctan(SR(1)/3))", lambda: cot(arctan(SR(1)/3))),
    ("exp(arcsinh(SR(3)/4))", lambda: exp(arcsinh(SR(3)/4))),
    ("exp(arccosh(SR(5)/4))", lambda: exp(arccosh(SR(5)/4))),
    ("exp(arctanh(SR(3)/5))", lambda: exp(arctanh(SR(3)/5))),
    ("exp(2*arctanh(SR(1)/3))", lambda: exp(2*arctanh(SR(1)/3))),
    ("arcsin(sin(SR(1)))", lambda: arcsin(sin(SR(1)))),
    ("arctan(tan(SR(1)))", lambda: arctan(tan(SR(1)))),
    ("arccos(cos(SR(1)))", lambda: arccos(cos(SR(1)))),
    ("arccos(cos(SR(5)))", lambda: arccos(cos(SR(5)))),
    ("arcsinh(sinh(SR(2)))", lambda: arcsinh(sinh(SR(2)))),
    ("arctanh(tanh(SR(2)))", lambda: arctanh(tanh(SR(2)))),
    ("arccosh(cosh(SR(2)))", lambda: arccosh(cosh(SR(2)))),
    ("arccosh(cosh(SR(-2)))", lambda: arccosh(cosh(SR(-2)))),
    ("log(e^(I*pi))/(I*pi)", lambda: log(e^(I*pi))/(I*pi)),
    ("log(exp(7*I))/I", lambda: log(exp(7*I))/I),
    ("exp(I*pi*log(8)/log(2))", lambda: exp(I*pi*log(8)/log(2))),
    ("exp(SR(3))*exp(SR(-3))", lambda: exp(SR(3))*exp(SR(-3))),
    ("exp(SR(1)/2)^2/e", lambda: exp(SR(1)/2)^2/e),
    ("cosh(log(2))+sinh(log(2))", lambda: cosh(log(2))+sinh(log(2))),
    ("cosh(log(3))*3", lambda: cosh(log(3))*3),
    ("tanh(log(2))*5", lambda: tanh(log(2))*5),
    ("coth(log(2))*3", lambda: coth(log(2))*3),
    ("coth(log(3))*4", lambda: coth(log(3))*4),
    ("sech(log(2))*5", lambda: sech(log(2))*5),
    ("csch(log(2))*3", lambda: csch(log(2))*3),
    ("exp(log(2)-log(4))*2", lambda: exp(log(2)-log(4))*2),
    ("exp(log(6)/2)^2", lambda: exp(log(6)/2)^2),
    ("exp(3*log(2)/3)", lambda: exp(3*log(2)/3)),
    ("2^(log(9)/log(4))", lambda: 2^(log(9)/log(4))),
    ("10^(log(7)/log(10))", lambda: 10^(log(7)/log(10))),
    ("5^(log(4)/log(25))", lambda: 5^(log(4)/log(25))),
    ("sqrt(5)^(log(9)/log(5))", lambda: sqrt(5)^(log(9)/log(5))),
    ("log(log(9)/log(3))/log(2)", lambda: log(log(9)/log(3))/log(2)),
    ("log(log(256)/log(2))/log(2)", lambda: log(log(256)/log(2))/log(2)),
    ("log(log(log(2^16)/log(2))/log(2))/log(2)", lambda: log(log(log(2^16)/log(2))/log(2))/log(2)),
    ("log(e^5)", lambda: log(e^5)),
    ("log(e^2)*log(e^3)", lambda: log(e^2)*log(e^3)),
    ("log(10)/log(100)*4", lambda: log(10)/log(100)*4),
    ("log(36)/log(6)", lambda: log(36)/log(6)),
    ("log(216)/log(6)*log(100)/log(10)", lambda: log(216)/log(6)*log(100)/log(10)),
    ("floor(log(2^100)/log(2))", lambda: floor(log(2^100)/log(2))),
    ("ceil(log(2^100)/log(2))", lambda: ceil(log(2^100)/log(2))),
    ("floor(log(2^100-1)/log(2))", lambda: floor(log(2^100-1)/log(2))),
    ("ceil(log(2^100+1)/log(2))", lambda: ceil(log(2^100+1)/log(2))),
    ("floor(log(1001)/log(10))", lambda: floor(log(1001)/log(10))),
    ("ceil(log(999)/log(10))", lambda: ceil(log(999)/log(10))),
    ("floor(sqrt(SR(2))*10^20)", lambda: floor(sqrt(SR(2))*10^20)),
    ("floor(pi*10^20)+ceil(e)", lambda: floor(pi*10^20)+ceil(e)),
    ("floor(exp(pi*sqrt(163)))", lambda: floor(exp(pi*sqrt(163)))),
    ("floor(-pi)", lambda: floor(-pi)),
    ("ceil(-pi)", lambda: ceil(-pi)),
    ("floor(e^pi)-floor(pi^e)", lambda: floor(e^pi)-floor(pi^e)),
    ("sgn(pi-3)", lambda: sgn(pi-3)),
    ("sgn(3-pi)", lambda: sgn(3-pi)),
    ("abs(3+4*I)", lambda: abs(3+4*I)),
    ("abs(exp(I))", lambda: abs(exp(I))),
    ("abs(e^(2*I))*3", lambda: abs(e^(2*I))*3),
    ("conjugate(1+I)*(1+I)", lambda: conjugate(1+I)*(1+I)),
    ("(1+I)*(1-I)", lambda: (1+I)*(1-I)),
    ("(1+I)^4", lambda: (1+I)^4),
    ("exp(I*pi/7)^7", lambda: exp(I*pi/7)^7),
    ("cos(pi/7)*0+4", lambda: cos(pi/7)*0+4),
    ("cos(pi/3)*8", lambda: cos(pi/3)*8),
    ("sqrt(8)/sqrt(2)", lambda: sqrt(8)/sqrt(2)),
    ("sqrt(2)*sqrt(2+0*pi)", lambda: sqrt(2)*sqrt(2+0*pi)),
    ("SR(8)^(1/3)", lambda: SR(8)^(1/3)),
    ("SR(2)^(1/2)*SR(2)^(1/2)", lambda: SR(2)^(1/2)*SR(2)^(1/2)),
    ("sqrt(pi^2)/pi", lambda: sqrt(pi^2)/pi),
    ("sqrt(pi)^2/pi", lambda: sqrt(pi)^2/pi),
    ("sqrt(4*pi)/sqrt(pi)", lambda: sqrt(4*pi)/sqrt(pi)),
    ("sqrt(e^2)/e", lambda: sqrt(e^2)/e),
    ("sqrt(e)^2/e", lambda: sqrt(e)^2/e),
    ("gamma(SR(1)/2)^2/pi", lambda: gamma(SR(1)/2)^2/pi),
    ("gamma(SR(7))", lambda: gamma(SR(7))),
    ("factorial(SR(6))/factorial(SR(5))", lambda: factorial(SR(6))/factorial(SR(5))),
    ("zeta(SR(2))/pi^2*6", lambda: zeta(SR(2))/pi^2*6),
    ("binomial(SR(10),3)", lambda: binomial(SR(10),3)),
    ("erf(SR(0))", lambda: erf(SR(0))),
    ("arcsin(SR(1))/pi*2", lambda: arcsin(SR(1))/pi*2),
    ("arctan(SR(1))*4/pi", lambda: arctan(SR(1))*4/pi),
    ("arctan2(SR(1),SR(1))*4/pi", lambda: arctan2(SR(1),SR(1))*4/pi),
    ("arccos(SR(-1))/pi", lambda: arccos(SR(-1))/pi),
    ("arctan(SR(2))+arctan(SR(1)/2)-pi/2", lambda: arctan(SR(2))+arctan(SR(1)/2)-pi/2),
    ("(arctan(SR(1)/2)+arctan(SR(1)/3))*4/pi", lambda: (arctan(SR(1)/2)+arctan(SR(1)/3))*4/pi),
    ("sin(pi/6)*2", lambda: sin(pi/6)*2),
    ("cos(pi/5)-cos(2*pi/5)+1/2", lambda: cos(pi/5)-cos(2*pi/5)+1/2),
    ("tan(pi/8)+1-sqrt(2)", lambda: tan(pi/8)+1-sqrt(2)),
    ("pi/pi", lambda: pi/pi),
    ("floor(floor(pi)+log(8)/log(2))", lambda: floor(floor(pi)+log(8)/log(2))),
    ("sqrt(floor(log(1000)/log(10))+log(8)/log(4)*4)", lambda: sqrt(floor(log(1000)/log(10))+log(8)/log(4)*4)),
    ("floor(sqrt(log(1024)/log(2)))", lambda: floor(sqrt(log(1024)/log(2)))),
    ("ceil(sqrt(log(1024)/log(2)))", lambda: ceil(sqrt(log(1024)/log(2)))),
    ("floor(log(factorial(10))/log(10))", lambda: floor(log(factorial(10))/log(10))),
    ("factorial(floor(pi))", lambda: factorial(floor(pi))),
    ("factorial(log(8)/log(2))+log(9)/log(3)", lambda: factorial(log(8)/log(2))+log(9)/log(3)),
    ("2^floor(pi)", lambda: 2^floor(pi)),
    ("(-1)^(log(8)/log(2))", lambda: (-1)^(log(8)/log(2))),
    ("(-2)^(log(8)/log(2))", lambda: (-2)^(log(8)/log(2))),
    ("real_part(3+I*pi)", lambda: real_part(3+I*pi)),
    ("imag_part(3*I+pi)", lambda: imag_part(3*I+pi)),
    ("coth(SR(30))", lambda: coth(SR(30))),
    ("coth(SR(100))", lambda: coth(SR(100))),
    ("coth(SR(300))", lambda: coth(SR(300))),
    ("cosh(SR(30))/sinh(SR(30))", lambda: cosh(SR(30))/sinh(SR(30))),
    ("1+csch(SR(30))", lambda: 1+csch(SR(30))),
    ("1/(1-exp(SR(-60)))", lambda: 1/(1-exp(SR(-60)))),
    ("tanh(SR(30))", lambda: tanh(SR(30))),
    ("tanh(SR(300))", lambda: tanh(SR(300))),
    ("sech(SR(100))+2", lambda: sech(SR(100))+2),
    ("exp(SR(-1000))+3", lambda: exp(SR(-1000))+3),
    ("exp(SR(100))/(exp(SR(100))+1)", lambda: exp(SR(100))/(exp(SR(100))+1)),
    ("(1+exp(SR(-50)))^3", lambda: (1+exp(SR(-50)))^3),
    ("(1+exp(SR(-90))+exp(SR(-91)))^20", lambda: (1+exp(SR(-90))+exp(SR(-91)))^20),
    ("log(8)/log(2)+exp(SR(-60))", lambda: log(8)/log(2)+exp(SR(-60))),
    ("log(8)/log(2)*log(3^40+1)/log(3)", lambda: log(8)/log(2)*log(3^40+1)/log(3)),
    ("log(3^40+1)/log(3)+log(9)/log(3)", lambda: log(3^40+1)/log(3)+log(9)/log(3)),
    ("sqrt(log(2^64+1)/log(2))", lambda: sqrt(log(2^64+1)/log(2))),
    ("sqrt(log(16)/log(2)+exp(SR(-80)))", lambda: sqrt(log(16)/log(2)+exp(SR(-80)))),
    ("floor(log(8)/log(2))+exp(SR(-80))", lambda: floor(log(8)/log(2))+exp(SR(-80))),
    ("sin(arcsin(SR(1)/3))*3+1/10^30", lambda: sin(arcsin(SR(1)/3))*3+1/10^30),
    ("sin(arcsin(SR(1)/3))*3+pi/10^30", lambda: sin(arcsin(SR(1)/3))*3+pi/10^30),
    ("log(log(e^e))+exp(SR(-90))", lambda: log(log(e^e))+exp(SR(-90))),
    ("log(log(e^e+exp(SR(-90))))", lambda: log(log(e^e+exp(SR(-90))))),
    ("log(exp(SR(3))+exp(SR(-90)))", lambda: log(exp(SR(3))+exp(SR(-90)))),
    ("pi*10^20", lambda: pi*10^20),
    ("pi*10^30+log(8)/log(2)", lambda: pi*10^30+log(8)/log(2)),
    ("exp(pi*sqrt(163))", lambda: exp(pi*sqrt(163))),
    ("exp(pi*sqrt(163))-floor(exp(pi*sqrt(163)))+1", lambda: exp(pi*sqrt(163))-floor(exp(pi*sqrt(163)))+1),
    ("cos(SR(10)^-30)", lambda: cos(SR(10)^-30)),
    ("cos(SR(10)^-30)*log(8)/log(2)", lambda: cos(SR(10)^-30)*log(8)/log(2)),
    ("sum(cos(SR(i)) for i in range(1,98))", lambda: sum(cos(SR(i)) for i in range(1,98))),
    ("sum(cos(SR(i)) for i in range(1,98))-sum(cos(SR(i)) for i in range(1,97))-cos(SR(97))+1", lambda: sum(cos(SR(i)) for i in range(1,98))-sum(cos(SR(i)) for i in range(1,97))-cos(SR(97))+1),
    ("sum(sin(SR(i)) for i in range(1,98))", lambda: sum(sin(SR(i)) for i in range(1,98))),
    ("1/tanh(SR(60))", lambda: 1/tanh(SR(60))),
    ("cosh(SR(1)/10^20)", lambda: cosh(SR(1)/10^20)),
    ("(cosh(SR(60))/sinh(SR(60)))^5", lambda: (cosh(SR(60))/sinh(SR(60)))^5),
    ("erf(SR(10))", lambda: erf(SR(10))),
    ("sqrt(1+exp(SR(-100)))", lambda: sqrt(1+exp(SR(-100)))),
    ("(sqrt(2)+1)*(sqrt(2)-1)+exp(SR(-70))", lambda: (sqrt(2)+1)*(sqrt(2)-1)+exp(SR(-70))),
    ("log(2^200+1)/log(2)", lambda: log(2^200+1)/log(2)),
    ("log(2^200+1)/log(2)*log(8)/log(2)", lambda: log(2^200+1)/log(2)*log(8)/log(2)),
    ("floor(log(2^200+1)/log(2))+tanh(SR(90))", lambda: floor(log(2^200+1)/log(2))+tanh(SR(90))),
    ("abs(tanh(SR(90)))", lambda: abs(tanh(SR(90)))),
    ("max_symbolic(tanh(SR(90)),tanh(SR(91)))", lambda: max_symbolic(tanh(SR(90)),tanh(SR(91)))),
    ("exp(log(5)+exp(SR(-90)))", lambda: exp(log(5)+exp(SR(-90)))),
    ("gamma(3+exp(SR(-90)))", lambda: gamma(3+exp(SR(-90)))),
    ("arctan(tan(SR(1)))+exp(SR(-80))", lambda: arctan(tan(SR(1)))+exp(SR(-80))),
])

class OnlyInt:
    def __int__(self):
        return 7

class OnlyIndex:
    def __index__(self):
        return 7

for order in (OnlyInt(), OnlyIndex()):
    show("GF of an object", lambda: GF(order))
    show("Zmod of an object", lambda: Zmod(order))
