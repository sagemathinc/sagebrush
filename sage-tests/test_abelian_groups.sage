# Sage 10.10. Abelian groups given by the orders of their generators.
def show(*rows):
    for f in rows:
        try:
            print(f())
        except Exception as e:
            print(type(e).__name__)

print("names")
show(lambda: AbelianGroup(2, [2,3], names=["x"]),
     lambda: AbelianGroup([2,3], names=["x","y","z"]),
     lambda: AbelianGroup([2,3], names="x,y,z"),
     lambda: AbelianGroup([2,3], names=["x","x"]),
     lambda: AbelianGroup([2,3], names="x,x").gens(),
     lambda: AbelianGroup([2,3], names="xx").gens(),
     lambda: AbelianGroup([2,3], names="xyz").gens(),
     lambda: AbelianGroup([2,3], names="xy").gens(),
     lambda: AbelianGroup([2,3], names="a, b").gens(),
     lambda: AbelianGroup([2,3], names="x_").gens(),
     lambda: AbelianGroup([2,3], names="1a"),
     lambda: AbelianGroup([2,3], names="a b"),
     lambda: AbelianGroup([2,3], names="x,"),
     lambda: AbelianGroup([2,3], names=5),
     lambda: AbelianGroup([2], names="xy").gens(),
     lambda: AbelianGroup([], names="x").gens())

print("parents")
A = AbelianGroup([2,3])
print(A is AbelianGroup(2, [2,3]), A is AbelianGroup((2,3)), A is AbelianGroup([2,3], names="f"))
print(A is AbelianGroup([2,3], names="f0,f1"), A == AbelianGroup([3,2]), A != AbelianGroup([2,3]))
print(AbelianGroup([0,2]) is AbelianGroup(2, [2]), hash(A) == hash(AbelianGroup([2,3])))
print(AbelianGroup([2,3], names=["x","y"]) is AbelianGroup([2,3], names=("x","y")))
show(lambda: AbelianGroup(2, [2,3,4]), lambda: AbelianGroup([2,-3]), lambda: AbelianGroup([2,3/2]),
     lambda: AbelianGroup([2,4/2]), lambda: AbelianGroup(-1), lambda: AbelianGroup("a"))

print("abelian groups")
for L in ([], [1], [0], [1,1], [2,3], [4,6], [0,4], [1,4,6,0], [12,18,20], [0,0]):
    A = AbelianGroup(L)
    print(L, A.ngens(), A.gens_orders(), A.invariants(), A.elementary_divisors(), A.exponent(), A.order(),
          A.is_cyclic(), A.is_finite(), A.is_trivial(), A.is_abelian(), bool(A))
for L, M in (([2,3],[6]), ([4,6],[2,12]), ([2,4],[8]), ([0,4],[4,0]), ([],[1]), ([0,2],[0,3])):
    print(AbelianGroup(L).is_isomorphic(AbelianGroup(M)))
print(AbelianGroup([2,4]).is_isomorphic(DihedralGroup(4)), AbelianGroup([2,3]).is_isomorphic(6))
print(AbelianGroup([2,4]).permutation_group(), AbelianGroup([1,3]).permutation_group())
for L in ([6], [12], [9,2], [6,10], [4,6,10], [12,18], [8,4], [1], [], [30,4], [4,4,2]):
    print(L, AbelianGroup(L).permutation_group())
print(AbelianGroup([4,6], names="ab").variable_names(), AbelianGroup([2,3]).gens_dict())
print(AbelianGroup([2,3]).list(), list(AbelianGroup([2,4])), AbelianGroup([]).list(), len(AbelianGroup([4,6])))
for L in ([0], [0,2], [2,0], [0,0], [0,3,0], [2,0,3]):
    print([g for g, i in zip(AbelianGroup(L), range(30))])
show(lambda: len(AbelianGroup([0,3])), lambda: AbelianGroup([0]).list(), lambda: AbelianGroup([2,3]).gen(2),
     lambda: AbelianGroup([2,3]).gen(-1), lambda: AbelianGroup([0]).permutation_group())

print("abelian elements")
A = AbelianGroup([4,6], names="ab")
a, b = A.gens()
Z = AbelianGroup([0,6], names="ab")
u, v = Z.gens()
print(A(1), A([5,-3]), A((0,0)), A([1,4/2]), A(vector([5,-2])), A(a), A(a) is a or A(a) == a)
show(lambda: A([1]), lambda: A([1,2,3]), lambda: A(2), lambda: A(0), lambda: A("a"), lambda: A(None),
     lambda: A(AbelianGroup([2,3]).gen(1)), lambda: A([1,1/2]), lambda: A([1/3,0]), lambda: Z([1/3,0]))
print(b/a, ~b, b.inverse(), a.order(), b.order(), (a*b^2).order(), (a*b^2).exponents(), b.list())
print(a.parent() is A, A.one().is_one(), a.is_one(), a^0, a^-1, (a*b)^7, a.powers(5), a.multiplicative_order())
print(u.order(), (u*v).order(), (v^2).order(), u^-3, u/v, (u^-5).exponents(), Z.one().order())
print(a in A, 1 in A, [1,2] in A, u in A, AbelianGroup([4,6], names="cd").gen(0) in A)
print(a == a^5, a == b, a == 1, A.one() == 1, hash(a) == hash(a^5), len(set(A)), a > b, a < b)
print(sorted(AbelianGroup([2,3])), prod(A.gens()), A.random_element() in A)
show(lambda: 1*a, lambda: a*1, lambda: 1/a, lambda: a+b, lambda: -a, lambda: a^(1/2), lambda: a^b, lambda: a*u, lambda: a/u)

print("gen")
A = AbelianGroup([2,4])
print(A.gen(), A.gen(2/2), A.gen(True))
show(lambda: A.gen(1.0), lambda: A.gen(0.5), lambda: A.gen(1/2), lambda: A.gen("a"), lambda: A.gen(None), lambda: A.gen(5.0))

print("names with commas")
for names in ("a,b,", ",a,b", "a,,b", "a,b,c", "a,b,,", ",", ["a,b"], ["a","b,c"], ["a",""], ["a"], [], ("a","b","c"), ["a","a","b"], ["a b","c"]):
    show(lambda: AbelianGroup([2,2], names=names).gens())
print("residues")
for G in (AbelianGroup([4]), AbelianGroup([1]), AbelianGroup([0])):
    show(*[lambda e=e: G([e]) for e in (Mod(5,6), Mod(5,8), Mod(5,4), Mod(1,2), Mod(3,12), GF(5)(1))])
A = AbelianGroup([4,6]); a, b = A.gens()
show(lambda: A(vector(GF(5),[1,2])), lambda: A(vector(Zmod(12),[5,7])), lambda: AbelianGroup([4])([GF(4,"a")(1)]), lambda: A(["1",2]), lambda: A([None,2]))
print("trivial subgroups")
T, B, D = AbelianGroup([]), AbelianGroup([4]), AbelianGroup([2])
print(T.is_subgroup(B), B.subgroup([]) <= D, B.subgroup([]) <= A.subgroup([a]), T < B, D >= B.subgroup([]), B <= T, D <= B, AbelianGroup([1]) <= B)
print(B.subgroup([]) == D.subgroup([]), B.subgroup([]).is_subgroup(T), B.subgroup([B.gen(0)^2]) <= D)
for L in ([1], [1,1], [1,2], [1,4,1]):
    print([(S, S.gens(), S.gens_orders(), S.invariants()) for S in AbelianGroup(L).subgroups()])
print("indices and powers")
print(B[::2], B[1:3], B[-1], B[5:], B[::-1], B[4/2], T[0], a.powers(3), a.powers(0), a.powers(4/2))
show(lambda: B[4], lambda: B[-5], lambda: B["a"], lambda: AbelianGroup([0])[1], lambda: a.powers(-1), lambda: a.powers(2.5), lambda: a.powers("3"),
     lambda: a^None, lambda: a^"3", lambda: a^"x", lambda: a^2.0, lambda: a^Mod(1,3))
