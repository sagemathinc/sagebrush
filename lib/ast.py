"""ast, as far as Sagebrush has it: CPython 3.14's literal_eval (Lib/ast.py's, copied with its ast.parse call
as _parse_eval; PSF License, see cdn/LICENSE-CPython.txt) over the node classes of CPython's AST.

The nodes are CPython 3.14.10's classes (_ast's names, bases, _fields and _attributes, with 3.14's repr), built from
the tree of Sagebrush's parser (pyparse: CPython 3.14's grammar, so the tree and its SyntaxErrors are CPython's).
literal_eval parses as CPython's ast.parse(source, mode='eval') does. The rest of the module (parse, dump, walk,
NodeVisitor, NodeTransformer, unparse, fix_missing_locations, ...) is not here yet: asking for it raises
NotImplementedError naming it, never something that looks like an answer.
"""
from _pyjs_ast import tree as _tree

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
                    "_kinds": kinds}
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
_LOAD = Load()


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


def _parse_eval(source):
    """ast.parse(source, mode='eval'), as literal_eval calls it: CPython's compile of a str source."""
    # (its UTF-8 first: a lone surrogate's UnicodeEncodeError; then a NUL refused; a BOM is a character like another
    # here, never skipped, as CPython's tokenizer reads a str's)
    source.encode("utf-8")
    if "\0" in source:
        raise SyntaxError("source code string cannot contain null bytes")
    if source.startswith("\ufeff"):
        raise SyntaxError("invalid non-printable character U+FEFF", ("<unknown>", 1, 1, _line(source, 1), 1, 1))
    tree = _build(_tree(source, "<unknown>", "eval"))
    _check_digits(tree, source)
    return tree


def _check_digits(tree, source):
    # (CPython's parser converts a decimal literal under sys.get_int_max_str_digits(): one with more digits is a
    # SyntaxError at its line, offset 0, the first in the source; a hexadecimal, octal or binary one never is)
    import sys
    limit = sys.get_int_max_str_digits()
    if not limit:
        return
    found = []
    todo = [tree]
    while todo:
        node = todo.pop()
        if isinstance(node, list):
            todo.extend(node)
        elif isinstance(node, AST):
            if type(node) is Constant and type(node.value) is int and node.value.bit_length() > 3 * limit:
                found.append(node)
            todo.extend(getattr(node, f, None) for f in node._fields)
    for node in sorted(found, key=lambda n: (n.lineno, n.col_offset)):
        line = _line(source, node.lineno)
        if node.end_lineno != node.lineno:
            continue
        text = line.encode("utf-8")[node.col_offset:node.end_col_offset].decode("utf-8").replace("_", "")
        if text[:2].lower() in ("0x", "0o", "0b"):
            continue
        if len(text) > limit:
            raise SyntaxError(f"Exceeds the limit ({limit} digits) for integer string conversion: value has "
                              f"{len(text)} digits; use sys.set_int_max_str_digits() to increase the limit - "
                              "Consider hexadecimal for huge integer literals to avoid decimal conversion limits.",
                              ("<unknown>", node.lineno, 0, line, node.lineno, 0))


def literal_eval(node_or_string):
    """
    Evaluate an expression node or a string containing only a Python
    expression.  The string or node provided may only consist of the following
    Python literal structures: strings, bytes, numbers, tuples, lists, dicts,
    sets, booleans, and None.

    Caution: A complex expression can overflow the C stack and cause a crash.
    """
    if isinstance(node_or_string, str):
        node_or_string = _parse_eval(node_or_string.lstrip(" \t"))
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


# (CPython's names this module does not have yet: refused when asked for)
_NOT_YET = {
    "parse", "unparse", "dump", "walk", "iter_fields", "iter_child_nodes", "get_docstring", "get_source_segment",
    "fix_missing_locations", "copy_location", "increment_lineno", "NodeVisitor", "NodeTransformer", "compare",
    "PyCF_ONLY_AST", "PyCF_TYPE_COMMENTS", "PyCF_ALLOW_TOP_LEVEL_AWAIT", "PyCF_OPTIMIZED_AST", "main",
}


def __getattr__(name):
    if name in _NOT_YET:
        raise NotImplementedError(f"ast.{name} is not supported yet: Sagebrush's ast has literal_eval and the node "
                                  "classes so far")
    import sys
    raise AttributeError(f"module 'ast' has no attribute '{name}'", name=name, obj=sys.modules[__name__])
