"""Spaces of modular forms for Gamma0(N) in Sage mode against Sage's own
outputs, recorded once (Sage run as a black-box oracle; fixtures/
modular_forms_sage.json): for 22 spaces (levels 1, 2, 11, 13, 17, 19, 22, 23,
24, 25, 33, 36, 37, 44, 49, 389; weights 2, 4, 8, 12, 24):

- the dimensions and the Sturm bound (and 13 more Sturm bounds);
- the bases of the cuspidal, Eisenstein, ambient and new subspaces, in
  Sage's convention (each part in reduced echelon form, cusp forms first),
  every coefficient a_0..a_(prec-1);
- the Hecke matrices of T_2, T_3, T_5 on the cusp forms and T_2 on the
  ambient space (rows the images), and their characteristic polynomials;
- what Sage prints: the spaces, a basis (print), a form, its q_expansion(8)
  and q_expansion_basis at 1, 3, 6 and 10;
- forms compare equal across their spaces (f == M(f), the zero form, new
  forms) and are unhashable, as in Sage;
- a nontrivial character: refused (NotImplementedError), never a wrong basis.

    python engine/py/test_modular_forms.py
"""
import json
import os
from fractions import Fraction

from sagebrush.sage import ModularForms, CuspForms, DirichletGroup

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = json.load(open(os.path.join(HERE, "fixtures", "modular_forms_sage.json")))


def coeffs(space, prec):
    out = []
    for s in space.q_expansion_basis(prec):
        out.append([str(Fraction(int(c.numerator()), int(c.denominator()))) for c in s.padded_list(prec)])
    return out


def check_dimensions():
    """The closed formulas for Gamma0(N) against the engine's own count, at
    every level to 300, and with no level the engine can't reach in time."""
    from sagebrush import mf
    import _sage_modular as sm
    for N in range(1, 301):
        for k in (2, 3, 4, 6, 8, 10, 12, 14, 26):
            assert sm._dims(N, k) == dict(mf.dims(N, k, None)), (N, k)
    assert sm._dims(10**18 + 9, 2)["cusp"] == sm._dims(10**18 + 9, 2)["new"] == (10**18 - 4) // 12


def check_equal_forms():
    """Where Sage 10.10 gives another answer (design/sage-deviations.md)."""
    from sagebrush.sage import EllipticCurve, Newforms, QQ
    f, h = CuspForms(11).gen(0), Newforms(11)[0]
    assert f == h and h == f and not f != h
    g = CuspForms(22)(f)
    assert g != h and h != g and f != 2 * h.level()
    for S, x in [(CuspForms(2, 2), CuspForms(44, 2).basis()[-1]), (CuspForms(1, 12), f), (CuspForms(11), CuspForms(33).basis()[-1])]:
        try:
            S(x)
        except ValueError:
            continue
        raise AssertionError("%s took %s" % (S, x))
    assert not CuspForms(1, 12)(CuspForms(11)(0))
    E = EllipticCurve([0, -1, 1, -10, -20])
    assert (E.an(2), E.an(QQ(4)), E.an(2.0)) == (-2, 2, -2)
    for n in (QQ(5) / 2, 2.5):
        try:
            E.an(n)
        except TypeError:
            continue
        raise AssertionError("an(%s)" % n)


def main():
    check_dimensions()
    check_equal_forms()
    checked = 0
    for r in DATA["spaces"]:
        N, k, prec = r["N"], r["k"], r["prec"]
        where = "M_%d(Gamma0(%d))" % (k, N)
        M = ModularForms(N, k)
        S, E = M.cuspidal_subspace(), M.eisenstein_subspace()
        assert [M.dimension(), S.dimension(), E.dimension()] == [r["dim_M"], r["dim_S"], r["dim_E"]], where
        assert S.sturm_bound() == M.sturm_bound() == r["sturm_S"], (where, S.sturm_bound(), r["sturm_S"])
        assert coeffs(S, prec) == r["S"], (where, "cuspidal basis")
        assert coeffs(E, prec) == r["E"], (where, "Eisenstein basis")
        both = coeffs(M, prec)
        assert both == r["S"] + r["E"], (where, "the ambient basis: the cusp forms, then the Eisenstein series")
        if "M" in r:
            assert both == r["M"], where
        if "new" in r:
            assert coeffs(M.new_subspace(), prec) == r["new"], (where, "new subspace")
        if "Snew" in r:
            assert coeffs(S.new_subspace(), prec) == r["Snew"], (where, "new cusp forms")
        for n in (2, 3, 5):
            if "T%d_S" % n in r:
                assert [str(x) for x in S.hecke_matrix(n).list()] == r["T%d_S" % n], (where, "T_%d" % n)
        if "Tpoly2_S" in r:
            assert str(S.hecke_polynomial(2)) == r["Tpoly2_S"], where
        if "T2_M" in r:
            assert [str(x) for x in M.hecke_matrix(2).list()] == r["T2_M"], (where, "T_2 on M")
            assert str(M.hecke_polynomial(2)) == r["Tpoly2_M"], where
        printed = {"repr_S": lambda: str(S), "repr_M": lambda: str(M), "repr_E": lambda: str(E), "group": lambda: str(S.group()),
                   "character": lambda: str(S.character()), "repr_S_basis": lambda: str(S.basis()), "repr_M_basis": lambda: str(M.basis()),
                   "repr_elt": lambda: str(S.basis()[0]), "repr_elt_qexp8": lambda: str(S.basis()[0].q_expansion(8))}
        for key, got in printed.items():
            if key in r:
                assert got() == r[key], (where, key, got(), r[key])
        for p, want in r.get("repr_qeb", {}).items():
            assert str(S.q_expansion_basis(int(p))) == want, (where, "q_expansion_basis(%s)" % p)
        checked += 1
    for N, k, s_cusp, s_all in DATA["sturm"]:
        assert (CuspForms(N, k).sturm_bound(), ModularForms(N, k).sturm_bound()) == (s_cusp, s_all), (N, k)
    # equality across the embeddings (a cusp form, the zero form, a new form, in their
    # spaces and in the ambient space); forms are unhashable, as Sage's are
    for N, k in ((11, 2), (37, 2), (22, 2), (25, 4)):
        M = ModularForms(N, k)
        S, Nw = M.cuspidal_subspace(), M.new_subspace()
        forms = [S(0), M(0)] + list(S.basis())[:2] + list(Nw.basis())[:2]
        for f in forms:
            g = M(f)
            assert f == g and g == f and not (f != g), (N, k, f)
            try:
                hash(f)
            except TypeError:
                pass
            else:
                raise AssertionError("modular forms must be unhashable (as in Sage): equal forms of different spaces")
        assert S(0) == M(0) == Nw(0), (N, k)
        if S.dimension():
            assert S.gen(0) != M(0), (N, k)
    try:
        CuspForms(DirichletGroup(13).gen(0) ** 2, 2).basis()
    except NotImplementedError as e:
        assert "nontrivial character" in str(e), e
    else:
        raise AssertionError("a nontrivial character must be refused")
    print("modular forms against Sage: %d spaces, %d Sturm bounds: ok" % (checked, len(DATA["sturm"])))


if __name__ == "__main__":
    main()
