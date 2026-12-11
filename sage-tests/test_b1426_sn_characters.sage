# Symmetric group characters, cycle types and element conversions (audit B1426), as Sage 10.10
def t(f):
    try:
        r = f()
    except Exception as e:
        r = "%s: %s" % (type(e).__name__, e)
    print(r)
for n in range(0, 7):
    G = SymmetricGroup(n)
    print(n, [list(g.cycle_type()) for g in G.conjugacy_classes_representatives()])
    print(G.character_table())
G = SymmetricGroup(5)
print(G.conjugacy_classes_representatives())
chi = G.irreducible_characters()
print([c.values() for c in chi])
print([c.degree() for c in chi], [c(G("(1,2,3)(4,5)")) for c in chi])
print(G.character(chi[3].values()) == chi[3], G.character([1, -1, 1, 1, -1, -1, 1]).values())
for n in [8, 10, 12]:
    T = SymmetricGroup(n).character_table()
    print(n, T.nrows(), sum(T.column(0)[i]^2 for i in range(T.nrows())) == factorial(n), sum(sum(r) for r in T.rows()), T[T.nrows() // 2])
print(SymmetricGroupRepresentation([2, 1]).to_character().values(), SymmetricGroupRepresentation([1, 1]).to_character().values())
print(SymmetricGroupRepresentation([3, 2, 1]).to_character().values())
print(SymmetricGroupRepresentation([2, 1]))
S2 = SymmetricGroup(2)
print(S2.character_table(), S2.irreducible_characters()[0](S2("(1,2)")), S2.character([1, -1]).values())
e = SymmetricGroup(0).one()
print(e.cycle_type().size(), e.cycle_type(as_list=True), {e.cycle_type(): 1}[e.cycle_type()])
c = SymmetricGroup(6)("(1,2,3)(4,5)").cycle_type()
print(c, c.size(), c == [3, 2, 1], c.conjugate(), SymmetricGroup(6)("(1,2,3)(4,5)").cycle_type(singletons=False))
t(lambda: SymmetricGroup([1]).degree())
t(lambda: SymmetricGroup([1, 2, 3]).order())
try:
    SymmetricGroup(0.5).degree()
except TypeError as e:
    print("TypeError")  # (its message names the float's class, which differs)
t(lambda: list(SymmetricGroup(0)(Permutation([])).cycle_type()))
t(lambda: list(SymmetricGroup(0)(1).cycle_type()))
t(lambda: SymmetricGroup(3)(1))
t(lambda: SymmetricGroup(3)(2))
t(lambda: list(SymmetricGroup(0)([1]).cycle_type()))
t(lambda: SymmetricGroup(2)([2, 1, 3]))
print("end")
