# CC and ComplexField(p) after #2249's merge with master's B77 work (#3124):
# a power to an exponent of another field takes log z in CC first; a
# symbolic constant log base is its value; an RR base past the doubles is
# not its float; a number past the doubles meets CC in CC's 53-bit field;
# a string is no exponent.
def show(label, f):
    try:
        v = f()
        print(label, v, v.parent())
    except Exception as e:
        print(label, "ERR", type(e).__name__)
show("1 pow C7", lambda: CC(2/3, -7/6)^ComplexField(7)(1, 2))
show("1 pow C30", lambda: CC(2/3, -7/6)^ComplexField(30)(1, 2))
show("1 pow R7", lambda: CC(2/3, -7/6)^RealField(7)(5/3))
show("1 pow C100", lambda: CC(2/3, -7/6)^ComplexField(100)(1, 2))
show("2 log SR base", lambda: RealField(7)(-2).log(SR(2)))
show("2 log SR base fn", lambda: log(RealField(7)(-2), SR(2)))
show("2 log SR base 30", lambda: RealField(30)(-3).log(SR(5)))
show("3 log big base", lambda: RR(-8).log(RR("1e400")))
show("3 log tiny base", lambda: RR(-8).log(RR("1e-400")))
show("4 mul", lambda: ComplexField(100)("1e400") * CC("1e-200"))
show("4 div", lambda: ComplexField(100)("1e400") / CC("1e200"))
show("4 rmul", lambda: CC("1e-200") * ComplexField(100)("1e400"))
show("4 RR mul", lambda: ComplexField(100)("1e400") * RR("1e-300"))
show("5 str pow", lambda: CC(2)^"2")
show("5 str pow 2", lambda: CC(2, 1)^"1/2")
show("2 log pi base", lambda: RealField(7)(-2).log(pi))
show("2 log half base", lambda: RealField(100)(-2).log(SR(1/2)))
show("2 log SR3 base 53 fn", lambda: log(RealField(53)(-2), SR(3)))
show("2 log SR3 base 100 fn", lambda: log(RealField(100)(-2), SR(3)))
show("3 log RF100 base", lambda: RR(-8).log(RealField(100)("1e400")))
show("3 log RF30 base", lambda: RR(-8).log(RealField(30)(3)))
show("2 log SR0 base", lambda: RealField(7)(-2).log(SR(0)))
show("2 log SR0 base fn", lambda: log(RealField(7)(-2), SR(0)))
show("2 log SR(RR(2)) base", lambda: RealField(7)(-2).log(SR(RR(2))))
show("2 log SR(RR(2)) base fn", lambda: log(RealField(7)(-2), SR(RR(2))))
show("2 log SR(RR(2.5)) base 100", lambda: RealField(100)(-2).log(SR(RR(2.5))))
show("2 log SR(CC(2, 0)) base", lambda: RealField(30)(-2).log(SR(CC(2, 0))))
show("2 log SR(-2) base", lambda: RealField(7)(-2).log(SR(-2)))
show("2 log SR(1/2) base 53 fn", lambda: log(RealField(53)(-2), SR(1/2)))
