# format specs of complex numbers (CC, CDF, ComplexField(p)), as Sage 10.10
vals = [CC(1, 2), CC(1, -2), CC(-3/2, 1/4), CC(0, 1), CC(0, -1), CC(3, 0), CC(0, 0), CC(12345.678, -1), CC(1, -0.0), CC(oo, 1),
        CDF(1, 2), CDF(1/3, -2), CDF(0, 1), CDF(3, 0), CDF(0, 0), CDF(-1e20, 1e-7),
        ComplexField(100)(1/3, -2/7), ComplexField(100)(0, 1), ComplexField(20)(1/3, 2), ComplexField(100)(5), 1.5 + 2.25*I]
specs = ['.2f', '.0f', '10.3f', '<30', '*^40.2f', '+.2f', ' .1f', 'e', '.3e', 'g', '.3g', '.3', '.1%', ',.2f', '012.3f', 'n', '5.2', '#.0f']
for v in vals:
    print(v)
    for s in specs:
        print("   %-8s|%s|" % (s, format(v, s)))
print(f"{CC(1, 2):.3f}", "{:>20.1f}|{:<20.1f}|".format(CC(1, 2), CDF(1, 2)), f"{CC(1, 2)}", f"{CDF(1, 2)!r:>12}")
print([f"{z:.4f}" for z in CC['t']([1, 1, 1]).roots(multiplicities=False)])
for v in [CC(1, 2), CDF(1, 2), ComplexField(100)(1, 2)]:
    for s in ['d', 's', '=10', '.2q', 'ff']:
        try:
            print(format(v, s))
        except ValueError:
            print(s, "ValueError")

# every spec Python might be given: what the whole takes (fill, alignment, sign, width) and what each part gets
def show(z, spec):
    try:
        print(repr(spec), repr(format(z, str(spec))))
    except Exception as e:
        print(repr(spec), type(e).__name__)
for z in [CC(1, 2), CDF(1, -2), ComplexField(20)(1, 12345), CC(0), CC(-oo, -oo), CDF(1, Infinity), CC(1234, 2), CDF(1234, 2)]:
    print(z)
    for spec in ["#08.1f", "z06.1f", "#8.1f", "8z.1f", "z", "08", "1", ",n", "_.1f", ",.1f", "=.2f", "=12.2f", ".3N", ".２f", "\n>14.2f", "z.2f", "+z#020,.2f", ".1f_", "x<30", "*^+30.2e"]:
        show(z, spec)
for z in [SR(ComplexField(100)(1, 2)), pi + 1]:
    show(z, ".3")
    show(z, ".2f")
