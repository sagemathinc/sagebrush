"""The larger questions about permutation groups, answered by engine/algo-groups-permutations (lib/_sage_permgroup_engine.py)."""

import json

import numpy as np
import _algos


def _images(perms, n):
    """how many permutations, and their images in a row"""
    for g in perms:
        if len(g) != n:
            raise ValueError(f"a permutation of {len(g)} points, not {n}")
    return len(perms), np.array([x for g in perms for x in g], dtype=np.uint32) if perms and n else None


def ask(what, n, gens, sub=(), g=None, p=0, natural=False):
    """The answer to one of the questions of engine/group/src/ask.rs, as the engine's own replies are: images of the points
    0 .. n-1 as lists, orders as text."""
    gens, sub, element = _images(gens, n), _images(sub, n), _images([] if g is None else [g], n)
    reply = _algos.call("groups", "permutations", [np.frombuffer(what.encode(), dtype=np.uint8), gens[1], sub[1], element[1]],
                        [n, gens[0], sub[0], element[0], p >> 32, p & 0xffffffff, 1 if natural else 0])
    if not isinstance(reply, tuple):
        raise SystemError(f"{what}: the kernel's error {reply}")
    text = reply[0].tobytes().decode()
    if text[0] == "E":
        raise ValueError(text[1:])
    return json.loads(text[1:])
