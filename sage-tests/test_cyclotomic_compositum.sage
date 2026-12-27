# Values in different cyclotomic fields meet by the standard embeddings
# zeta_m = zeta_n^(n/m): Sage 10.10's values, parents and exception classes.
C = CyclotomicField

def show(label, case, parent=True):
    try:
        v = case()
        print(label, "|", v, "|", v.parent() if parent else "")
    except Exception as e:
        print(label, "|", type(e).__name__)

# A character value where the group's default field has this order.
CHARS = {2: (3, 2), 4: (5, 2), 6: (7, 3), 12: (13, 2)}

def value(n):
    if n in CHARS:
        N, a = CHARS[n]
        return DirichletGroup(N).gen()(a)
    return C(n).gen()

ORDERS = [2, 3, 4, 5, 6, 12]
for m in ORDERS:
    for n in ORDERS:
        if m == n:
            continue
        for kind, a in [("chi", value(m)), ("zeta", C(m).gen())]:
            b = C(n).gen()
            t = "%s%d, zeta%d" % (kind, m, n)
            show(t + " a+b", lambda: a + b)
            show(t + " b+a", lambda: b + a)
            show(t + " a-b", lambda: a - b)
            show(t + " b-a", lambda: b - a)
            show(t + " a*b", lambda: a * b)
            show(t + " b*a", lambda: b * a)
            show(t + " a/b", lambda: a / b)
            show(t + " b/a", lambda: b / a)
            print(t, a == b, b == a, a != b, a + b == b + a, a*b/b == a, a in C(n))
            show(t + " convert", lambda: C(n)(a))
        show("coerce %d %d" % (m, n), lambda: C(n).coerce(C(m).gen()))
        print("map", m, n, C(n).has_coerce_map_from(C(m)))

print("character values")
chi4, chi6, chi12 = value(4), value(6), value(12)
show("4+6", lambda: chi4 + chi6)
show("6*12", lambda: chi6 * chi12)
show("4*2", lambda: chi4 * value(2))
print(chi4 == chi12^3, chi6 == chi12^2, chi4 == chi6)

print("other orders and generator names")
show("3+10", lambda: C(3).gen() + C(10).gen())
show("6*10", lambda: C(6).gen() * C(10).gen())
show("9-18", lambda: C(9).gen() - C(18).gen())
show("18-9", lambda: C(18).gen() - C(9).gen())
show("8/12", lambda: C(8).gen() / C(12).gen())
show("1+2", lambda: C(1).gen() + C(2).gen())
show("(8)/(12)", lambda: (C(8).gen() + 1) / (C(12).gen() - 2))
show("3+4+5", lambda: C(3).gen() + C(4).gen() + C(5).gen())
show("sum", lambda: sum([C(3).gen(), C(4).gen(), C(6).gen()]))
show("cancel", lambda: C(4).gen() + C(3).gen() - C(12).gen()^3 - C(12).gen()^4)
show("i+12", lambda: C(4, 'i').gen() + C(12).gen())
show("4+t", lambda: C(4).gen() + C(12, 't').gen())
show("w+v", lambda: C(3, 'w').gen() + C(6, 'v').gen())
show("v+w", lambda: C(6, 'v').gen() + C(3, 'w').gen())
show("i+3", lambda: C(4, 'i').gen() + C(3).gen())
show("chi6+w", lambda: chi6 + C(3, 'w').gen())
show("w+chi6", lambda: C(3, 'w').gen() + chi6)
show("chi4+i", lambda: chi4 + C(4, 'i').gen())
show("division by zero", lambda: C(3).gen() / C(4)(0))

print("equal elements")
print(C(3).gen() == C(6).gen()^2, C(12).gen()^3 == chi4, C(4, 'i').gen() == C(4).gen())
print(hash(C(3).gen()) == hash(C(6).gen()^2), C(4)(2) == C(3)(2), C(3).gen() == C(4)(5))
print([C(3).gen(), 0].index(C(6).gen()^2))

print("conversion to a subfield")
show("12->4", lambda: C(4)(C(12).gen()^3))
show("chi12->4", lambda: C(4)(chi12^3))
show("chi6->3", lambda: C(3)(chi6))
show("12->3", lambda: C(3)(C(12).gen()^4 + 2))
show("9->3", lambda: C(3)(C(9).gen()^3))
show("15->3", lambda: C(3)(C(15).gen()^5))
show("15->6", lambda: C(6)(C(15).gen()^5))
show("24->12", lambda: C(12)(C(24).gen()))
show("12->5", lambda: C(5)(C(12).gen()^4))
show("matrix", lambda: matrix(C(12), [[C(4).gen()]]))
