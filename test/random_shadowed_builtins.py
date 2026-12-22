"""For test/random-shadowed-builtins.test.ts: an isinstance or issubclass in
a module that rebinds a builtin type's name at module level (lib/numpy/random.py's
bytes, numpy.random.bytes) must not use that name for the type: it is the
module's own value there. Prints one line per such use; nothing when there are
none."""
import ast, builtins, sys, pathlib
TYPES = {n for n in dir(builtins) if isinstance(getattr(builtins, n), type)}
bad = []
for f in sys.argv[1:]:
    tree = ast.parse(pathlib.Path(f).read_text(), f)
    shadow = set()
    for node in tree.body:
        targets = node.targets if isinstance(node, ast.Assign) else [node.target] if isinstance(node, (ast.AnnAssign, ast.AugAssign)) else []
        for t in targets:
            for n in ast.walk(t):
                if isinstance(n, ast.Name) and n.id in TYPES:
                    shadow.add(n.id)
        if isinstance(node, (ast.FunctionDef, ast.ClassDef)) and node.name in TYPES:
            shadow.add(node.name)
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            for a in node.names:
                nm = (a.asname or a.name).split(".")[0]
                if nm in TYPES: shadow.add(nm)
    if not shadow: continue
    for n in ast.walk(tree):
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id in ("isinstance", "issubclass") and len(n.args) == 2:
            for m in ast.walk(n.args[1]):
                if isinstance(m, ast.Name) and m.id in shadow:
                    bad.append("%s:%d: %s(..., %s) uses the module's own %s, not the builtin type" % (f, n.lineno, n.func.id, m.id, m.id))
print("\n".join(bad))
