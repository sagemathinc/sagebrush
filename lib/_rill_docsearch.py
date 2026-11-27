"""R mode's functions for the search (sagebrush --search --mode r, the page's
search_docs): the catalog's entries (catalog/r), as JSON entries in the form
of lib/_pyjs_docsearch.py's index.

    sagebrush -m _rill_docsearch --index    (web/build.ts: docs-index-r.json)

R mode's public names are what lib/_rill gives R code: base.py's BUILTINS
and VALUES, and the calls its evaluator runs itself (eval.py); each has an
entry or is in catalog/r/missing.txt (the catalog's gate 2).
"""

import json as _json
import sys as _sys

# the calls lib/_rill/eval.py evaluates itself, not through BUILTINS
SPECIALS = ["<-", "=", "<<-", "(", "{", "&&", "||", "quote"]


def public_names():
    """Every name R code can call or read in Sagebrush's R (the catalog gate)"""
    from _rill import base
    return sorted(set(base.BUILTINS) | set(base.VALUES) | set(SPECIALS))


def build_index():
    """[{name, module, kind, signature, summary, doc, examples, ...}]: the
    catalog's entries, all their fields, `doc` ending with the examples after
    R's prompt >"""
    import _catalog
    out = []
    for e in _catalog.index("r"):
        e = dict(e, module="r")
        e["doc"] = (e.get("doc") or e["summary"]) + _examples_text([(x["code"], x["expected"]) for x in e["examples"]])
        out.append(e)
    return out


def _examples_text(exs):
    """a function's examples as its documentation shows them: each line of
    code after R's prompt "> ", then what it prints"""
    if not exs:
        return ""
    parts = []
    for code, output in exs:
        parts.append("\n".join("> " + line for line in code.split("\n")) + "\n" + output.rstrip("\n"))
    return "\n\nExamples:\n\n" + "\n\n".join(parts)


def main(argv):
    if "--index" in argv:
        print(_json.dumps(build_index(), separators=(",", ":")))
        return 0
    print("usage: sagebrush -m _rill_docsearch --index")
    return 2


if __name__ == "__main__":
    _sys.exit(main(_sys.argv[1:]))
