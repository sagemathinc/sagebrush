"""_ast, CPython's C module (Python/Python-ast.c), as far as Sagebrush has it: AST and the node classes are ast's own,
so _ast.AST is ast.AST and _ast.Name is ast.Name, as in CPython, without the classes CPython's Lib/ast.py adds over
_ast's for old code (slice, Index, ExtSlice, Suite, AugLoad, AugStore, Param). The PyCF_* compile flags are refused
as ast refuses them: compile() doesn't take them here yet."""
import ast as _ast_py

AST = _ast_py.AST
globals().update((_n, getattr(_ast_py, _n)) for _n in _ast_py._NODES
                 if _n not in {"slice", "Index", "ExtSlice", "Suite", "AugLoad", "AugStore", "Param"})

_NOT_YET = {"PyCF_ONLY_AST", "PyCF_TYPE_COMMENTS", "PyCF_ALLOW_TOP_LEVEL_AWAIT", "PyCF_OPTIMIZED_AST"}


def __getattr__(name):
    if name in _NOT_YET:
        raise NotImplementedError(f"_ast.{name} is not supported yet: Sagebrush's ast has literal_eval and the node "
                                  "classes so far")
    raise AttributeError(f"module '_ast' has no attribute {name!r}")
