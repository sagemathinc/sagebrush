# Zero compares as the point at infinity without coercion into the base field.
E = EllipticCurve(GF(5), [1, 1])

def show_point(arg):
    try:
        print(E(arg))
    except TypeError:
        print("TypeError")

print(GF(5)(0) in E)
show_point(GF(5)(0))
print([z in E for z in [ZZ(0), QQ(0), GF(7)(0), Zmod(4)(0), False, 0.0]])
print([z in E for z in [5, GF(5)(1), True, None, "0", []]])
print(GF(5)(0) in EllipticCurve(Zmod(5), [1, 1]))

# Nonzero vectors do not act as coordinate lists or tuples.
print([v in E for v in [vector([0, 1, 0]), vector([0, 1]), vector(GF(5), [0, 1, 0])]])
show_point(vector([0, 1, 0]))
print(vector([0, 0, 0]) in E)
show_point(vector([0, 0, 0]))
print([p in E for p in [[0, 1, 0], (0, 1, 0), [0, 1], [0, 0, 1],
                        E(0), EllipticCurve(GF(5), [1, 2])(0)]])
