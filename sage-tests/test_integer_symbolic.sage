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
    ("arccos(cos(SR(1)))", lambda: arccos(cos(SR(1)))),
    ("arccos(cos(SR(5)))", lambda: arccos(cos(SR(5)))),
    ("arcsinh(sinh(SR(2)))", lambda: arcsinh(sinh(SR(2)))),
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

# Integers through erf, gamma, arg, conjugate and real and imaginary parts,
# and floors of functions that come close to an integer without reaching it.
import math
show("round(erfc(SR(2)/3)+erf(SR(2)/3)-1+(-7))", lambda: round(erfc(SR(2)/3)+erf(SR(2)/3)-1+(-7)))
show("floor(erfc(-pi)+erfc(pi)+(-7))", lambda: floor(erfc(-pi)+erfc(pi)+(-7)))
show("Zmod((erf(SR(1))+erfc(SR(1))+-3)*0+12)", lambda: Zmod((erf(SR(1))+erfc(SR(1))+-3)*0+12))
show("ceil(erf(SR(-1))+erf(SR(1))+(-3))", lambda: ceil(erf(SR(-1))+erf(SR(1))+(-3)))
show("round(erfc(SR(2)/3)+erf(SR(2)/3)-1+(-2))", lambda: round(erfc(SR(2)/3)+erf(SR(2)/3)-1+(-2)))
show("floor(erfc(-pi)+erfc(pi)+(-2))", lambda: floor(erfc(-pi)+erfc(pi)+(-2)))
show("ceil(erf(SR(-1))+erf(SR(1))+(0))", lambda: ceil(erf(SR(-1))+erf(SR(1))+(0)))
show("round(erfc(SR(2)/3)+erf(SR(2)/3)-1+(1))", lambda: round(erfc(SR(2)/3)+erf(SR(2)/3)-1+(1)))
show("floor(erfc(-pi)+erfc(pi)+(1))", lambda: floor(erfc(-pi)+erfc(pi)+(1)))
show("ceil(erf(SR(-1))+erf(SR(1))+(4))", lambda: ceil(erf(SR(-1))+erf(SR(1))+(4)))
show("round(erfc(SR(2)/3)+erf(SR(2)/3)-1+(9))", lambda: round(erfc(SR(2)/3)+erf(SR(2)/3)-1+(9)))
show("floor(erfc(-pi)+erfc(pi)+(9))", lambda: floor(erfc(-pi)+erfc(pi)+(9)))
show("GF((erf(sqrt(2))+erfc(sqrt(2)))*0+7)", lambda: GF((erf(sqrt(2))+erfc(sqrt(2)))*0+7))
show("round(gamma(SR(1)/3+3)/gamma(SR(1)/3)*27)", lambda: round(gamma(SR(1)/3+3)/gamma(SR(1)/3)*27))
show("floor(gamma(SR(1)/3-2)/gamma(SR(1)/3)*10)", lambda: floor(gamma(SR(1)/3-2)/gamma(SR(1)/3)*10))
show("int(factorial(SR(1)/3)/gamma(SR(1)/3)*3)", lambda: int(factorial(SR(1)/3)/gamma(SR(1)/3)*3))
show("ceil(gamma(SR(1)/4+3)/gamma(SR(1)/4)*64)", lambda: ceil(gamma(SR(1)/4+3)/gamma(SR(1)/4)*64))
show("round(factorial(SR(1)/4)/gamma(SR(1)/4)*4)", lambda: round(factorial(SR(1)/4)/gamma(SR(1)/4)*4))
show("floor(gamma(SR(2)/5+3)/gamma(SR(2)/5)*125)", lambda: floor(gamma(SR(2)/5+3)/gamma(SR(2)/5)*125))
show("Zmod((gamma(SR(2)/5)*gamma(1-SR(2)/5)*sin(pi*2/5)/pi)*0+12)", lambda: Zmod((gamma(SR(2)/5)*gamma(1-SR(2)/5)*sin(pi*2/5)/pi)*0+12))
show("ceil(factorial(SR(2)/5)/gamma(SR(2)/5)*5)", lambda: ceil(factorial(SR(2)/5)/gamma(SR(2)/5)*5))
show("round(gamma(SR(3)/7)*gamma(1-SR(3)/7)*sin(pi*3/7)/pi)", lambda: round(gamma(SR(3)/7)*gamma(1-SR(3)/7)*sin(pi*3/7)/pi))
show("floor(factorial(SR(3)/7)/gamma(SR(3)/7)*7)", lambda: floor(factorial(SR(3)/7)/gamma(SR(3)/7)*7))
show("round(gamma(SR(1)/6+1)/gamma(SR(1)/6)*6)", lambda: round(gamma(SR(1)/6+1)/gamma(SR(1)/6)*6))
show("ceil(gamma(SR(3)/4+1)/gamma(SR(3)/4)*4)", lambda: ceil(gamma(SR(3)/4+1)/gamma(SR(3)/4)*4))
show("round(gamma(SR(3)/4-2)/gamma(SR(3)/4)*5)", lambda: round(gamma(SR(3)/4-2)/gamma(SR(3)/4)*5))
show("floor(gamma(SR(1)/7+1)/gamma(SR(1)/7)*7)", lambda: floor(gamma(SR(1)/7+1)/gamma(SR(1)/7)*7))
show("GF((gamma(SR(1)/7+3)/gamma(SR(1)/7)*343)*0+7)", lambda: GF((gamma(SR(1)/7+3)/gamma(SR(1)/7)*343)*0+7))
show("ceil(gamma(SR(1)/7-2)/gamma(SR(1)/7)*78)", lambda: ceil(gamma(SR(1)/7-2)/gamma(SR(1)/7)*78))
show("round(gamma(SR(2)/3+3)/gamma(SR(2)/3)*27)", lambda: round(gamma(SR(2)/3+3)/gamma(SR(2)/3)*27))
show("floor(gamma(SR(2)/3-2)/gamma(SR(2)/3)*4)", lambda: floor(gamma(SR(2)/3-2)/gamma(SR(2)/3)*4))
show("int(factorial(SR(2)/3)/gamma(SR(2)/3)*3)", lambda: int(factorial(SR(2)/3)/gamma(SR(2)/3)*3))
show("ceil(gamma(SR(1)/10+3)/gamma(SR(1)/10)*1000)", lambda: ceil(gamma(SR(1)/10+3)/gamma(SR(1)/10)*1000))
show("round(factorial(SR(1)/10)/gamma(SR(1)/10)*10)", lambda: round(factorial(SR(1)/10)/gamma(SR(1)/10)*10))
show("floor(gamma(SR(5)/2)*4/(3*sqrt(pi)))", lambda: floor(gamma(SR(5)/2)*4/(3*sqrt(pi))))
show("Zmod((gamma(SR(-1)/2)/sqrt(pi))*0+12)", lambda: Zmod((gamma(SR(-1)/2)/sqrt(pi))*0+12))
show("ceil(gamma(1+sqrt(2))/gamma(sqrt(2))/sqrt(2))", lambda: ceil(gamma(1+sqrt(2))/gamma(sqrt(2))/sqrt(2)))
show("round(gamma(SR(1)/3)*gamma(SR(2)/3)*sqrt(3)/pi)", lambda: round(gamma(SR(1)/3)*gamma(SR(2)/3)*sqrt(3)/pi))
show("Zmod(abs(real_part(log(SR(-1)))-log(-SR(-1)))+7)", lambda: Zmod(abs(real_part(log(SR(-1)))-log(-SR(-1)))+7))
show("ZZ((conjugate(log(SR(-2)))+log(SR(-2)))/2-log(-SR(-2)))", lambda: ZZ((conjugate(log(SR(-2)))+log(SR(-2)))/2-log(-SR(-2))))
show("round((conjugate(log(SR(-5)))+log(SR(-5)))/2-log(-SR(-5)))", lambda: round((conjugate(log(SR(-5)))+log(SR(-5)))/2-log(-SR(-5))))
show("GF((arg(SR(-1/7))/pi)*0+7)", lambda: GF((arg(SR(-1/7))/pi)*0+7))
show("Integer(2*arg(I)/pi)", lambda: Integer(2*arg(I)/pi))
show("floor((I)*conjugate(I)/abs(I)^2)", lambda: floor((I)*conjugate(I)/abs(I)^2))
show("int(2*imag_part(log(-I))/pi)", lambda: int(2*imag_part(log(-I))/pi))
show("Integer((-I)*conjugate(-I)/abs(-I)^2)", lambda: Integer((-I)*conjugate(-I)/abs(-I)^2))
show("round(2*arg(I/5)/pi)", lambda: round(2*arg(I/5)/pi))
show("ZZ((I/5)*conjugate(I/5)/abs(I/5)^2)", lambda: ZZ((I/5)*conjugate(I/5)/abs(I/5)^2))
show("ceil(2*arg(-I*sqrt(2))/pi)", lambda: ceil(2*arg(-I*sqrt(2))/pi))
show("round((-I*sqrt(2))*conjugate(-I*sqrt(2))/abs(-I*sqrt(2))^2)", lambda: round((-I*sqrt(2))*conjugate(-I*sqrt(2))/abs(-I*sqrt(2))^2))
show("floor(arg(-1+I)*4/pi)", lambda: floor(arg(-1+I)*4/pi))
show("GF((arg(-1-I)*4/pi)*0+7)", lambda: GF((arg(-1-I)*4/pi)*0+7))
show("ceil(arg(1+I*sqrt(3))*3/pi)", lambda: ceil(arg(1+I*sqrt(3))*3/pi))
show("round(arg(exp(I*pi/5))*5/pi)", lambda: round(arg(exp(I*pi/5))*5/pi))
show("int(imag_part(pi+7*I))", lambda: int(imag_part(pi+7*I)))
show("Zmod((real_part(1/(1+I*pi))*(1+pi^2))*0+12)", lambda: Zmod((real_part(1/(1+I*pi))*(1+pi^2))*0+12))
show("Zmod(abs(conjugate(log(SR(-1)))*I/pi)+7)", lambda: Zmod(abs(conjugate(log(SR(-1)))*I/pi)+7))
show("ceil(conjugate(sqrt(SR(-4)))*I)", lambda: ceil(conjugate(sqrt(SR(-4)))*I))
show("floor(log(I)^2*4/pi^2)", lambda: floor(log(I)^2*4/pi^2))
show("ZZ(log(-I)*2*I/pi)", lambda: ZZ(log(-I)*2*I/pi))
show("ceil(log(I^3)*2*I/pi)", lambda: ceil(log(I^3)*2*I/pi))
show("GF((abs(3+4*I))*0+7)", lambda: GF((abs(3+4*I))*0+7))
show("ceil(real_part(floor(log(SR(1000))/log(SR(10)))))", lambda: ceil(real_part(floor(log(SR(1000))/log(SR(10))))))
show("Integer(log(SR(243))/log(SR(3)))", lambda: Integer(log(SR(243))/log(SR(3))))
show("round(log(SR(1024),2))", lambda: round(log(SR(1024),2)))
show("int((sqrt(5)+1)*(sqrt(5)-1))", lambda: int((sqrt(5)+1)*(sqrt(5)-1)))
show("ceil(sin(SR(1))^2+cos(SR(1))^2)", lambda: ceil(sin(SR(1))^2+cos(SR(1))^2))
show("Integer(exp(3*log(SR(2))))", lambda: Integer(exp(3*log(SR(2)))))
show("round(sinh(log(SR(3)))*6)", lambda: round(sinh(log(SR(3)))*6))
show("floor(arctan(SR(1))*4/pi)", lambda: floor(arctan(SR(1))*4/pi))
show("Zmod((arctan(SR(2))/pi+arctan(SR(1)/2)/pi+1/2)*0+12)", lambda: Zmod((arctan(SR(2))/pi+arctan(SR(1)/2)/pi+1/2)*0+12))
show("ceil((1+sqrt(5))^3/8-((1+sqrt(5))/2*2+1)+0)", lambda: ceil((1+sqrt(5))^3/8-((1+sqrt(5))/2*2+1)+0))
show("Integer(sqrt(SR(10)^40))", lambda: Integer(sqrt(SR(10)^40)))
show("round(e^log(SR(17)))", lambda: round(e^log(SR(17))))
show("floor(cos(pi/5)*4-sqrt(5))", lambda: floor(cos(pi/5)*4-sqrt(5)))
show("ceil(max_symbolic(SR(3),e))", lambda: ceil(max_symbolic(SR(3),e)))
show("Integer(abs(-SR(6)))", lambda: Integer(abs(-SR(6))))
show("round(SR(3)*pi/pi)", lambda: round(SR(3)*pi/pi))
show("Integer(ceil(exp(-SR(10^2))))", lambda: Integer(ceil(exp(-SR(10^2)))))
show("floor(1/cosh(SR(10^2)))", lambda: floor(1/cosh(SR(10^2))))
show("ceil(1/sinh(SR(10^2)))", lambda: ceil(1/sinh(SR(10^2))))
show("round(erf(SR(10^2)))", lambda: round(erf(SR(10^2))))
show("int(erfc(SR(10^2)))", lambda: int(erfc(SR(10^2))))
show("floor(3+exp(-SR(10^2)))", lambda: floor(3+exp(-SR(10^2))))
show("ceil(-2-exp(-SR(10^2)))", lambda: ceil(-2-exp(-SR(10^2))))
show("round(5*tanh(SR(10^2)))", lambda: round(5*tanh(SR(10^2))))
show("int(2-3*erfc(SR(10^2)))", lambda: int(2-3*erfc(SR(10^2))))
show("Integer(floor(1/(1+exp(-SR(10^2)))))", lambda: Integer(floor(1/(1+exp(-SR(10^2))))))
show("Integer(ceil(tanh(SR(10^2))^3))", lambda: Integer(ceil(tanh(SR(10^2))^3)))
show("floor(exp(-SR(10^6)))", lambda: floor(exp(-SR(10^6))))
show("ceil(tanh(SR(10^6)))", lambda: ceil(tanh(SR(10^6))))
show("round(coth(SR(10^6)))", lambda: round(coth(SR(10^6))))
show("int(1/cosh(SR(10^6)))", lambda: int(1/cosh(SR(10^6))))
show("Integer(floor(1/sinh(SR(10^6))))", lambda: Integer(floor(1/sinh(SR(10^6)))))
show("Integer(ceil(erf(SR(10^6))))", lambda: Integer(ceil(erf(SR(10^6)))))
show("floor(tanh(-SR(10^6)))", lambda: floor(tanh(-SR(10^6))))
show("ceil(sech(SR(10^6)))", lambda: ceil(sech(SR(10^6))))
show("round(csch(-SR(10^6)))", lambda: round(csch(-SR(10^6))))
show("int(3+exp(-SR(10^6)))", lambda: int(3+exp(-SR(10^6))))
show("Integer(ceil(5*tanh(SR(10^6))))", lambda: Integer(ceil(5*tanh(SR(10^6)))))
show("round(exp(exp(-SR(10^6))))", lambda: round(exp(exp(-SR(10^6)))))
show("int(exp(-SR(10^20)))", lambda: int(exp(-SR(10^20))))
show("round(erfc(-SR(10^20)))", lambda: round(erfc(-SR(10^20))))
show("Integer(floor(sech(SR(10^20))))", lambda: Integer(floor(sech(SR(10^20)))))
show("Integer(ceil(csch(-SR(10^20))))", lambda: Integer(ceil(csch(-SR(10^20)))))
show("round(1/(1+exp(-SR(10^20))))", lambda: round(1/(1+exp(-SR(10^20)))))
show("Integer(floor(sqrt(1+exp(-SR(10^20)))))", lambda: Integer(floor(sqrt(1+exp(-SR(10^20))))))
show("floor(coth(SR(10^30)))", lambda: floor(coth(SR(10^30))))
show("round(1/sinh(SR(10^30)))", lambda: round(1/sinh(SR(10^30))))
show("Integer(ceil(erfc(-SR(10^30))))", lambda: Integer(ceil(erfc(-SR(10^30)))))
show("round(-2-exp(-SR(10^30)))", lambda: round(-2-exp(-SR(10^30))))
show("Integer(ceil(1/(1+exp(-SR(10^30)))))", lambda: Integer(ceil(1/(1+exp(-SR(10^30))))))
show("floor(exp(exp(-SR(10^30))))", lambda: floor(exp(exp(-SR(10^30)))))
show("ceil(3+exp(SR(-90)))", lambda: ceil(3+exp(SR(-90))))
show("round(3-exp(SR(-90)))", lambda: round(3-exp(SR(-90))))
show("int(real_part(3+exp(SR(-90))))", lambda: int(real_part(3+exp(SR(-90)))))
show("floor(tanh(SR(60)))", lambda: floor(tanh(SR(60))))
show("ceil(coth(SR(60))+2)", lambda: ceil(coth(SR(60))+2))
show("round(arg(-1+I*exp(SR(-90)))/pi)", lambda: round(arg(-1+I*exp(SR(-90)))/pi))
show("int(arg(SR(-1)-I*exp(SR(-90)))/pi)", lambda: int(arg(SR(-1)-I*exp(SR(-90)))/pi))
show("Integer(floor(gamma(SR(1)/3)*gamma(SR(2)/3)*sqrt(3)/pi+exp(SR(-100))))", lambda: Integer(floor(gamma(SR(1)/3)*gamma(SR(2)/3)*sqrt(3)/pi+exp(SR(-100)))))
show("Integer(ceil(log(SR(243))/log(SR(3))-exp(SR(-100))))", lambda: Integer(ceil(log(SR(243))/log(SR(3))-exp(SR(-100)))))
show("ceil(exp(pi*sqrt(163)))", lambda: ceil(exp(pi*sqrt(163))))
show("floor(erf(SR(1))+erfc(SR(1))+-7)", lambda: floor(erf(SR(1))+erfc(SR(1))+-7))
show("floor(erf(SR(1))+erfc(SR(1))+-2)", lambda: floor(erf(SR(1))+erfc(SR(1))+-2))
show("floor(erf(SR(1))+erfc(SR(1))+1)", lambda: floor(erf(SR(1))+erfc(SR(1))+1))
show("floor(erf(SR(1))+erfc(SR(1))+9)", lambda: floor(erf(SR(1))+erfc(SR(1))+9))
show("round(erfc(SR(100))+erf(SR(100)))", lambda: round(erfc(SR(100))+erf(SR(100))))
show("floor(gamma(SR(1)/3+1)/gamma(SR(1)/3)*3)", lambda: floor(gamma(SR(1)/3+1)/gamma(SR(1)/3)*3))
show("floor(gamma(SR(1)/4-2)/gamma(SR(1)/4)*21)", lambda: floor(gamma(SR(1)/4-2)/gamma(SR(1)/4)*21))
show("floor(gamma(SR(3)/7+3)/gamma(SR(3)/7)*343)", lambda: floor(gamma(SR(3)/7+3)/gamma(SR(3)/7)*343))
show("round(gamma(SR(5)/6)*gamma(1-SR(5)/6)*sin(pi*5/6)/pi)", lambda: round(gamma(SR(5)/6)*gamma(1-SR(5)/6)*sin(pi*5/6)/pi))
show("floor(factorial(SR(5)/6)/gamma(SR(5)/6)*6)", lambda: floor(factorial(SR(5)/6)/gamma(SR(5)/6)*6))
show("floor(gamma(SR(2)/3+1)/gamma(SR(2)/3)*3)", lambda: floor(gamma(SR(2)/3+1)/gamma(SR(2)/3)*3))
show("floor(gamma(SR(1)/10-2)/gamma(SR(1)/10)*171)", lambda: floor(gamma(SR(1)/10-2)/gamma(SR(1)/10)*171))
show("Integer(factorial(SR(1)/2)*2/sqrt(pi))", lambda: Integer(factorial(SR(1)/2)*2/sqrt(pi)))
show("floor(gamma(pi+1)/gamma(pi)/pi)", lambda: floor(gamma(pi+1)/gamma(pi)/pi))
show("Integer(arg(SR(-1))/pi)", lambda: Integer(arg(SR(-1))/pi))
show("Integer(2*arg(-I)/pi)", lambda: Integer(2*arg(-I)/pi))
show("Integer((3*I)*conjugate(3*I)/abs(3*I)^2)", lambda: Integer((3*I)*conjugate(3*I)/abs(3*I)^2))
show("floor(arg(exp(2*I)))", lambda: floor(arg(exp(2*I))))
show("int(real_part(exp(2+I))/(cos(1)*exp(SR(2))))", lambda: int(real_part(exp(2+I))/(cos(1)*exp(SR(2)))))
show("Integer(conjugate(exp(I*pi/4))^4)", lambda: Integer(conjugate(exp(I*pi/4))^4))
show("Integer(abs(log(SR(-1)))/pi)", lambda: Integer(abs(log(SR(-1)))/pi))
show("floor(exp(3*log(SR(2))))", lambda: floor(exp(3*log(SR(2)))))
show("Integer(binomial(SR(10),3))", lambda: Integer(binomial(SR(10),3)))
show("floor(coth(SR(10^2)))", lambda: floor(coth(SR(10^2))))
show("Integer(ceil(erfc(-SR(10^2))))", lambda: Integer(ceil(erfc(-SR(10^2)))))
show("floor(csch(-SR(10^2)))", lambda: floor(csch(-SR(10^2))))
show("ceil(3+exp(-SR(10^2)))", lambda: ceil(3+exp(-SR(10^2))))
show("floor(exp(exp(-SR(10^2))))", lambda: floor(exp(exp(-SR(10^2)))))
show("ceil(exp(-SR(10^6)))", lambda: ceil(exp(-SR(10^6))))
show("Integer(floor(3+exp(-SR(10^6))))", lambda: Integer(floor(3+exp(-SR(10^6)))))
show("Integer(ceil(-2-exp(-SR(10^6))))", lambda: Integer(ceil(-2-exp(-SR(10^6)))))
show("ceil(tanh(SR(10^6))^3)", lambda: ceil(tanh(SR(10^6))^3))
show("round(sqrt(1+exp(-SR(10^6))))", lambda: round(sqrt(1+exp(-SR(10^6)))))
show("int(exp(exp(-SR(10^6))))", lambda: int(exp(exp(-SR(10^6)))))
show("Integer(floor(exp(-SR(10^20))))", lambda: Integer(floor(exp(-SR(10^20)))))
show("Integer(ceil(tanh(SR(10^20))))", lambda: Integer(ceil(tanh(SR(10^20)))))
show("floor(1/sinh(SR(10^20)))", lambda: floor(1/sinh(SR(10^20))))
show("ceil(erf(SR(10^20)))", lambda: ceil(erf(SR(10^20))))
show("Integer(floor(tanh(-SR(10^20))))", lambda: Integer(floor(tanh(-SR(10^20)))))
show("ceil(5*tanh(SR(10^20)))", lambda: ceil(5*tanh(SR(10^20))))
show("floor(tanh(SR(10^30)))", lambda: floor(tanh(SR(10^30))))
show("round(1/cosh(SR(10^30)))", lambda: round(1/cosh(SR(10^30))))
show("floor(sech(SR(10^30)))", lambda: floor(sech(SR(10^30))))
show("ceil(csch(-SR(10^30)))", lambda: ceil(csch(-SR(10^30))))
show("round(3+exp(-SR(10^30)))", lambda: round(3+exp(-SR(10^30))))
show("int(-2-exp(-SR(10^30)))", lambda: int(-2-exp(-SR(10^30))))
show("floor(sqrt(1+exp(-SR(10^30))))", lambda: floor(sqrt(1+exp(-SR(10^30)))))
show("int(3-exp(SR(-90)))", lambda: int(3-exp(SR(-90))))
show("int(arg(-1+I*exp(SR(-90)))/pi)", lambda: int(arg(-1+I*exp(SR(-90)))/pi))
show("Integer(floor(arg(SR(-1)-I*exp(SR(-90)))/pi))", lambda: Integer(floor(arg(SR(-1)-I*exp(SR(-90)))/pi)))
show("floor(conjugate(3+exp(SR(-90))))", lambda: floor(conjugate(3+exp(SR(-90)))))
show("floor(erfc(SR(2)/3)+erf(SR(2)/3)-1+(-3))", lambda: floor(erfc(SR(2)/3)+erf(SR(2)/3)-1+(-3)))
show("floor(erfc(SR(2)/3)+erf(SR(2)/3)-1+(0))", lambda: floor(erfc(SR(2)/3)+erf(SR(2)/3)-1+(0)))
show("floor(erfc(SR(2)/3)+erf(SR(2)/3)-1+(4))", lambda: floor(erfc(SR(2)/3)+erf(SR(2)/3)-1+(4)))
show("floor(gamma(SR(1)/4+1)/gamma(SR(1)/4)*4)", lambda: floor(gamma(SR(1)/4+1)/gamma(SR(1)/4)*4))
show("floor(gamma(SR(2)/5-2)/gamma(SR(2)/5)*24)", lambda: floor(gamma(SR(2)/5-2)/gamma(SR(2)/5)*24))
show("floor(gamma(SR(5)/6+3)/gamma(SR(5)/6)*216)", lambda: floor(gamma(SR(5)/6+3)/gamma(SR(5)/6)*216))
show("round(gamma(SR(1)/6)*gamma(1-SR(1)/6)*sin(pi*1/6)/pi)", lambda: round(gamma(SR(1)/6)*gamma(1-SR(1)/6)*sin(pi*1/6)/pi))
show("floor(factorial(SR(1)/6)/gamma(SR(1)/6)*6)", lambda: floor(factorial(SR(1)/6)/gamma(SR(1)/6)*6))
show("floor(gamma(SR(1)/10+1)/gamma(SR(1)/10)*10)", lambda: floor(gamma(SR(1)/10+1)/gamma(SR(1)/10)*10))
show("Integer(gamma(SR(1)/2)^2/pi)", lambda: Integer(gamma(SR(1)/2)^2/pi))
show("Integer(arg(SR(-2))/pi)", lambda: Integer(arg(SR(-2))/pi))
show("Integer(log(I)+log(conjugate(I)))", lambda: Integer(log(I)+log(conjugate(I))))
show("Integer(2*arg(3*I)/pi)", lambda: Integer(2*arg(3*I)/pi))
show("Integer((-I*pi)*conjugate(-I*pi)/abs(-I*pi)^2)", lambda: Integer((-I*pi)*conjugate(-I*pi)/abs(-I*pi)^2))
show("Integer(arg(1+I)*4/pi)", lambda: Integer(arg(1+I)*4/pi))
show("floor(arg(sqrt(3)+I)*6/pi)", lambda: floor(arg(sqrt(3)+I)*6/pi))
show("ceil(arg(exp(2*I)))", lambda: ceil(arg(exp(2*I))))
show("Integer(log(SR(-1))^2/pi^2)", lambda: Integer(log(SR(-1))^2/pi^2))
show("round(sqrt(3+2*sqrt(2))-sqrt(2))", lambda: round(sqrt(3+2*sqrt(2))-sqrt(2)))
show("floor(cosh(SR(2))^2-sinh(SR(2))^2)", lambda: floor(cosh(SR(2))^2-sinh(SR(2))^2))
show("Integer(cosh(log(SR(2)))*4)", lambda: Integer(cosh(log(SR(2)))*4))
show("Integer(log(e^12))", lambda: Integer(log(e^12)))
show("floor(sech(SR(10^2)))", lambda: floor(sech(SR(10^2))))
show("int(-2-exp(-SR(10^2)))", lambda: int(-2-exp(-SR(10^2))))
show("floor(sqrt(1+exp(-SR(10^2))))", lambda: floor(sqrt(1+exp(-SR(10^2)))))
show("ceil(exp(exp(-SR(10^2))))", lambda: ceil(exp(exp(-SR(10^2)))))
show("floor(erfc(SR(10^6)))", lambda: floor(erfc(SR(10^6))))
show("ceil(erfc(-SR(10^6)))", lambda: ceil(erfc(-SR(10^6))))
show("floor(2-3*erfc(SR(10^6)))", lambda: floor(2-3*erfc(SR(10^6))))
show("ceil(1/(1+exp(-SR(10^6))))", lambda: ceil(1/(1+exp(-SR(10^6)))))
show("int(sqrt(1+exp(-SR(10^6))))", lambda: int(sqrt(1+exp(-SR(10^6)))))
show("floor(1/cosh(SR(10^20)))", lambda: floor(1/cosh(SR(10^20))))
show("floor(3+exp(-SR(10^20)))", lambda: floor(3+exp(-SR(10^20))))
show("ceil(-2-exp(-SR(10^20)))", lambda: ceil(-2-exp(-SR(10^20))))
show("Integer(ceil(tanh(SR(10^20))^3))", lambda: Integer(ceil(tanh(SR(10^20))^3)))
show("floor(exp(-SR(10^30)))", lambda: floor(exp(-SR(10^30))))
show("Integer(ceil(erf(SR(10^30))))", lambda: Integer(ceil(erf(SR(10^30)))))
show("floor(tanh(-SR(10^30)))", lambda: floor(tanh(-SR(10^30))))
show("int(3+exp(-SR(10^30)))", lambda: int(3+exp(-SR(10^30))))
show("Integer(ceil(5*tanh(SR(10^30))))", lambda: Integer(ceil(5*tanh(SR(10^30)))))
show("floor(tanh(SR(10^30))^3)", lambda: floor(tanh(SR(10^30))^3))
show("int(3+exp(SR(-90)))", lambda: int(3+exp(SR(-90))))
show("floor(2-erfc(SR(12)))", lambda: floor(2-erfc(SR(12))))
show("ceil(erf(SR(12))+exp(SR(-200)))", lambda: ceil(erf(SR(12))+exp(SR(-200))))
show("ceil(conjugate(3+exp(SR(-90))))", lambda: ceil(conjugate(3+exp(SR(-90)))))
show("int(exp(pi*sqrt(163)))", lambda: int(exp(pi*sqrt(163))))
show("floor(erf(SR(-1))+erf(SR(1))+(-7))", lambda: floor(erf(SR(-1))+erf(SR(1))+(-7)))
show("floor(erf(SR(-1))+erf(SR(1))+(-2))", lambda: floor(erf(SR(-1))+erf(SR(1))+(-2)))
show("floor(erf(SR(-1))+erf(SR(1))+(1))", lambda: floor(erf(SR(-1))+erf(SR(1))+(1)))
show("floor(erf(SR(-1))+erf(SR(1))+(9))", lambda: floor(erf(SR(-1))+erf(SR(1))+(9)))
show("floor(gamma(SR(2)/5+1)/gamma(SR(2)/5)*5)", lambda: floor(gamma(SR(2)/5+1)/gamma(SR(2)/5)*5))
show("floor(gamma(SR(3)/7-2)/gamma(SR(3)/7)*44)", lambda: floor(gamma(SR(3)/7-2)/gamma(SR(3)/7)*44))
show("floor(gamma(SR(1)/6+3)/gamma(SR(1)/6)*216)", lambda: floor(gamma(SR(1)/6+3)/gamma(SR(1)/6)*216))
show("round(gamma(SR(3)/4)*gamma(1-SR(3)/4)*sin(pi*3/4)/pi)", lambda: round(gamma(SR(3)/4)*gamma(1-SR(3)/4)*sin(pi*3/4)/pi))
show("floor(factorial(SR(3)/4)/gamma(SR(3)/4)*4)", lambda: floor(factorial(SR(3)/4)/gamma(SR(3)/4)*4))
show("Integer(gamma(SR(7)))", lambda: Integer(gamma(SR(7))))
show("Integer((conjugate(log(SR(-1)))+log(SR(-1)))/2-log(-SR(-1)))", lambda: Integer((conjugate(log(SR(-1)))+log(SR(-1)))/2-log(-SR(-1))))
show("Integer(arg(SR(-5))/pi)", lambda: Integer(arg(SR(-5))/pi))
show("Integer(log(-I)+log(conjugate(-I)))", lambda: Integer(log(-I)+log(conjugate(-I))))
show("Integer((I*e)*conjugate(I*e)/abs(I*e)^2)", lambda: Integer((I*e)*conjugate(I*e)/abs(I*e)^2))
show("floor(arg(-pi)/pi)", lambda: floor(arg(-pi)/pi))
show("floor(sqrt(SR(2))*sqrt(SR(3))-sqrt(SR(6))+4)", lambda: floor(sqrt(SR(2))*sqrt(SR(3))-sqrt(SR(6))+4))
show("Integer(tan(arctan(SR(5))))", lambda: Integer(tan(arctan(SR(5)))))
show("floor(exp(-SR(10^2)))", lambda: floor(exp(-SR(10^2))))
show("ceil(tanh(SR(10^2)))", lambda: ceil(tanh(SR(10^2))))
show("floor(tanh(-SR(10^2)))", lambda: floor(tanh(-SR(10^2))))
show("ceil(sqrt(1+exp(-SR(10^2))))", lambda: ceil(sqrt(1+exp(-SR(10^2)))))
show("floor(coth(SR(10^20)))", lambda: floor(coth(SR(10^20))))
show("Integer(ceil(1/(1+exp(-SR(10^20)))))", lambda: Integer(ceil(1/(1+exp(-SR(10^20))))))
show("floor(exp(exp(-SR(10^20))))", lambda: floor(exp(exp(-SR(10^20)))))
show("int(exp(exp(-SR(10^30))))", lambda: int(exp(exp(-SR(10^30)))))
show("floor(log(SR(243))/log(SR(3))-exp(SR(-100)))", lambda: floor(log(SR(243))/log(SR(3))-exp(SR(-100))))
show("floor(erfc(-pi)+erfc(pi)+(-3))", lambda: floor(erfc(-pi)+erfc(pi)+(-3)))
show("floor(erfc(-pi)+erfc(pi)+(0))", lambda: floor(erfc(-pi)+erfc(pi)+(0)))
show("floor(erfc(-pi)+erfc(pi)+(4))", lambda: floor(erfc(-pi)+erfc(pi)+(4)))
show("floor(gamma(SR(3)/7+1)/gamma(SR(3)/7)*7)", lambda: floor(gamma(SR(3)/7+1)/gamma(SR(3)/7)*7))
show("floor(gamma(SR(5)/6-2)/gamma(SR(5)/6)*7)", lambda: floor(gamma(SR(5)/6-2)/gamma(SR(5)/6)*7))
show("floor(gamma(SR(3)/4+3)/gamma(SR(3)/4)*64)", lambda: floor(gamma(SR(3)/4+3)/gamma(SR(3)/4)*64))
show("round(gamma(SR(1)/7)*gamma(1-SR(1)/7)*sin(pi*1/7)/pi)", lambda: round(gamma(SR(1)/7)*gamma(1-SR(1)/7)*sin(pi*1/7)/pi))
show("floor(factorial(SR(1)/7)/gamma(SR(1)/7)*7)", lambda: floor(factorial(SR(1)/7)/gamma(SR(1)/7)*7))
show("Integer(gamma(SR(-1)/2)/sqrt(pi))", lambda: Integer(gamma(SR(-1)/2)/sqrt(pi)))
show("Integer(arg(SR(-1/7))/pi)", lambda: Integer(arg(SR(-1/7))/pi))
show("floor(2*arg(-I*pi)/pi)", lambda: floor(2*arg(-I*pi)/pi))
show("Integer(arg(-1-I)*4/pi)", lambda: Integer(arg(-1-I)*4/pi))
show("floor(arg(exp(I)))", lambda: floor(arg(exp(I))))
show("Integer(conjugate(log(SR(-1)))*I/pi)", lambda: Integer(conjugate(log(SR(-1)))*I/pi))
show("Integer(abs(3+4*I))", lambda: Integer(abs(3+4*I)))
show("round(sum(cos(2*pi*k/11) for k in range(11)))", lambda: round(sum(cos(2*pi*k/11) for k in range(11))))
show("floor((2+sqrt(3))^4+(2-sqrt(3))^4)", lambda: floor((2+sqrt(3))^4+(2-sqrt(3))^4))
show("Integer(sin(pi/10)*4-sqrt(5))", lambda: Integer(sin(pi/10)*4-sqrt(5)))
show("floor(1/(1+exp(-SR(10^2))))", lambda: floor(1/(1+exp(-SR(10^2)))))
show("int(-2-exp(-SR(10^20)))", lambda: int(-2-exp(-SR(10^20))))
show("floor(sqrt(1+exp(-SR(10^20))))", lambda: floor(sqrt(1+exp(-SR(10^20)))))
show("ceil(1/(1+exp(-SR(10^30))))", lambda: ceil(1/(1+exp(-SR(10^30)))))
show("int(sqrt(1+exp(-SR(10^30))))", lambda: int(sqrt(1+exp(-SR(10^30)))))
show("floor(gamma(SR(1)/3)*gamma(SR(2)/3)*sqrt(3)/pi+exp(SR(-100)))", lambda: floor(gamma(SR(1)/3)*gamma(SR(2)/3)*sqrt(3)/pi+exp(SR(-100))))
show("floor(erf(SR(1))+erfc(SR(1))+-3)", lambda: floor(erf(SR(1))+erfc(SR(1))+-3))
show("floor(erf(SR(1))+erfc(SR(1))+0)", lambda: floor(erf(SR(1))+erfc(SR(1))+0))
show("floor(erf(SR(1))+erfc(SR(1))+4)", lambda: floor(erf(SR(1))+erfc(SR(1))+4))
show("floor(erf(sqrt(2))+erfc(sqrt(2)))", lambda: floor(erf(sqrt(2))+erfc(sqrt(2))))
show("ceil((erf(SR(3))+erfc(SR(3)))^5)", lambda: ceil((erf(SR(3))+erfc(SR(3)))^5))
show("round(gamma(SR(1)/3)*gamma(1-SR(1)/3)*sin(pi*1/3)/pi)", lambda: round(gamma(SR(1)/3)*gamma(1-SR(1)/3)*sin(pi*1/3)/pi))
show("floor(gamma(SR(5)/6+1)/gamma(SR(5)/6)*6)", lambda: floor(gamma(SR(5)/6+1)/gamma(SR(5)/6)*6))
show("floor(gamma(SR(1)/6-2)/gamma(SR(1)/6)*55)", lambda: floor(gamma(SR(1)/6-2)/gamma(SR(1)/6)*55))
show("floor(gamma(SR(1)/7+3)/gamma(SR(1)/7)*343)", lambda: floor(gamma(SR(1)/7+3)/gamma(SR(1)/7)*343))
show("round(gamma(SR(2)/3)*gamma(1-SR(2)/3)*sin(pi*2/3)/pi)", lambda: round(gamma(SR(2)/3)*gamma(1-SR(2)/3)*sin(pi*2/3)/pi))
show("round(gamma(SR(1)/4)*gamma(SR(3)/4)/(pi*sqrt(2)))", lambda: round(gamma(SR(1)/4)*gamma(SR(3)/4)/(pi*sqrt(2))))
show("floor(2*arg(I*e)/pi)", lambda: floor(2*arg(I*e)/pi))
show("ceil(arg(exp(I)))", lambda: ceil(arg(exp(I))))
show("ceil(-2-exp(-SR(10^6)))", lambda: ceil(-2-exp(-SR(10^6))))
show("int(3+exp(-SR(10^20)))", lambda: int(3+exp(-SR(10^20))))
show("int(exp(-SR(10^30)))", lambda: int(exp(-SR(10^30))))
show("round(gamma(SR(1)/4)*gamma(1-SR(1)/4)*sin(pi*1/4)/pi)", lambda: round(gamma(SR(1)/4)*gamma(1-SR(1)/4)*sin(pi*1/4)/pi))
show("round(gamma(SR(1)/10)*gamma(1-SR(1)/10)*sin(pi*1/10)/pi)", lambda: round(gamma(SR(1)/10)*gamma(1-SR(1)/10)*sin(pi*1/10)/pi))
show("round((7+5*sqrt(2))^(SR(1)/3)-sqrt(2))", lambda: round((7+5*sqrt(2))^(SR(1)/3)-sqrt(2)))
show("Integer(ceil(1/(1+exp(-SR(10^6)))))", lambda: Integer(ceil(1/(1+exp(-SR(10^6))))))
show("int(exp(exp(-SR(10^20))))", lambda: int(exp(exp(-SR(10^20)))))
show("Integer(ceil(erf(SR(12))+exp(SR(-200))))", lambda: Integer(ceil(erf(SR(12))+exp(SR(-200)))))
show("round(gamma(SR(2)/5)*gamma(1-SR(2)/5)*sin(pi*2/5)/pi)", lambda: round(gamma(SR(2)/5)*gamma(1-SR(2)/5)*sin(pi*2/5)/pi))
show("round(arctan(SR(2))/pi+arctan(SR(1)/2)/pi+1/2)", lambda: round(arctan(SR(2))/pi+arctan(SR(1)/2)/pi+1/2))
show("round(SR(5)/2)", lambda: round(SR(5)/2))
show("round(SR(-5)/2)", lambda: round(SR(-5)/2))
show("round(SR(7)/2)", lambda: round(SR(7)/2))
show("round(sqrt(2)*10)", lambda: round(sqrt(2)*10))
show("round(-pi)", lambda: round(-pi))
show("round(-3*pi)", lambda: round(-3*pi))
show("round(log(SR(1000))/log(SR(10)))", lambda: round(log(SR(1000))/log(SR(10))))
show("round(3+exp(SR(-90)))", lambda: round(3+exp(SR(-90))))
show("round(SR(5)/2+exp(SR(-90)))", lambda: round(SR(5)/2+exp(SR(-90))))
show("round(SR(5)/2-exp(SR(-90)))", lambda: round(SR(5)/2-exp(SR(-90))))
show("round(pi,2)", lambda: round(pi,2))
show("round(x)", lambda: round(x))
show("(SR(5)/2).round()", lambda: (SR(5)/2).round())
show("(-sqrt(2)).round()", lambda: (-sqrt(2)).round())
show("math.floor(log(SR(1000))/log(SR(10)))", lambda: math.floor(log(SR(1000))/log(SR(10))))
show("floor(sqrt(2)*sqrt(3)-sqrt(6))", lambda: floor(sqrt(2)*sqrt(3)-sqrt(6)))
show("floor((sqrt(SR(2))+1)*(sqrt(SR(2))-1))", lambda: floor((sqrt(SR(2))+1)*(sqrt(SR(2))-1)))
show("ceil((sqrt(SR(2))+1)*(sqrt(SR(2))-1))", lambda: ceil((sqrt(SR(2))+1)*(sqrt(SR(2))-1)))
show("Integer(coth(SR(10^2)))", lambda: Integer(coth(SR(10^2))))
show("Integer(csch(-SR(10^2)))", lambda: Integer(csch(-SR(10^2))))
show("Integer(exp(exp(-SR(10^2))))", lambda: Integer(exp(exp(-SR(10^2)))))
show("Integer(erfc(-SR(10^6)))", lambda: Integer(erfc(-SR(10^6))))
show("Integer(1/(1+exp(-SR(10^6))))", lambda: Integer(1/(1+exp(-SR(10^6)))))
show("Integer(1/sinh(SR(10^20)))", lambda: Integer(1/sinh(SR(10^20))))
show("Integer(-2-exp(-SR(10^20)))", lambda: Integer(-2-exp(-SR(10^20))))
show("Integer(tanh(SR(10^30)))", lambda: Integer(tanh(SR(10^30))))
show("Integer(sech(SR(10^30)))", lambda: Integer(sech(SR(10^30))))
show("Integer(sqrt(1+exp(-SR(10^30))))", lambda: Integer(sqrt(1+exp(-SR(10^30)))))
show("Integer(erf(SR(12))+exp(SR(-200)))", lambda: Integer(erf(SR(12))+exp(SR(-200))))
show("Integer(conjugate(3+exp(SR(-90))))", lambda: Integer(conjugate(3+exp(SR(-90)))))
show("Integer(tanh(SR(10^2)))", lambda: Integer(tanh(SR(10^2))))
show("Integer(sech(SR(10^2)))", lambda: Integer(sech(SR(10^2))))
show("Integer(sqrt(1+exp(-SR(10^2))))", lambda: Integer(sqrt(1+exp(-SR(10^2)))))
show("Integer(erfc(SR(10^6)))", lambda: Integer(erfc(SR(10^6))))
show("Integer(2-3*erfc(SR(10^6)))", lambda: Integer(2-3*erfc(SR(10^6))))
show("Integer(1/cosh(SR(10^20)))", lambda: Integer(1/cosh(SR(10^20))))
show("Integer(3+exp(-SR(10^20)))", lambda: Integer(3+exp(-SR(10^20))))
show("Integer(exp(-SR(10^30)))", lambda: Integer(exp(-SR(10^30))))
show("Integer(tanh(-SR(10^30)))", lambda: Integer(tanh(-SR(10^30))))
show("Integer(tanh(SR(10^30))^3)", lambda: Integer(tanh(SR(10^30))^3))
show("Integer(2-erfc(SR(12)))", lambda: Integer(2-erfc(SR(12))))
show("Integer(abs(3+I*exp(SR(-80))))", lambda: Integer(abs(3+I*exp(SR(-80)))))
show("Integer(exp(-SR(10^2)))", lambda: Integer(exp(-SR(10^2))))
show("Integer(tanh(-SR(10^2)))", lambda: Integer(tanh(-SR(10^2))))
show("Integer(tanh(SR(10^2))^3)", lambda: Integer(tanh(SR(10^2))^3))
show("Integer(erf(SR(10^6)))", lambda: Integer(erf(SR(10^6))))
show("Integer(5*tanh(SR(10^6)))", lambda: Integer(5*tanh(SR(10^6))))
show("Integer(coth(SR(10^20)))", lambda: Integer(coth(SR(10^20))))
show("Integer(csch(-SR(10^20)))", lambda: Integer(csch(-SR(10^20))))
show("Integer(exp(exp(-SR(10^20))))", lambda: Integer(exp(exp(-SR(10^20)))))
show("Integer(erfc(-SR(10^30)))", lambda: Integer(erfc(-SR(10^30))))
show("Integer(1/(1+exp(-SR(10^30))))", lambda: Integer(1/(1+exp(-SR(10^30)))))
show("Integer(log(SR(243))/log(SR(3))-exp(SR(-100)))", lambda: Integer(log(SR(243))/log(SR(3))-exp(SR(-100))))
show("Integer(erfc(-SR(10^2)))", lambda: Integer(erfc(-SR(10^2))))
show("Integer(1/(1+exp(-SR(10^2))))", lambda: Integer(1/(1+exp(-SR(10^2)))))
show("Integer(1/sinh(SR(10^6)))", lambda: Integer(1/sinh(SR(10^6))))
show("Integer(-2-exp(-SR(10^6)))", lambda: Integer(-2-exp(-SR(10^6))))
show("Integer(tanh(SR(10^20)))", lambda: Integer(tanh(SR(10^20))))
show("Integer(sech(SR(10^20)))", lambda: Integer(sech(SR(10^20))))
show("Integer(sqrt(1+exp(-SR(10^20))))", lambda: Integer(sqrt(1+exp(-SR(10^20)))))
show("Integer(erfc(SR(10^30)))", lambda: Integer(erfc(SR(10^30))))
show("Integer(2-3*erfc(SR(10^30)))", lambda: Integer(2-3*erfc(SR(10^30))))
show("Integer(gamma(SR(1)/3)*gamma(SR(2)/3)*sqrt(3)/pi+exp(SR(-100)))", lambda: Integer(gamma(SR(1)/3)*gamma(SR(2)/3)*sqrt(3)/pi+exp(SR(-100))))
show("Integer(erfc(SR(10^2)))", lambda: Integer(erfc(SR(10^2))))
show("Integer(2-3*erfc(SR(10^2)))", lambda: Integer(2-3*erfc(SR(10^2))))
show("Integer(1/cosh(SR(10^6)))", lambda: Integer(1/cosh(SR(10^6))))
show("Integer(3+exp(-SR(10^6)))", lambda: Integer(3+exp(-SR(10^6))))
show("Integer(exp(-SR(10^20)))", lambda: Integer(exp(-SR(10^20))))
show("Integer(tanh(-SR(10^20)))", lambda: Integer(tanh(-SR(10^20))))
show("Integer(tanh(SR(10^20))^3)", lambda: Integer(tanh(SR(10^20))^3))
show("Integer(erf(SR(10^30)))", lambda: Integer(erf(SR(10^30))))
show("Integer(5*tanh(SR(10^30)))", lambda: Integer(5*tanh(SR(10^30))))
show("Integer(arg(SR(-1)-I*exp(SR(-90)))/pi)", lambda: Integer(arg(SR(-1)-I*exp(SR(-90)))/pi))
show("Integer(erf(SR(10^2)))", lambda: Integer(erf(SR(10^2))))
show("Integer(5*tanh(SR(10^2)))", lambda: Integer(5*tanh(SR(10^2))))
show("Integer(coth(SR(10^6)))", lambda: Integer(coth(SR(10^6))))
show("Integer(csch(-SR(10^6)))", lambda: Integer(csch(-SR(10^6))))
show("Integer(exp(exp(-SR(10^6))))", lambda: Integer(exp(exp(-SR(10^6)))))
show("Integer(erfc(-SR(10^20)))", lambda: Integer(erfc(-SR(10^20))))
show("Integer(1/(1+exp(-SR(10^20))))", lambda: Integer(1/(1+exp(-SR(10^20)))))
show("Integer(1/sinh(SR(10^30)))", lambda: Integer(1/sinh(SR(10^30))))
show("Integer(-2-exp(-SR(10^30)))", lambda: Integer(-2-exp(-SR(10^30))))
show("Integer(3-exp(SR(-90)))", lambda: Integer(3-exp(SR(-90))))
show("Integer(arg(-1+I*exp(SR(-90)))/pi)", lambda: Integer(arg(-1+I*exp(SR(-90)))/pi))
show("Integer(1/sinh(SR(10^2)))", lambda: Integer(1/sinh(SR(10^2))))
show("Integer(-2-exp(-SR(10^2)))", lambda: Integer(-2-exp(-SR(10^2))))
show("Integer(tanh(SR(10^6)))", lambda: Integer(tanh(SR(10^6))))
show("Integer(sech(SR(10^6)))", lambda: Integer(sech(SR(10^6))))
show("Integer(sqrt(1+exp(-SR(10^6))))", lambda: Integer(sqrt(1+exp(-SR(10^6)))))
show("Integer(erfc(SR(10^20)))", lambda: Integer(erfc(SR(10^20))))
show("Integer(2-3*erfc(SR(10^20)))", lambda: Integer(2-3*erfc(SR(10^20))))
show("Integer(1/cosh(SR(10^30)))", lambda: Integer(1/cosh(SR(10^30))))
show("Integer(3+exp(-SR(10^30)))", lambda: Integer(3+exp(-SR(10^30))))
show("Integer(3+exp(SR(-90)))", lambda: Integer(3+exp(SR(-90))))
show("Integer(coth(SR(60))+2)", lambda: Integer(coth(SR(60))+2))
show("Integer(exp(pi*sqrt(163)))", lambda: Integer(exp(pi*sqrt(163))))
show("Integer(1/cosh(SR(10^2)))", lambda: Integer(1/cosh(SR(10^2))))
show("Integer(3+exp(-SR(10^2)))", lambda: Integer(3+exp(-SR(10^2))))
show("Integer(exp(-SR(10^6)))", lambda: Integer(exp(-SR(10^6))))
show("Integer(tanh(-SR(10^6)))", lambda: Integer(tanh(-SR(10^6))))
show("Integer(tanh(SR(10^6))^3)", lambda: Integer(tanh(SR(10^6))^3))
show("Integer(erf(SR(10^20)))", lambda: Integer(erf(SR(10^20))))
show("Integer(5*tanh(SR(10^20)))", lambda: Integer(5*tanh(SR(10^20))))
show("Integer(coth(SR(10^30)))", lambda: Integer(coth(SR(10^30))))
show("Integer(csch(-SR(10^30)))", lambda: Integer(csch(-SR(10^30))))
show("Integer(exp(exp(-SR(10^30))))", lambda: Integer(exp(exp(-SR(10^30)))))
show("Integer(tanh(SR(60)))", lambda: Integer(tanh(SR(60))))
show("imag_part(floor(log(SR(1000))/log(SR(10))))", lambda: imag_part(floor(log(SR(1000))/log(SR(10)))))
show("imag_part(ceil(-4+(1-tanh(SR(60)))))", lambda: imag_part(ceil(-4+(1-tanh(SR(60))))))
show("real_part(SR(2.5)+I)", lambda: real_part(SR(2.5)+I))
show("imag_part(SR(2.5)+I)", lambda: imag_part(SR(2.5)+I))
show("real_part(exp(log(SR(-3))))", lambda: real_part(exp(log(SR(-3)))))
show("imag_part(exp(log(SR(-3))))", lambda: imag_part(exp(log(SR(-3)))))
show("arg(SR(-3))", lambda: arg(SR(-3)))
show("arg(I*pi)", lambda: arg(I*pi))
show("arg(-I*pi)", lambda: arg(-I*pi))
show("arg(1+I)", lambda: arg(1+I))
show("arg(-pi)", lambda: arg(-pi))
show("arg(-1-I)", lambda: arg(-1-I))
show("arg(SR(3))", lambda: arg(SR(3)))
show("arg(log(SR(-1)))", lambda: arg(log(SR(-1))))
show("arg(exp(4*I))", lambda: arg(exp(4*I)))
show("arg(sqrt(3)+I)", lambda: arg(sqrt(3)+I))

# Functions without an enclosure (zeta, polylog, beta, elliptic integrals),
# identities of gamma, and near misses
show("Integer(floor(zeta(SR(3))*100))", lambda: Integer(floor(zeta(SR(3))*100)))
show("Integer(floor(zeta(SR(3))*10^50))", lambda: Integer(floor(zeta(SR(3))*10^50)))
show("Integer(ceil(zeta(SR(200))))", lambda: Integer(ceil(zeta(SR(200)))))
show("int(zeta(SR(3))*10^18)", lambda: int(zeta(SR(3))*10^18))
show("round(zeta(SR(3))*10^18)", lambda: round(zeta(SR(3))*10^18))
show("int(zeta(SR(3))+3-zeta(SR(3))*(1+exp(-SR(90))))", lambda: int(zeta(SR(3))+3-zeta(SR(3))*(1+exp(-SR(90)))))
show("floor(zeta(SR(3)))", lambda: floor(zeta(SR(3))))
show("ceil(3+zeta(SR(3))/10^30)", lambda: ceil(3+zeta(SR(3))/10^30))
show("floor(3-zeta(SR(3))/10^30)", lambda: floor(3-zeta(SR(3))/10^30))
show("Integer(floor(polylog(3,SR(1)/2)*1000))", lambda: Integer(floor(polylog(3,SR(1)/2)*1000)))
show("Integer(ceil(exp(polylog(3,SR(1)/2)^2)*77))", lambda: Integer(ceil(exp(polylog(3,SR(1)/2)^2)*77)))
show("int(10^20*polylog(3,SR(1)/2)-10^20*polylog(3,SR(1)/2)*(1-SR(10)^(-19)))", lambda: int(10^20*polylog(3,SR(1)/2)-10^20*polylog(3,SR(1)/2)*(1-SR(10)^(-19))))
show("Integer(floor(elliptic_kc(SR(1)/2)*10))", lambda: Integer(floor(elliptic_kc(SR(1)/2)*10)))
show("Integer(floor(psi(SR(2)/7)*10^30))", lambda: Integer(floor(psi(SR(2)/7)*10^30)))
show("Integer(floor(log_gamma(SR(2)/7)*10^30))", lambda: Integer(floor(log_gamma(SR(2)/7)*10^30)))
show("Integer(floor(beta(SR(1)/3,SR(1)/4)*10^30))", lambda: Integer(floor(beta(SR(1)/3,SR(1)/4)*10^30)))
show("Integer(floor(beta(SR(1)/3,SR(2)/3)*sqrt(3)/(2*pi)))", lambda: Integer(floor(beta(SR(1)/3,SR(2)/3)*sqrt(3)/(2*pi))))
show("Integer(ceil(beta(SR(1)/2,SR(1)/2)/pi))", lambda: Integer(ceil(beta(SR(1)/2,SR(1)/2)/pi)))
show("Integer(floor(beta(SR(1)/3,SR(2)/3)*sqrt(3)/(2*pi)-(1-tanh(SR(35)))))", lambda: Integer(floor(beta(SR(1)/3,SR(2)/3)*sqrt(3)/(2*pi)-(1-tanh(SR(35))))))
show("Zmod(floor(zeta(SR(3))*100))", lambda: Zmod(floor(zeta(SR(3))*100)))
show("Integer(exp(SR(1)/3*log(gamma(SR(1)/3)^3))/gamma(SR(1)/3))", lambda: Integer(exp(SR(1)/3*log(gamma(SR(1)/3)^3))/gamma(SR(1)/3)))
show("Integer(ceil(exp(SR(1)/3*log(gamma(SR(1)/3)^3))/gamma(SR(1)/3)))", lambda: Integer(ceil(exp(SR(1)/3*log(gamma(SR(1)/3)^3))/gamma(SR(1)/3))))
show("Integer(zeta(SR(3))*100)", lambda: Integer(zeta(SR(3))*100))
show("Integer(polylog(3,SR(1)/2)*1000)", lambda: Integer(polylog(3,SR(1)/2)*1000))
show("Integer(floor(erf(SR(1))+erfc(SR(1))))", lambda: Integer(floor(erf(SR(1))+erfc(SR(1)))))
show("Integer(floor(gamma(SR(4)/3)/gamma(SR(1)/3)*3))", lambda: Integer(floor(gamma(SR(4)/3)/gamma(SR(1)/3)*3)))
show("Integer(floor(exp(-SR(10)^30)))", lambda: Integer(floor(exp(-SR(10)^30))))
show("Integer(real_part(ceil(-4+(1-tanh(SR(60))))))", lambda: Integer(real_part(ceil(-4+(1-tanh(SR(60)))))))
show("Zmod(floor((((1+sqrt(5))/2)^5+((1-sqrt(5))/2)^5)-(tan(pi/8)*(1+sqrt(2)))))", lambda: Zmod(floor((((1+sqrt(5))/2)^5+((1-sqrt(5))/2)^5)-(tan(pi/8)*(1+sqrt(2))))))

# floor and int of functions known here only as doubles
import math
show("int(SR(10)^9*Ei(SR(2)))", lambda: int(SR(10)^9*Ei(SR(2))))
show("math.floor(SR(10)^9*Ei(SR(2)))", lambda: math.floor(SR(10)^9*Ei(SR(2))))
show("int(SR(10)^12*Ei(SR(1)))", lambda: int(SR(10)^12*Ei(SR(1))))
show("math.floor(SR(10)^12*Ei(SR(1)))", lambda: math.floor(SR(10)^12*Ei(SR(1))))
show("int(SR(10)^14*lambert_w(SR(1)))", lambda: int(SR(10)^14*lambert_w(SR(1))))
show("math.floor(SR(10)^14*lambert_w(SR(1)))", lambda: math.floor(SR(10)^14*lambert_w(SR(1))))
show("int(sum(zeta(SR(k)) for k in range(2,40)))", lambda: int(sum(zeta(SR(k)) for k in range(2,40))))
show("math.floor(sum(zeta(SR(k)) for k in range(2,40)))", lambda: math.floor(sum(zeta(SR(k)) for k in range(2,40))))
show("int(abs(exp(I*sqrt(SR(2)))))", lambda: int(abs(exp(I*sqrt(SR(2))))))
show("math.floor(abs(exp(I*sqrt(SR(2)))))", lambda: math.floor(abs(exp(I*sqrt(SR(2))))))
show("Integer(floor(abs(exp(I*sqrt(SR(2))))))", lambda: Integer(floor(abs(exp(I*sqrt(SR(2)))))))
show("math.floor(erfi(SR(6)))", lambda: math.floor(erfi(SR(6))))
show("int(sqrt(SR(2))*10^40)", lambda: int(sqrt(SR(2))*10^40))
show("math.floor((((gamma(SR(16)/3))+(elliptic_ec(SR(-2)/2)))+(psi(SR(40)/5)))-SR(44054696201013506)/SR(10)^15+8)", lambda: math.floor((((gamma(SR(16)/3))+(elliptic_ec(SR(-2)/2)))+(psi(SR(40)/5)))-SR(44054696201013506)/SR(10)^15+8))
show("math.floor(((elliptic_ec(SR(-2)/10))-(sin(SR(-64)/12)))-SR(8332830769876888683058699894778079589631)/SR(10)^40)", lambda: math.floor(((elliptic_ec(SR(-2)/10))-(sin(SR(-64)/12)))-SR(8332830769876888683058699894778079589631)/SR(10)^40))
show("math.floor((((arctan(SR(-12)/2))+(Ei(SR(26)/2)))/(exp(SR(2)/2)))-SR(13683747745952335)/SR(10)^12)", lambda: math.floor((((arctan(SR(-12)/2))+(Ei(SR(26)/2)))/(exp(SR(2)/2)))-SR(13683747745952335)/SR(10)^12))
show("math.floor((((arctan(SR(6)/1))*(lambert_w(SR(136)/10)))/(sqrt(SR(134)/8)))-SR(667975185013555)/SR(10)^15)", lambda: math.floor((((arctan(SR(6)/1))*(lambert_w(SR(136)/10)))/(sqrt(SR(134)/8)))-SR(667975185013555)/SR(10)^15))
show("math.floor(((exp(SR(46)/10))-(lambert_w(SR(12)/2)))-SR(98051910866035509)/SR(10)^15+44)", lambda: math.floor(((exp(SR(46)/10))-(lambert_w(SR(12)/2)))-SR(98051910866035509)/SR(10)^15+44))
show("math.floor(SR(10)^13*((psi(SR(40)/5))*(lambert_w(SR(58)/2))))", lambda: math.floor(SR(10)^13*((psi(SR(40)/5))*(lambert_w(SR(58)/2)))))
show("math.floor((((tanh(SR(471)/12))/(elliptic_ec(SR(-9)/7)))/(exp(SR(-5)/2)))-SR(61115910554967858423462014391450858824060)/SR(10)^40)", lambda: math.floor((((tanh(SR(471)/12))/(elliptic_ec(SR(-9)/7)))/(exp(SR(-5)/2)))-SR(61115910554967858423462014391450858824060)/SR(10)^40))
show("math.floor((lambert_w(SR(498)/10))-SR(28579206641336728677285237987596114146855)/SR(10)^40+82)", lambda: math.floor((lambert_w(SR(498)/10))-SR(28579206641336728677285237987596114146855)/SR(10)^40+82))
show("math.floor((((Ei(SR(61)/12))+(elliptic_kc(SR(-13)/5)))-(sin(SR(-15)/4)))-SR(43283500202837)/SR(10)^12+38)", lambda: math.floor((((Ei(SR(61)/12))+(elliptic_kc(SR(-13)/5)))-(sin(SR(-15)/4)))-SR(43283500202837)/SR(10)^12+38))
show("math.floor((((psi(SR(17)/2))-(coth(SR(113)/3)))+(Ei(SR(34)/7)))-SR(372577870853518756286082365)/SR(10)^25+22)", lambda: math.floor((((psi(SR(17)/2))-(coth(SR(113)/3)))+(Ei(SR(34)/7)))-SR(372577870853518756286082365)/SR(10)^25+22))
show("Integer(floor((((psi(SR(37)/10))/(Ei(SR(95)/11)))/(tanh(SR(112)/5)))-SR(15396715527)/SR(10)^13))", lambda: Integer(floor((((psi(SR(37)/10))/(Ei(SR(95)/11)))/(tanh(SR(112)/5)))-SR(15396715527)/SR(10)^13)))
show("math.floor((((zeta(SR(22)/4))/(coth(SR(14)/3)))-(zeta(SR(31)/5)))-SR(10062339292)/SR(10)^12)", lambda: math.floor((((zeta(SR(22)/4))/(coth(SR(14)/3)))-(zeta(SR(31)/5)))-SR(10062339292)/SR(10)^12))
show("math.floor((elliptic_ec(SR(-4)/2))-SR(2184438142746200)/SR(10)^15)", lambda: math.floor((elliptic_ec(SR(-4)/2))-SR(2184438142746200)/SR(10)^15))
show("math.floor((lambert_w(SR(96)/3))-SR(2535388875110912)/SR(10)^15)", lambda: math.floor((lambert_w(SR(96)/3))-SR(2535388875110912)/SR(10)^15))
show("math.floor(SR(10)^15*(polylog(2,SR(5)/6)))", lambda: math.floor(SR(10)^15*(polylog(2,SR(5)/6))))
show("math.floor((((elliptic_ec(SR(-15)/12))*(coth(SR(99)/6)))*(log_gamma(SR(66)/4)))-SR(580630556960580225000305261)/SR(10)^25)", lambda: math.floor((((elliptic_ec(SR(-15)/12))*(coth(SR(99)/6)))*(log_gamma(SR(66)/4)))-SR(580630556960580225000305261)/SR(10)^25))
show("math.floor((lambert_w(SR(26)/2))-SR(19151522395363564612780538093874807683153)/SR(10)^40)", lambda: math.floor((lambert_w(SR(26)/2))-SR(19151522395363564612780538093874807683153)/SR(10)^40))
show("math.floor(SR(10)^13*(((elliptic_ec(SR(-1)/4))+(arctan(SR(-14)/10)))-(polylog(2,SR(-1)/5))))", lambda: math.floor(SR(10)^13*(((elliptic_ec(SR(-1)/4))+(arctan(SR(-14)/10)))-(polylog(2,SR(-1)/5)))))

# Comparisons, signs and order of the parts of constants that have only a double.
show("bool(real_part(erf(1+I))>1)", lambda: bool(real_part(erf(1+I))>1))
show("bool(imag_part(zeta(2+I))<0)", lambda: bool(imag_part(zeta(2+I))<0))
show("bool(real_part(psi(2-I))>0)", lambda: bool(real_part(psi(2-I))>0))
show("bool(sgn(real_part(exp(1+I)))==1)", lambda: bool(sgn(real_part(exp(1+I)))==1))
show("Mod(floor(100*imag_part(zeta(SR(1)/2+I))),7)", lambda: Mod(floor(100*imag_part(zeta(SR(1)/2+I))),7))
show("bool(max(real_part(gamma(1+I)),SR(1/3))==SR(1/3))", lambda: bool(max(real_part(gamma(1+I)),SR(1/3))==SR(1/3)))
show("(1 if imag_part(gamma(1+I))>0 else 0)", lambda: (1 if imag_part(gamma(1+I))>0 else 0))
show("[bool(real_part(erf(1+I))<w) for w in (-1,0,1/2,1)]", lambda: [bool(real_part(erf(1+I))<w) for w in (-1,0,1/2,1)])
show("[bool(real_part(erf(1+I))>w) for w in (-1,0,1/2,1)]", lambda: [bool(real_part(erf(1+I))>w) for w in (-1,0,1/2,1)])
show("[bool(real_part(erf(1+I))==0),bool(real_part(erf(1+I))!=0),bool(real_part(erf(1+I))<=1),bool(real_part(erf(1+I))>=1)]", lambda: [bool(real_part(erf(1+I))==0),bool(real_part(erf(1+I))!=0),bool(real_part(erf(1+I))<=1),bool(real_part(erf(1+I))>=1)])
show("(1 if real_part(erf(1+I))>0 else 0)", lambda: (1 if real_part(erf(1+I))>0 else 0))
show("bool(max(real_part(erf(1+I)),SR(1/3))==SR(1/3))", lambda: bool(max(real_part(erf(1+I)),SR(1/3))==SR(1/3)))
show("sorted([SR(3),real_part(erf(1+I)),SR(-3)]).index(SR(3))", lambda: sorted([SR(3),real_part(erf(1+I)),SR(-3)]).index(SR(3)))
show("[bool(imag_part(erf(1+I))<w) for w in (-1,0,1/2,1)]", lambda: [bool(imag_part(erf(1+I))<w) for w in (-1,0,1/2,1)])
show("[bool(imag_part(erf(1+I))>w) for w in (-1,0,1/2,1)]", lambda: [bool(imag_part(erf(1+I))>w) for w in (-1,0,1/2,1)])
show("[bool(imag_part(erf(1+I))==0),bool(imag_part(erf(1+I))!=0),bool(imag_part(erf(1+I))<=1),bool(imag_part(erf(1+I))>=1)]", lambda: [bool(imag_part(erf(1+I))==0),bool(imag_part(erf(1+I))!=0),bool(imag_part(erf(1+I))<=1),bool(imag_part(erf(1+I))>=1)])
show("(1 if imag_part(erf(1+I))>0 else 0)", lambda: (1 if imag_part(erf(1+I))>0 else 0))
show("bool(max(imag_part(erf(1+I)),SR(1/3))==SR(1/3))", lambda: bool(max(imag_part(erf(1+I)),SR(1/3))==SR(1/3)))
show("sorted([SR(3),imag_part(erf(1+I)),SR(-3)]).index(SR(3))", lambda: sorted([SR(3),imag_part(erf(1+I)),SR(-3)]).index(SR(3)))
show("[bool(real_part(zeta(2+I))<w) for w in (-1,0,1/2,1)]", lambda: [bool(real_part(zeta(2+I))<w) for w in (-1,0,1/2,1)])
show("[bool(real_part(zeta(2+I))>w) for w in (-1,0,1/2,1)]", lambda: [bool(real_part(zeta(2+I))>w) for w in (-1,0,1/2,1)])
show("[bool(real_part(zeta(2+I))==0),bool(real_part(zeta(2+I))!=0),bool(real_part(zeta(2+I))<=1),bool(real_part(zeta(2+I))>=1)]", lambda: [bool(real_part(zeta(2+I))==0),bool(real_part(zeta(2+I))!=0),bool(real_part(zeta(2+I))<=1),bool(real_part(zeta(2+I))>=1)])
show("(1 if real_part(zeta(2+I))>0 else 0)", lambda: (1 if real_part(zeta(2+I))>0 else 0))
show("bool(max(real_part(zeta(2+I)),SR(1/3))==SR(1/3))", lambda: bool(max(real_part(zeta(2+I)),SR(1/3))==SR(1/3)))
show("sorted([SR(3),real_part(zeta(2+I)),SR(-3)]).index(SR(3))", lambda: sorted([SR(3),real_part(zeta(2+I)),SR(-3)]).index(SR(3)))
show("[bool(imag_part(zeta(2+I))<w) for w in (-1,0,1/2,1)]", lambda: [bool(imag_part(zeta(2+I))<w) for w in (-1,0,1/2,1)])
show("[bool(imag_part(zeta(2+I))>w) for w in (-1,0,1/2,1)]", lambda: [bool(imag_part(zeta(2+I))>w) for w in (-1,0,1/2,1)])
show("[bool(imag_part(zeta(2+I))==0),bool(imag_part(zeta(2+I))!=0),bool(imag_part(zeta(2+I))<=1),bool(imag_part(zeta(2+I))>=1)]", lambda: [bool(imag_part(zeta(2+I))==0),bool(imag_part(zeta(2+I))!=0),bool(imag_part(zeta(2+I))<=1),bool(imag_part(zeta(2+I))>=1)])
show("(1 if imag_part(zeta(2+I))>0 else 0)", lambda: (1 if imag_part(zeta(2+I))>0 else 0))
show("bool(max(imag_part(zeta(2+I)),SR(1/3))==SR(1/3))", lambda: bool(max(imag_part(zeta(2+I)),SR(1/3))==SR(1/3)))
show("sorted([SR(3),imag_part(zeta(2+I)),SR(-3)]).index(SR(3))", lambda: sorted([SR(3),imag_part(zeta(2+I)),SR(-3)]).index(SR(3)))
show("[bool(real_part(psi(2-I))<w) for w in (-1,0,1/2,1)]", lambda: [bool(real_part(psi(2-I))<w) for w in (-1,0,1/2,1)])
show("[bool(real_part(psi(2-I))>w) for w in (-1,0,1/2,1)]", lambda: [bool(real_part(psi(2-I))>w) for w in (-1,0,1/2,1)])
show("[bool(real_part(psi(2-I))==0),bool(real_part(psi(2-I))!=0),bool(real_part(psi(2-I))<=1),bool(real_part(psi(2-I))>=1)]", lambda: [bool(real_part(psi(2-I))==0),bool(real_part(psi(2-I))!=0),bool(real_part(psi(2-I))<=1),bool(real_part(psi(2-I))>=1)])
show("(1 if real_part(psi(2-I))>0 else 0)", lambda: (1 if real_part(psi(2-I))>0 else 0))
show("bool(max(real_part(psi(2-I)),SR(1/3))==SR(1/3))", lambda: bool(max(real_part(psi(2-I)),SR(1/3))==SR(1/3)))
show("sorted([SR(3),real_part(psi(2-I)),SR(-3)]).index(SR(3))", lambda: sorted([SR(3),real_part(psi(2-I)),SR(-3)]).index(SR(3)))
show("[bool(imag_part(psi(2-I))<w) for w in (-1,0,1/2,1)]", lambda: [bool(imag_part(psi(2-I))<w) for w in (-1,0,1/2,1)])
show("[bool(imag_part(psi(2-I))>w) for w in (-1,0,1/2,1)]", lambda: [bool(imag_part(psi(2-I))>w) for w in (-1,0,1/2,1)])
show("[bool(imag_part(psi(2-I))==0),bool(imag_part(psi(2-I))!=0),bool(imag_part(psi(2-I))<=1),bool(imag_part(psi(2-I))>=1)]", lambda: [bool(imag_part(psi(2-I))==0),bool(imag_part(psi(2-I))!=0),bool(imag_part(psi(2-I))<=1),bool(imag_part(psi(2-I))>=1)])
show("(1 if imag_part(psi(2-I))>0 else 0)", lambda: (1 if imag_part(psi(2-I))>0 else 0))
show("bool(max(imag_part(psi(2-I)),SR(1/3))==SR(1/3))", lambda: bool(max(imag_part(psi(2-I)),SR(1/3))==SR(1/3)))
show("sorted([SR(3),imag_part(psi(2-I)),SR(-3)]).index(SR(3))", lambda: sorted([SR(3),imag_part(psi(2-I)),SR(-3)]).index(SR(3)))
show("[bool(real_part(exp(1+I))<w) for w in (-1,0,1/2,1)]", lambda: [bool(real_part(exp(1+I))<w) for w in (-1,0,1/2,1)])
show("[bool(real_part(exp(1+I))>w) for w in (-1,0,1/2,1)]", lambda: [bool(real_part(exp(1+I))>w) for w in (-1,0,1/2,1)])
show("[bool(real_part(exp(1+I))==0),bool(real_part(exp(1+I))!=0),bool(real_part(exp(1+I))<=1),bool(real_part(exp(1+I))>=1)]", lambda: [bool(real_part(exp(1+I))==0),bool(real_part(exp(1+I))!=0),bool(real_part(exp(1+I))<=1),bool(real_part(exp(1+I))>=1)])
show("(1 if real_part(exp(1+I))>0 else 0)", lambda: (1 if real_part(exp(1+I))>0 else 0))
show("bool(max(real_part(exp(1+I)),SR(1/3))==SR(1/3))", lambda: bool(max(real_part(exp(1+I)),SR(1/3))==SR(1/3)))
show("sorted([SR(3),real_part(exp(1+I)),SR(-3)]).index(SR(3))", lambda: sorted([SR(3),real_part(exp(1+I)),SR(-3)]).index(SR(3)))
show("[bool(imag_part(exp(1+I))<w) for w in (-1,0,1/2,1)]", lambda: [bool(imag_part(exp(1+I))<w) for w in (-1,0,1/2,1)])
show("[bool(imag_part(exp(1+I))>w) for w in (-1,0,1/2,1)]", lambda: [bool(imag_part(exp(1+I))>w) for w in (-1,0,1/2,1)])
show("[bool(imag_part(exp(1+I))==0),bool(imag_part(exp(1+I))!=0),bool(imag_part(exp(1+I))<=1),bool(imag_part(exp(1+I))>=1)]", lambda: [bool(imag_part(exp(1+I))==0),bool(imag_part(exp(1+I))!=0),bool(imag_part(exp(1+I))<=1),bool(imag_part(exp(1+I))>=1)])
show("(1 if imag_part(exp(1+I))>0 else 0)", lambda: (1 if imag_part(exp(1+I))>0 else 0))
show("bool(max(imag_part(exp(1+I)),SR(1/3))==SR(1/3))", lambda: bool(max(imag_part(exp(1+I)),SR(1/3))==SR(1/3)))
show("sorted([SR(3),imag_part(exp(1+I)),SR(-3)]).index(SR(3))", lambda: sorted([SR(3),imag_part(exp(1+I)),SR(-3)]).index(SR(3)))
show("[bool(real_part(log_gamma(2+3*I))<w) for w in (-1,0,1/2,1)]", lambda: [bool(real_part(log_gamma(2+3*I))<w) for w in (-1,0,1/2,1)])
show("[bool(real_part(log_gamma(2+3*I))>w) for w in (-1,0,1/2,1)]", lambda: [bool(real_part(log_gamma(2+3*I))>w) for w in (-1,0,1/2,1)])
show("[bool(real_part(log_gamma(2+3*I))==0),bool(real_part(log_gamma(2+3*I))!=0),bool(real_part(log_gamma(2+3*I))<=1),bool(real_part(log_gamma(2+3*I))>=1)]", lambda: [bool(real_part(log_gamma(2+3*I))==0),bool(real_part(log_gamma(2+3*I))!=0),bool(real_part(log_gamma(2+3*I))<=1),bool(real_part(log_gamma(2+3*I))>=1)])
show("(1 if real_part(log_gamma(2+3*I))>0 else 0)", lambda: (1 if real_part(log_gamma(2+3*I))>0 else 0))
show("bool(max(real_part(log_gamma(2+3*I)),SR(1/3))==SR(1/3))", lambda: bool(max(real_part(log_gamma(2+3*I)),SR(1/3))==SR(1/3)))
show("sorted([SR(3),real_part(log_gamma(2+3*I)),SR(-3)]).index(SR(3))", lambda: sorted([SR(3),real_part(log_gamma(2+3*I)),SR(-3)]).index(SR(3)))
show("[bool(imag_part(log_gamma(2+3*I))<w) for w in (-1,0,1/2,1)]", lambda: [bool(imag_part(log_gamma(2+3*I))<w) for w in (-1,0,1/2,1)])
show("[bool(imag_part(log_gamma(2+3*I))>w) for w in (-1,0,1/2,1)]", lambda: [bool(imag_part(log_gamma(2+3*I))>w) for w in (-1,0,1/2,1)])
show("[bool(imag_part(log_gamma(2+3*I))==0),bool(imag_part(log_gamma(2+3*I))!=0),bool(imag_part(log_gamma(2+3*I))<=1),bool(imag_part(log_gamma(2+3*I))>=1)]", lambda: [bool(imag_part(log_gamma(2+3*I))==0),bool(imag_part(log_gamma(2+3*I))!=0),bool(imag_part(log_gamma(2+3*I))<=1),bool(imag_part(log_gamma(2+3*I))>=1)])
show("(1 if imag_part(log_gamma(2+3*I))>0 else 0)", lambda: (1 if imag_part(log_gamma(2+3*I))>0 else 0))
show("bool(max(imag_part(log_gamma(2+3*I)),SR(1/3))==SR(1/3))", lambda: bool(max(imag_part(log_gamma(2+3*I)),SR(1/3))==SR(1/3)))
show("sorted([SR(3),imag_part(log_gamma(2+3*I)),SR(-3)]).index(SR(3))", lambda: sorted([SR(3),imag_part(log_gamma(2+3*I)),SR(-3)]).index(SR(3)))
show("(1 if imag_part(gamma(1/3+2*I))>0 else 0)", lambda: (1 if imag_part(gamma(1/3+2*I))>0 else 0))
show("[bool(real_part(erf(I))<w) for w in (-1,0,1/2,1)]", lambda: [bool(real_part(erf(I))<w) for w in (-1,0,1/2,1)])
show("[bool(real_part(erf(I))>w) for w in (-1,0,1/2,1)]", lambda: [bool(real_part(erf(I))>w) for w in (-1,0,1/2,1)])
show("[bool(real_part(erf(I))==0),bool(real_part(erf(I))!=0),bool(real_part(erf(I))<=1),bool(real_part(erf(I))>=1)]", lambda: [bool(real_part(erf(I))==0),bool(real_part(erf(I))!=0),bool(real_part(erf(I))<=1),bool(real_part(erf(I))>=1)])
show("(1 if real_part(erf(I))>0 else 0)", lambda: (1 if real_part(erf(I))>0 else 0))
show("bool(max(real_part(erf(I)),SR(1/3))==SR(1/3))", lambda: bool(max(real_part(erf(I)),SR(1/3))==SR(1/3)))
show("sorted([SR(3),real_part(erf(I)),SR(-3)]).index(SR(3))", lambda: sorted([SR(3),real_part(erf(I)),SR(-3)]).index(SR(3)))
show("[bool(imag_part(erf(I))<w) for w in (-1,0,1/2,1)]", lambda: [bool(imag_part(erf(I))<w) for w in (-1,0,1/2,1)])
show("[bool(imag_part(erf(I))>w) for w in (-1,0,1/2,1)]", lambda: [bool(imag_part(erf(I))>w) for w in (-1,0,1/2,1)])
show("[bool(imag_part(erf(I))==0),bool(imag_part(erf(I))!=0),bool(imag_part(erf(I))<=1),bool(imag_part(erf(I))>=1)]", lambda: [bool(imag_part(erf(I))==0),bool(imag_part(erf(I))!=0),bool(imag_part(erf(I))<=1),bool(imag_part(erf(I))>=1)])
show("(1 if imag_part(erf(I))>0 else 0)", lambda: (1 if imag_part(erf(I))>0 else 0))
show("bool(max(imag_part(erf(I)),SR(1/3))==SR(1/3))", lambda: bool(max(imag_part(erf(I)),SR(1/3))==SR(1/3)))
show("sorted([SR(3),imag_part(erf(I)),SR(-3)]).index(SR(3))", lambda: sorted([SR(3),imag_part(erf(I)),SR(-3)]).index(SR(3)))
show("[bool(real_part(log(-3+I)*sqrt(2+I))<w) for w in (-1,0,1/2,1)]", lambda: [bool(real_part(log(-3+I)*sqrt(2+I))<w) for w in (-1,0,1/2,1)])
show("[bool(real_part(log(-3+I)*sqrt(2+I))>w) for w in (-1,0,1/2,1)]", lambda: [bool(real_part(log(-3+I)*sqrt(2+I))>w) for w in (-1,0,1/2,1)])
show("[bool(real_part(log(-3+I)*sqrt(2+I))==0),bool(real_part(log(-3+I)*sqrt(2+I))!=0),bool(real_part(log(-3+I)*sqrt(2+I))<=1),bool(real_part(log(-3+I)*sqrt(2+I))>=1)]", lambda: [bool(real_part(log(-3+I)*sqrt(2+I))==0),bool(real_part(log(-3+I)*sqrt(2+I))!=0),bool(real_part(log(-3+I)*sqrt(2+I))<=1),bool(real_part(log(-3+I)*sqrt(2+I))>=1)])
show("(1 if real_part(log(-3+I)*sqrt(2+I))>0 else 0)", lambda: (1 if real_part(log(-3+I)*sqrt(2+I))>0 else 0))
show("bool(max(real_part(log(-3+I)*sqrt(2+I)),SR(1/3))==SR(1/3))", lambda: bool(max(real_part(log(-3+I)*sqrt(2+I)),SR(1/3))==SR(1/3)))
show("sorted([SR(3),real_part(log(-3+I)*sqrt(2+I)),SR(-3)]).index(SR(3))", lambda: sorted([SR(3),real_part(log(-3+I)*sqrt(2+I)),SR(-3)]).index(SR(3)))
show("[bool(imag_part(log(-3+I)*sqrt(2+I))<w) for w in (-1,0,1/2,1)]", lambda: [bool(imag_part(log(-3+I)*sqrt(2+I))<w) for w in (-1,0,1/2,1)])
show("[bool(imag_part(log(-3+I)*sqrt(2+I))>w) for w in (-1,0,1/2,1)]", lambda: [bool(imag_part(log(-3+I)*sqrt(2+I))>w) for w in (-1,0,1/2,1)])
show("[bool(imag_part(log(-3+I)*sqrt(2+I))==0),bool(imag_part(log(-3+I)*sqrt(2+I))!=0),bool(imag_part(log(-3+I)*sqrt(2+I))<=1),bool(imag_part(log(-3+I)*sqrt(2+I))>=1)]", lambda: [bool(imag_part(log(-3+I)*sqrt(2+I))==0),bool(imag_part(log(-3+I)*sqrt(2+I))!=0),bool(imag_part(log(-3+I)*sqrt(2+I))<=1),bool(imag_part(log(-3+I)*sqrt(2+I))>=1)])
show("(1 if imag_part(log(-3+I)*sqrt(2+I))>0 else 0)", lambda: (1 if imag_part(log(-3+I)*sqrt(2+I))>0 else 0))
show("bool(max(imag_part(log(-3+I)*sqrt(2+I)),SR(1/3))==SR(1/3))", lambda: bool(max(imag_part(log(-3+I)*sqrt(2+I)),SR(1/3))==SR(1/3)))
show("sorted([SR(3),imag_part(log(-3+I)*sqrt(2+I)),SR(-3)]).index(SR(3))", lambda: sorted([SR(3),imag_part(log(-3+I)*sqrt(2+I)),SR(-3)]).index(SR(3)))
show("bool(max(real_part(sin(gamma(1+I))),SR(1/3))==SR(1/3))", lambda: bool(max(real_part(sin(gamma(1+I))),SR(1/3))==SR(1/3)))
show("(1 if imag_part(sin(gamma(1+I)))>0 else 0)", lambda: (1 if imag_part(sin(gamma(1+I)))>0 else 0))

# Integers built from floors and signs of such constants.
show("Integer(floor(Ei(SR(2)))^2)", lambda: Integer(floor(Ei(SR(2)))^2))
show("Integer(abs(floor(Ei(SR(2)))))", lambda: Integer(abs(floor(Ei(SR(2))))))
show("Integer(sgn(Ei(SR(2))))", lambda: Integer(sgn(Ei(SR(2)))))
show("Integer(2^abs(floor(Ei(SR(2)))))", lambda: Integer(2^abs(floor(Ei(SR(2))))))
show("Integer(-floor(Ei(SR(2))))", lambda: Integer(-floor(Ei(SR(2)))))
show("Integer(ceil(Ei(SR(2)))*floor(Ei(SR(2)))+1)", lambda: Integer(ceil(Ei(SR(2)))*floor(Ei(SR(2)))+1))
show("Integer(floor(Ei(SR(2)))/2+floor(Ei(SR(2)))/2)", lambda: Integer(floor(Ei(SR(2)))/2+floor(Ei(SR(2)))/2))
show("Integer(sqrt(floor(Ei(SR(2)))^2))", lambda: Integer(sqrt(floor(Ei(SR(2)))^2)))
show("Integer(binomial(abs(floor(Ei(SR(2)))),2))", lambda: Integer(binomial(abs(floor(Ei(SR(2)))),2)))
show("len(range(abs(Integer(floor(Ei(SR(2)))))))", lambda: len(range(abs(Integer(floor(Ei(SR(2))))))))
show("Zmod(floor(Ei(SR(2)))^2+2).order()", lambda: Zmod(floor(Ei(SR(2)))^2+2).order())
show("Integer(floor(lambert_w(SR(5)))^2)", lambda: Integer(floor(lambert_w(SR(5)))^2))
show("Integer(abs(floor(lambert_w(SR(5)))))", lambda: Integer(abs(floor(lambert_w(SR(5))))))
show("Integer(sgn(lambert_w(SR(5))))", lambda: Integer(sgn(lambert_w(SR(5)))))
show("Integer(2^abs(floor(lambert_w(SR(5)))))", lambda: Integer(2^abs(floor(lambert_w(SR(5))))))
show("Integer(-floor(lambert_w(SR(5))))", lambda: Integer(-floor(lambert_w(SR(5)))))
show("Integer(ceil(lambert_w(SR(5)))*floor(lambert_w(SR(5)))+1)", lambda: Integer(ceil(lambert_w(SR(5)))*floor(lambert_w(SR(5)))+1))
show("Integer(floor(lambert_w(SR(5)))/2+floor(lambert_w(SR(5)))/2)", lambda: Integer(floor(lambert_w(SR(5)))/2+floor(lambert_w(SR(5)))/2))
show("Integer(sqrt(floor(lambert_w(SR(5)))^2))", lambda: Integer(sqrt(floor(lambert_w(SR(5)))^2)))
show("Integer(binomial(abs(floor(lambert_w(SR(5)))),2))", lambda: Integer(binomial(abs(floor(lambert_w(SR(5)))),2)))
show("Integer(factorial(abs(floor(lambert_w(SR(5))))))", lambda: Integer(factorial(abs(floor(lambert_w(SR(5)))))))
show("len(range(abs(Integer(floor(lambert_w(SR(5)))))))", lambda: len(range(abs(Integer(floor(lambert_w(SR(5))))))))
show("Zmod(floor(lambert_w(SR(5)))^2+2).order()", lambda: Zmod(floor(lambert_w(SR(5)))^2+2).order())
show("Integer(floor(elliptic_kc(SR(1)/2))^2)", lambda: Integer(floor(elliptic_kc(SR(1)/2))^2))
show("Integer(abs(floor(elliptic_kc(SR(1)/2))))", lambda: Integer(abs(floor(elliptic_kc(SR(1)/2)))))
show("Integer(sgn(elliptic_kc(SR(1)/2)))", lambda: Integer(sgn(elliptic_kc(SR(1)/2))))
show("Integer(2^abs(floor(elliptic_kc(SR(1)/2))))", lambda: Integer(2^abs(floor(elliptic_kc(SR(1)/2)))))
show("Integer(-floor(elliptic_kc(SR(1)/2)))", lambda: Integer(-floor(elliptic_kc(SR(1)/2))))
show("Integer(ceil(elliptic_kc(SR(1)/2))*floor(elliptic_kc(SR(1)/2))+1)", lambda: Integer(ceil(elliptic_kc(SR(1)/2))*floor(elliptic_kc(SR(1)/2))+1))
show("Integer(floor(elliptic_kc(SR(1)/2))/2+floor(elliptic_kc(SR(1)/2))/2)", lambda: Integer(floor(elliptic_kc(SR(1)/2))/2+floor(elliptic_kc(SR(1)/2))/2))
show("Integer(sqrt(floor(elliptic_kc(SR(1)/2))^2))", lambda: Integer(sqrt(floor(elliptic_kc(SR(1)/2))^2)))
show("Integer(binomial(abs(floor(elliptic_kc(SR(1)/2))),2))", lambda: Integer(binomial(abs(floor(elliptic_kc(SR(1)/2))),2)))
show("Integer(factorial(abs(floor(elliptic_kc(SR(1)/2)))))", lambda: Integer(factorial(abs(floor(elliptic_kc(SR(1)/2))))))
show("len(range(abs(Integer(floor(elliptic_kc(SR(1)/2))))))", lambda: len(range(abs(Integer(floor(elliptic_kc(SR(1)/2)))))))
show("Zmod(floor(elliptic_kc(SR(1)/2))^2+2).order()", lambda: Zmod(floor(elliptic_kc(SR(1)/2))^2+2).order())
show("Integer(floor(-Ei(SR(2)))^2)", lambda: Integer(floor(-Ei(SR(2)))^2))
show("Integer(abs(floor(-Ei(SR(2)))))", lambda: Integer(abs(floor(-Ei(SR(2))))))
show("Integer(sgn(-Ei(SR(2))))", lambda: Integer(sgn(-Ei(SR(2)))))
show("Integer(2^abs(floor(-Ei(SR(2)))))", lambda: Integer(2^abs(floor(-Ei(SR(2))))))
show("Integer(-floor(-Ei(SR(2))))", lambda: Integer(-floor(-Ei(SR(2)))))
show("Integer(ceil(-Ei(SR(2)))*floor(-Ei(SR(2)))+1)", lambda: Integer(ceil(-Ei(SR(2)))*floor(-Ei(SR(2)))+1))
show("Integer(floor(-Ei(SR(2)))/2+floor(-Ei(SR(2)))/2)", lambda: Integer(floor(-Ei(SR(2)))/2+floor(-Ei(SR(2)))/2))
show("Integer(sqrt(floor(-Ei(SR(2)))^2))", lambda: Integer(sqrt(floor(-Ei(SR(2)))^2)))
show("Integer(binomial(abs(floor(-Ei(SR(2)))),2))", lambda: Integer(binomial(abs(floor(-Ei(SR(2)))),2)))
show("Integer(factorial(abs(floor(-Ei(SR(2))))))", lambda: Integer(factorial(abs(floor(-Ei(SR(2)))))))
show("len(range(abs(Integer(floor(-Ei(SR(2)))))))", lambda: len(range(abs(Integer(floor(-Ei(SR(2))))))))
show("Zmod(floor(-Ei(SR(2)))^2+2).order()", lambda: Zmod(floor(-Ei(SR(2)))^2+2).order())
show("Integer(floor(polylog(3,SR(1)/2)*7)^2)", lambda: Integer(floor(polylog(3,SR(1)/2)*7)^2))
show("Integer(abs(floor(polylog(3,SR(1)/2)*7)))", lambda: Integer(abs(floor(polylog(3,SR(1)/2)*7))))
show("Integer(sgn(polylog(3,SR(1)/2)*7))", lambda: Integer(sgn(polylog(3,SR(1)/2)*7)))
show("Integer(2^abs(floor(polylog(3,SR(1)/2)*7)))", lambda: Integer(2^abs(floor(polylog(3,SR(1)/2)*7))))
show("Integer(-floor(polylog(3,SR(1)/2)*7))", lambda: Integer(-floor(polylog(3,SR(1)/2)*7)))
show("Integer(ceil(polylog(3,SR(1)/2)*7)*floor(polylog(3,SR(1)/2)*7)+1)", lambda: Integer(ceil(polylog(3,SR(1)/2)*7)*floor(polylog(3,SR(1)/2)*7)+1))
show("Integer(floor(polylog(3,SR(1)/2)*7)/2+floor(polylog(3,SR(1)/2)*7)/2)", lambda: Integer(floor(polylog(3,SR(1)/2)*7)/2+floor(polylog(3,SR(1)/2)*7)/2))
show("Integer(sqrt(floor(polylog(3,SR(1)/2)*7)^2))", lambda: Integer(sqrt(floor(polylog(3,SR(1)/2)*7)^2)))
show("Integer(binomial(abs(floor(polylog(3,SR(1)/2)*7)),2))", lambda: Integer(binomial(abs(floor(polylog(3,SR(1)/2)*7)),2)))
show("Integer(factorial(abs(floor(polylog(3,SR(1)/2)*7))))", lambda: Integer(factorial(abs(floor(polylog(3,SR(1)/2)*7)))))
show("len(range(abs(Integer(floor(polylog(3,SR(1)/2)*7)))))", lambda: len(range(abs(Integer(floor(polylog(3,SR(1)/2)*7))))))
show("Zmod(floor(polylog(3,SR(1)/2)*7)^2+2).order()", lambda: Zmod(floor(polylog(3,SR(1)/2)*7)^2+2).order())
show("QQ(floor(real_part(gamma(1+I))*10))", lambda: QQ(floor(real_part(gamma(1+I))*10)))
show("Integer(max_symbolic(floor(imag_part(zeta(1/2+I))*10),1))", lambda: Integer(max_symbolic(floor(imag_part(zeta(1/2+I))*10),1)))
show("Zmod(floor(imag_part(zeta(1/2+I))*10)^2+2).order()", lambda: Zmod(floor(imag_part(zeta(1/2+I))*10)^2+2).order())

# A power with a negative exponent is not an integer by its form.
show("int(3*2^floor(Ei(SR(1)/4)))", lambda: int(3*2^floor(Ei(SR(1)/4))))
show("Integer(3*2^floor(Ei(SR(1)/4)))", lambda: Integer(3*2^floor(Ei(SR(1)/4))))
show("int(5+3*2^floor(Ei(SR(1)/4)))", lambda: int(5+3*2^floor(Ei(SR(1)/4))))
show("math.floor(3*2^floor(Ei(SR(1)/4)))", lambda: math.floor(3*2^floor(Ei(SR(1)/4))))
show("math.ceil(3*2^floor(Ei(SR(1)/4)))", lambda: math.ceil(3*2^floor(Ei(SR(1)/4))))
show("Zmod(abs(3*2^floor(Ei(SR(1)/4)))+2).order()", lambda: Zmod(abs(3*2^floor(Ei(SR(1)/4)))+2).order())
show("int(3*4^sgn(Ei(SR(1)/4)))", lambda: int(3*4^sgn(Ei(SR(1)/4))))
show("Integer(3*4^sgn(Ei(SR(1)/4)))", lambda: Integer(3*4^sgn(Ei(SR(1)/4))))
show("int(5+3*4^sgn(Ei(SR(1)/4)))", lambda: int(5+3*4^sgn(Ei(SR(1)/4))))
show("math.floor(3*4^sgn(Ei(SR(1)/4)))", lambda: math.floor(3*4^sgn(Ei(SR(1)/4))))
show("math.ceil(3*4^sgn(Ei(SR(1)/4)))", lambda: math.ceil(3*4^sgn(Ei(SR(1)/4))))
show("Zmod(abs(3*4^sgn(Ei(SR(1)/4)))+2).order()", lambda: Zmod(abs(3*4^sgn(Ei(SR(1)/4)))+2).order())
show("int(7*2^floor(Ei(SR(1)/4)))", lambda: int(7*2^floor(Ei(SR(1)/4))))
show("Integer(7*2^floor(Ei(SR(1)/4)))", lambda: Integer(7*2^floor(Ei(SR(1)/4))))
show("int(5+7*2^floor(Ei(SR(1)/4)))", lambda: int(5+7*2^floor(Ei(SR(1)/4))))
show("math.floor(7*2^floor(Ei(SR(1)/4)))", lambda: math.floor(7*2^floor(Ei(SR(1)/4))))
show("math.ceil(7*2^floor(Ei(SR(1)/4)))", lambda: math.ceil(7*2^floor(Ei(SR(1)/4))))
show("Zmod(abs(7*2^floor(Ei(SR(1)/4)))+2).order()", lambda: Zmod(abs(7*2^floor(Ei(SR(1)/4)))+2).order())
show("int(5*2^floor(Ei(SR(1)/4))+1)", lambda: int(5*2^floor(Ei(SR(1)/4))+1))
show("Integer(5*2^floor(Ei(SR(1)/4))+1)", lambda: Integer(5*2^floor(Ei(SR(1)/4))+1))
show("int(5+5*2^floor(Ei(SR(1)/4))+1)", lambda: int(5+5*2^floor(Ei(SR(1)/4))+1))
show("math.floor(5*2^floor(Ei(SR(1)/4))+1)", lambda: math.floor(5*2^floor(Ei(SR(1)/4))+1))
show("math.ceil(5*2^floor(Ei(SR(1)/4))+1)", lambda: math.ceil(5*2^floor(Ei(SR(1)/4))+1))
show("Zmod(abs(5*2^floor(Ei(SR(1)/4))+1)+2).order()", lambda: Zmod(abs(5*2^floor(Ei(SR(1)/4))+1)+2).order())
show("int(6*2^floor(Ei(SR(1)/4)))", lambda: int(6*2^floor(Ei(SR(1)/4))))
show("Integer(6*2^floor(Ei(SR(1)/4)))", lambda: Integer(6*2^floor(Ei(SR(1)/4))))
show("int(5+6*2^floor(Ei(SR(1)/4)))", lambda: int(5+6*2^floor(Ei(SR(1)/4))))
show("math.floor(6*2^floor(Ei(SR(1)/4)))", lambda: math.floor(6*2^floor(Ei(SR(1)/4))))
show("math.ceil(6*2^floor(Ei(SR(1)/4)))", lambda: math.ceil(6*2^floor(Ei(SR(1)/4))))
show("Zmod(abs(6*2^floor(Ei(SR(1)/4)))+2).order()", lambda: Zmod(abs(6*2^floor(Ei(SR(1)/4)))+2).order())
show("int(5*2^floor(Ei(SR(1)/4))+3*2^floor(Ei(SR(1)/4)))", lambda: int(5*2^floor(Ei(SR(1)/4))+3*2^floor(Ei(SR(1)/4))))
show("Integer(5*2^floor(Ei(SR(1)/4))+3*2^floor(Ei(SR(1)/4)))", lambda: Integer(5*2^floor(Ei(SR(1)/4))+3*2^floor(Ei(SR(1)/4))))
show("int(5+5*2^floor(Ei(SR(1)/4))+3*2^floor(Ei(SR(1)/4)))", lambda: int(5+5*2^floor(Ei(SR(1)/4))+3*2^floor(Ei(SR(1)/4))))
show("math.floor(5*2^floor(Ei(SR(1)/4))+3*2^floor(Ei(SR(1)/4)))", lambda: math.floor(5*2^floor(Ei(SR(1)/4))+3*2^floor(Ei(SR(1)/4))))
show("math.ceil(5*2^floor(Ei(SR(1)/4))+3*2^floor(Ei(SR(1)/4)))", lambda: math.ceil(5*2^floor(Ei(SR(1)/4))+3*2^floor(Ei(SR(1)/4))))
show("Zmod(abs(5*2^floor(Ei(SR(1)/4))+3*2^floor(Ei(SR(1)/4)))+2).order()", lambda: Zmod(abs(5*2^floor(Ei(SR(1)/4))+3*2^floor(Ei(SR(1)/4)))+2).order())
show("int(-3*2^floor(Ei(SR(1)/4)))", lambda: int(-3*2^floor(Ei(SR(1)/4))))
show("Integer(-3*2^floor(Ei(SR(1)/4)))", lambda: Integer(-3*2^floor(Ei(SR(1)/4))))
show("int(5+-3*2^floor(Ei(SR(1)/4)))", lambda: int(5+-3*2^floor(Ei(SR(1)/4))))
show("math.floor(-3*2^floor(Ei(SR(1)/4)))", lambda: math.floor(-3*2^floor(Ei(SR(1)/4))))
show("math.ceil(-3*2^floor(Ei(SR(1)/4)))", lambda: math.ceil(-3*2^floor(Ei(SR(1)/4))))
show("Zmod(abs(-3*2^floor(Ei(SR(1)/4)))+2).order()", lambda: Zmod(abs(-3*2^floor(Ei(SR(1)/4)))+2).order())
show("int(3*2^ceil(-Ei(SR(2))))", lambda: int(3*2^ceil(-Ei(SR(2)))))
show("Integer(3*2^ceil(-Ei(SR(2))))", lambda: Integer(3*2^ceil(-Ei(SR(2)))))
show("int(5+3*2^ceil(-Ei(SR(2))))", lambda: int(5+3*2^ceil(-Ei(SR(2)))))
show("math.floor(3*2^ceil(-Ei(SR(2))))", lambda: math.floor(3*2^ceil(-Ei(SR(2)))))
show("math.ceil(3*2^ceil(-Ei(SR(2))))", lambda: math.ceil(3*2^ceil(-Ei(SR(2)))))
show("Zmod(abs(3*2^ceil(-Ei(SR(2))))+2).order()", lambda: Zmod(abs(3*2^ceil(-Ei(SR(2))))+2).order())
show("int(3*(1/2)^floor(Ei(SR(1)/4)))", lambda: int(3*(1/2)^floor(Ei(SR(1)/4))))
show("Integer(3*(1/2)^floor(Ei(SR(1)/4)))", lambda: Integer(3*(1/2)^floor(Ei(SR(1)/4))))
show("int(5+3*(1/2)^floor(Ei(SR(1)/4)))", lambda: int(5+3*(1/2)^floor(Ei(SR(1)/4))))
show("math.floor(3*(1/2)^floor(Ei(SR(1)/4)))", lambda: math.floor(3*(1/2)^floor(Ei(SR(1)/4))))
show("math.ceil(3*(1/2)^floor(Ei(SR(1)/4)))", lambda: math.ceil(3*(1/2)^floor(Ei(SR(1)/4))))
show("Zmod(abs(3*(1/2)^floor(Ei(SR(1)/4)))+2).order()", lambda: Zmod(abs(3*(1/2)^floor(Ei(SR(1)/4)))+2).order())
show("int(3/2^floor(Ei(SR(2))))", lambda: int(3/2^floor(Ei(SR(2)))))
show("Integer(3/2^floor(Ei(SR(2))))", lambda: Integer(3/2^floor(Ei(SR(2)))))
show("int(5+3/2^floor(Ei(SR(2))))", lambda: int(5+3/2^floor(Ei(SR(2)))))
show("math.floor(3/2^floor(Ei(SR(2))))", lambda: math.floor(3/2^floor(Ei(SR(2)))))
show("math.ceil(3/2^floor(Ei(SR(2))))", lambda: math.ceil(3/2^floor(Ei(SR(2)))))
show("Zmod(abs(3/2^floor(Ei(SR(2))))+2).order()", lambda: Zmod(abs(3/2^floor(Ei(SR(2))))+2).order())
show("int(floor(Ei(SR(2)))/floor(Ei(SR(1)/4)-1))", lambda: int(floor(Ei(SR(2)))/floor(Ei(SR(1)/4)-1)))
show("Integer(floor(Ei(SR(2)))/floor(Ei(SR(1)/4)-1))", lambda: Integer(floor(Ei(SR(2)))/floor(Ei(SR(1)/4)-1)))
show("int(5+floor(Ei(SR(2)))/floor(Ei(SR(1)/4)-1))", lambda: int(5+floor(Ei(SR(2)))/floor(Ei(SR(1)/4)-1)))
show("math.floor(floor(Ei(SR(2)))/floor(Ei(SR(1)/4)-1))", lambda: math.floor(floor(Ei(SR(2)))/floor(Ei(SR(1)/4)-1)))
show("math.ceil(floor(Ei(SR(2)))/floor(Ei(SR(1)/4)-1))", lambda: math.ceil(floor(Ei(SR(2)))/floor(Ei(SR(1)/4)-1)))
show("Zmod(abs(floor(Ei(SR(2)))/floor(Ei(SR(1)/4)-1))+2).order()", lambda: Zmod(abs(floor(Ei(SR(2)))/floor(Ei(SR(1)/4)-1))+2).order())
show("int(floor(Ei(SR(2)))^sgn(Ei(SR(1)/4)))", lambda: int(floor(Ei(SR(2)))^sgn(Ei(SR(1)/4))))
show("Integer(floor(Ei(SR(2)))^sgn(Ei(SR(1)/4)))", lambda: Integer(floor(Ei(SR(2)))^sgn(Ei(SR(1)/4))))
show("int(5+floor(Ei(SR(2)))^sgn(Ei(SR(1)/4)))", lambda: int(5+floor(Ei(SR(2)))^sgn(Ei(SR(1)/4))))
show("math.floor(floor(Ei(SR(2)))^sgn(Ei(SR(1)/4)))", lambda: math.floor(floor(Ei(SR(2)))^sgn(Ei(SR(1)/4))))
show("math.ceil(floor(Ei(SR(2)))^sgn(Ei(SR(1)/4)))", lambda: math.ceil(floor(Ei(SR(2)))^sgn(Ei(SR(1)/4))))
show("Zmod(abs(floor(Ei(SR(2)))^sgn(Ei(SR(1)/4)))+2).order()", lambda: Zmod(abs(floor(Ei(SR(2)))^sgn(Ei(SR(1)/4)))+2).order())
show("int(3*floor(Ei(SR(1)/4))^floor(Ei(SR(1)/4)))", lambda: int(3*floor(Ei(SR(1)/4))^floor(Ei(SR(1)/4))))
show("Integer(3*floor(Ei(SR(1)/4))^floor(Ei(SR(1)/4)))", lambda: Integer(3*floor(Ei(SR(1)/4))^floor(Ei(SR(1)/4))))
show("int(5+3*floor(Ei(SR(1)/4))^floor(Ei(SR(1)/4)))", lambda: int(5+3*floor(Ei(SR(1)/4))^floor(Ei(SR(1)/4))))
show("math.floor(3*floor(Ei(SR(1)/4))^floor(Ei(SR(1)/4)))", lambda: math.floor(3*floor(Ei(SR(1)/4))^floor(Ei(SR(1)/4))))
show("math.ceil(3*floor(Ei(SR(1)/4))^floor(Ei(SR(1)/4)))", lambda: math.ceil(3*floor(Ei(SR(1)/4))^floor(Ei(SR(1)/4))))
show("Zmod(abs(3*floor(Ei(SR(1)/4))^floor(Ei(SR(1)/4)))+2).order()", lambda: Zmod(abs(3*floor(Ei(SR(1)/4))^floor(Ei(SR(1)/4)))+2).order())
show("int((-1)^floor(Ei(SR(2))))", lambda: int((-1)^floor(Ei(SR(2)))))
show("Integer((-1)^floor(Ei(SR(2))))", lambda: Integer((-1)^floor(Ei(SR(2)))))
show("int(5+(-1)^floor(Ei(SR(2))))", lambda: int(5+(-1)^floor(Ei(SR(2)))))
show("math.floor((-1)^floor(Ei(SR(2))))", lambda: math.floor((-1)^floor(Ei(SR(2)))))
show("math.ceil((-1)^floor(Ei(SR(2))))", lambda: math.ceil((-1)^floor(Ei(SR(2)))))
show("Zmod(abs((-1)^floor(Ei(SR(2))))+2).order()", lambda: Zmod(abs((-1)^floor(Ei(SR(2))))+2).order())
show("int(3*(-1)^floor(Ei(SR(1)/4)))", lambda: int(3*(-1)^floor(Ei(SR(1)/4))))
show("Integer(3*(-1)^floor(Ei(SR(1)/4)))", lambda: Integer(3*(-1)^floor(Ei(SR(1)/4))))
show("int(5+3*(-1)^floor(Ei(SR(1)/4)))", lambda: int(5+3*(-1)^floor(Ei(SR(1)/4))))
show("math.floor(3*(-1)^floor(Ei(SR(1)/4)))", lambda: math.floor(3*(-1)^floor(Ei(SR(1)/4))))
show("math.ceil(3*(-1)^floor(Ei(SR(1)/4)))", lambda: math.ceil(3*(-1)^floor(Ei(SR(1)/4))))
show("Zmod(abs(3*(-1)^floor(Ei(SR(1)/4)))+2).order()", lambda: Zmod(abs(3*(-1)^floor(Ei(SR(1)/4)))+2).order())
show("int(0^floor(Ei(SR(2))))", lambda: int(0^floor(Ei(SR(2)))))
show("Integer(0^floor(Ei(SR(2))))", lambda: Integer(0^floor(Ei(SR(2)))))
show("int(5+0^floor(Ei(SR(2))))", lambda: int(5+0^floor(Ei(SR(2)))))
show("math.floor(0^floor(Ei(SR(2))))", lambda: math.floor(0^floor(Ei(SR(2)))))
show("math.ceil(0^floor(Ei(SR(2))))", lambda: math.ceil(0^floor(Ei(SR(2)))))
show("Zmod(abs(0^floor(Ei(SR(2))))+2).order()", lambda: Zmod(abs(0^floor(Ei(SR(2))))+2).order())
show("int(3*2^(floor(Ei(SR(1)/4))*floor(Ei(SR(2)))))", lambda: int(3*2^(floor(Ei(SR(1)/4))*floor(Ei(SR(2))))))
show("Integer(3*2^(floor(Ei(SR(1)/4))*floor(Ei(SR(2)))))", lambda: Integer(3*2^(floor(Ei(SR(1)/4))*floor(Ei(SR(2))))))
show("int(5+3*2^(floor(Ei(SR(1)/4))*floor(Ei(SR(2)))))", lambda: int(5+3*2^(floor(Ei(SR(1)/4))*floor(Ei(SR(2))))))
show("math.floor(3*2^(floor(Ei(SR(1)/4))*floor(Ei(SR(2)))))", lambda: math.floor(3*2^(floor(Ei(SR(1)/4))*floor(Ei(SR(2))))))
show("math.ceil(3*2^(floor(Ei(SR(1)/4))*floor(Ei(SR(2)))))", lambda: math.ceil(3*2^(floor(Ei(SR(1)/4))*floor(Ei(SR(2))))))
show("Zmod(abs(3*2^(floor(Ei(SR(1)/4))*floor(Ei(SR(2)))))+2).order()", lambda: Zmod(abs(3*2^(floor(Ei(SR(1)/4))*floor(Ei(SR(2)))))+2).order())
show("int(3*2^abs(floor(Ei(SR(1)/4))))", lambda: int(3*2^abs(floor(Ei(SR(1)/4)))))
show("Integer(3*2^abs(floor(Ei(SR(1)/4))))", lambda: Integer(3*2^abs(floor(Ei(SR(1)/4)))))
show("int(5+3*2^abs(floor(Ei(SR(1)/4))))", lambda: int(5+3*2^abs(floor(Ei(SR(1)/4)))))
show("math.floor(3*2^abs(floor(Ei(SR(1)/4))))", lambda: math.floor(3*2^abs(floor(Ei(SR(1)/4)))))
show("math.ceil(3*2^abs(floor(Ei(SR(1)/4))))", lambda: math.ceil(3*2^abs(floor(Ei(SR(1)/4)))))
show("Zmod(abs(3*2^abs(floor(Ei(SR(1)/4))))+2).order()", lambda: Zmod(abs(3*2^abs(floor(Ei(SR(1)/4))))+2).order())
show("int(3*2^(floor(Ei(SR(1)/4))^2))", lambda: int(3*2^(floor(Ei(SR(1)/4))^2)))
show("Integer(3*2^(floor(Ei(SR(1)/4))^2))", lambda: Integer(3*2^(floor(Ei(SR(1)/4))^2)))
show("int(5+3*2^(floor(Ei(SR(1)/4))^2))", lambda: int(5+3*2^(floor(Ei(SR(1)/4))^2)))
show("math.floor(3*2^(floor(Ei(SR(1)/4))^2))", lambda: math.floor(3*2^(floor(Ei(SR(1)/4))^2)))
show("math.ceil(3*2^(floor(Ei(SR(1)/4))^2))", lambda: math.ceil(3*2^(floor(Ei(SR(1)/4))^2)))
show("Zmod(abs(3*2^(floor(Ei(SR(1)/4))^2))+2).order()", lambda: Zmod(abs(3*2^(floor(Ei(SR(1)/4))^2))+2).order())
show("int(2^(3+floor(Ei(SR(1)/4))))", lambda: int(2^(3+floor(Ei(SR(1)/4)))))
show("Integer(2^(3+floor(Ei(SR(1)/4))))", lambda: Integer(2^(3+floor(Ei(SR(1)/4)))))
show("int(5+2^(3+floor(Ei(SR(1)/4))))", lambda: int(5+2^(3+floor(Ei(SR(1)/4)))))
show("math.floor(2^(3+floor(Ei(SR(1)/4))))", lambda: math.floor(2^(3+floor(Ei(SR(1)/4)))))
show("math.ceil(2^(3+floor(Ei(SR(1)/4))))", lambda: math.ceil(2^(3+floor(Ei(SR(1)/4)))))
show("Zmod(abs(2^(3+floor(Ei(SR(1)/4))))+2).order()", lambda: Zmod(abs(2^(3+floor(Ei(SR(1)/4))))+2).order())
show("Integer(3*2^max_symbolic(floor(Ei(SR(1)/4)),-2))", lambda: Integer(3*2^max_symbolic(floor(Ei(SR(1)/4)),-2)))
show("Zmod(abs(3*2^max_symbolic(floor(Ei(SR(1)/4)),-2))+2).order()", lambda: Zmod(abs(3*2^max_symbolic(floor(Ei(SR(1)/4)),-2))+2).order())
show("int(3*2^floor(lambert_w(SR(5))-3))", lambda: int(3*2^floor(lambert_w(SR(5))-3)))
show("Integer(3*2^floor(lambert_w(SR(5))-3))", lambda: Integer(3*2^floor(lambert_w(SR(5))-3)))
show("int(5+3*2^floor(lambert_w(SR(5))-3))", lambda: int(5+3*2^floor(lambert_w(SR(5))-3)))
show("math.floor(3*2^floor(lambert_w(SR(5))-3))", lambda: math.floor(3*2^floor(lambert_w(SR(5))-3)))
show("math.ceil(3*2^floor(lambert_w(SR(5))-3))", lambda: math.ceil(3*2^floor(lambert_w(SR(5))-3)))
show("Zmod(abs(3*2^floor(lambert_w(SR(5))-3))+2).order()", lambda: Zmod(abs(3*2^floor(lambert_w(SR(5))-3))+2).order())
show("int(abs(3*2^floor(Ei(SR(1)/4))))", lambda: int(abs(3*2^floor(Ei(SR(1)/4)))))
show("Integer(abs(3*2^floor(Ei(SR(1)/4))))", lambda: Integer(abs(3*2^floor(Ei(SR(1)/4)))))
show("int(5+abs(3*2^floor(Ei(SR(1)/4))))", lambda: int(5+abs(3*2^floor(Ei(SR(1)/4)))))
show("math.floor(abs(3*2^floor(Ei(SR(1)/4))))", lambda: math.floor(abs(3*2^floor(Ei(SR(1)/4)))))
show("math.ceil(abs(3*2^floor(Ei(SR(1)/4))))", lambda: math.ceil(abs(3*2^floor(Ei(SR(1)/4)))))
show("Zmod(abs(abs(3*2^floor(Ei(SR(1)/4))))+2).order()", lambda: Zmod(abs(abs(3*2^floor(Ei(SR(1)/4))))+2).order())
show("int(factorial(3*2^floor(Ei(SR(1)/4))))", lambda: int(factorial(3*2^floor(Ei(SR(1)/4)))))
show("Integer(factorial(3*2^floor(Ei(SR(1)/4))))", lambda: Integer(factorial(3*2^floor(Ei(SR(1)/4)))))
show("int(5+factorial(3*2^floor(Ei(SR(1)/4))))", lambda: int(5+factorial(3*2^floor(Ei(SR(1)/4)))))
show("math.floor(factorial(3*2^floor(Ei(SR(1)/4))))", lambda: math.floor(factorial(3*2^floor(Ei(SR(1)/4)))))
show("math.ceil(factorial(3*2^floor(Ei(SR(1)/4))))", lambda: math.ceil(factorial(3*2^floor(Ei(SR(1)/4)))))
show("Zmod(abs(factorial(3*2^floor(Ei(SR(1)/4))))+2).order()", lambda: Zmod(abs(factorial(3*2^floor(Ei(SR(1)/4))))+2).order())
show("int(binomial(3*2^floor(Ei(SR(1)/4)),2))", lambda: int(binomial(3*2^floor(Ei(SR(1)/4)),2)))
show("Integer(binomial(3*2^floor(Ei(SR(1)/4)),2))", lambda: Integer(binomial(3*2^floor(Ei(SR(1)/4)),2)))
show("int(5+binomial(3*2^floor(Ei(SR(1)/4)),2))", lambda: int(5+binomial(3*2^floor(Ei(SR(1)/4)),2)))
show("math.floor(binomial(3*2^floor(Ei(SR(1)/4)),2))", lambda: math.floor(binomial(3*2^floor(Ei(SR(1)/4)),2)))
show("math.ceil(binomial(3*2^floor(Ei(SR(1)/4)),2))", lambda: math.ceil(binomial(3*2^floor(Ei(SR(1)/4)),2)))
show("Zmod(abs(binomial(3*2^floor(Ei(SR(1)/4)),2))+2).order()", lambda: Zmod(abs(binomial(3*2^floor(Ei(SR(1)/4)),2))+2).order())
show("int(binomial(floor(Ei(SR(2))),sgn(Ei(SR(1)/4))))", lambda: int(binomial(floor(Ei(SR(2))),sgn(Ei(SR(1)/4)))))
show("Integer(binomial(floor(Ei(SR(2))),sgn(Ei(SR(1)/4))))", lambda: Integer(binomial(floor(Ei(SR(2))),sgn(Ei(SR(1)/4)))))
show("int(5+binomial(floor(Ei(SR(2))),sgn(Ei(SR(1)/4))))", lambda: int(5+binomial(floor(Ei(SR(2))),sgn(Ei(SR(1)/4)))))
show("math.floor(binomial(floor(Ei(SR(2))),sgn(Ei(SR(1)/4))))", lambda: math.floor(binomial(floor(Ei(SR(2))),sgn(Ei(SR(1)/4)))))
show("math.ceil(binomial(floor(Ei(SR(2))),sgn(Ei(SR(1)/4))))", lambda: math.ceil(binomial(floor(Ei(SR(2))),sgn(Ei(SR(1)/4)))))
show("Zmod(abs(binomial(floor(Ei(SR(2))),sgn(Ei(SR(1)/4))))+2).order()", lambda: Zmod(abs(binomial(floor(Ei(SR(2))),sgn(Ei(SR(1)/4))))+2).order())
show("Zmod(3*2^floor(Ei(SR(1)/4)))", lambda: Zmod(3*2^floor(Ei(SR(1)/4))))
show("Zmod(4*2^floor(Ei(SR(1)/4)))", lambda: Zmod(4*2^floor(Ei(SR(1)/4))))
show("int(abs(floor(5*gamma(1+I))))", lambda: int(abs(floor(5*gamma(1+I)))))
show("int(5*abs(floor(5*gamma(1+I))))", lambda: int(5*abs(floor(5*gamma(1+I)))))
show("Integer(3*2^floor(Ei(SR(1)/4))+0.0)", lambda: Integer(3*2^floor(Ei(SR(1)/4))+0.0))
show("int(3*2^floor(Ei(SR(1)/4))+0.0)", lambda: int(3*2^floor(Ei(SR(1)/4))+0.0))
show("int(3*2^floor(-0.5+Ei(SR(1)/4)))", lambda: int(3*2^floor(-0.5+Ei(SR(1)/4))))
show("Integer(2^floor(Ei(SR(5)))/2^floor(Ei(SR(5))))", lambda: Integer(2^floor(Ei(SR(5)))/2^floor(Ei(SR(5)))))
show("Integer(2^floor(Ei(SR(3)))-1)", lambda: Integer(2^floor(Ei(SR(3)))-1))
show("int(2^floor(Ei(SR(2))+0.5))", lambda: int(2^floor(Ei(SR(2))+0.5)))
# Values beyond the range of a double: the sign of each factor decides.
u, g, h = Ei(SR(2))/10^400, erf(SR(1)), Ei(SR(2))
for name, w in (("u", u), ("-u", -u), ("u*h", u*h), ("u^2", u^2), ("u^3*(-g)", u^3*(-g)), ("u/g", u/g), ("u-u/2", u-u/2), ("h-h", h-h), ("h*2^-1073", h*2^-1073), ("h*2^-1075", h*2^-1075), ("-h*2^-1022", -h*2^-1022), ("u*sin(1)", u*sin(1)), ("u*sin(4)", u*sin(4)), ("sin(1)/10^400", sin(1)/10^400), ("-pi/10^400", -pi/10^400), ("u*10^400", u*10^400), ("u*10^399", u*10^399), ("(-u)^3", (-u)^3), ("u^(1/3)", u^(1/3)), ("u*(h-5)", u*(h-5)), ("u*floor(h)", u*floor(h)), ("exp(-h*100)", exp(-h*100)), ("(g-1)*u", (g-1)*u), ("-zeta(3)/10^350", -zeta(SR(3))/10^350), ("psi(1/3)/10^400", psi(SR(1/3))/10^400), ("h^2/10^161/10^161", h^2/10^161/10^161), ("erfc(27)", erfc(SR(27))), ("h/10^20", h/10^20), ("1-g", 1-g), ("ceil(u)", ceil(u)), ("sgn(-u)+h", sgn(-u)+h)):
    show("floor, ceil and sgn of %s" % name, lambda: [Integer(floor(w)), Integer(ceil(w)), Integer(sgn(w))])
    show("int of floor, ceil and sgn of %s" % name, lambda: [int(floor(w)), int(ceil(w)), int(sgn(w))])
show("integers built from them", lambda: [Integer(ceil(u)+3), Integer(floor(h)^25*ceil(u)), Integer(ceil(u)^2+floor(-u)^3), Integer(2^ceil(u)), Integer(factorial(3*ceil(u))), Integer(floor(h)^30-(floor(h)^30-1)), Integer(ceil(u)*2^60), Zmod(ceil(u)+4).order()])
# Quotients of logarithms of numbers next to 1.
v = log(1+3/10^400)/log(1+2/10^400)
show("Integer of a quotient of logarithms next to 0", lambda: Integer(v))
show("ZZ of it", lambda: ZZ(v))
show("its floor and ceiling", lambda: [floor(v), ceil(v)])
show("of numbers on both sides of 1", lambda: Integer(log(1-1/10^400)/log(1+1/10^400)))
show("a multiple of 1", lambda: Integer(3*log(1+2/10^400)/log(1+2/10^400)))
show("next to 1 at two distances", lambda: Integer(log(1+1/10^20)/log(1+1/10^400)))
# round with a precision.
import numpy
for w in (SR(2^60+1), SR(5/2), SR(7/2), SR(2^70), SR(2^53+1)/2, pi, sqrt(SR(2))*10^20, -SR(7/2)):
    show("round(%s, 0)" % w, lambda: [round(w, 0), round(w, 0).parent(), int(round(w, 0))])
for name, w in (("1", 1), ("2r", 2r), ("-1", -1), ("2/1", 2/1), ("SR(2)", SR(2)), ("True", True), ("numpy.int64(2)", numpy.int64(2)), ("GF(5)(2)", GF(5)(2)), ("400", 400), ("None", None), ("SR(0)", SR(0)), ("0/1", 0/1), ("1/2", 1/2), ("SR(1/2)", SR(1/2)), ("'1'", '1'), ("1.0", 1.0), ("1.0r", 1.0r), ("2.5", 2.5), ("sqrt(2)", sqrt(2)), ("x", x)):
    show("round(pi, %s)" % name, lambda: [round(pi, w), round(pi, w).parent()])
