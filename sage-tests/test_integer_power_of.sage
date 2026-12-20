# Integer.is_power_of and is_perfect_power as Sage 10.10 gives them (#19366): whether self is n^b for an integer
# b >= 0 (so 1 is a power of everything, 0^0 = 1), signs and negative bases exactly, the base converted to an
# integer first (2.0 is 2; 1/2 has no conversion).  Values and their types are printed.
def show(l, f):
    try:
        r = f()
        print(l, "|", repr(r), type(r).__name__)
    except Exception as e:
        print(l, "|", type(e).__name__, "|", e)

for a, b in [(64, 4), (64, 16), (8, 2), (9, 3), (10, 2), (5, 5), (7, 1), (1, 7), (1, 1), (1, 0), (1, -1), (0, 0),
             (0, 1), (0, 2), (2, 0), (-1, 1), (-1, -1), (-8, -2), (-8, 2), (4, -2), (16, -2), (-32, -2), (-32, 2),
             (2**100, 4), (2**101, 4), (3**50, 9), (3**51, 9), (6**40, 6), (6**40, 36), (10**30 + 1, 10)]:
    show("ZZ(%s).is_power_of(%s)" % (a, b), lambda: ZZ(a).is_power_of(b))
show("ZZ(8).is_power_of(int(2))", lambda: ZZ(8).is_power_of(int(2)))
show("ZZ(4).is_power_of(2.0)", lambda: ZZ(4).is_power_of(2.0))
show("ZZ(4).is_power_of(1/2)", lambda: ZZ(4).is_power_of(1/2))
for a in [0, 1, -1, 4, -4, 8, -8, 12, 2**60, 3**40 * 2, -(5**7), 10**12]:
    show("ZZ(%s).is_perfect_power()" % a, lambda: ZZ(a).is_perfect_power())
n = 2**64
show("n = 2^64; n.is_power_of(16), n.is_perfect_power()", lambda: (n.is_power_of(16), n.is_perfect_power()))
