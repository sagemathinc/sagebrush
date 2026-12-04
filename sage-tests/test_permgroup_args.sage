# Permutation groups' argument handling (B41 F1, F5-F9): subgroup and normality tests across degrees, the default
# trivial group's domain, transitivity on an explicit domain, a point or a power given as a non-integer, and
# malformed cycle strings: each row as Sage 10.10 prints it, a refusal as its type and message.
def show(l, f):
    try:
        r = f()
        print(l, "|", r)
    except Exception as e:
        print(l, "|", type(e).__name__, "|", e)

gs = [("S1", SymmetricGroup(1)), ("S2", SymmetricGroup(2)), ("S3", SymmetricGroup(3)), ("S4", SymmetricGroup(4)),
      ("A4", AlternatingGroup(4)), ("C3", CyclicPermutationGroup(3)), ("D4", DihedralGroup(4)), ("triv", PermutationGroup([])),
      ("<(1,2)>", PermutationGroup(['(1,2)'])), ("<(4,5)>", PermutationGroup(['(4,5)']))]
for an, a in gs:
    for bn, b in gs:
        show("%s.is_subgroup(%s)" % (an, bn), lambda: a.is_subgroup(b))
        show("%s.is_normal(%s)" % (an, bn), lambda: a.is_normal(b))

for name, G in [("PermutationGroup([])", PermutationGroup([])), ("PermutationGroup(['()'])", PermutationGroup(['()'])),
                ("PermutationGroup([], domain=[])", PermutationGroup([], domain=[]))]:
    show(name + " degree, domain, order", lambda: (G.degree(), list(G.domain()), G.order()))
    show(name + " identity cycle type", lambda: G.identity().cycle_type())

S3 = SymmetricGroup(3)
for G, gn in [(S3, "S3"), (PermutationGroup(['(1,2)']), "<(1,2)>"), (PermutationGroup(['(1,2)', '(3,4)']), "<(1,2),(3,4)>")]:
    for d in [[], [1, 2, 3, 1, 2, 3], [1, 2, 3], [3, 2, 1], [1, 2], [2, 1, 2], [1, 1], [1], [3], [3, 4], [4]]:
        show("%s.is_transitive(domain=%s)" % (gn, d), lambda: G.is_transitive(domain=d))

g = S3('(1,2,3)')
for v in [QQ(3)/2, QQ(2), 2, 1.5, 2.0, RR(3), 0, 4, -1, 10^20]:
    show("g(%r)" % v, lambda: g(v))
for v in [QQ(3)/2, QQ(2), 2, 1.5, 2.0, 0, 4, -1, -5, 10^20 + 1]:
    show("g^%r" % v, lambda: g**v)

for s in ['(1,,2)', '(,1,2)', '(1,2,)', '(1,2)()', '()', '()()', '(1,2)(3)', ' (1, 2) ', '(1)(2)', '(1,2', '1,2', '(1,2)(,3)', '(3,1)(2)']:
    show("S3(%r)" % s, lambda: S3(s))
