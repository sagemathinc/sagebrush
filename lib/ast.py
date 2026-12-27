"""ast, CPython 3.14's (Lib/ast.py and Lib/_ast_unparse.py, PSF License, see cdn/LICENSE-CPython.txt), over the node
classes of CPython's AST.

The nodes are CPython 3.14.10's classes (_ast's names, bases, _fields, _attributes and __match_args__, with 3.14's
repr), built from the tree of Sagebrush's parser (pyparse: CPython 3.14's grammar, so the tree, its positions and its
SyntaxErrors are CPython's). parse is CPython's compile(source, filename, mode, PyCF_ONLY_AST) over a str or bytes source
(PEP 263 coding declarations read) or an AST; literal_eval, dump, walk, the visitors, unparse and the location helpers
are CPython's code. optimize and PyCF_OPTIMIZED_AST change the tree as CPython 3.14's preprocessing does (_preprocess).
Not here yet, refused by name, never something that looks like an answer: type_comments=True, PyCF_ALLOW_TOP_LEVEL_AWAIT
and main.
"""
from _operator import index as _index
from _pyjs_ast import source as _source, tree as _tree

__all__ = ["literal_eval", "AST"]

# CPython 3.14.10's node classes: name -> (base, _fields, _attributes, each field's kind: r required, l a list,
# o optional, c an expr_context)
_NODES = {
    'Add': ('operator', (), (), ''),
    'And': ('boolop', (), (), ''),
    'AnnAssign': ('stmt', ('target', 'annotation', 'value', 'simple'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rror'),
    'Assert': ('stmt', ('test', 'msg'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'ro'),
    'Assign': ('stmt', ('targets', 'value', 'type_comment'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'lro'),
    'AsyncFor': ('stmt', ('target', 'iter', 'body', 'orelse', 'type_comment'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rrllo'),
    'AsyncFunctionDef': ('stmt', ('name', 'args', 'body', 'decorator_list', 'returns', 'type_comment', 'type_params'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rrllool'),
    'AsyncWith': ('stmt', ('items', 'body', 'type_comment'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'llo'),
    'Attribute': ('expr', ('value', 'attr', 'ctx'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rrc'),
    'AugAssign': ('stmt', ('target', 'op', 'value'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rrr'),
    'AugLoad': ('expr_context', (), (), ''),
    'AugStore': ('expr_context', (), (), ''),
    'Await': ('expr', ('value',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'r'),
    'BinOp': ('expr', ('left', 'op', 'right'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rrr'),
    'BitAnd': ('operator', (), (), ''),
    'BitOr': ('operator', (), (), ''),
    'BitXor': ('operator', (), (), ''),
    'BoolOp': ('expr', ('op', 'values'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rl'),
    'Break': ('stmt', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), ''),
    'Call': ('expr', ('func', 'args', 'keywords'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rll'),
    'ClassDef': ('stmt', ('name', 'bases', 'keywords', 'body', 'decorator_list', 'type_params'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rlllll'),
    'Compare': ('expr', ('left', 'ops', 'comparators'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rll'),
    'Constant': ('expr', ('value', 'kind'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'ro'),
    'Continue': ('stmt', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), ''),
    'Del': ('expr_context', (), (), ''),
    'Delete': ('stmt', ('targets',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'l'),
    'Dict': ('expr', ('keys', 'values'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'll'),
    'DictComp': ('expr', ('key', 'value', 'generators'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rrl'),
    'Div': ('operator', (), (), ''),
    'Eq': ('cmpop', (), (), ''),
    'ExceptHandler': ('excepthandler', ('type', 'name', 'body'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'ool'),
    'Expr': ('stmt', ('value',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'r'),
    'Expression': ('mod', ('body',), (), 'r'),
    'ExtSlice': ('slice', (), (), ''),
    'FloorDiv': ('operator', (), (), ''),
    'For': ('stmt', ('target', 'iter', 'body', 'orelse', 'type_comment'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rrllo'),
    'FormattedValue': ('expr', ('value', 'conversion', 'format_spec'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rro'),
    'FunctionDef': ('stmt', ('name', 'args', 'body', 'decorator_list', 'returns', 'type_comment', 'type_params'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rrllool'),
    'FunctionType': ('mod', ('argtypes', 'returns'), (), 'lr'),
    'GeneratorExp': ('expr', ('elt', 'generators'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rl'),
    'Global': ('stmt', ('names',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'l'),
    'Gt': ('cmpop', (), (), ''),
    'GtE': ('cmpop', (), (), ''),
    'If': ('stmt', ('test', 'body', 'orelse'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rll'),
    'IfExp': ('expr', ('test', 'body', 'orelse'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rrr'),
    'Import': ('stmt', ('names',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'l'),
    'ImportFrom': ('stmt', ('module', 'names', 'level'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'olo'),
    'In': ('cmpop', (), (), ''),
    'Index': ('slice', (), (), ''),
    'Interactive': ('mod', ('body',), (), 'l'),
    'Interpolation': ('expr', ('value', 'str', 'conversion', 'format_spec'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rrro'),
    'Invert': ('unaryop', (), (), ''),
    'Is': ('cmpop', (), (), ''),
    'IsNot': ('cmpop', (), (), ''),
    'JoinedStr': ('expr', ('values',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'l'),
    'LShift': ('operator', (), (), ''),
    'Lambda': ('expr', ('args', 'body'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rr'),
    'List': ('expr', ('elts', 'ctx'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'lc'),
    'ListComp': ('expr', ('elt', 'generators'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rl'),
    'Load': ('expr_context', (), (), ''),
    'Lt': ('cmpop', (), (), ''),
    'LtE': ('cmpop', (), (), ''),
    'MatMult': ('operator', (), (), ''),
    'Match': ('stmt', ('subject', 'cases'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rl'),
    'MatchAs': ('pattern', ('pattern', 'name'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'oo'),
    'MatchClass': ('pattern', ('cls', 'patterns', 'kwd_attrs', 'kwd_patterns'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rlll'),
    'MatchMapping': ('pattern', ('keys', 'patterns', 'rest'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'llo'),
    'MatchOr': ('pattern', ('patterns',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'l'),
    'MatchSequence': ('pattern', ('patterns',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'l'),
    'MatchSingleton': ('pattern', ('value',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'r'),
    'MatchStar': ('pattern', ('name',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'o'),
    'MatchValue': ('pattern', ('value',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'r'),
    'Mod': ('operator', (), (), ''),
    'Module': ('mod', ('body', 'type_ignores'), (), 'll'),
    'Mult': ('operator', (), (), ''),
    'Name': ('expr', ('id', 'ctx'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rc'),
    'NamedExpr': ('expr', ('target', 'value'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rr'),
    'Nonlocal': ('stmt', ('names',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'l'),
    'Not': ('unaryop', (), (), ''),
    'NotEq': ('cmpop', (), (), ''),
    'NotIn': ('cmpop', (), (), ''),
    'Or': ('boolop', (), (), ''),
    'Param': ('expr_context', (), (), ''),
    'ParamSpec': ('type_param', ('name', 'default_value'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'ro'),
    'Pass': ('stmt', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), ''),
    'Pow': ('operator', (), (), ''),
    'RShift': ('operator', (), (), ''),
    'Raise': ('stmt', ('exc', 'cause'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'oo'),
    'Return': ('stmt', ('value',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'o'),
    'Set': ('expr', ('elts',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'l'),
    'SetComp': ('expr', ('elt', 'generators'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rl'),
    'Slice': ('expr', ('lower', 'upper', 'step'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'ooo'),
    'Starred': ('expr', ('value', 'ctx'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rc'),
    'Store': ('expr_context', (), (), ''),
    'Sub': ('operator', (), (), ''),
    'Subscript': ('expr', ('value', 'slice', 'ctx'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rrc'),
    'Suite': ('mod', (), (), ''),
    'TemplateStr': ('expr', ('values',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'l'),
    'Try': ('stmt', ('body', 'handlers', 'orelse', 'finalbody'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'llll'),
    'TryStar': ('stmt', ('body', 'handlers', 'orelse', 'finalbody'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'llll'),
    'Tuple': ('expr', ('elts', 'ctx'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'lc'),
    'TypeAlias': ('stmt', ('name', 'type_params', 'value'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rlr'),
    'TypeIgnore': ('type_ignore', ('lineno', 'tag'), (), 'rr'),
    'TypeVar': ('type_param', ('name', 'bound', 'default_value'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'roo'),
    'TypeVarTuple': ('type_param', ('name', 'default_value'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'ro'),
    'UAdd': ('unaryop', (), (), ''),
    'USub': ('unaryop', (), (), ''),
    'UnaryOp': ('expr', ('op', 'operand'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rr'),
    'While': ('stmt', ('test', 'body', 'orelse'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'rll'),
    'With': ('stmt', ('items', 'body', 'type_comment'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'llo'),
    'Yield': ('expr', ('value',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'o'),
    'YieldFrom': ('expr', ('value',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'r'),
    'alias': ('AST', ('name', 'asname'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'ro'),
    'arg': ('AST', ('arg', 'annotation', 'type_comment'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'roo'),
    'arguments': ('AST', ('posonlyargs', 'args', 'vararg', 'kwonlyargs', 'kw_defaults', 'kwarg', 'defaults'), (), 'llollol'),
    'boolop': ('AST', (), (), ''),
    'cmpop': ('AST', (), (), ''),
    'comprehension': ('AST', ('target', 'iter', 'ifs', 'is_async'), (), 'rrlr'),
    'excepthandler': ('AST', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), ''),
    'expr': ('AST', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), ''),
    'expr_context': ('AST', (), (), ''),
    'keyword': ('AST', ('arg', 'value'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), 'or'),
    'match_case': ('AST', ('pattern', 'guard', 'body'), (), 'rol'),
    'mod': ('AST', (), (), ''),
    'operator': ('AST', (), (), ''),
    'pattern': ('AST', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), ''),
    'slice': ('AST', (), (), ''),
    'stmt': ('AST', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), ''),
    'type_ignore': ('AST', (), (), ''),
    'type_param': ('AST', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset'), ''),
    'unaryop': ('AST', (), (), ''),
    'withitem': ('AST', ('context_expr', 'optional_vars'), (), 'ro'),
}


class AST:
    _fields = ()
    _attributes = ()
    _kinds = ""
    __match_args__ = ()

    # (CPython 3.14's ast_type_init: positional arguments in _fields' order, then keywords (one given twice refused,
    # one that is neither a field nor an attribute warned of); a field not given: a list [], an expression's context
    # Load(), an optional one the class's None, a required one warned of and left unset)
    def __init__(self, *args, **kwargs):
        cls = type(self)
        name = cls.__name__
        fields = cls._fields
        if len(args) > len(fields):
            raise TypeError(f"{name} constructor takes at most {len(fields)} positional "
                            f"argument{'' if len(fields) == 1 else 's'}")
        for field, value in zip(fields, args):
            setattr(self, field, value)
        for key, value in kwargs.items():
            if key in fields[:len(args)]:
                raise TypeError(f"{name} got multiple values for argument '{key}'")
            if key not in fields and key not in cls._attributes:
                import warnings
                warnings.warn(f"{name}.__init__ got an unexpected keyword argument '{key}'. Support for arbitrary "
                              "keyword arguments is deprecated and will be removed in Python 3.15.",
                              DeprecationWarning, stacklevel=2)
            setattr(self, key, value)
        for field, kind in zip(fields[len(args):], cls._kinds[len(args):]):
            if field in kwargs:
                continue
            if kind == "l":
                setattr(self, field, [])
            elif kind == "c":
                setattr(self, field, _LOAD)
            elif kind == "r":
                import warnings
                warnings.warn(f"{name}.__init__ missing 1 required positional argument: '{field}'. This will become "
                              "an error in Python 3.15.", DeprecationWarning, stacklevel=2)

    # (CPython 3.14's ast_repr_max_depth: the fields in order, three levels deep, a list of more than two shown by
    # its first and last)
    def __repr__(self):
        return _repr(self, 3)


def _repr(node, depth):
    name = type(node).__name__
    if depth <= 0:
        return f"{name}(...)"
    if not node._fields:
        return f"{name}()"
    parts = []
    for field in node._fields:
        value = getattr(node, field)
        if isinstance(value, (list, tuple)):
            r = _repr_list(value, depth)
        elif isinstance(value, AST):
            r = _repr(value, depth - 1)
        else:
            r = repr(value)
        parts.append(f"{field}={r}")
    return f"{name}({', '.join(parts)})"


def _repr_list(seq, depth):
    n = len(seq)
    out = []
    for i in range(n):
        if n > 2 and 0 < i < n - 1:
            if i == 1:
                out.append("...")
            continue
        x = seq[i]
        out.append(_repr(x, depth - 1) if isinstance(x, AST) else repr(x))
    return ("[" if isinstance(seq, list) else "(") + ", ".join(out) + ("]" if isinstance(seq, list) else ")")


def _make_classes():
    made = {"AST": AST}
    pending = dict(_NODES)
    while pending:
        for name, (base, fields, attributes, kinds) in list(pending.items()):
            if base not in made:
                continue
            body = {"__module__": "ast", "__qualname__": name, "_fields": fields, "_attributes": attributes,
                    "_kinds": kinds, "__match_args__": fields}
            # (an optional field's default and the optional end positions: the class's None, as CPython's)
            body.update((f, None) for f, k in zip(fields, kinds) if k == "o")
            if "end_lineno" in attributes:
                body["end_lineno"] = body["end_col_offset"] = None
            made[name] = type(name, (made[base],), body)
            del pending[name]
    return made


_CLASSES = _make_classes()
globals().update(_CLASSES)
__all__ += list(_NODES)
AST.__module__ = "ast"
# (the one instance of each context and operator class that every tree shares, parsed or rebuilt, and a node's default
# ctx, as CPython's: a code-analysis tool may compare them by identity; calling Load() still makes a new one)
_SIMPLE_NAMES = {n for n, v in _NODES.items() if v[0] in ("expr_context", "boolop", "operator", "unaryop", "cmpop")}
_SINGLETONS = {n: _CLASSES[n]() for n in _SIMPLE_NAMES}
_LOAD = _SINGLETONS["Load"]


def _build(value):
    # (iteratively: a long chain of operators is as deep as it is long; each node's fields set once all are built)
    root = [value]
    todo = [(root, 0)]
    finish = []
    while todo:
        holder, i = todo.pop()
        v = holder[i]
        if isinstance(v, list):
            v = holder[i] = list(v)
            todo.extend((v, j) for j in range(len(v)))
        elif isinstance(v, tuple):
            name, fields = v
            if name in _SINGLETONS:
                holder[i] = _SINGLETONS[name]
                continue
            cls = _CLASSES[name]
            node = holder[i] = cls.__new__(cls)
            keys = list(fields)
            vals = [fields[k] for k in keys]
            finish.append((node, keys, vals))
            todo.extend((vals, j) for j in range(len(vals)))
    for node, keys, vals in finish:
        for k, x in zip(keys, vals):
            setattr(node, k, x)
    return root[0]


def _line(source, lineno):
    # (a SyntaxError's text: the line, with its line ending if the source has one after it; lines end as CPython's
    # tokenizer ends them, at \r\n, \n or a lone \r)
    start = 0
    for _ in range(lineno - 1):
        n, r = source.find("\n", start), source.find("\r", start)
        if r >= 0 and (n < 0 or r < n):
            start = r + 2 if source.startswith("\r\n", r) else r + 1
        elif n >= 0:
            start = n + 1
        else:
            return ""
    n, r = source.find("\n", start), source.find("\r", start)
    if r >= 0 and (n < 0 or r < n):
        return source[start:r + 2 if source.startswith("\r\n", r) else r + 1]
    return source[start:] if n < 0 else source[start:n + 1]


def literal_eval(node_or_string):
    """
    Evaluate an expression node or a string containing only a Python
    expression.  The string or node provided may only consist of the following
    Python literal structures: strings, bytes, numbers, tuples, lists, dicts,
    sets, booleans, and None.

    Caution: A complex expression can overflow the C stack and cause a crash.
    """
    if isinstance(node_or_string, str):
        node_or_string = parse(node_or_string.lstrip(" \t"), mode='eval')
    if isinstance(node_or_string, Expression):
        node_or_string = node_or_string.body
    def _raise_malformed_node(node):
        msg = "malformed node or string"
        if lno := getattr(node, 'lineno', None):
            msg += f' on line {lno}'
        raise ValueError(msg + f': {node!r}')
    def _convert_num(node):
        if not isinstance(node, Constant) or type(node.value) not in (int, float, complex):
            _raise_malformed_node(node)
        return node.value
    def _convert_signed_num(node):
        if isinstance(node, UnaryOp) and isinstance(node.op, (UAdd, USub)):
            operand = _convert_num(node.operand)
            if isinstance(node.op, UAdd):
                return + operand
            else:
                return - operand
        return _convert_num(node)
    def _convert(node):
        if isinstance(node, Constant):
            return node.value
        elif isinstance(node, Tuple):
            return tuple(map(_convert, node.elts))
        elif isinstance(node, List):
            return list(map(_convert, node.elts))
        elif isinstance(node, Set):
            return set(map(_convert, node.elts))
        elif (isinstance(node, Call) and isinstance(node.func, Name) and
              node.func.id == 'set' and node.args == node.keywords == []):
            return set()
        elif isinstance(node, Dict):
            if len(node.keys) != len(node.values):
                _raise_malformed_node(node)
            return dict(zip(map(_convert, node.keys),
                            map(_convert, node.values)))
        elif isinstance(node, BinOp) and isinstance(node.op, (Add, Sub)):
            left = _convert_signed_num(node.left)
            right = _convert_num(node.right)
            if isinstance(left, (int, float)) and isinstance(right, complex):
                if isinstance(node.op, Add):
                    return left + right
                else:
                    return left - right
        return _convert_signed_num(node)
    return _convert(node_or_string)


# (the mode's tree class, for an AST given to parse)
_MODE_NODES = {"exec": "Module", "eval": "Expression", "single": "Interactive", "func_type": "FunctionType"}


def parse(source, filename='<unknown>', mode='exec', *,
          type_comments=False, feature_version=None, optimize=-1):
    """
    Parse the source into an AST node.
    Equivalent to compile(source, filename, mode, PyCF_ONLY_AST).
    Pass type_comments=True to get back type comments where the syntax allows.
    """
    # (CPython's parse is compile(source, filename, mode, PyCF_ONLY_AST, ...); this is that compile, in the order
    # its checks run: feature_version, the filename, the mode's type, optimize, the mode, the source's type)
    optimized = bool(optimize > 0)
    type_comments = bool(type_comments)
    if feature_version is None:
        feature_version = -1
    elif isinstance(feature_version, tuple):
        major, minor = feature_version  # Should be a 2-tuple.
        if major != 3:
            raise ValueError(f"Unsupported major version: {major}")
        feature_version = minor
    return _compile_tree(source, filename, mode, type_comments, feature_version, optimize, optimized)


def _compile_tree(source, filename, mode, type_comments, feature_version, optimize, optimized, future=0, dont_imply_dedent=False):
    """compile(source, filename, mode, PyCF_ONLY_AST | ...): optimized, PyCF_OPTIMIZED_AST's own bit; future, the
    __future__ features' CO_ flags."""
    # (os.fspath only for a bytes or path-like filename: a str, or one of a subclass, is its own, and importing os's
    # lazy half here would make it part of every start that calls literal_eval; the bytes themselves, whatever a
    # subclass's methods say)
    if not issubclass(type(filename), str):
        import os
        filename = os.fspath(filename)
        if issubclass(type(filename), bytes):
            filename = bytes.decode(filename, "utf-8", "surrogateescape")
    if str.__contains__(filename, "\0"):
        raise ValueError("embedded null character")
    if not issubclass(type(mode), str):
        raise TypeError(f"compile() argument 'mode' must be str, not {'None' if mode is None else type(mode).__name__}")
    mode = str.encode(mode, "utf-8").decode("utf-8")  # (a lone surrogate's UnicodeEncodeError)
    if "\0" in mode:
        raise ValueError("embedded null character")
    optimize = _index(optimize)
    feature_version = _index(feature_version)
    if not -0x80000000 <= feature_version <= 0x7FFFFFFF:
        raise OverflowError("Python int too large to convert to C int")
    if not -1 <= optimize <= 2:
        raise ValueError("compile(): invalid optimize value")
    if mode not in _MODE_NODES:
        raise ValueError("compile() mode must be 'exec', 'eval', 'single' or 'func_type'")
    if not isinstance(source, (str, AST)):
        try:
            view = memoryview(source)
            if not view.c_contiguous:
                raise TypeError
            source = bytes(view)
        except (TypeError, ValueError):  # (a released view's too)
            raise TypeError("compile() arg 1 must be a string, bytes or AST object") from None
    if isinstance(source, AST):
        want = _MODE_NODES[mode]
        if not isinstance(source, _CLASSES[want]):
            raise TypeError(f"expected {want} node, got {type(source).__name__}")
        # (as CPython's compile: the tree converted (its types, required fields and positions), validated, and given
        # back as new nodes, so the result never shares a node with the tree given)
        return _preprocess(_rebuild(source), optimize, optimized, future)
    if type_comments:
        raise NotImplementedError("ast.parse's type_comments=True is not supported yet")
    if isinstance(source, bytes):
        # (compile()'s own reading of bytes, a coding declaration's; a BOM is no part of the text)
        try:
            source = _source(source, str.__str__(filename)).removeprefix("\ufeff")
        except SyntaxError as e:
            _name_file(e, filename)
            raise
    else:
        # (a str: its UTF-8 first, a lone surrogate's UnicodeEncodeError; then a NUL refused; a BOM is a character
        # like another, never skipped, as CPython's tokenizer reads a str's; a str subclass's own characters, whatever
        # its methods say)
        source = str.encode(source, "utf-8").decode("utf-8")
        if "\0" in source:
            raise SyntaxError("source code string cannot contain null bytes")
    if source.startswith("﻿"):
        raise SyntaxError("invalid non-printable character U+FEFF", (filename, 1, 1, _line(source, 1).rstrip("\r\n"), 1, 1))
    # (exec mode's tokenizer ends the last line with a newline, as CPython's and Sagebrush's compile do: a SyntaxError's
    # text on it ends with one too)
    if mode == "exec" and not source.endswith("\n"):
        source += "\n"
    # (the parser applies sys.get_int_max_str_digits() to a decimal int literal as it reads it, as CPython's does)
    barry = future & _CO_FUTURE_BARRY_AS_BDFL != 0
    if type(filename) is str:
        tree = _build(_tree(source, filename, mode, feature_version, barry, dont_imply_dedent))
        return _preprocess(tree, optimize, optimized, future) if optimized or optimize >= 2 else tree
    try:
        tree = _build(_tree(source, str.__str__(filename), mode, feature_version, barry, dont_imply_dedent))
        return _preprocess(tree, optimize, optimized, future) if optimized or optimize >= 2 else tree
    except SyntaxError as e:
        _name_file(e, filename)
        raise


_CO_FUTURE_BARRY_AS_BDFL = 0x400000
_CO_FUTURE_ANNOTATIONS = 0x1000000
_ANNOTATION = {"arg": "annotation", "FunctionDef": "returns", "AsyncFunctionDef": "returns", "AnnAssign": "annotation"}


def _preprocess(tree, optimize, optimized, future):
    """CPython 3.14's preprocessing of a tree: at optimize 2 the docstrings go; with PyCF_OPTIMIZED_AST __debug__ is a
    constant, a % format of a literal and a tuple is an f-string's node, and a match pattern's signed or complex number is
    one constant. (Iteratively, as _build.)"""
    if type(tree) is FunctionType:
        return tree
    if not future & _CO_FUTURE_ANNOTATIONS and type(tree) in (Module, Interactive):
        for s in tree.body:
            if type(s) is ImportFrom and s.module == "__future__" and not s.level and any(a.name == "annotations" for a in s.names):
                future |= _CO_FUTURE_ANNOTATIONS
    # (every node before its children; an annotation that is a string's text stays as it is written)
    order = [tree]
    for node in order:
        kept = _ANNOTATION.get(type(node).__name__) if future & _CO_FUTURE_ANNOTATIONS else None
        for name in node._fields:
            v = getattr(node, name) if name != kept else None
            if isinstance(v, AST):
                order.append(v)
            elif isinstance(v, list):
                order.extend(x for x in v if isinstance(x, AST))
    for node in reversed(order):
        if optimized:
            kept = _ANNOTATION.get(type(node).__name__) if future & _CO_FUTURE_ANNOTATIONS else None
            for name in node._fields:
                v = getattr(node, name) if name != kept else None
                if isinstance(v, expr):
                    setattr(node, name, _optimized(v, optimize))
                elif isinstance(v, list):
                    v[:] = [_optimized(x, optimize) if isinstance(x, expr) else x for x in v]
            if type(node) is MatchValue:
                node.value = _folded_pattern(node.value)
            elif type(node) is MatchMapping:
                node.keys[:] = [_folded_pattern(k) for k in node.keys]
        if optimize >= 2 and type(node) in (Module, FunctionDef, AsyncFunctionDef, ClassDef) and _is_docstring(node.body):
            doc = node.body.pop(0)
            if not node.body:
                # (as long as the word pass, CPython's)
                node.body.append(Pass(lineno=doc.lineno, col_offset=doc.col_offset, end_lineno=doc.lineno, end_col_offset=doc.col_offset + 4))
            elif _is_docstring(node.body):
                # (the string that is first now is no docstring)
                text = node.body[0].value
                node.body[0].value = copy_location(JoinedStr([text]), node.body[0])
    return tree


def _is_docstring(body):
    return bool(body) and type(body[0]) is Expr and type(body[0].value) is Constant and type(body[0].value.value) is str


def _optimized(e, optimize):
    if type(e) is Name:
        if e.id == "__debug__" and type(e.ctx) is Load:
            return copy_location(Constant(optimize <= 0), e)
    elif type(e) is BinOp and type(e.op) is Mod and type(e.left) is Constant and type(e.left.value) is str \
            and type(e.right) is Tuple and not any(type(x) is Starred for x in e.right.elts):
        values = _format_values(e.left.value, e.right.elts)
        if values is not None:
            return copy_location(JoinedStr(values), e)
    return e


def _format_values(fmt, args):
    """The f-string's values of fmt % args, or None: only %s, %r and %a, their width and precision of two digits at most,
    as many as the arguments."""
    values, n, i, end = [], 0, 0, len(fmt)

    def nowhere(text):
        return Constant(text, lineno=-1, col_offset=-1, end_lineno=-1, end_col_offset=-1)

    def digits(i):
        j = i
        while j < end and fmt[j] in "0123456789":
            j += 1
        return fmt[i:j], j
    while True:
        text = ""
        while i < end:
            j = fmt.find("%", i)
            if j < 0:
                j = end
            text += fmt[i:j]
            i = j
            if fmt[i:i + 2] != "%%":
                break
            text += "%"
            i += 2
        if text:
            values.append(nowhere(text))
        if i >= end:
            return values if n == len(args) else None
        if n >= len(args):
            return None
        i += 1
        left = False
        while i < end and fmt[i] in "-+ #0":
            left = left or fmt[i] == "-"
            i += 1
        width, i = digits(i)
        precision = None
        if fmt[i:i + 1] == ".":
            precision, i = digits(i + 1)
        if len(width) > 2 or (precision is not None and len(precision) > 2) or i >= end or fmt[i] not in "sra":
            return None
        spec = ("" if left or not width else ">") + width + ("" if precision is None else f".{int(precision or 0)}")
        arg = args[n]
        values.append(copy_location(FormattedValue(arg, ord(fmt[i]), nowhere(spec) if spec else None), arg))
        n += 1
        i += 1


def _folded_pattern(e):
    if type(e) is UnaryOp and type(e.op) is USub and type(e.operand) is Constant:
        return copy_location(Constant(-e.operand.value), e)
    if type(e) is BinOp and type(e.op) in (Add, Sub):
        left, right = _folded_pattern(e.left), e.right
        if type(left) is Constant and type(right) is Constant:
            return copy_location(Constant(left.value + right.value if type(e.op) is Add else left.value - right.value), e)
    return e


def _name_file(e, filename):
    # (the filename given is the SyntaxError's, a str subclass's own object too, wherever the error has one)
    if len(e.args) == 2 and e.args[1][0] is not None:
        e.args = (e.args[0], (filename, *e.args[1][1:]))
    if e.filename is not None:
        e.filename = filename


# (CPython 3.14's ASDL types of each node's fields, in _fields' order: pyparse/vendor/cpython/Python.asdl)
_FIELD_TYPES = {
    'Module': 'stmt type_ignore', 'Interactive': 'stmt', 'Expression': 'expr', 'FunctionType': 'expr expr',
    'FunctionDef': 'identifier arguments stmt expr expr string type_param',
    'AsyncFunctionDef': 'identifier arguments stmt expr expr string type_param',
    'ClassDef': 'identifier expr keyword stmt expr type_param', 'Return': 'expr', 'Delete': 'expr',
    'Assign': 'expr expr string', 'TypeAlias': 'expr type_param expr', 'AugAssign': 'expr operator expr',
    'AnnAssign': 'expr expr expr int', 'For': 'expr expr stmt stmt string', 'AsyncFor': 'expr expr stmt stmt string',
    'While': 'expr stmt stmt', 'If': 'expr stmt stmt', 'With': 'withitem stmt string',
    'AsyncWith': 'withitem stmt string', 'Match': 'expr match_case', 'Raise': 'expr expr',
    'Try': 'stmt excepthandler stmt stmt', 'TryStar': 'stmt excepthandler stmt stmt', 'Assert': 'expr expr',
    'Import': 'alias', 'ImportFrom': 'identifier alias int', 'Global': 'identifier', 'Nonlocal': 'identifier',
    'Expr': 'expr', 'Pass': '', 'Break': '', 'Continue': '', 'BoolOp': 'boolop expr', 'NamedExpr': 'expr expr',
    'BinOp': 'expr operator expr', 'UnaryOp': 'unaryop expr', 'Lambda': 'arguments expr', 'IfExp': 'expr expr expr',
    'Dict': 'expr expr', 'Set': 'expr', 'ListComp': 'expr comprehension', 'SetComp': 'expr comprehension',
    'DictComp': 'expr expr comprehension', 'GeneratorExp': 'expr comprehension', 'Await': 'expr', 'Yield': 'expr',
    'YieldFrom': 'expr', 'Compare': 'expr cmpop expr', 'Call': 'expr expr keyword', 'FormattedValue': 'expr int expr',
    'Interpolation': 'expr constant int expr', 'JoinedStr': 'expr', 'TemplateStr': 'expr',
    'Constant': 'constant string', 'Attribute': 'expr identifier expr_context', 'Subscript': 'expr expr expr_context',
    'Starred': 'expr expr_context', 'Name': 'identifier expr_context', 'List': 'expr expr_context',
    'Tuple': 'expr expr_context', 'Slice': 'expr expr expr', 'Load': '', 'Store': '', 'Del': '', 'And': '', 'Or': '',
    'Add': '', 'Sub': '', 'Mult': '', 'MatMult': '', 'Div': '', 'Mod': '', 'Pow': '', 'LShift': '', 'RShift': '',
    'BitOr': '', 'BitXor': '', 'BitAnd': '', 'FloorDiv': '', 'Invert': '', 'Not': '', 'UAdd': '', 'USub': '',
    'Eq': '', 'NotEq': '', 'Lt': '', 'LtE': '', 'Gt': '', 'GtE': '', 'Is': '', 'IsNot': '', 'In': '', 'NotIn': '',
    'comprehension': 'expr expr expr int', 'ExceptHandler': 'expr identifier stmt',
    'arguments': 'arg arg arg arg expr arg expr', 'arg': 'identifier expr string', 'keyword': 'identifier expr',
    'alias': 'identifier identifier', 'withitem': 'expr expr', 'match_case': 'pattern expr stmt',
    'MatchValue': 'expr', 'MatchSingleton': 'constant', 'MatchSequence': 'pattern',
    'MatchMapping': 'expr pattern identifier', 'MatchClass': 'expr pattern identifier pattern',
    'MatchStar': 'identifier', 'MatchAs': 'pattern identifier', 'MatchOr': 'pattern', 'TypeIgnore': 'int string',
    'TypeVar': 'identifier expr expr', 'ParamSpec': 'identifier expr', 'TypeVarTuple': 'identifier expr',
}

# (the sum types whose nodes carry positions, read before the node's fields; the product types that carry them read
# them after the fields; the simple sums, whose nodes are their class's one instance)
_SUM_ATTRS = {"stmt", "expr", "excepthandler", "pattern", "type_param"}
_PRODUCT_ATTRS = {"arg", "keyword", "alias"}
_SIMPLE = {"expr_context", "boolop", "operator", "unaryop", "cmpop"}
_MISSING = object()


# ---- ast-validate: CPython 3.14's compile of an AST (Python/Python-ast.c's obj2ast, Python/ast.c's validator) ----
def _rebuild(tree):
    """The tree as CPython's compile(tree, ..., PyCF_ONLY_AST) gives it back: converted as obj2ast converts it (a
    TypeError or ValueError for a wrong type, a missing field or position), validated as PyAST_Validate validates it
    (a ValueError, or AnnAssign's TypeError), and built anew (ast2obj): new nodes, only their fields and positions."""
    new = _conv(tree, "mod")
    _Validator().mod(new)
    return new


def _sum_of(name):
    # (the abstract class a node class is a constructor of, or the product class itself)
    base = _NODES[name][0]
    return name if base == "AST" else base


_SUM_MEMBERS = {}
for _n in _FIELD_TYPES:  # (the grammar's order: a class of two kinds is the first of them)
    if _n in _NODES and _NODES[_n][0] != "AST":
        _SUM_MEMBERS.setdefault(_NODES[_n][0], []).append(_n)


def _c_int(v):
    if not -2**31 <= v < 2**31:
        raise OverflowError("Python int too large to convert to C int")
    return v


def _index(v):
    # (compile's integer arguments, as its argument parser reads them)
    if not issubclass(type(v), int):
        import operator
        v = operator.index(v)
    return _c_int(int.__index__(v))


def _int(v):
    # (a C int: True is 1; an int subclass's own value, whatever its methods say)
    if not issubclass(type(v), int):
        raise ValueError(f"invalid integer value: {v!r}")
    return _c_int(int.__index__(v))


def _constant(v):
    bad = _invalid_constant(v)
    if bad is not None:
        raise TypeError(f"got an invalid type in Constant: {type(bad).__name__}")
    return v


def _invalid_constant(v):
    # (the first value a Constant can't hold, inside its tuples and frozensets too, or None)
    if v is None or v is ... or type(v) in (int, float, complex, bool, str, bytes):
        return None
    if type(v) in (tuple, frozenset):
        for x in v:
            bad = _invalid_constant(x)
            if bad is not None:
                return bad
        return None
    return v


def _default_end(obj, owner, attr):
    # (whether obj's end position is the None Sagebrush's own pattern and type parameter classes have)
    if not isinstance(obj, owner) or attr in getattr(obj, "__dict__", ()):
        return False
    for c in type(obj).__mro__:
        if attr in c.__dict__:
            return _CLASSES.get(c.__name__) is c
    return False


def _positions(obj, node, owner):
    # (lineno and col_offset required; end_lineno and end_col_offset optional, lineno's and col_offset's if not given,
    # but a pattern's and a type parameter's required too: CPython's obj2ast)
    required = owner in ("pattern", "type_param")
    got = {}
    for attr in ("lineno", "col_offset", "end_lineno", "end_col_offset"):
        v = getattr(obj, attr, _MISSING)
        if v is None and required and _default_end(obj, _CLASSES[owner], attr):
            v = _MISSING  # (CPython's classes have no such default)
        optional = attr.startswith("end_") and not required
        if v is _MISSING or (v is None and optional):
            if not optional:
                raise TypeError(f'required field "{attr}" missing from {owner}')
            v = got[attr[4:]]
        else:
            v = _int(v)
        got[attr] = v
        setattr(node, attr, v)


def _fields(obj, node, name):
    # (the first required field given as None is returned: its error comes when everything of the node is converted)
    none = None
    _, fields, _, kinds = _NODES[name]
    for field, kind, typ in zip(fields, kinds, _FIELD_TYPES[name].split()):
        v = getattr(obj, field, _MISSING)
        if kind == "l":
            if v is _MISSING:
                v = []
            if not issubclass(type(v), list):
                raise TypeError(f'{name} field "{field}" must be a list, not a {type(v).__name__}')
            v = [_conv(x, typ) for x in list.__iter__(v)]
        elif kind == "o":
            # (an optional int not given is 0: ImportFrom's level)
            v = (0 if typ == "int" else None) if v is _MISSING or v is None else _conv(v, typ)
        else:
            if v is _MISSING:
                raise TypeError(f'required field "{field}" missing from {name}')
            v = _conv(v, typ)
            if v is None and none is None and typ not in _SIMPLE and typ != "constant":
                none = field
        setattr(node, field, v)
    return none


def _required(field, name):
    if field is not None:
        raise ValueError(f"field '{field}' is required for {name}")


def _conv(obj, typ):
    """obj as a value of the ASDL type typ, as CPython's obj2ast_<typ> converts it (None stays None: the field's
    owner decides whether it may be)."""
    if typ == "identifier" or typ == "string":
        # (a string, a type comment or a Constant's kind, may be bytes too)
        if obj is not None and type(obj) is not str and not (typ == "string" and type(obj) is bytes):
            raise TypeError(f"AST {typ} must be of type str")
        return obj
    if typ == "constant":
        # (any object: the validator refuses what a Constant can't hold)
        return obj
    if typ == "int":
        return _int(obj)
    if typ in _SIMPLE:
        for name in _SUM_MEMBERS[typ]:
            if isinstance(obj, _CLASSES[name]):
                return _SINGLETONS[name]
        raise TypeError(f"expected some sort of {typ}, but got {obj!r}")
    if typ in _SUM_MEMBERS:
        if obj is None:
            return None
        # (a sum: its positions first, then the constructor the object is an instance of, then its fields)
        pos = {}
        if typ in _SUM_ATTRS:
            holder = _Holder()
            _positions(obj, holder, typ)
            pos = holder.__dict__
        for name in _SUM_MEMBERS[typ]:
            cls = _CLASSES[name]
            if isinstance(obj, cls):
                node = cls.__new__(cls)
                _required(_fields(obj, node, name), name)
                for k, v in pos.items():
                    setattr(node, k, v)
                return node
        raise TypeError(f"expected some sort of {typ}, but got {obj!r}")
    # (a product: its fields, then its positions if it has them; None is read as an object with none of them)
    cls = _CLASSES[typ]
    node = cls.__new__(cls)
    none = _fields(obj, node, typ)
    if typ in _PRODUCT_ATTRS:
        _positions(obj, node, typ)
    _required(none, typ)
    return node


class _Holder:
    pass


class _Validator:
    """CPython 3.14's PyAST_Validate (Python/ast.c): position ranges, lists without None, the bodies, targets and names that must not
    be empty, each expression's context, constants, the shapes of BoolOp, Dict, Compare, comprehensions and match
    patterns, Raise, Try, arguments' defaults, AnnAssign's simple target, ImportFrom's level and names that spell
    None, True or False. A None in a list of patterns, a pattern's keys or attributes or except handlers is refused too
    (CPython crashes on it)."""

    def mod(self, m):
        name = type(m).__name__
        if name in ("Module", "Interactive"):
            self.stmts(m.body)
        elif name == "Expression":
            self.expr(m.body, "Load")
        elif name == "FunctionType":
            self.exprs(m.argtypes, "Load", False)
            self.expr(m.returns, "Load")

    def positions(self, x):
        line, col, end, end_col = x.lineno, x.col_offset, x.end_lineno, x.end_col_offset
        if line > end:
            raise ValueError(f"AST node line range ({line}, {end}) is not valid")
        if line < 0 and end != line or col < 0 and col != end_col:
            raise ValueError(f"AST node column range ({col}, {end_col}) for line range ({line}, {end}) is not valid")
        if line == end and col > end_col:
            raise ValueError(f"line {line}, column {col}-{end_col} is not a valid range")

    def keywords(self, seq):
        # (CPython's reads no positions of a keyword)
        for kw in seq:
            self.expr(kw.value, "Load")

    def stmts(self, seq):
        for s in seq:
            if s is None:
                raise ValueError("None disallowed in statement list")
            self.stmt(s)

    def body(self, seq, owner):
        if not seq:
            raise ValueError(f"empty body on {owner}")
        self.stmts(seq)

    def exprs(self, seq, ctx, null_ok):
        for e in seq:
            if e is None:
                if not null_ok:
                    raise ValueError("None disallowed in expression list")
                continue
            self.expr(e, ctx)

    def nonempty(self, seq, what, owner):
        if not seq:
            raise ValueError(f"empty {what} on {owner}")

    def name(self, ident):
        if ident in ("None", "True", "False"):
            raise ValueError(f"identifier field can't represent '{ident}' constant")

    def type_params(self, params):
        for p in params:
            if p is None:
                continue
            self.positions(p)
            self.name(p.name)
            k = type(p).__name__
            if k == "TypeVar" and p.bound is not None:
                self.expr(p.bound, "Load")
            if getattr(p, "default_value", None) is not None:
                self.expr(p.default_value, "Load")

    def arguments(self, a):
        for arg in (*a.posonlyargs, *a.args, a.vararg, *a.kwonlyargs, a.kwarg):
            if arg is None:
                continue
            # (CPython's reads no positions of *args and **kwargs)
            if arg is not a.vararg and arg is not a.kwarg:
                self.positions(arg)
            if arg.annotation is not None:
                self.expr(arg.annotation, "Load")
        if len(a.defaults) > len(a.posonlyargs) + len(a.args):
            raise ValueError("more positional defaults than args on arguments")
        if len(a.kw_defaults) != len(a.kwonlyargs):
            raise ValueError("length of kwonlyargs is not the same as kw_defaults on arguments")
        self.exprs(a.defaults, "Load", False)
        self.exprs(a.kw_defaults, "Load", True)

    def comprehensions(self, gens):
        if not gens:
            raise ValueError("comprehension with no generators")
        for g in gens:
            self.expr(g.target, "Store")
            self.expr(g.iter, "Load")
            self.exprs(g.ifs, "Load", False)

    def stmt(self, s):
        self.positions(s)
        k = type(s).__name__
        if k in ("FunctionDef", "AsyncFunctionDef"):
            self.body(s.body, k)
            self.name(s.name)
            self.type_params(s.type_params)
            self.arguments(s.args)
            self.exprs(s.decorator_list, "Load", False)
            if s.returns is not None:
                self.expr(s.returns, "Load")
        elif k == "ClassDef":
            self.body(s.body, k)
            self.name(s.name)
            self.type_params(s.type_params)
            self.exprs(s.bases, "Load", False)
            self.keywords(s.keywords)
            self.exprs(s.decorator_list, "Load", False)
        elif k == "Return":
            if s.value is not None:
                self.expr(s.value, "Load")
        elif k == "Delete":
            self.nonempty(s.targets, "targets", "Delete")
            self.exprs(s.targets, "Del", False)
        elif k == "Assign":
            self.nonempty(s.targets, "targets", "Assign")
            self.exprs(s.targets, "Store", False)
            self.expr(s.value, "Load")
        elif k == "AugAssign":
            self.expr(s.target, "Store")
            self.expr(s.value, "Load")
        elif k == "AnnAssign":
            if s.simple and type(s.target).__name__ != "Name":
                raise TypeError("AnnAssign with simple non-Name target")
            self.expr(s.target, "Store")
            if s.value is not None:
                self.expr(s.value, "Load")
            self.expr(s.annotation, "Load")
        elif k == "TypeAlias":
            if type(s.name).__name__ != "Name":
                raise TypeError("TypeAlias with non-Name name")
            self.expr(s.name, "Store")
            self.type_params(s.type_params)
            self.expr(s.value, "Load")
        elif k in ("For", "AsyncFor"):
            self.expr(s.target, "Store")
            self.expr(s.iter, "Load")
            self.body(s.body, k)
            self.stmts(s.orelse)
        elif k in ("While", "If"):
            self.expr(s.test, "Load")
            self.body(s.body, k)
            self.stmts(s.orelse)
        elif k in ("With", "AsyncWith"):
            self.nonempty(s.items, "items", k)
            for item in s.items:
                self.expr(item.context_expr, "Load")
                if item.optional_vars is not None:
                    self.expr(item.optional_vars, "Store")
            self.body(s.body, k)
        elif k == "Match":
            self.expr(s.subject, "Load")
            self.nonempty(s.cases, "cases", "Match")
            for case in s.cases:
                self.pattern(case.pattern, False)
                if case.guard is not None:
                    self.expr(case.guard, "Load")
                self.body(case.body, "match_case")
        elif k == "Raise":
            if s.exc is not None:
                self.expr(s.exc, "Load")
                if s.cause is not None:
                    self.expr(s.cause, "Load")
            elif s.cause is not None:
                raise ValueError("Raise with cause but no exception")
        elif k in ("Try", "TryStar"):
            self.body(s.body, k)
            if not s.handlers and not s.finalbody:
                raise ValueError(f"{k} has neither except handlers nor finalbody")
            if not s.handlers and s.orelse:
                raise ValueError(f"{k} has orelse but no except handlers")
            for h in s.handlers:
                if h is None:
                    raise ValueError("None disallowed in except handler list")
                # (CPython's reads no positions and no name of an except* handler)
                if k == "Try":
                    self.positions(h)
                if h.type is not None:
                    self.expr(h.type, "Load")
                if k == "Try" and h.name is not None:
                    self.name(h.name)
                self.body(h.body, "ExceptHandler")
            self.stmts(s.finalbody)
            self.stmts(s.orelse)
        elif k == "Assert":
            self.expr(s.test, "Load")
            if s.msg is not None:
                self.expr(s.msg, "Load")
        elif k == "Import":
            self.nonempty(s.names, "names", "Import")
            for a in s.names:
                self.name(a.name)
                if a.asname is not None:
                    self.name(a.asname)
        elif k == "ImportFrom":
            if s.level is not None and s.level < 0:
                raise ValueError("Negative ImportFrom level")
            self.nonempty(s.names, "names", "ImportFrom")
            for a in s.names:
                self.name(a.name)
                if a.asname is not None:
                    self.name(a.asname)
        elif k in ("Global", "Nonlocal"):
            self.nonempty(s.names, "names", k)
        elif k == "Expr":
            self.expr(s.value, "Load")

    def capture(self, ident):
        if ident == "_":
            raise ValueError("can't capture name '_' in patterns")
        self.name(ident)

    def patterns(self, seq, star_ok):
        for p in seq:
            if p is None:
                raise ValueError("None disallowed in pattern list")
            self.pattern(p, star_ok)

    def pattern(self, p, star_ok):
        self.positions(p)
        k = type(p).__name__
        if k == "MatchValue":
            self.pattern_value(p.value)
        elif k == "MatchSingleton":
            if p.value is not None and p.value is not True and p.value is not False:
                raise ValueError("MatchSingleton can only contain True, False and None")
        elif k == "MatchSequence":
            self.patterns(p.patterns, True)
        elif k == "MatchMapping":
            if len(p.keys) != len(p.patterns):
                raise ValueError("MatchMapping doesn't have the same number of keys as patterns")
            if p.rest is not None:
                self.capture(p.rest)
            for key in p.keys:
                if key is None:
                    raise ValueError("None disallowed in expression list")
                # (None, True and False are keys, though not values)
                if type(key).__name__ == "Constant" and (key.value is None or key.value is True or key.value is False):
                    continue
                self.pattern_value(key)
            self.patterns(p.patterns, False)
        elif k == "MatchClass":
            if len(p.kwd_attrs) != len(p.kwd_patterns):
                raise ValueError("MatchClass doesn't have the same number of keyword attributes as patterns")
            self.expr(p.cls, "Load")
            cls = p.cls
            while type(cls).__name__ == "Attribute":
                cls = cls.value
            if type(cls).__name__ != "Name":
                raise ValueError("MatchClass cls field can only contain Name or Attribute nodes.")
            for ident in p.kwd_attrs:
                if ident is None:
                    raise ValueError("None disallowed in identifier list")
                self.name(ident)
            self.patterns(p.patterns, False)
            self.patterns(p.kwd_patterns, False)
        elif k == "MatchStar":
            if not star_ok:
                raise ValueError("can't use MatchStar here")
            if p.name is not None:
                self.capture(p.name)
        elif k == "MatchAs":
            if p.name is not None:
                self.capture(p.name)
                if p.pattern is not None:
                    self.pattern(p.pattern, False)
            elif p.pattern is not None:
                raise ValueError("MatchAs must specify a target name if a pattern is given")
        elif k == "MatchOr":
            if len(p.patterns) < 2:
                raise ValueError("MatchOr requires at least 2 patterns")
            self.patterns(p.patterns, False)

    def pattern_value(self, e):
        # (a literal, a dotted name, -number, or real +- imaginary; an f-string is refused later, by the compiler)
        self.expr(e, "Load")
        k = type(e).__name__
        if k == "Constant":
            if type(e.value) not in (int, float, bytes, complex, str):
                raise ValueError("unexpected constant inside of a literal pattern")
        elif not (k in ("Attribute", "JoinedStr", "TemplateStr") or _is_number(e, (int, float, complex), True, False) or
                  k == "BinOp" and type(e.op).__name__ in ("Add", "Sub") and
                  _is_number(e.left, (int, float), True, True) and _is_number(e.right, (complex,), False, True)):
            raise ValueError("patterns may only match literals and attribute lookups")

    def expr(self, e, ctx):
        self.positions(e)
        k = type(e).__name__
        if k == "Name":
            self.name(e.id)
        actual = getattr(e, "ctx", None) if k in ("Attribute", "Subscript", "Starred", "Name", "List", "Tuple") else None
        if actual is not None:
            have = type(actual).__name__
            if have != ctx:
                raise ValueError(f"expression must have {ctx} context but has {have} instead")
        elif ctx != "Load":
            raise ValueError(f"expression which can't be assigned to in {ctx} context")
        if k == "BoolOp":
            if len(e.values) < 2:
                raise ValueError("BoolOp with less than 2 values")
            self.exprs(e.values, "Load", False)
        elif k == "BinOp":
            self.expr(e.left, "Load")
            self.expr(e.right, "Load")
        elif k == "UnaryOp":
            self.expr(e.operand, "Load")
        elif k == "Lambda":
            self.arguments(e.args)
            self.expr(e.body, "Load")
        elif k == "IfExp":
            self.expr(e.test, "Load")
            self.expr(e.body, "Load")
            self.expr(e.orelse, "Load")
        elif k == "Dict":
            if len(e.keys) != len(e.values):
                raise ValueError("Dict doesn't have the same number of keys as values")
            self.exprs(e.keys, "Load", True)
            self.exprs(e.values, "Load", False)
        elif k == "Set":
            self.exprs(e.elts, "Load", False)
        elif k in ("ListComp", "SetComp", "GeneratorExp"):
            self.comprehensions(e.generators)
            self.expr(e.elt, "Load")
        elif k == "DictComp":
            self.comprehensions(e.generators)
            self.expr(e.key, "Load")
            self.expr(e.value, "Load")
        elif k in ("Yield", "Await", "YieldFrom"):
            if e.value is not None:
                self.expr(e.value, "Load")
        elif k == "Compare":
            if not e.comparators:
                raise ValueError("Compare with no comparators")
            if len(e.comparators) != len(e.ops):
                raise ValueError("Compare has a different number of comparators and operands")
            self.exprs(e.comparators, "Load", False)
            self.expr(e.left, "Load")
        elif k == "Call":
            self.expr(e.func, "Load")
            self.exprs(e.args, "Load", False)
            self.keywords(e.keywords)
        elif k == "Attribute":
            self.expr(e.value, "Load")
        elif k == "Subscript":
            self.expr(e.slice, "Load")
            self.expr(e.value, "Load")
        elif k == "Starred":
            self.expr(e.value, ctx)
        elif k == "Slice":
            for part in (e.lower, e.upper, e.step):
                if part is not None:
                    self.expr(part, "Load")
        elif k in ("List", "Tuple"):
            self.exprs(e.elts, ctx, False)
        elif k == "NamedExpr":
            if type(e.target).__name__ != "Name":
                raise TypeError("NamedExpr target must be a Name")
            self.expr(e.value, "Load")
        elif k in ("FormattedValue", "Interpolation"):
            self.expr(e.value, "Load")
            if e.format_spec is not None:
                self.expr(e.format_spec, "Load")
        elif k in ("JoinedStr", "TemplateStr"):
            self.exprs(e.values, "Load", False)
        elif k == "Constant":
            _constant(e.value)


def _is_number(e, types, minus, plain):
    # (a Constant of one of the types: as it is if plain, under one unary minus if minus)
    if minus and type(e).__name__ == "UnaryOp" and type(e.op).__name__ == "USub":
        e, plain = e.operand, True
    return plain and type(e).__name__ == "Constant" and type(e.value) in types
# ---- end ast-validate ----


def _is_list_field(cls, name):
    # (a field CPython's _field_types types list[...]: a class's own _field_types (one a program defines) if it has
    # one, else the class's kind for it, 'l')
    types = getattr(cls, "_field_types", None)
    if isinstance(types, dict):
        return getattr(types.get(name, object), "__origin__", ...) is list
    for field, kind in zip(cls._fields, getattr(cls, "_kinds", "")):
        if field == name:
            return kind == "l"
    return False


def dump(
    node, annotate_fields=True, include_attributes=False,
    *,
    indent=None, show_empty=False,
):
    """
    Return a formatted dump of the tree in node.  This is mainly useful for
    debugging purposes.  If annotate_fields is true (by default),
    the returned string will show the names and the values for fields.
    If annotate_fields is false, the result string will be more compact by
    omitting unambiguous field names.  Attributes such as line
    numbers and column offsets are not dumped by default.  If this is wanted,
    include_attributes can be set to true.  If indent is a non-negative
    integer or string, then the tree will be pretty-printed with that indent
    level. None (the default) selects the single line representation.
    If show_empty is False, then empty lists and fields that are None
    will be omitted from the output for better readability.
    """
    def _format(node, level=0):
        if indent is not None:
            level += 1
            prefix = '\n' + indent * level
            sep = ',\n' + indent * level
        else:
            prefix = ''
            sep = ', '
        if isinstance(node, AST):
            cls = type(node)
            args = []
            args_buffer = []
            allsimple = True
            keywords = annotate_fields
            for name in node._fields:
                try:
                    value = getattr(node, name)
                except AttributeError:
                    keywords = True
                    continue
                if value is None and getattr(cls, name, ...) is None:
                    keywords = True
                    continue
                if not show_empty:
                    if value == []:
                        if _is_list_field(cls, name):
                            if not keywords:
                                args_buffer.append(repr(value))
                            continue
                    if not keywords:
                        args.extend(args_buffer)
                        args_buffer = []
                value, simple = _format(value, level)
                allsimple = allsimple and simple
                if keywords:
                    args.append('%s=%s' % (name, value))
                else:
                    args.append(value)
            if include_attributes and node._attributes:
                for name in node._attributes:
                    try:
                        value = getattr(node, name)
                    except AttributeError:
                        continue
                    if value is None and getattr(cls, name, ...) is None:
                        continue
                    value, simple = _format(value, level)
                    allsimple = allsimple and simple
                    args.append('%s=%s' % (name, value))
            if allsimple and len(args) <= 3:
                return '%s(%s)' % (node.__class__.__name__, ', '.join(args)), not args
            return '%s(%s%s)' % (node.__class__.__name__, prefix, sep.join(args)), False
        elif isinstance(node, list):
            if not node:
                return '[]', True
            return '[%s%s]' % (prefix, sep.join(_format(x, level)[0] for x in node)), False
        return repr(node), True

    if not isinstance(node, AST):
        raise TypeError('expected AST, got %r' % node.__class__.__name__)
    if indent is not None and not isinstance(indent, str):
        indent = ' ' * indent
    return _format(node)[0]


def copy_location(new_node, old_node):
    """
    Copy source location (`lineno`, `col_offset`, `end_lineno`, and `end_col_offset`
    attributes) from *old_node* to *new_node* if possible, and return *new_node*.
    """
    for attr in 'lineno', 'col_offset', 'end_lineno', 'end_col_offset':
        if attr in old_node._attributes and attr in new_node._attributes:
            value = getattr(old_node, attr, None)
            # end_lineno and end_col_offset are optional attributes, and they
            # should be copied whether the value is None or not.
            if value is not None or (
                hasattr(old_node, attr) and attr.startswith("end_")
            ):
                setattr(new_node, attr, value)
    return new_node


def fix_missing_locations(node):
    """
    When you compile a node tree with compile(), the compiler expects lineno and
    col_offset attributes for every node that supports them.  This is rather
    tedious to fill in for generated nodes, so this helper adds these attributes
    recursively where not already set, by setting them to the values of the
    parent node.  It works recursively starting at *node*.
    """
    def _fix(node, lineno, col_offset, end_lineno, end_col_offset):
        if 'lineno' in node._attributes:
            if not hasattr(node, 'lineno'):
                node.lineno = lineno
            else:
                lineno = node.lineno
        if 'end_lineno' in node._attributes:
            if getattr(node, 'end_lineno', None) is None:
                node.end_lineno = end_lineno
            else:
                end_lineno = node.end_lineno
        if 'col_offset' in node._attributes:
            if not hasattr(node, 'col_offset'):
                node.col_offset = col_offset
            else:
                col_offset = node.col_offset
        if 'end_col_offset' in node._attributes:
            if getattr(node, 'end_col_offset', None) is None:
                node.end_col_offset = end_col_offset
            else:
                end_col_offset = node.end_col_offset
        for child in iter_child_nodes(node):
            _fix(child, lineno, col_offset, end_lineno, end_col_offset)
    _fix(node, 1, 0, 1, 0)
    return node


def increment_lineno(node, n=1):
    """
    Increment the line number and end line number of each node in the tree
    starting at *node* by *n*. This is useful to "move code" to a different
    location in a file.
    """
    for child in walk(node):
        # TypeIgnore is a special case where lineno is not an attribute
        # but rather a field of the node itself.
        if isinstance(child, TypeIgnore):
            child.lineno = getattr(child, 'lineno', 0) + n
            continue

        if 'lineno' in child._attributes:
            child.lineno = getattr(child, 'lineno', 0) + n
        if (
            "end_lineno" in child._attributes
            and (end_lineno := getattr(child, "end_lineno", 0)) is not None
        ):
            child.end_lineno = end_lineno + n
    return node


def iter_fields(node):
    """
    Yield a tuple of ``(fieldname, value)`` for each field in ``node._fields``
    that is present on *node*.
    """
    for field in node._fields:
        try:
            yield field, getattr(node, field)
        except AttributeError:
            pass


def iter_child_nodes(node):
    """
    Yield all direct child nodes of *node*, that is, all fields that are nodes
    and all items of fields that are lists of nodes.
    """
    for name, field in iter_fields(node):
        if isinstance(field, AST):
            yield field
        elif isinstance(field, list):
            for item in field:
                if isinstance(item, AST):
                    yield item


def get_docstring(node, clean=True):
    """
    Return the docstring for the given node or None if no docstring can
    be found.  If the node provided does not have docstrings a TypeError
    will be raised.

    If *clean* is `True`, all tabs are expanded to spaces and any whitespace
    that can be uniformly removed from the second line onwards is removed.
    """
    if not isinstance(node, (AsyncFunctionDef, FunctionDef, ClassDef, Module)):
        raise TypeError("%r can't have docstrings" % node.__class__.__name__)
    if not(node.body and isinstance(node.body[0], Expr)):
        return None
    node = node.body[0].value
    if isinstance(node, Constant) and isinstance(node.value, str):
        text = node.value
    else:
        return None
    if clean:
        import inspect
        text = inspect.cleandoc(text)
    return text


_line_pattern = None
def _splitlines_no_ff(source, maxlines=None):
    """Split a string into lines ignoring form feed and other chars.

    This mimics how the Python parser splits source code.
    """
    global _line_pattern
    if _line_pattern is None:
        # lazily computed to speedup import time of `ast`
        import re
        _line_pattern = re.compile(r"(.*?(?:\r\n|\n|\r|$))")

    lines = []
    for lineno, match in enumerate(_line_pattern.finditer(source), 1):
        if maxlines is not None and lineno > maxlines:
            break
        lines.append(match[0])
    return lines


def _pad_whitespace(source):
    r"""Replace all chars except '\f\t' in a line with spaces."""
    result = ''
    for c in source:
        if c in '\f\t':
            result += c
        else:
            result += ' '
    return result


def get_source_segment(source, node, *, padded=False):
    """Get source code segment of the *source* that generated *node*.

    If some location information (`lineno`, `end_lineno`, `col_offset`,
    or `end_col_offset`) is missing, return None.

    If *padded* is `True`, the first line of a multi-line statement will
    be padded with spaces to match its original position.
    """
    try:
        if node.end_lineno is None or node.end_col_offset is None:
            return None
        lineno = node.lineno - 1
        end_lineno = node.end_lineno - 1
        col_offset = node.col_offset
        end_col_offset = node.end_col_offset
    except AttributeError:
        return None

    lines = _splitlines_no_ff(source, maxlines=end_lineno+1)
    if end_lineno == lineno:
        return lines[lineno].encode()[col_offset:end_col_offset].decode()

    if padded:
        padding = _pad_whitespace(lines[lineno].encode()[:col_offset].decode())
    else:
        padding = ''

    first = padding + lines[lineno].encode()[col_offset:].decode()
    last = lines[end_lineno].encode()[:end_col_offset].decode()
    lines = lines[lineno+1:end_lineno]

    lines.insert(0, first)
    lines.append(last)
    return ''.join(lines)


def walk(node):
    """
    Recursively yield all descendant nodes in the tree starting at *node*
    (including *node* itself), in no specified order.  This is useful if you
    only want to modify nodes in place and don't care about the context.
    """
    from collections import deque
    todo = deque([node])
    while todo:
        node = todo.popleft()
        todo.extend(iter_child_nodes(node))
        yield node


def compare(
    a,
    b,
    /,
    *,
    compare_attributes=False,
):
    """Recursively compares two ASTs.

    compare_attributes affects whether AST attributes are considered
    in the comparison. If compare_attributes is False (default), then
    attributes are ignored. Otherwise they must all be equal. This
    option is useful to check whether the ASTs are structurally equal but
    might differ in whitespace or similar details.
    """

    sentinel = object()  # handle the possibility of a missing attribute/field

    def _compare(a, b):
        # Compare two fields on an AST object, which may themselves be
        # AST objects, lists of AST objects, or primitive ASDL types
        # like identifiers and constants.
        if isinstance(a, AST):
            return compare(
                a,
                b,
                compare_attributes=compare_attributes,
            )
        elif isinstance(a, list):
            # If a field is repeated, then both objects will represent
            # the value as a list.
            if len(a) != len(b):
                return False
            for a_item, b_item in zip(a, b):
                if not _compare(a_item, b_item):
                    return False
            else:
                return True
        else:
            return type(a) is type(b) and a == b

    def _compare_fields(a, b):
        if a._fields != b._fields:
            return False
        for field in a._fields:
            a_field = getattr(a, field, sentinel)
            b_field = getattr(b, field, sentinel)
            if a_field is sentinel and b_field is sentinel:
                # both nodes are missing a field at runtime
                continue
            if a_field is sentinel or b_field is sentinel:
                # one of the node is missing a field
                return False
            if not _compare(a_field, b_field):
                return False
        else:
            return True

    def _compare_attributes(a, b):
        if a._attributes != b._attributes:
            return False
        # Attributes are always ints.
        for attr in a._attributes:
            a_attr = getattr(a, attr, sentinel)
            b_attr = getattr(b, attr, sentinel)
            if a_attr is sentinel and b_attr is sentinel:
                # both nodes are missing an attribute at runtime
                continue
            if a_attr != b_attr:
                return False
        else:
            return True

    if type(a) is not type(b):
        return False
    if not _compare_fields(a, b):
        return False
    if compare_attributes and not _compare_attributes(a, b):
        return False
    return True


class NodeVisitor(object):
    """
    A node visitor base class that walks the abstract syntax tree and calls a
    visitor function for every node found.  This function may return a value
    which is forwarded by the `visit` method.

    This class is meant to be subclassed, with the subclass adding visitor
    methods.

    Per default the visitor functions for the nodes are ``'visit_'`` +
    class name of the node.  So a `TryFinally` node visit function would
    be `visit_TryFinally`.  This behavior can be changed by overriding
    the `visit` method.  If no visitor function exists for a node
    (return value `None`) the `generic_visit` visitor is used instead.

    Don't use the `NodeVisitor` if you want to apply changes to nodes during
    traversing.  For this a special visitor exists (`NodeTransformer`) that
    allows modifications.
    """

    def visit(self, node):
        """Visit a node."""
        method = 'visit_' + node.__class__.__name__
        visitor = getattr(self, method, self.generic_visit)
        return visitor(node)

    def generic_visit(self, node):
        """Called if no explicit visitor function exists for a node."""
        for field, value in iter_fields(node):
            if isinstance(value, list):
                for item in value:
                    if isinstance(item, AST):
                        self.visit(item)
            elif isinstance(value, AST):
                self.visit(value)


class NodeTransformer(NodeVisitor):
    """
    A :class:`NodeVisitor` subclass that walks the abstract syntax tree and
    allows modification of nodes.

    The `NodeTransformer` will walk the AST and use the return value of the
    visitor methods to replace or remove the old node.  If the return value of
    the visitor method is ``None``, the node will be removed from its location,
    otherwise it is replaced with the return value.  The return value may be the
    original node in which case no replacement takes place.

    Here is an example transformer that rewrites all occurrences of name lookups
    (``foo``) to ``data['foo']``::

       class RewriteName(NodeTransformer):

           def visit_Name(self, node):
               return Subscript(
                   value=Name(id='data', ctx=Load()),
                   slice=Constant(value=node.id),
                   ctx=node.ctx
               )

    Keep in mind that if the node you're operating on has child nodes you must
    either transform the child nodes yourself or call the :meth:`generic_visit`
    method for the node first.

    For nodes that were part of a collection of statements (that applies to all
    statement nodes), the visitor may also return a list of nodes rather than
    just a single node.

    Usually you use the transformer like this::

       node = YourTransformer().visit(node)
    """

    def generic_visit(self, node):
        for field, old_value in iter_fields(node):
            if isinstance(old_value, list):
                new_values = []
                for value in old_value:
                    if isinstance(value, AST):
                        value = self.visit(value)
                        if value is None:
                            continue
                        elif not isinstance(value, AST):
                            new_values.extend(value)
                            continue
                    new_values.append(value)
                old_value[:] = new_values
            elif isinstance(old_value, AST):
                new_node = self.visit(old_value)
                if new_node is None:
                    delattr(node, field)
                else:
                    setattr(node, field, new_node)
        return node


def unparse(ast_obj):
    global _Unparser
    try:
        unparser = _Unparser()
    except NameError:
        from _ast_unparse import Unparser as _Unparser
        unparser = _Unparser()
    return unparser.visit(ast_obj)


__all__ += ["parse", "unparse", "dump", "walk", "iter_fields", "iter_child_nodes", "get_docstring",
            "get_source_segment", "fix_missing_locations", "copy_location", "increment_lineno", "NodeVisitor",
            "NodeTransformer", "compare"]


# (compile()'s flag for a tree in place of code)
PyCF_ONLY_AST = 0x400
# (and for that tree as the compiler's first pass leaves it)
PyCF_OPTIMIZED_AST = 0x8000 | PyCF_ONLY_AST

# (CPython's names this module does not have yet: refused when asked for. compile() refuses what the other two
# flags ask, and main's default asks for type comments)
_NOT_YET = {"PyCF_TYPE_COMMENTS", "PyCF_ALLOW_TOP_LEVEL_AWAIT", "main"}


def __getattr__(name):
    if name in _NOT_YET:
        raise NotImplementedError(f"ast.{name} is not supported yet")
    import sys
    raise AttributeError(f"module 'ast' has no attribute '{name}'", name=name, obj=sys.modules[__name__])
