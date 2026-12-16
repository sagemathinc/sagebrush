# Sage 10.10: infer the common parent before converting any entries.
def show(label, make):
    try:
        value = make()
        entries = value.list()
        print(label, value.base_ring(), [str(entry) for entry in entries],
              all(parent(entry) is value.base_ring() for entry in entries))
    except Exception as err:
        print(label, type(err).__name__)

for label, entries in [
    ("integral RDF", [RDF(1)]),
    ("mixed RDF", [ZZ(2), RDF(0.5), QQ(1)/3]),
    ("RDF special", [RDF("-0.0"), RDF("inf"), RDF("nan")]),
    ("RDF first", [RDF(1), RR(2)]),
    ("RR first", [RR(2), RDF(1)]),
    ("RDF with CDF", [RDF(1), CDF(2, 3)]),
    ("RDF with QQbar", [RDF(1), QQbar(2)]),
    ("RDF with SR", [RDF(1), SR(2)]),
    ("incompatible residues", [GF(7)(2), Zmod(8)(3)]),
    ("incompatible residues reversed", [Zmod(8)(3), GF(7)(2)]),
    ("incompatible rational", [GF(7)(2), QQ(1)]),
    ("incompatible RDF", [RDF(1), GF(7)(2)]),
    ("compatible residues", [Zmod(14)(10), GF(7)(2)]),
    ("modular gcd", [Zmod(6)(3), Zmod(8)(3)]),
    ("modular extension", [Zmod(4)(3), GF(4, 'a').gen()]),
]:
    show("matrix " + label, lambda: matrix([entries]))
    show("vector " + label, lambda: vector(iter(entries)))

show("RDF dimensions and flat data", lambda: matrix(1, 2, [RDF(1), 2]))
show("RDF dimensions and scalar", lambda: matrix(2, 2, RDF(1)))
show("RDF iterator rows", lambda: matrix(iter([[RDF(1), 2]])))
show("RDF dictionary", lambda: matrix({(0, 1): RDF(1)}))
show("RDF and SR dictionary", lambda: matrix({(0, 0): RDF(1), (0, 1): SR(2)}))
show("RDF copy matrix", lambda: matrix(matrix(RDF, 0, 3)))
show("RDF copy vector", lambda: vector(vector(RDF, [])))

# Empty rows and vector-space metadata do not allocate n entries.
n = 4194305
for m in (n - 1, n):
    print(matrix(QQ, 0, m).dimensions(), matrix(GF(7), 0, m).dimensions())
    print(VectorSpace(QQ, m).dimension(), VectorSpace(GF(7), m).dimension())
print(matrix(QQ, 3, 0).dimensions())

# A one-per-row flat sequence is treated as row data by Sage.
for ring in (QQ, GF(7), RDF):
    for label, m, n, entries in [
        ("one per row", 1, 2, [1]),
        ("two scalar rows", 2, 2, (1, 2)),
        ("short flat", 2, 2, [1, 2, 3]),
        ("short nested", 2, 2, [[1, 2]]),
        ("short iterator", 1, 2, iter([1])),
        ("empty flat", 1, 1, []),
        ("long flat", 1, 1, [1, 2]),
        ("valid column", 2, 1, [1, 2]),
        ("valid iterator", 1, 2, iter([1, 2])),
    ]:
        show(label, lambda: matrix(ring, m, n, entries))

# Successful reference values for the separately budgeted vector cases.
show("vector allowance reference", lambda: vector(GF(7), [0, 1]))
show("iterator allowance reference", lambda: vector(GF(7), iter([0, 1])))
