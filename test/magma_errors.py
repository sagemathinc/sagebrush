"""Every error of Magma mode says by its kind whether a program's catch takes it (test/magma/try-catch.ts runs this).

    _Fault(words, where, ...)     an error that Magma's recorded answers show, in our own words: catch takes it
    _Refusal(words, where, ...)   what Sagebrush doesn't have, or what no record settles: catch never takes it; its
                                  words hold "not supported yet"
    _arg_error(name, words, _Fault)   the first, pointed at the intrinsic

A plain MagmaError is the older form: lib/_magma_try.py decides by its words.  It stays for the sentences that were
there when the kinds came (the baseline: test/magma-errors-baseline.txt, the first 16 hex digits of each one's sha256)
and for words with "not supported yet".  A new sentence needs a kind, so nobody has to know how the words are judged.

A sentence's key is its expression as written; one without a literal, as `why`, also has its file and function.

    python3 test/magma_errors.py --check [DIR]     the places without a kind (JSON); exit 1 if any
    python3 test/magma_errors.py --baseline DIR    the baseline's lines for the files in DIR (only to make it anew)
"""
import ast
import glob
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BASELINE = os.path.join(HERE, "magma-errors-baseline.txt")
REFUSALS = {"_Refusal", "_MMRefusal", "_FFRefusal"}
# (each maker of an error, and which argument its words are)
MAKERS = {"MagmaError": 0, "_Fault": 0, "_fferr": 0, "_zq_error": 1, "_arg_error": 1, **dict.fromkeys(REFUSALS, 0)}
YET = "not supported yet"


def name_of(node):
    return getattr(node, "id", None) or getattr(node, "attr", "")


def sites(directory):
    """(file, line, kind, key, whether the words say "not supported yet") of every error made in _magma*.py."""
    for path in sorted(glob.glob(os.path.join(directory, "_magma*.py"))):
        file = os.path.basename(path)
        with open(path, encoding="utf-8") as f:
            tree = ast.parse(f.read())
        stack = [(tree, "")]
        while stack:
            node, inside = stack.pop()
            if isinstance(node, (ast.FunctionDef, ast.ClassDef)):
                inside += "." + node.name
            stack += [(child, inside) for child in ast.iter_child_nodes(node)]
            maker = name_of(node.func) if isinstance(node, ast.Call) else None
            if maker not in MAKERS or len(node.args) <= MAKERS[maker]:
                continue
            words = node.args[MAKERS[maker]]
            literals = [n.value for n in ast.walk(words) if isinstance(n, ast.Constant) and isinstance(n.value, str)]
            kind = name_of(node.args[2]) if maker == "_arg_error" and len(node.args) > 2 else maker
            for k in node.keywords:
                kind = name_of(k.value) if k.arg == "kind" else kind
            key = ast.unparse(words) if any(len(t) > 3 for t in literals) else "%s:%s:%s" % (file, inside, ast.unparse(words))
            yield file, node.lineno, kind, key, any(YET in t for t in literals)


def digest(kind, key):
    return hashlib.sha256(((kind if kind in REFUSALS else "") + "\0" + key).encode()).hexdigest()[:16]


def check(directory):
    with open(BASELINE, encoding="utf-8") as f:
        known = set(f.read().split())
    wrong = []
    for file, line, kind, key, yet in sites(directory):
        if kind == "_Fault":
            why = "a _Fault that says " + YET if yet else None
        elif yet or digest(kind, key) in known:
            why = None
        elif kind in REFUSALS:
            why = "a refusal that doesn't say " + YET
        else:
            why = "a new sentence without a kind: _Fault if a record shows that Magma gives an error there, else _Refusal"
        if why:
            wrong.append({"at": "lib/%s:%d" % (file, line), "words": key, "why": why})
    return sorted(wrong, key=lambda w: w["at"])


if __name__ == "__main__":
    what = sys.argv[1:2]
    if what == ["--baseline"] and len(sys.argv) == 3:
        print("\n".join(sorted({digest(kind, key) for _, _, kind, key, yet in sites(sys.argv[2]) if kind != "_Fault" and not yet})))
    elif what == ["--check"]:
        found = check(sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "..", "lib"))
        print(json.dumps(found, indent=1))
        sys.exit(1 if found else 0)
    else:
        sys.exit(__doc__)
