# Real intervals as Sage 10.10 (audit B77 items 1, 4 and 5): the endpoints in either order, the absolute,
# relative and default diameters with their rounding, containment of an interval, != as certainly unequal, and bool.
def show(label, f):
    try:
        v = f(); print(label, "|", repr(v), "|", parent(v) if not isinstance(v, (bool, tuple, list)) else type(v).__name__)
    except Exception as e:
        print(label, "| ERR", type(e).__name__, "|", e)
R2 = RealIntervalField(2)
for l, f in [("RIF(2,1)", lambda: RIF(2,1)), ("RIF(2,1).endpoints()", lambda: RIF(2,1).endpoints()), ("(RIF(2,1)-RIF(2,1)).endpoints()", lambda: (RIF(2,1)-RIF(2,1)).endpoints()),
             ("RIF(2,1)-RIF(2,1)", lambda: RIF(2,1)-RIF(2,1)), ("RIF(1/3, 0)", lambda: RIF(1/3, 0).endpoints()), ("RIF(-1,-2)", lambda: RIF(-1,-2).endpoints()),
             ("R2(-1,4).absolute_diameter()", lambda: R2(-1,4).absolute_diameter()), ("R2(-1,4).diameter()", lambda: R2(-1,4).diameter()),
             ("R2(-1,4).relative_diameter()", lambda: R2(-1,4).relative_diameter()), ("RIF(1,2).diameter()", lambda: RIF(1,2).diameter()),
             ("RIF(1,2).absolute_diameter()", lambda: RIF(1,2).absolute_diameter()), ("RIF(1,2).relative_diameter()", lambda: RIF(1,2).relative_diameter()),
             ("RIF(-2,-1).diameter()", lambda: RIF(-2,-1).diameter()), ("RIF(-1,1).diameter()", lambda: RIF(-1,1).diameter()), ("RIF(0).diameter()", lambda: RIF(0).diameter()),
             ("RIF(0,1).diameter()", lambda: RIF(0,1).diameter()), ("RIF(1/3).diameter()", lambda: RIF(1/3).diameter()), ("RIF(1/3).absolute_diameter()", lambda: RIF(1/3).absolute_diameter()),
             ("RIF(1/3).relative_diameter()", lambda: RIF(1/3).relative_diameter()), ("RIF(0).relative_diameter()", lambda: RIF(0).relative_diameter()),
             ("RIF(-1,1).relative_diameter()", lambda: RIF(-1,1).relative_diameter()), ("RIF(2).diameter()", lambda: RIF(2).diameter()),
             ("R2(1,3).diameter()", lambda: R2(1,3).diameter()), ("RealIntervalField(10)(1,1.001).diameter()", lambda: RealIntervalField(10)(1,1.001).diameter()),
             ("RIF(1) in RIF(0,2)", lambda: RIF(1) in RIF(0,2)), ("RIF(0,3) in RIF(0,2)", lambda: RIF(0,3) in RIF(0,2)), ("RIF(0,2) in RIF(0,2)", lambda: RIF(0,2) in RIF(0,2)),
             ("1 in RIF(0,2)", lambda: 1 in RIF(0,2)), ("3 in RIF(0,2)", lambda: 3 in RIF(0,2)), ("1/3 in RIF(1/3)", lambda: 1/3 in RIF(1/3)), ("RR(1) in RIF(0,2)", lambda: RR(1) in RIF(0,2)),
             ("RIF(0,2)!=RIF(1,3)", lambda: RIF(0,2) != RIF(1,3)), ("RIF(0,1)!=RIF(2,3)", lambda: RIF(0,1) != RIF(2,3)), ("RIF(0,1)!=RIF(1,3)", lambda: RIF(0,1) != RIF(1,3)),
             ("RIF(1)!=RIF(1)", lambda: RIF(1) != RIF(1)), ("RIF(1)!=1", lambda: RIF(1) != 1), ("RIF(0,2)!=1", lambda: RIF(0,2) != 1), ("RIF(0,2)!=3", lambda: RIF(0,2) != 3),
             ("RIF(0,2)==RIF(1,3)", lambda: RIF(0,2) == RIF(1,3)), ("RIF(1)==RIF(1)", lambda: RIF(1) == RIF(1)), ("RIF(1/3)==RIF(1/3)", lambda: RIF(1/3) == RIF(1/3)),
             ("bool(RIF(0))", lambda: bool(RIF(0))), ("bool(RIF(-1,1))", lambda: bool(RIF(-1,1))), ("bool(RIF(1))", lambda: bool(RIF(1))), ("bool(RIF(0,1))", lambda: bool(RIF(0,1))),
             ("bool(RIF(0)-RIF(0))", lambda: bool(RIF(0)-RIF(0)))]:
    show(l, f)
