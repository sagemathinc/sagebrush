"""Calls of the permutation group engine (engine/group).

What a group program asks all the time (order, orbits, stabilizers, membership) is in the engine every page loads. The
larger questions are in a module of their own, which is fetched when the first of them is asked: lib/_packs/groups_permutations.py.
A Python package with the native engine has them all in one."""

from _sagebrush_lib._engine import call as _engine

LARGER = frozenset(("sylow", "composition_series", "chief_series", "minimal_normal", "lower_central_series",
                    "upper_central_series", "solvable_radical", "centralizer", "normalizer", "classes", "characters",
                    "class_index", "class_members"))


def _missing(what, e):
    return RuntimeError("The %s of a permutation group needs a part of Sagebrush that is fetched at its first use, and that failed (%s): "
                        "once there is a connection, run this again" % (_WORDS.get(what, what.replace("_", " ")), e))


_WORDS = {"sylow": "Sylow subgroup", "minimal_normal": "minimal normal subgroups", "classes": "conjugacy classes",
          "class_index": "conjugacy classes", "class_members": "conjugacy classes"}


def call(fn, **args):
    larger = [w for w in args.get("what", ()) if w in LARGER] if fn == "perm_group" else ()
    if not larger:
        return _engine(fn, **args)
    try:
        import _algos  # noqa: F401
        from _packs.groups_permutations import ask
    except ModuleNotFoundError:
        return _engine(fn, **args)
    except (ImportError, RuntimeError) as e:
        raise _missing(larger[0], e) from None
    rest = [w for w in args.pop("what") if w not in LARGER]
    out = _engine(fn, what=rest, **args) if rest else {}
    given = {k: args[k] for k in ("sub", "g", "p", "natural") if k in args}
    for w in larger:
        try:
            out[w] = ask(w, args["n"], args["gens"], **given)
        except RuntimeError as e:
            raise _missing(w, e) from None
    return out
