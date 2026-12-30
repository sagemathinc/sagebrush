# srange, xsrange, sxrange and [a..b]: the steps are counted before any is taken, and all the numbers have one type.
# The answers are Sage 10.10's. (A zero step, an infinite end and a step lost to rounding used to run until the memory
# was full.)
import itertools
def show(name, f):
    try:
        r = f()
        if hasattr(r, "__next__"):
            r = list(itertools.islice(r, 6))
        kinds = sorted({"int" if type(x).__name__ == "Integer" else type(x).__name__.split("_rational")[0].split("_integer")[0].lstrip("_").replace("RealLiteral", "RealNumber").replace("RealDoubleElement_gsl", "RealDoubleElement").replace("RealNumberMP", "RealNumber") for x in r})
        print(name, r, *kinds)
    except Exception as e:
        print(name, type(e).__name__ + ":", e)
# a zero step
show(1, lambda: srange(10, 3, 0))
show(2, lambda: srange(3, 10, 0))
show(3, lambda: srange(3, 3, 0))
show(4, lambda: srange(3, 10, 0/1))
show(5, lambda: srange(3, 10, 0.0))
show(6, lambda: srange(3, 10, False))
show(7, lambda: srange(3, 10, None))
show(8, lambda: xsrange(10, 3, 0))
show(9, lambda: sxrange(3, 3, 0))
show(10, lambda: range(10, 3, 0))
show(11, lambda: [1, 1..3])
show(12, lambda: [3, 3..1])
show(13, lambda: ellipsis_range(1, Ellipsis, 3, step=0))
show(14, lambda: (1, 1..3))
show(15, lambda: ellipsis_iter(1, 1, Ellipsis))
show(16, lambda: ellipsis_range(1.0, 1.0, Ellipsis, 3))
print(hasattr(xsrange(1, 3, 0), "__next__"), hasattr(ellipsis_iter(1, Ellipsis, 3, step=0), "__next__"))
# an infinite end
show(20, lambda: srange(1, oo))
show(21, lambda: srange(1, float("inf")))
show(22, lambda: srange(1, -oo))
show(23, lambda: xsrange(1, oo))
show(24, lambda: [1..oo])
show(25, lambda: (1..oo))
show(26, lambda: [1, 3..oo])
show(27, lambda: srange(0, 1, float("nan")))
# a step lost to rounding
show(30, lambda: srange(10.0^16, 10.0^16 + 4, 1.0))
show(31, lambda: srange(float(1e16), float(1e16) + 4, float(1)))
A = 10.0^16
show(32, lambda: ellipsis_range(A, Ellipsis, A + 4))
show(33, lambda: xsrange(1.0, 2.0, 1e-20))
# real numbers: as many as there are steps
show(40, lambda: srange(0, 1, 0.1))
show(41, lambda: srange(0, 1, float(0.1)))
show(42, lambda: srange(1, 0, -0.1))
show(43, lambda: srange(0, 0.9, 0.3))
show(44, lambda: srange(0, 1, RDF(0.1)))
show(45, lambda: ellipsis_range(0, 0.1, Ellipsis, 1))
show(46, lambda: ellipsis_range(0, 0.3, Ellipsis, 0.9))
show(47, lambda: srange(0, 0.9, 0.3, include_endpoint=True))
show(48, lambda: srange(0, 1.000001, 0.5, include_endpoint=True))
show(49, lambda: srange(0, 1.00002, 0.5, include_endpoint=True))
show(50, lambda: srange(0, 0.999999, 0.5, include_endpoint=True))
show(51, lambda: srange(0, 0.99999, 0.5, include_endpoint=True))
show(52, lambda: srange(0, 1.000001, 0.5))
show(53, lambda: srange(0, 1.1, 0.5, include_endpoint=True, endpoint_tolerance=0.3))
show(54, lambda: srange(1, 1.0, include_endpoint=True))
show(55, lambda: srange(1.0, 0.5, include_endpoint=True))
# one type for all
show(60, lambda: srange(1, 8/2))
show(61, lambda: srange(4/2))
show(62, lambda: srange(1, 5, 2/1))
show(63, lambda: srange(5, step=1/2))
show(64, lambda: srange(0, 1, 0.25))
show(65, lambda: srange(1, 5, float(1)))
show(66, lambda: srange(0, float(1), 1/4))
show(67, lambda: srange(1/2, 5.0))
show(68, lambda: srange(True, 5))
show(69, lambda: srange(3.0))
show(70, lambda: [1..6/2])
show(71, lambda: [1..7/2])
show(72, lambda: ellipsis_range(1, Ellipsis, 3, 6/2, Ellipsis, 5))
show(73, lambda: [1..3, 1/2])
show(74, lambda: [1..float(3)])
show(75, lambda: ellipsis_range(1, Ellipsis, 3.5, Ellipsis, 6))
show(76, lambda: ellipsis_range(1, Ellipsis, 3, Ellipsis, 6/1))
show(77, lambda: ellipsis_iter(1/2, Ellipsis))
show(78, lambda: ellipsis_iter(1, Ellipsis, 3, 1/2, Ellipsis))
show(79, lambda: ellipsis_iter(1, 1.5, Ellipsis))
print(sum(k//2 for k in [1..6/2]), sum(k//2 for k in srange(1, 8/2)))
# constants
show(80, lambda: srange(0, pi, 1))
show(81, lambda: srange(0, 1, pi/4))
show(82, lambda: srange(0, 2*pi, pi))
show(83, lambda: srange(0, 2*pi, pi, include_endpoint=True))
show(84, lambda: srange(0, sqrt(8), sqrt(2)))
show(85, lambda: srange(1, 3, sqrt(2)))
show(86, lambda: srange(AA(sqrt(2)), 5))
# integers, and the arguments' names
show(90, lambda: srange(5))
show(91, lambda: srange(5, None))
show(92, lambda: srange(-3))
show(93, lambda: srange(10, 1, -3))
show(94, lambda: srange(1, 10, -1))
show(95, lambda: srange(4, 1, -1, include_endpoint=True))
show(96, lambda: srange(1, 4, 2, include_endpoint=True))
show(97, lambda: srange(1, 1, include_endpoint=True))
show(98, lambda: srange(1, 0, include_endpoint=True))
show(99, lambda: srange(1, 7/2, include_endpoint=True))
show(100, lambda: srange(0, 1/3, 1/9, include_endpoint=True))
show(101, lambda: srange(end=5, start=1))
show(102, lambda: srange(1, 5, universe=QQ))
show(103, lambda: srange(1, 5, universe=RDF))
show(104, lambda: srange(2^70, 2^70 + 3))
show(105, lambda: xsrange(10^12))
show(106, lambda: (1..10^12))
show(107, lambda: ellipsis_range(1, 2, 5, 7, Ellipsis, 13, 20))
show(108, lambda: [3..1])
show(109, lambda: [10, 8..0])
print(sxrange is xsrange)
# more elements than a list is given room for: an error to catch, before any is made
def refused(f):
    try:
        return len(f())
    except MemoryError:
        return "MemoryError"
print(refused(lambda: srange(0, 2^40 + 1, float(1))), refused(lambda: srange(0, 2^40, float(1), include_endpoint=True)), refused(lambda: ellipsis_range(0, Ellipsis, 2^40 + 1/2)))
# exact algebraic counts, and algebraic numbers beside real ones
show(110, lambda: [len(srange(0, AA(2000001/1000000))), len(ellipsis_range(0, Ellipsis, AA(2000001/1000000)))])
show(111, lambda: srange(1, RR(3), AA(1)))
show(112, lambda: srange(1, RDF(3), AA(1)))
show(113, lambda: srange(1, AA(3), 0.5))
show(114, lambda: ellipsis_range(1, Ellipsis, AA(3), step=0.5))
show(115, lambda: ellipsis_range(0.0, Ellipsis, AA(3)))
show(116, lambda: [len(ellipsis_range(1.0, Ellipsis, QQbar(3))), len(srange(1, float(3), AA(1))), len(srange(1, RealField(100)(3), AA(1)))])
# values of the common type are kept: -0.0, False
show(120, lambda: srange(float(-0.0), 2, 1))
show(121, lambda: srange(False, True, True))
show(122, lambda: srange(RR(-0.0), RR(1), RR(1)))
# the tolerance: just short of the count, and at the end
show(130, lambda: srange(0, 1.00001))
show(131, lambda: xsrange(0, float(1.00001)))
show(132, lambda: ellipsis_range(0, Ellipsis, 1.00001))
show(133, lambda: srange(0, 1.1, endpoint_tolerance=0.1))
for tolerance in (0.5, 0.1, 0, -0.1, 0.7, 1.5, 1/10, pi/100):
    show((134, tolerance), lambda: [len(srange(0, e, endpoint_tolerance=tolerance, include_endpoint=i)) for e in (0.4, 0.5, 1.4, 1.5, 1.6, 2.0, 2.5) for i in (False, True)])
show(135, lambda: srange(0, 3.0, endpoint_tolerance=oo))
# counts past a double
show(140, lambda: [next(xsrange(1.0, 2.0, 1.0e-400))])
show(141, lambda: srange(0.0, -1.0e400, 1.0))
show(142, lambda: srange(0, 1.0e-400, 1.0, endpoint_tolerance=0))
show(143, lambda: srange(0, 2.00000000000000000001, endpoint_tolerance=0))
show(144, lambda: [sum(1 for k in srange(RealField(150)(10)^40, RealField(150)(10)^40 + 3))])
# b - a before the numbers get one type
show(150, lambda: [len(ellipsis_range(10^16, 10^16 + 1, Ellipsis, 10.0^16 + 4))])
show(151, lambda: ellipsis_range(float(10^16), 10^16 + 1, Ellipsis, 10^16 + 4))
# universes
show(160, lambda: srange(0, 3, universe=QQ['t']))
show(161, lambda: srange(0, 3, universe=ZZ['t']))
show(162, lambda: srange(0, 3, universe=QQbar))
show(163, lambda: srange(0, 3, 0, ZZ))
def kind(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__
print(kind(lambda: srange(1.5, 3, step=0, universe=ZZ)), kind(lambda: srange(0, 3, 1/2, universe=int)), kind(lambda: srange(0, 3, universe=RIF)), kind(lambda: srange(0, 3, 1, ZZ, True)))
show(164, lambda: srange(0, 1.0, 1/2, coerce=False))
show(165, lambda: srange(0, 5, 3/2, universe=int, coerce=False))
show(166, lambda: xsrange(0, 5, 3/2, universe=int, coerce=False))
show(167, lambda: srange(0, 5, 1.5, universe=int, coerce=False))
show(168, lambda: xsrange(0, 5, 3/2, universe=QQ, coerce=True))
# infinite and undefined counts
show(170, lambda: srange(0, RR('+infinity')))
show(171, lambda: srange(0, RR('NaN')))
show(172, lambda: srange(0, RDF('+infinity')))
show(173, lambda: srange(0, 1, float("inf"), include_endpoint=True))
show(174, lambda: srange(0, 1, RR('+infinity'), include_endpoint=True))
show(175, lambda: ellipsis_range(1, Ellipsis, 3, float("inf")))
# complex numbers written as decimals: end - start and the step have one direction but for rounding
for k, (a, b, c) in enumerate([(0, CC(0.3, 6), CC(0.1, 2)), (CC(0, 1), CC(0.6, 2.5), CC(0.2, 0.5)), (0, 0.6 + 1.5*I, 0.2 + 0.5*I), (CC(1, 1), CC(2.4, 3), CC(0.7, 1)),
        (CC(0), CC(3*2^1100, 1), CC(2^1100, 1/3))]):
    print(180 + k, srange(a, b, c), srange(a, b, c, include_endpoint=True)[-1], len([a, a + c, .., b]))
# another direction: more than rounding makes of these numbers
print([kind(lambda: srange(a, b, c)) for a, b, c in [(CC(0), CC(3, 1e-10), CC(1)), (CC(0), CC(3), CC(1, 2^-53)), (CC(0), CC(0.3, 6 + 2^-40), CC(0.1, 2)),
    (CC(0), CC(0.3, 6), CC(0.1, -2)), (CC(10^16), CC(10^16 + 8), CC(1, 0.3)), (CC(0), CC(oo, oo), CC(1, 1)),
    (ComplexField(3)(0), ComplexField(3)(2, 3), ComplexField(3)(1, 1))]])
# Sagebrush's own: the count is real but for rounding, and Sage refuses these
for k, (a, b, c) in enumerate([(CC(0), CC(0.5, 2.5), CC(0.1, 0.5)), (CC(1), CC(1.3, 0.3), CC(0.1, 0.1))]):
    show(190 + k, lambda: map(CC, srange(a, b, c)))
