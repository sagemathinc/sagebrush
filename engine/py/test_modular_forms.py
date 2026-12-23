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

Additional Sage 10.10 oracle rows cover coefficient indices, p-new
dimensions, integral series, eta quotients and Hecke eigenvalue fields.

    python engine/py/test_modular_forms.py
"""
import base64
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


# pickle.dumps(Newforms(37)[1], 2) at ad7bf84b, before eigenvalue fields
OLD_NEWFORM = (
    "gAJjX3NhZ2VfbW9kdWxhcgpOZXdmb3JtCnEAKYFxAX1xAlgCAAAAX29xA2Nfc2FnZV9tb2R1bGFyCk5ld2Zvcm1PcmJp"
    "dApxBCmBcQV9cQYoWAIAAABfTnEHSyVYAgAAAF9rcQhLAlgEAAAAX2NoaXEJTlgHAAAAX2xldHRlcnEKWAEAAABicQtY"
    "BAAAAF9kaW1xDEsBWAcAAABfdHJhY2VzcQ1dcQ4oSwFLAEsBSv7///9LAEsASv////9LAEr+////SwBLA0r+////Svz/"
    "//9LAEsASwRLBksASwJLAGVYCQAAAF9jaGFycG9seXEPXXEQKEr/////SwFlWAIAAABfVHERXXESKEsCSwGGcRNLA0sB"
    "hnEUZXVic2Iu"
)


def raises(error, call):
    try:
        call()
    except error:
        return
    raise AssertionError("expected " + error.__name__)


def check_indices():
    # Sage 10.10, including the distinction between a count and a rational index.
    from sagebrush.sage import Gamma0, Newforms, QQ
    from _sage_modular import dimension_new_cusp_forms
    f = CuspForms(11, 2).gen(0)
    g = ModularForms(11, 2).gen(1)
    assert f.coefficients([-1, 2]) == [0, -2]
    raises(ValueError, lambda: f.coefficients([-3]))  # as in Sage
    assert str(g.coefficients([-1, 2])) == "[0, 36/5]"
    assert f.coefficients(QQ(3)) == [-1] and f.coefficients(3) == [1, -2, -1]
    assert str(g.coefficients(QQ(3))) == "[48/5]"
    assert f.coefficients(range(1, 6, 2)) == [1, -1, 1]
    assert str(g[0:5]) == "[1, 12/5, 36/5, 48/5, 84/5]"
    assert str(g.coefficient(5)) == "72/5"
    raises(TypeError, lambda: f.coefficients([QQ(7)/2]))
    h = Newforms(11, names="a")[0]
    for elt in (f, h):
        assert elt[0:5] == [0, 1, -2, -1, 2]
        assert elt[-1] == 0 and elt.coefficient(5) == 1
        assert elt[-2:4] == [-1] and elt[2:] == [-2, -1, 2, 1]
        assert elt[:5:2] == [0, -2, 2]
        raises(ValueError, lambda: elt[-2])
    assert str(h.qexp(9)) == "q - 2*q^2 - q^3 + 2*q^4 + q^5 + 2*q^6 - 2*q^7 + O(q^9)"
    assert h.is_cuspidal() and f.coefficient(0) == 0
    raises(IndexError, lambda: h.coefficient(0))
    # p-new dimensions.  Sage 10.10 has two values: its subspace,
    # CuspForms(N, k).new_subspace(p).dimension() (the first of each pair),
    # which is right, and its formula, Gamma0(N).dimension_new_cusp_forms(k, p)
    # (the second), which is dim S_k(N) - 2 dim S_k^new(N/p) and so misses the
    # old forms of level N/p, and the overlap of the two lifts when p^2 | N.
    # Sagebrush's formula gives the subspace's dimension.
    for n, p, k2, k4 in [
        (11, 11, (1, 1), (2, 2)),
        (22, 2, (0, 0), (3, 3)),
        (22, 11, (2, 2), (7, 7)),
        (44, 2, (1, 4), (3, 9)),
        (48, 2, (1, 1), (5, 16)),
        (72, 2, (3, 3), (9, 26)),
        (72, 3, (3, 3), (13, 26)),
        (75, 5, (3, 3), (16, 20)),
        (54, 3, (4, 4), (12, 19)),
        (66, 2, (3, 7), (12, 20)),
        (66, 11, (9, 9), (30, 30)),
        (60, 2, (2, 5), (6, 26)),
    ]:
        assert Gamma0(n).dimension_new_cusp_forms(2, p=p) == k2[0], (n, p)
        assert dimension_new_cusp_forms(n, 4, p=p) == k4[0], (n, p)
        assert CuspForms(n, 4).dimension() - 2 * dimension_new_cusp_forms(n // p, 4) == k4[1], (n, p)
    # (the echelon basis of the lifts themselves, not their count)
    from _sage_modular import _qbasis
    for n, k, p in [(44, 2, 2), (44, 4, 2), (66, 2, 11), (54, 4, 3), (100, 4, 5)]:
        assert len(_qbasis(n, k, "cusp", 40, new_at=p)) == dimension_new_cusp_forms(n, k, p=p), (n, k, p)
    # Sage gives the new dimension for a prime off the level, where p-new has no meaning
    raises(ValueError, lambda: dimension_new_cusp_forms(44, 4, p=3))
    raises(ValueError, lambda: dimension_new_cusp_forms(44, 4, p=4))
    assert ModularForms(1, 12).eisenstein_subspace().new_subspace().dimension() == 1
    assert Newforms(1, 12, names="a")[0][2] == -24



def check_slices():
    # Sage 10.10 slices through the last nonzero term at the requested precision.
    from sagebrush.sage import EisensteinForms, Newforms, ZZ
    for f in (CuspForms(14, 2).gen(0), Newforms(14)[0]):
        assert f[:] == [0, 1, -1, -2, 1]
        assert f[3:] == f[-2:5] == [-2, 1]
        assert f[-1:] == [1] and f[5:] == []
        assert f[::-1] == [1, -2, -1, 1, 0]
        assert f[::-2] == [1, -1, 0]
        assert (f.qexp(15)[11], f[3:]) == (0, [-2, 1])
        assert f[ZZ(-1)] == 0 and f[ZZ(5)] == 0
        raises(ValueError, lambda: f[:-2])
        raises(ValueError, lambda: f[1:5:0])
    for f in (CuspForms(27, 2).gen(0), Newforms(27)[0]):
        assert f[:3] == f[-2:3] == [0, 1]
        assert f[:4] == [0, 1, 0, 0]
        assert f[5:] == []
        assert f[3:9] == [0, -2, 0, 0, -1]
        assert f[1:9:3] == [1, -2, -1]
    assert Newforms(ZZ(14))[ZZ(0)][-ZZ(2):ZZ(5)] == [-2, 1]
    assert CuspForms(ZZ(27), ZZ(2)).gen(ZZ(0))[:ZZ(3)] == [0, 1]
    for z in (ModularForms(7, 2)(0), CuspForms(14, 2)(0)):
        assert z[:5] == z[:] == z[1:3] == z[::-1] == []
        assert z[9] == 0
    f = Newforms(23, names="a")[0]
    assert str(f[::ZZ(-2)]) == "[2*a0, -2*a0 - 1, 1]"
    e = EisensteinForms(5, 4).eisenstein_series()[1]
    assert str(e[:4]) == "[1/240]" and str(e[:9:2]) == "[1/240, 0, 0]"


def check_exact_types():
    """Coefficients, exponents and dimensions are elements of their rings:
    a plain int divides to a float."""
    from sagebrush.sage import EisensteinForms, EtaProduct, Gamma0, Newforms, QQ, ZZ, victor_miller_basis
    e = EisensteinForms(11).eisenstein_series()[0]
    for f in (CuspForms(11, 2).gen(0), e, Newforms(37)[0], Newforms(11)[0]):
        for part in (f[1:4], f[:3], f[::-1], f.coefficients([1, 2]), f.coefficients(3), [f[1]]):
            assert part and all(a.parent() == QQ for a in part), (f, part)
    f = Newforms(37)[0]
    assert repr(f[1:4][0] / f[1:4][2]) == "-1/3" and f[1:4][2].valuation(3) == 1
    f = Newforms(23, names="a")[0]
    assert all(a.parent() == f[2].parent() for a in f[1:4])
    for k, prec in ((24, 2), (24, 3), (36, 2), (0, 1), (12, 1)):
        rows = victor_miller_basis(k, prec)
        assert all(a.parent() == ZZ for g in rows for a in g.list()), (k, prec)
    g = EtaProduct(2, {1: -24, 2: 24})
    assert g.r(2).valuation(2) == 3 and repr(g.r(2) / g.r(1)) == "-1" and g.r(5).parent() == ZZ
    for d in (Gamma0(11).dimension_new_cusp_forms(2, p=11), Gamma0(11).dimension_new_cusp_forms(2)):
        assert d.parent() == QQ and repr(d / 3) == "1/3"
    # Where there are no forms for the weight, the integer 0, so that sums
    # with it stay integers: a count of coefficients, not one index.
    h = Newforms(11)[0]
    for k in (3, 1, 0, -2):
        for d in (Gamma0(11).dimension_new_cusp_forms(k), Gamma0(11).dimension_new_cusp_forms(k, p=11)):
            assert d == 0 and d.parent() == ZZ and h.coefficients(d + 2) == [1, -2], k
    d = Gamma0(10).dimension_new_cusp_forms(2)
    assert d == 0 and d.parent() == QQ and h.coefficients(d + 2) == [-2]


def check_coefficient_requests():
    import sys
    from unittest.mock import patch
    from _memguard import SagebrushMemoryError
    from sagebrush.sage import EisensteinForms, Newforms
    f = ModularForms(7, 2).gen(0)
    g = Newforms(14)[0]
    assert f.coefficients((3, 1, 3)) == [16, 4, 16]
    assert g.coefficients((3, 1, 3)) == [-2, 1, -2]
    raises(ValueError, lambda: f.coefficients(iter([-3])))
    raises(IndexError, lambda: g.coefficients(iter([0])))

    class LargeRequest:
        def __len__(self):
            return 2000

        def __iter__(self):
            raise AssertionError("iterated before reserving the indices")

    for h, a1 in ((f, 4), (g, 1)):
        assert h.coefficients(iter([3, 1, 3])) == h.coefficients([3, 1, 3])
        assert len(h.coefficients(range(1, 2001))) == len(h[:2000]) == 2000
        # Sagebrush must reserve the request even with coefficients cached.
        with patch.object(sys, "_sagebrush_heap_limit", 400000, create=True):
            raises(SagebrushMemoryError, lambda: h.coefficients(2000))
            raises(SagebrushMemoryError, lambda: h.coefficients(LargeRequest()))
            raises(SagebrushMemoryError, lambda: h.coefficients(range(1, 2001)))
            raises(SagebrushMemoryError, lambda: h.coefficients(range(10**30, 0, -2)))
            raises(SagebrushMemoryError, lambda: h.coefficients([1] * 2000))
            raises(SagebrushMemoryError, lambda: h.coefficients(iter(range(1, 2001))))
            raises(SagebrushMemoryError, lambda: h[:2000])
            assert h.coefficients([1, 1]) == [a1, a1]
    # Every row of the basis is expanded: 16 at level 72, 24 at level 144.
    import _sage_modular as sm
    for N, n, value in ((72, 400, -141759), (144, 420, 0)):
        h = EisensteinForms(N, 4).eisenstein_series()[0]
        for warm in (False, True):
            with patch.object(sys, "_sagebrush_heap_limit", 400000, create=True):
                raises(SagebrushMemoryError, lambda: h.coefficients([n]))
                raises(SagebrushMemoryError, lambda: h[n])
            assert h.coefficients([n]) == [value]
        sm._QBASIS.clear()
    # A single far index costs the expansion through it.
    for h, value in ((EisensteinForms(5, 4).eisenstein_series()[1], 258001380), (Newforms(14)[0], None)):
        with patch.object(sys, "_sagebrush_heap_limit", 400000, create=True):
            raises(SagebrushMemoryError, lambda: h.coefficients([3000]))
            raises(SagebrushMemoryError, lambda: h.coefficients(iter([3000])))
            raises(SagebrushMemoryError, lambda: h[3000])
        assert value is None or h.coefficients([3000]) == [value]


def check_series():
    from sagebrush.sage import (EisensteinForms, GF, ZZ, delta_qexp, eisenstein_series_qexp,
                                victor_miller_basis)
    with open(os.path.join(HERE, "fixtures", "modular_forms_series_sage.json")) as stream:
        data = json.load(stream)
    for k, linear, constant, miller in data["level_one"]:
        assert str(eisenstein_series_qexp(k, 9)) == linear
        assert str(eisenstein_series_qexp(k, 7, normalization="constant")) == constant
        assert repr(victor_miller_basis(k, 8)) == miller
    for p, want in data["delta"]:
        assert str(delta_qexp(p)) == want
    assert str(delta_qexp(5, "t")) == "t - 24*t^2 + 252*t^3 - 1472*t^4 + O(t^5)"
    assert delta_qexp(5).parent().base_ring() == ZZ
    raises(ValueError, lambda: delta_qexp(0))
    assert str(eisenstein_series_qexp(6, 6, normalization="integral")) == data["integral"]
    assert str(eisenstein_series_qexp(4, 5, GF(7))) == "4 + q + 2*q^2 + 3*q^4 + O(q^5)"
    raises(ValueError, lambda: eisenstein_series_qexp(4, 5, GF(5)))
    raises(ValueError, lambda: eisenstein_series_qexp(3))
    assert str(victor_miller_basis(24, 4, True)) == data["cusp"]
    assert str(victor_miller_basis(24, 1)) == "[\n1 + O(q),\nO(q^1),\nO(q^1)\n]"
    assert repr(CuspForms(11, 3).basis()) == "[\n\n]"
    assert repr(CuspForms(11, 2).q_expansion_basis(1)) == "[\nO(q^1)\n]"
    assert EisensteinForms(11, 2) == ModularForms(11, 2).eisenstein_subspace()
    for n, k, want in data["individual"]:
        assert repr(ModularForms(n, k).eisenstein_series()) == want
    # Character order at level 144 interleaves conductors 12, 3, 4.
    forms = ModularForms(144, 2).eisenstein_series()
    assert str([f.qexp(10) for f in forms[:9]]) == data["level144"]
    # At level 25 Sage 10.10 also returns series with zeta4 coefficients.
    # The rational components used to span the space are not those series.
    raises(NotImplementedError, lambda: ModularForms(25, 4).eisenstein_series())



def check_series_ring():
    # Whether a series lies in K[[q]] does not depend on the precision.
    from sagebrush.sage import GF, QQ, ZZ, eisenstein_series_qexp
    for prec in range(4):
        raises(TypeError, lambda: eisenstein_series_qexp(12, prec, ZZ, normalization="constant"))
        raises(TypeError, lambda: eisenstein_series_qexp(12, prec, ZZ))
        raises(TypeError, lambda: eisenstein_series_qexp(4, prec, ZZ))
        raises(ValueError, lambda: eisenstein_series_qexp(12, prec, GF(691), normalization="constant"))
        for k, K, how in ((4, QQ, "linear"), (4, ZZ, "integral"), (4, ZZ, "constant"), (8, ZZ, "constant"),
                          (12, GF(13), "constant"), (12, ZZ, "integral")):
            f = eisenstein_series_qexp(k, prec, K, normalization=how)
            assert f.prec() == prec and f == eisenstein_series_qexp(k, 9, K, normalization=how).add_bigoh(prec)


def check_eigenfields():
    from sagebrush.sage import Newforms
    with open(os.path.join(HERE, "fixtures", "modular_forms_fields_sage.json")) as stream:
        rows = json.load(stream)
    for n, k, want in rows:
        fs = Newforms(n, k, names="a")
        assert str([f.coefficients(8) for f in fs]) == want, (n, k)
    f = Newforms(23, names="t")[0]
    assert str(f.hecke_eigenvalue_field()) == "Number Field in t0 with defining polynomial x^2 + x - 1"
    assert f[0].parent() == f[2].parent() == f.qexp(8).parent().base_ring()
    assert str(f.qexp(8)) == ("q + t0*q^2 + (-2*t0 - 1)*q^3 + (-t0 - 1)*q^4 + "
                              "2*t0*q^5 + (t0 - 2)*q^6 + (2*t0 + 2)*q^7 + O(q^8)")
    assert str(f.coefficients([1, 2, 3, 7, 11, 23])) == "[1, t0, -2*t0 - 1, 2*t0 + 2, -2*t0 - 4, 1]"
    assert f != Newforms(23, names="b")[0]
    raises(ValueError, lambda: Newforms(23))
    raises(ValueError, lambda: Newforms(23, names=""))
    raises(TypeError, lambda: Newforms(11, names=["a"]))
    raises(TypeError, lambda: Newforms(23, names=3))



def check_eta():
    import pickle
    from sagebrush.sage import EtaGroup, EtaProduct, PowerSeriesRing, ZZ
    from _sage_modular import eta_poly_relations, qexp_eta
    assert str(qexp_eta(ZZ["q"], 12)) == "q^7 + q^5 - q^2 - q + 1"
    assert str(qexp_eta(PowerSeriesRing(ZZ, "q"), 12)) == "1 - q - q^2 + q^5 + q^7 + O(q^12)"
    raises(ValueError, lambda: qexp_eta(ZZ["q"], 0))
    f = EtaProduct(11, {1: 12, 11: -12})
    # Pickles written before the split use this module and class name.
    assert pickle.loads(b"c_sage_modular\n_EtaProduct\n.") is type(f)
    assert pickle.loads(pickle.dumps(f)) == f
    assert repr(f) == "Eta product of level 11 : (eta_1)^12 (eta_11)^-12"
    assert f.parent() == EtaGroup(11) and f.level() == 11 and f.r(11) == -12
    assert str(f.qexp(8)) == "q^-5 - 12*q^-4 + 54*q^-3 - 88*q^-2 - 99*q^-1 + 540 - 418*q - 648*q^2 + O(q^3)"
    assert str(f.qexp(8).parent()) == "Laurent Series Ring in q over Integer Ring"
    assert f.degree() == 5 and EtaProduct(6, {1: 24, 2: -24}).degree() == 4
    raises(ValueError, lambda: EtaProduct(11, {1: 2, 11: 2}))
    raises(ValueError, lambda: EtaProduct(17, {1: 3, 17: -3}))
    raises(ValueError, lambda: EtaProduct(2, {1: 1, 2: -1}))
    raises(ValueError, lambda: EtaProduct(2, {1: 24, 3: -24}))
    g = EtaProduct(2, {1: ZZ(-24), 2: ZZ(24)})
    assert str(g.q_expansion(5)) == "q + 24*q^2 + 300*q^3 + 2624*q^4 + 18126*q^5 + O(q^6)"
    assert str((g**-1).qexp(6)) == "q^-1 - 24 + 276*q - 2048*q^2 + 11202*q^3 - 49152*q^4 + O(q^5)"
    assert g / g == g.parent().one()
    assert str(eta_poly_relations([g, g**-1], 2)) == "[x1*x2 - 1]"
    assert eta_poly_relations([g, g**2], 2) is None
    assert str(eta_poly_relations([g, g**2], 3)) == "[x1^2 - x2]"
    for labels, want in (("xy", "x*y - 1"), ("t", "t0*t1 - 1"), ("xyz", "xyz0*xyz1 - 1"), ("x1", "x10*x11 - 1"),
                         ("xx", "xx0*xx1 - 1"), ("x,y", "x*y - 1"), (["u", "v"], "u*v - 1")):
        assert str(eta_poly_relations([g, g**-1], 2, labels=labels)) == "[%s]" % want
    for labels in (["u"], ["u", "v", "w"]):
        raises(IndexError, lambda: eta_poly_relations([g, g**-1], 2, labels=labels))
    raises(ValueError, lambda: eta_poly_relations([g, g**-1], 2, labels=""))
    G, G4 = g.parent(), EtaGroup(4)
    assert G(g) == g and g in G and ~g == g**-1 and ~g * g == G.one() == G(1)
    lifted = G4(g)
    assert repr(lifted) == "Eta product of level 4 : (eta_1)^-24 (eta_2)^24" and lifted.degree() == 2
    assert lifted in G4 and lifted not in G and lifted != g and G(lifted) == g
    assert all(x not in G for x in (1, 5, "a", None))
    raises(ValueError, lambda: EtaGroup(3)(g))
    raises(ValueError, lambda: EtaGroup(1)(g))
    h = EtaProduct(4, {2: ZZ(-24), 4: ZZ(24)})
    assert str(h.qexp(5)) == "q^2 + 24*q^4 + O(q^6)"
    raises(ValueError, lambda: h.qexp(1))


def check_iterators():
    # Sage 10.10 returns [] for every nonempty iterator here: it uses the
    # iterator up while validating. The right values are those of the list.
    from sagebrush.sage import Newforms
    for f in (CuspForms(11, 2).gen(0), Newforms(11)[0]):
        want = [-1, 1, -1, -2]
        assert f.coefficients([3, 1, 3, 2]) == want
        assert f.coefficients(iter([3, 1, 3, 2])) == want
        assert f.coefficients(n for n in (3, 1, 3, 2)) == want
        assert f.coefficients(filter(lambda n: n % 2, range(1, 8))) == [1, -1, 1, -2]
        assert f.coefficients(iter([])) == []


def check_truncated_cusp_basis():
    from sagebrush.sage import victor_miller_basis
    # (weight, precision): Sage 10.10's text, then the right one. Sage gives
    # one row more than dim S_k(1): an exact 0, or in weight 0 the constant 1.
    for k, prec, sage, want in [
            (0, 4, "[\n1 + O(q^4)\n]", "[]"),
            (12, 1, "[\n0,\nO(q^1)\n]", "[\nO(q^1)\n]"),
            (24, 0, "[\nO(q^0),\nO(q^0),\nO(q^0)\n]", "[\nO(q^0),\nO(q^0)\n]"),
            (24, 1, "[\n0,\nO(q^1),\nO(q^1)\n]", "[\nO(q^1),\nO(q^1)\n]"),
            (24, 2, "[\n0,\nq + O(q^2),\nO(q^2)\n]", "[\nq + O(q^2),\nO(q^2)\n]"),
            (36, 2, "[\n0,\nq + O(q^2),\nO(q^2),\nO(q^2)\n]", "[\nq + O(q^2),\nO(q^2),\nO(q^2)\n]")]:
        got = str(victor_miller_basis(k, prec, cusp_only=True))
        assert got == want != sage, (k, prec, got)
    # Every row is the truncation of the row at full precision, and there
    # are as many as the dimension.
    for k in range(0, 100, 2):
        for cusp in (False, True):
            full = victor_miller_basis(k, 12, cusp)
            M = (CuspForms if cusp else ModularForms)(1, k).dimension() if k else 1 - cusp
            assert len(full) == M, (k, cusp)
            for prec in range(12):
                rows = victor_miller_basis(k, prec, cusp)
                assert len(rows) == M, (k, prec, cusp)
                assert all(f.prec() == prec and f.padded_list(prec) == g.padded_list(12)[:prec]
                           for f, g in zip(rows, full)), (k, prec, cusp)


def check_eta_relations():
    from sagebrush.sage import EtaGroup, EtaProduct
    from _sage_modular import eta_poly_relations
    h = EtaProduct(4, {2: -24, 4: 24})
    u = EtaProduct(8, {2: 24, 4: -24})
    v = EtaProduct(8, {1: 8, 4: -8})
    a = EtaProduct(10, {1: 3, 2: -1, 5: 1, 10: -3})
    b = EtaProduct(10, {1: -2, 5: -6, 10: 8})
    c = EtaProduct(26, {2: 2, 13: 2, 26: -2, 1: -2})
    d = EtaProduct(26, {2: 4, 13: 2, 26: -4, 1: -2})
    one = EtaGroup(8).one()
    # Sage 10.10 raises TypeError on the first four rows, and on int exponents
    # with a pole, as here in c and d. It gives the last two with ZZ exponents.
    for f, g, degree, want in [
            (h, h, 2, "x1 - x2"),
            (h, h**2, 3, "x1^2 - x2"),
            (u, v, 4, "x2^2 - x1 + 16*x2"),
            (a, b, 4, "x1^2*x2 + 4*x1*x2 - 1"),
            (c, d, 4, "x1^3*x2 - 13*x1^3 - 4*x1^2*x2 - 4*x1*x2 - x2^2 + x2"),
            (v, one, 2, "x2 - 1")]:
        rels = eta_poly_relations([f, g], degree)
        assert len(rels) == 1, (f, g)
        # The relation vanishes far beyond the pole bound that proves it.
        x, y = f.qexp(120), g.qexp(120)
        value = sum(int(z) * x**int(i) * y**int(j) for (i, j), z in rels[0].dict().items())
        assert value == 0 and value.prec() > 60, (f, g, value)
        assert str(rels[0]) == want, (rels, want)
    assert str(eta_poly_relations([one, v], 2)) == "[x1 - 1]"
    assert str(eta_poly_relations([one, one], 3)) == "[x1 - 1, x2 - 1]"
    for pair in ([one, v], [v, v]):
        raises(IndexError, lambda: eta_poly_relations(pair, 2, labels=["a", "b", "c"]))
    # No relation of degree below 3 in each variable (kernel 0 in Sage at
    # relative precision 160), where Sage 10.10 raises TypeError.
    assert eta_poly_relations([EtaProduct(9, {1: -12, 3: 12}), EtaProduct(9, {1: 24, 9: -24})], 3) is None


def check_other_generators():
    """Orbits whose a_2 does not generate the field: facts that do not
    depend on the generator, from Sage 10.10 (fixtures/modular_forms_orbits_sage.json:
    minimal polynomials, traces and norms of a_1..a_13, and tr(a_i a_j) for
    2 <= i, j < 8)."""
    from sagebrush.sage import Newforms
    with open(os.path.join(HERE, "fixtures", "modular_forms_orbits_sage.json")) as stream:
        rows = json.load(stream)
    for n, k, i, sage_polynomial, minpolys, traces, norms, pairing in rows:
        f = Newforms(n, k, names="a")[i]
        K, a, where = f.hecke_eigenvalue_field(), f.coefficients(13), (n, k, i)
        assert K.degree() == sage_polynomial_degree(sage_polynomial), where
        assert [str(x.minpoly()) for x in a] == minpolys, where
        assert [str(x.trace()) for x in a] == traces, where
        assert [str(x.norm()) for x in a] == norms, where
        assert [[str((a[u] * a[v]).trace()) for v in range(2, 8)] for u in range(2, 8)] == pairing, where
        assert K.gen().minpoly().degree() == K.degree(), where
        # multiplicativity, exactly in the field
        assert a[5] == a[1] * a[2] and a[9] == a[1] * a[4] and a[11] == a[2] * a[3], where
    # No a_p for the first six primes generates 512.2.a.g: only the operator
    # that separates the orbits does.
    assert (512, 2) in {(n, k) for n, k, *_ in rows}
    # One such orbit no longer blocks the rational forms of its space.
    fs = Newforms(98, names="a")
    assert fs[0].coefficients(5) == [1, -1, 2, 1, 0]
    assert str(fs[1].coefficients(5)) == "[1, 1, a1, 1, -2*a1]"


def sage_polynomial_degree(text):
    return int(text.split("x^")[1].split()[0])


def check_basis_slices():
    # A slice prints as the basis does; sums are plain lists (Sage 10.10).
    for B in (CuspForms(23).basis(), CuspForms(23).q_expansion_basis(6)):
        assert str(B[:1]) == repr(B[:1]) == "[\nq - q^3 - q^4 + O(q^6)\n]"
        assert str(B[5:]) == "[\n\n]" and B[::-1] == [B[1], B[0]]
        assert str(B[:1] + B[:1]) == "[q - q^3 - q^4 + O(q^6), q - q^3 - q^4 + O(q^6)]"


# pickle.dumps(ModularSymbols(11), 4) and pickle.dumps(ModularSymbols(33).cuspidal_submodule(), 4) at 2636e77f1f,
# before spaces were cached
OLD_SYMBOLS = ("gASVfQAAAAAAAACMDV9zYWdlX21vZHVsYXKUjA5Nb2R1bGFyU3ltYm9sc5STlCmBlH2UKIwHX2dhbW1hMZROjAJfTpRLC4wEX2NoaZROjAJfa5RL"
               "AowFX3NpZ26USwCMD19zYWdlbWF0aF9iYXNpc5SJjARfZGltlE6MBl9wb2x5c5R9lHViLg==")
OLD_SUBSPACE = ("gASV3gAAAAAAAACMDF9zYWdlX21vZHN5bZSMF19Nb2R1bGFyU3ltYm9sc1N1YnNwYWNllJOUKYGUfZQojAJfQZSMDV9zYWdlX21vZHVsYXKU"
                "jA5Nb2R1bGFyU3ltYm9sc5STlCmBlH2UKIwHX2dhbW1hMZROjAJfTpRLIYwEX2NoaZROjAJfa5RLAowFX3NpZ26USwCMD19zYWdlbWF0aF9i"
                "YXNpc5SJjARfZGltlE6MBl9wb2x5c5R9lHVijAZfYmFzaXOUTowFX2tpbmSUjAhjdXNwaWRhbJSMB19uZXdfYXSUSwF1Yi4=")


def check_old_symbols():
    """An old pickle loads, and leaves the cached space of level 1 alone."""
    import pickle
    from sagebrush.sage import ModularSymbols
    M = ModularSymbols(1)
    old = pickle.loads(base64.b64decode(OLD_SYMBOLS))
    assert (M.level(), M.dimension()) == (1, 0) and ModularSymbols(1) is M
    assert old == ModularSymbols(11) and old.hecke_matrix(2) == ModularSymbols(11).hecke_matrix(2)
    assert pickle.loads(pickle.dumps(old)) == old
    C = pickle.loads(base64.b64decode(OLD_SUBSPACE))
    assert C == ModularSymbols(33).cuspidal_submodule() and (C.dimension(), C.sign()) == (6, 0)
    assert ModularSymbols().level() == 1 and ModularSymbols(weight=12).dimension() == 3


def check_duals():
    """The embedded dual pairs perfectly with its subspace, and the Hecke
    action on it is the transpose under the pairing. Rows of the dual kill
    the complement, as T_n moves both apart. In Sage 10.10 the last three
    subspaces have a RuntimeError; the dual exists there too."""
    from sagebrush.sage import ModularSymbols, matrix, QQ
    import _sage_modsym_split as split
    q = lambda rows: matrix(QQ, [[QQ(x.numerator) / x.denominator for x in r] for r in rows])
    checked = 0
    cases = [(N, k, s) for N, k in [(22, 2), (33, 2), (28, 2), (14, 4), (12, 4), (20, 4), (11, 6)] for s in (0, 1, -1)]
    for N, k, s in cases + [(45, 2, 0), (70, 2, 1), (30, 2, 1)]:
        M = ModularSymbols(N, k, s)
        parts = [M.new_submodule()] if N in (45, 70, 30) else [
            M.cuspidal_submodule().old_submodule(), M.cuspidal_submodule().new_submodule(), M.eisenstein_submodule()]
        if s and N not in (45, 70, 30):
            parts += M.decomposition()
        if not s:  # (each in one star eigenspace, of this level or a lower one)
            parts += M.cuspidal_submodule().simple_factors()
        for D in parts:
            if not 0 < D.dimension() < M.dimension():
                continue
            K, B = split._dual_basis(D), q(D._B)
            assert K is not None, (N, k, s, D)
            P = q(K) * B.transpose()
            assert P.det() != 0, (N, k, s, D)
            for n in (2, 3, 5, 6):
                T = D.dual_hecke_matrix(n)
                assert T * P == P * D.hecke_matrix(n).transpose(), (N, k, s, n, D)
                assert q(K) * D.ambient().hecke_matrix(n).transpose() == T * q(K), (N, k, s, n, D)
            checked += 1
    print("embedded duals: %d ok" % checked)


def check_old_pickle():
    import pickle
    from sagebrush.sage import Newforms, QQ
    f = pickle.loads(base64.b64decode(OLD_NEWFORM))
    g = Newforms(37)[1]
    assert f == g and g == f and not (f != g) and f != Newforms(37)[0]
    assert (f[3], f[0], f.coefficients(30), f.qexp(9)) == (g[3], 0, g.coefficients(30), g.qexp(9))
    assert f.hecke_eigenvalue_field() is QQ
    assert pickle.loads(pickle.dumps(f)) == g
    h = Newforms(23, names="a")[0]
    assert pickle.loads(pickle.dumps(h)) == h
    # A nonrational orbit without its field is refused, not misread.
    raises(ValueError, lambda: type(h).__new__(type(h)).__setstate__({"_o": h._o}))


def check_live_basis():
    """A subspace's basis counts while T_4 is built (it was left out, so
    this passed its allowance by the size of the basis)."""
    import sys
    from sagebrush.sage import ModularSymbols
    want = "x^5 - 3*x^4 - 6*x^3 + 10*x^2 + 5*x - 7"  # (Sage 10.10)

    def poly(limit):
        S = ModularSymbols(65, 2, 1, use_cache=False).cuspidal_submodule()
        old = getattr(sys, "_sagebrush_heap_limit", None)
        sys._sagebrush_heap_limit = limit
        try:
            return str(S.hecke_matrix(4).charpoly())
        finally:
            if old is None:
                del sys._sagebrush_heap_limit
            else:
                sys._sagebrush_heap_limit = old
    raises(MemoryError, lambda: poly(4 * 80000))
    assert poly(4 * 120000) == want


def check_deviations():
    """Where Sage 10.10's answer is wrong or missing and the right one is
    known: Sage's (as text), and ours."""
    from sagebrush.sage import DirichletGroup, ModularSymbols, Newforms, QQ, RR
    f, C, M = Newforms(11, names="a")[0], CuspForms(11), ModularSymbols(11, 2, -1)

    def ours(call):
        try:
            return str(call())
        except Exception as e:
            return type(e).__name__
    half5 = QQ(5) / 2
    z = CuspForms(23).gen(0) - CuspForms(23).gen(0)
    E4, M22 = ModularForms(1, 4).gen(0), ModularForms(22, 4)
    late = CuspForms(22, 4).basis()[-1]
    x = M22(E4) + M22(late)
    for sage, call, want in [
        # A form of a higher level that only starts like one of the space;
        # Sage compares to the smaller space's bound.
        ("0", lambda: CuspForms(2, 2)(CuspForms(44, 2).basis()[-1]), "ValueError"),
        ("0", lambda: CuspForms(1, 4)(late), "ValueError"),
        ("1 + 240*q + 2160*q^2 + 6720*q^3 + 17520*q^4 + 30240*q^5 + O(q^6)", lambda: ModularForms(1, 4)(x), "ValueError"),
        ("0", lambda: CuspForms(2, 4)(CuspForms(1, 24).gen(1)), "ValueError"),
        # A newform of a lower level is one of the space's forms too.
        ("TypeError", lambda: CuspForms(22)(f), "q - 2*q^2 - q^3 + 2*q^4 + q^5 + O(q^6)"),
        # A fractional index names no coefficient and no operator; Sage
        # truncates it here, and refuses it in f[5/2] and T(5/2).
        ("[-2]", lambda: f.coefficients(QQ(7) / 3), "TypeError"),
        ("[-2]", lambda: f.coefficients([RR(2.5)]), "TypeError"),
        ("IndexError", lambda: f.coefficients(QQ(1) / 2), "TypeError"),
        ("-2", lambda: f.coefficient(half5), "TypeError"),
        ("[-2]", lambda: C.hecke_matrix(half5), "TypeError"),
        ("[-2]", lambda: M.hecke_matrix(half5), "TypeError"),
        ("[-2]", lambda: M.hecke_matrix(RR(2.5)), "TypeError"),
        # 0 is the zero form, on either side (Sage: 0 == z is True).
        ("False", lambda: z == 0, "True"),
        ("True", lambda: z != 0, "False"),
        ("False", lambda: sum([z]) == 0, "True"),
        ("TypeError", lambda: QQ(0) + z == z, "True"),
        # At level one there is no lower level: every form is new.
        ("NotImplementedError", lambda: CuspForms(1, 24).new_subspace().dimension(), "2"),
        ("NotImplementedError", lambda: ModularForms(1, 12).new_subspace() == ModularForms(1, 12), "True"),
        ("NotImplementedError", lambda: ModularForms(1, 2).new_subspace().dimension(), "0"),
        # The new part of a p-new space: every new form is p-new.
        ("NotImplementedError", lambda: CuspForms(66).new_subspace(2).new_subspace() == CuspForms(66).new_subspace(), "True"),
        # Equality is symmetric: Sage has True for f == C.0 and False here.
        ("False", lambda: C.gen(0) == f, "True"),
        # A cusp form is a modular form: Sage has f in CuspForms(11), and
        # C.0 in ModularForms(11), but not this.
        ("False", lambda: f in ModularForms(11), "True"),
        # Not a prime: Sage has the whole space for p = 66, no lifts being taken from level 1.
        ("9", lambda: CuspForms(66).new_subspace(66).dimension(), "ValueError"),
        ("0", lambda: CuspForms(66).new_subspace(1).dimension(), "ValueError"),
        # A fractional level is a TypeError, as Sage's own Gamma0(23/2).
        ("NotImplementedError", lambda: ModularSymbols(QQ(23) / 2), "TypeError"),
    ]:
        assert ours(call) == want, (sage, want, ours(call))
    # The default precision depends on the space alone; Sage's becomes 20
    # after the first line, as its cached basis has grown.
    S = CuspForms(23)
    assert S.q_expansion_basis(20)[0].prec() == 20 and S.q_expansion_basis()[0].prec() == 6
    # hecke_bound is Sage's value, 15 here, but not a bound for the Hecke
    # algebra: a_1, ..., a_15 have rank 5 on the 6-dimensional M_4(17).
    from sagebrush.sage import matrix
    S = ModularForms(17, 4)
    a = [[x[i] for i in range(1, S.hecke_bound() + 1)] for x in S.q_expansion_basis(18)]
    assert (S.hecke_bound(), S.dimension(), matrix(QQ, a).rank()) == (15, 6, 5)
    # Dimensions of new Eisenstein subspaces against a count of the pairs
    # (a, b) of primitive characters of conductors L, N/L with ab = chi.
    prim = {L: [c for c in DirichletGroup(L) if c.conductor() == L] if L > 1 else [None] for L in range(1, 28)}
    for N in range(3, 28):
        units = [u for u in range(1, N) if __import__("math").gcd(u, N) == 1]

        def table(c):
            # (chi(u) = e^(2 pi i t), as t mod 1)
            return [Fraction(0) if c is None else Fraction(c._exponent(u), c.parent()._lam) % 1 for u in units]
        for chi in DirichletGroup(N):
            if chi.is_trivial():
                continue
            k, want = 3 if chi.is_odd() else 4, table(chi)
            n = sum(all((x + y) % 1 == z for x, y, z in zip(table(a), table(b), want))
                    for L in range(1, N + 1) if N % L == 0 for a in prim[L] for b in prim[N // L])
            assert ModularForms(chi, k).eisenstein_subspace().new_subspace().dimension() == n, (N, chi, n)
            assert ModularForms(chi, k + 1).eisenstein_subspace().new_subspace().dimension() == 0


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
    from sagebrush.sage import Newforms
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


def main():
    check_basis_slices()
    check_old_pickle()
    check_old_symbols()
    check_duals()
    check_other_generators()
    check_eta_relations()
    check_truncated_cusp_basis()
    check_iterators()
    check_eta()
    check_series_ring()
    check_eigenfields()
    check_series()
    check_indices()
    check_slices()
    check_exact_types()
    check_coefficient_requests()
    check_live_basis()
    check_deviations()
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
