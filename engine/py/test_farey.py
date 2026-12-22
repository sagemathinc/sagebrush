"""Run under CPython with the wheel and under the CLI with the wasm engine."""
from sagebrush.modsym import farey_coordinates, farey_hecke, farey_space

assert farey_space(13, 0) == dict(dim=1, gens=1, t=0, s=2, r=2)
assert farey_space(1, 1) == dict(dim=0, gens=0, t=-1, s=1, r=1)

# Sage 10.10, ModularSymbols(N, 2, sign).hecke_matrix(p) in dimension one.
assert farey_hecke(9, -1, 2) == [[-3]]
assert farey_hecke(2, 1, 2) == [[1]]
assert farey_hecke(11, -1, 2) == [[-2]]
assert farey_hecke(3, -1, 3) == []

for sign in (0, 1, -1):
    f = farey_coordinates(25, sign)
    d = farey_space(25, sign)["dim"]
    assert len(f["paths"]) == 30
    assert len(f["basis"]) == d
    for i, k in enumerate(f["basis"]):
        a, b, m = f["paths"][k]
        assert m == 1 and f["terms"][a:b] == [(i, 1)]

# Sage 10.10, ModularSymbols(n, 2, sign) with Python floats. The wrappers
# also demand an exact prime index even where hecke_matrix truncates.
for func, args, error, message in [
    (farey_space, (11, 1.5), TypeError, "cannot convert non-integral float to integer"),
    (farey_coordinates, (11, float("inf")), OverflowError, "cannot convert float infinity to integer"),
    (farey_space, (11, float("nan")), ValueError, "cannot convert float NaN to integer"),
    (farey_space, (-11, 0), ArithmeticError, "Congruence groups only defined for positive levels."),
    (farey_hecke, (11, 1, 2.5), TypeError, "cannot convert non-integral float to integer"),
]:
    try:
        func(*args)
    except error as exc:
        assert str(exc) == message, str(exc)
    else:
        raise AssertionError(args)
print("Farey spaces, coordinates and Hecke matrices passed")
