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
