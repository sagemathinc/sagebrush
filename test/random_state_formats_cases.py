"""RandomState.get_state(legacy=False)'s dict and set_state's three forms (the dict, the legacy 5-tuple and its first
three items), with their refusals (#6642). The .out is NumPy 2.5.1's (CPython 3.14.9, the pandas oracle's venv):
python3 -I test/random_state_formats_cases.py > test/random_state_formats_cases.out"""
import numpy as np


def t(label, f):
    try:
        print(label, repr(f()))
    except Exception as e:
        print(label, type(e).__name__ + ":", str(e).replace("\n", " "))


r = np.random.RandomState(0)
lg = r.get_state()


def gs():
    s = r.get_state()
    return (s[0], s[1][:2].tolist(), s[2], s[3], s[4], type(s[4]).__name__)


def dict_state(**k):
    return dict({"bit_generator": "MT19937", "state": {"key": lg[1], "pos": lg[2]}}, **k)


def shape(s):
    return (sorted(s), sorted(s["state"]), s["bit_generator"], str(s["state"]["key"].dtype), s["state"]["key"].shape,
            s["state"]["pos"], s["has_gauss"], s["gauss"], [type(s[k]).__name__ for k in ("has_gauss", "gauss")])


t("dict", lambda: shape(r.get_state(legacy=False)))
t("legacy tuple", lambda: (type(lg).__name__, len(lg), [type(v).__name__ for v in lg[2:]], lg[4]))
for legacy in (True, False, 0, None, 1):
    t(f"legacy={legacy!r}", lambda: type(r.get_state(legacy=legacy)).__name__)
t("module legacy=False", lambda: type(np.random.get_state(legacy=False)).__name__)
t("module positional", lambda: type(np.random.get_state(False)).__name__)
r.randn()
t("dict after randn", lambda: shape(r.get_state(legacy=False)))


def replay(state, draw):
    a = draw()
    r.set_state(state)
    return (a == draw()).all()


t("dict restores", lambda: replay(r.get_state(legacy=False), lambda: r.randn(3)))
t("5-tuple restores", lambda: replay(r.get_state(), lambda: r.randn(3)))
t("3-tuple restores", lambda: replay(r.get_state()[:3], lambda: r.rand(3)))
t("list restores", lambda: replay(list(r.get_state()), lambda: r.randn(3)))
r.seed(1)
r.randn()
t("3-tuple drops the gaussian", lambda: (r.set_state(r.get_state()[:3]), gs())[1])
r.seed(1)
r.randn()
t("dict without gaussian", lambda: (r.set_state(dict_state()), gs())[1])
t("dict has_gauss only", lambda: (r.set_state(dict_state(has_gauss=1)), gs())[1])
t("dict gauss only", lambda: (r.set_state(dict_state(gauss=0.5)), gs())[1])
t("dict both", lambda: (r.set_state(dict_state(has_gauss=1, gauss=0.5)), gs(), r.randn())[1:])
t("dict extra key", lambda: (r.set_state(dict_state(foo=1)), gs())[1])
t("dict key list", lambda: (r.set_state({"bit_generator": "MT19937", "state": {"key": list(range(624)), "pos": 3}}), gs())[1])
t("dict np.str_ name", lambda: (r.set_state(dict_state(bit_generator=np.str_("MT19937"))), gs())[1])
t("tuple gaussian", lambda: (r.set_state(lg[:3] + (1, 0.25)), gs(), r.randn())[1:])
t("6-tuple", lambda: (r.set_state(lg + (1,)), gs())[1])
t("pos 3.0", lambda: (r.set_state(("MT19937", lg[1], 3.0)), gs())[1])
t("has_gauss True", lambda: (r.set_state(lg[:3] + (True, 0.5)), gs())[1])
t("has_gauss 1.0", lambda: (r.set_state(lg[:3] + (1.0, 0.5)), gs())[1])
t("gauss 0.0", lambda: (r.set_state(lg[:3] + (1, 0.0)), gs(), r.randn())[1:])
t("long key", lambda: (r.set_state(("MT19937", np.arange(700, dtype=np.uint32), 3)), gs())[1])
# (refusals)
t("4-tuple", lambda: r.set_state(lg[:4]))
t("2-tuple", lambda: r.set_state(lg[:2]))
t("1-tuple", lambda: r.set_state(("MT19937",)))
t("empty tuple", lambda: r.set_state(()))
t("tuple other name", lambda: r.set_state(("PCG64",) + lg[1:]))
t("tuple bytes name", lambda: r.set_state((b"MT19937",) + lg[1:]))
t("tuple int name", lambda: r.set_state((5,) + lg[1:]))
t("dict other name", lambda: r.set_state(dict_state(bit_generator="PCG64")))
t("dict no state", lambda: r.set_state({"bit_generator": "MT19937"}))
t("dict no name", lambda: r.set_state({"state": {"key": lg[1], "pos": lg[2]}}))
t("dict no pos", lambda: r.set_state({"bit_generator": "MT19937", "state": {"key": lg[1]}}))
t("int", lambda: r.set_state(5))
t("str", lambda: r.set_state("MT19937"))
t("short key", lambda: r.set_state(("MT19937", lg[1][:5], 0)))
t("dict short key", lambda: r.set_state({"bit_generator": "MT19937", "state": {"key": lg[1][:5], "pos": 0}}))
t("empty key", lambda: r.set_state(("MT19937", np.zeros(0, np.uint32), 3)))
t("2-d key", lambda: r.set_state(("MT19937", np.zeros((624, 1), np.uint32), 3)))
t("has_gauss None", lambda: r.set_state(lg[:3] + (None, 0.5)))
t("has_gauss str", lambda: r.set_state(lg[:3] + ("x", 0.0)))
t("pos str", lambda: r.set_state(("MT19937", lg[1], "3")))
t("gauss str", lambda: r.set_state(lg[:3] + (1, "x")))
t("gauss bytes", lambda: r.set_state(lg[:3] + (1, b"x")))
t("unchanged by refusals", lambda: gs())
