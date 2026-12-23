# Sage 10.10: characters of order 1 and 2 with values in a NumberField made
# with an embedding. It has coercions with the cyclotomic and quadratic fields
# that hold it; the field made without the embedding has none.
t = polygen(QQ)
def E(f, name, z): return NumberField(f, name, embedding=z)
F = [E(t^2 + 1, 'j', CC(0, 1)), NumberField(t^2 + 1, 'j'), NumberField(t^2 + 1, 'j', embedding=None), E(t^2 + t + 1, 'k', CC(-0.5, 0.866)), E(t^2 - 2, 'q', 1.4),
     NumberField(t^2 - 2, 'q'), E(t^3 - 2, 'c', 1.26), NumberField(t^3 - 2, 'c'), E(t^4 + t^3 + t^2 + t + 1, 'z', CC(0.309, 0.951)),
     QQ, QuadraticField(-1, 'i'), QuadraticField(2, 's')] + [CyclotomicField(m) for m in (1, 2, 3, 4, 5, 8, 12, 24)]
def quadratic(N, R): return [c for c in DirichletGroup(N, R) if c.order() == 2][0]
for N in (3, 5, 8):
    C = [quadratic(N, R) for R in F]
    print(N, all(hash(a) == hash(b) and len({a, b}) == 1 and {a: 1}[b] == 1 for a in C for b in C if a == b), all((a != b) == (not a == b) for a in C for b in C))
    for a in C:
        print("".join(str(int(a == b)) for b in C), "".join(str(int(a.parent()[0] == b.parent()[0])) for b in C))
def product(a, b):
    try:
        return str((a*b).order())
    except TypeError:
        return "-"
for a in C:
    print("".join(product(a, b) for b in C))
C = [quadratic(5, R) for R in F]
for A, k in ((CuspForms, 4), (ModularForms, 2), (ModularSymbols, 2)):
    S = [A(c, k) for c in C]
    print(A.__name__, all(a == b and not a != b and hash(a) == hash(b) for a in S for b in S), len(set(S)))
