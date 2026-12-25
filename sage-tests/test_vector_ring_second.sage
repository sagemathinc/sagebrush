# Sage 10.10. The second argument is the ring, even when it is iterable.
def show(v):
    print(v, v.parent())

for R in (QQ, ZZ, RR, GF(5), RDF, QQ['x'], CC, SR):
    show(vector([1, 2], R))
show(vector([], QQ))
show(vector((1, 2), QQ))
show(vector(vector([1, 2]), QQ))
show(vector([1, 2], QQ, 2))
print(vector({0: 1, 3: 2}, QQ))
print(vector([1, 2], QQ, sparse=True))
print(vector([QQ(1), 2], ZZ).base_ring())
print(vector([1, 2], QQ) == vector(QQ, [1, 2]))
for entries, R in (([1/2, 2], ZZ), (2, QQ)):
    try:
        print(vector(entries, R))
    except TypeError as e:
        print(type(e).__name__, e)
