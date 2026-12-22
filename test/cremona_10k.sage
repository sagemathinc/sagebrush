# Full sweep with the pinned allcurves file (packages/cremona-10k/README.md).
import sys

count = 0
for line in open(sys.argv[1]):
    n, c, i, a, r, t = line.split()
    if int(n) < 1000:
        continue
    label = n + c + i
    E = EllipticCurve(label)
    A = tuple(map(int, a[1:-1].split(",")))
    assert E.a_invariants() == A and E.minimal_model().a_invariants() == A, label
    assert E.label() == label and E.conductor() == int(n), label
    assert (E.rank(), E.torsion_order()) == (int(r), int(t)), label
    # Coefficient construction has no label, forcing Tate's algorithm.
    C = EllipticCurve(A)
    assert C.conductor() == int(n), label
    assert C.cremona_label() == label, label
    count += 1
    if count % 1000 == 0:
        print(count)

assert count == 59574
print("verified", count)
