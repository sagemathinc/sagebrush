# orbit, orbits and an_element, for groups nothing else has been asked of yet:
# in Sage the order of an orbit can change after a call like order().
import random

def row(text, f):
    try:
        r = repr(f())
    except Exception as x:
        r = "!" + type(x).__name__
    print(str(text) + " -> " + r)

def shuffled(seed, n, count, cycles):
    R = random.Random(int(seed)); out = []
    for _ in range(count):
        p = list(range(1, n+1))
        for i in range(n-1, 0, -1):
            j = int(R.random()*(i+1)); p[i], p[j] = p[j], p[i]
        c = []; a = 0
        while a < n and len(c) < cycles:
            l = 1 + int(R.random()*min(5, n-a)); c.append(tuple(p[a:a+l])); a += l
        out.append([t for t in c if len(t) > 1])
    return out
def ask(text, make):
    row(text, lambda: ([make().orbit(p) for p in make().domain()], make().orbits(), make().an_element()))
for text, make in [("A%d" % n, (lambda n: lambda: AlternatingGroup(n))(n)) for n in [1..6]] + [("C%d" % n, (lambda n: lambda: CyclicPermutationGroup(n))(n)) for n in [1..6]] + [
        ("D%d" % n, (lambda n: lambda: DihedralGroup(n))(n)) for n in [1..9]] + [("M%d" % n, (lambda n: lambda: MathieuGroup(n))(n)) for n in (9, 11, 12, 24)] + [
        ("quaternions", QuaternionGroup), ("Klein", KleinFourGroup), ("Dic3", lambda: DiCyclicGroup(3)), ("letters", lambda: PermutationGroup([('a','b'),('c','d')])),
        ("none", lambda: PermutationGroup([])), ("fixed points", lambda: PermutationGroup([(1,2)], domain=[1,2,3,4])), ("a subgroup", lambda: SymmetricGroup(5).subgroup([(1,2,3),(4,5)]))]:
    ask(text, make)
for s in range(40):
    gens = shuffled(s, 3 + s%12, 1 + s%4, 1 + s%5)
    ask(gens, lambda: PermutationGroup(gens))
for s in [200..225]:
    gens = shuffled(s, 5 + s%30, 1, 2 + s%7)
    row(gens, lambda: PermutationGroup(gens).orbits())
