# The larger questions about permutation groups (engine/algo-groups-permutations), asked as lib/_sage_permgroup_engine.py asks
# them.  The answers are checked by their definitions on a list of all elements; the numbers printed are the known ones of
# these groups, but for the last line: errors, in the engine's words.
from _sage_permgroup_engine import call


def compose(a, b):
    return tuple(b[x] for x in a)

def inverse(a):
    r = [0] * len(a)
    for i, x in enumerate(a):
        r[x] = i
    return tuple(r)

def elements(n, gens):
    seen, todo = {tuple(range(n))}, [tuple(range(n))]
    while todo:
        x = todo.pop()
        for g in gens:
            y = compose(x, g)
            if y not in seen:
                seen.add(y)
                todo.append(y)
    return seen

def ask(what, group, **args):
    return call("perm_group", n=group[0], gens=[list(g) for g in group[1]], what=[what], **args)[what]

GROUPS = {
    "S4": (4, [(1, 2, 3, 0), (1, 0, 2, 3)]),
    "A5": (5, [(1, 2, 3, 4, 0), (1, 2, 0, 3, 4)]),
    "PSL(2,7)": (7, [(1, 2, 3, 4, 5, 6, 0), (0, 2, 1, 5, 4, 3, 6)]),
    "trivial": (3, []),
}
for name, G in GROUPS.items():
    n, gens = G
    E = elements(n, gens)
    classes = ask("classes", G)
    for x, size in classes:
        members = {tuple(y) for y in ask("class_members", G, g=x)}
        assert members == {compose(compose(inverse(h), tuple(x)), h) for h in E} and len(members) == size
        assert {tuple(classes[ask("class_index", G, g=list(y))][0]) for y in members} == {tuple(x)}
    for p in (2, 3, 7):
        P, = ask("sylow", G, p=p)
        Q = elements(n, [tuple(g) for g in P["gens"]])
        assert Q <= E and len(Q) == int(P["order"]) and len(E) // len(Q) % p
    for h in gens[:1]:
        C = elements(n, [tuple(g) for g in ask("centralizer", G, sub=[list(h)])])
        assert C == {x for x in E if compose(x, h) == compose(h, x)}
    T = ask("characters", G)
    print(name, len(E), len(classes), len(T["rows"]), [[int(H["order"]) for H in ask(s, G)] for s in ("composition_series", "chief_series", "lower_central_series", "minimal_normal")])
both = call("perm_group", n=4, gens=[[1, 2, 3, 0]], what=["order", "classes", "is_abelian"])
print(both["order"], len(both["classes"]), both["is_abelian"])
# the symmetries of a polygon with 3000 corners: its orbit's list is made at once, larger than what a call begins with; every step of
# the lower central series halves the rotations while their number is even (3000 = 8 * 375)
polygon = (3000, [[*range(1, 3000), 0], [-i % 3000 for i in range(3000)]])
print([int(H["order"]) for H in ask("lower_central_series", polygon)], [int(H["order"]) for H in ask("sylow", polygon, p=5)])
# a prime that no float64 is
print(ask("sylow", GROUPS["S4"], p=2 ** 53 + 5))
for args in ({"p": 4}, {"p": 2, "gens": [[0, 0, 1]]}, {"p": 2, "gens": [[1, 0]]}):
    try:
        call("perm_group", **{"n": 3, "gens": [[1, 2, 0]], "what": ["sylow"], **args})
    except ValueError as e:
        print(e)
