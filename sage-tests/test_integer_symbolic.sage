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
