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

# CPython 3.14.10's node classes: name -> (base, _fields, _attributes)
_NODES = {
    'Add': ('operator', (), ()),
    'And': ('boolop', (), ()),
    'AnnAssign': ('stmt', ('target', 'annotation', 'value', 'simple'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Assert': ('stmt', ('test', 'msg'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Assign': ('stmt', ('targets', 'value', 'type_comment'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'AsyncFor': ('stmt', ('target', 'iter', 'body', 'orelse', 'type_comment'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'AsyncFunctionDef': ('stmt', ('name', 'args', 'body', 'decorator_list', 'returns', 'type_comment', 'type_params'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'AsyncWith': ('stmt', ('items', 'body', 'type_comment'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Attribute': ('expr', ('value', 'attr', 'ctx'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'AugAssign': ('stmt', ('target', 'op', 'value'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'AugLoad': ('expr_context', (), ()),
    'AugStore': ('expr_context', (), ()),
    'Await': ('expr', ('value',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'BinOp': ('expr', ('left', 'op', 'right'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'BitAnd': ('operator', (), ()),
    'BitOr': ('operator', (), ()),
    'BitXor': ('operator', (), ()),
    'BoolOp': ('expr', ('op', 'values'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Break': ('stmt', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Call': ('expr', ('func', 'args', 'keywords'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'ClassDef': ('stmt', ('name', 'bases', 'keywords', 'body', 'decorator_list', 'type_params'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Compare': ('expr', ('left', 'ops', 'comparators'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Constant': ('expr', ('value', 'kind'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Continue': ('stmt', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Del': ('expr_context', (), ()),
    'Delete': ('stmt', ('targets',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Dict': ('expr', ('keys', 'values'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'DictComp': ('expr', ('key', 'value', 'generators'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Div': ('operator', (), ()),
    'Eq': ('cmpop', (), ()),
    'ExceptHandler': ('excepthandler', ('type', 'name', 'body'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Expr': ('stmt', ('value',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Expression': ('mod', ('body',), ()),
    'ExtSlice': ('slice', (), ()),
    'FloorDiv': ('operator', (), ()),
    'For': ('stmt', ('target', 'iter', 'body', 'orelse', 'type_comment'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'FormattedValue': ('expr', ('value', 'conversion', 'format_spec'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'FunctionDef': ('stmt', ('name', 'args', 'body', 'decorator_list', 'returns', 'type_comment', 'type_params'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'FunctionType': ('mod', ('argtypes', 'returns'), ()),
    'GeneratorExp': ('expr', ('elt', 'generators'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Global': ('stmt', ('names',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Gt': ('cmpop', (), ()),
    'GtE': ('cmpop', (), ()),
    'If': ('stmt', ('test', 'body', 'orelse'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'IfExp': ('expr', ('test', 'body', 'orelse'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Import': ('stmt', ('names',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'ImportFrom': ('stmt', ('module', 'names', 'level'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'In': ('cmpop', (), ()),
    'Index': ('slice', (), ()),
    'Interactive': ('mod', ('body',), ()),
    'Interpolation': ('expr', ('value', 'str', 'conversion', 'format_spec'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Invert': ('unaryop', (), ()),
    'Is': ('cmpop', (), ()),
    'IsNot': ('cmpop', (), ()),
    'JoinedStr': ('expr', ('values',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'LShift': ('operator', (), ()),
    'Lambda': ('expr', ('args', 'body'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'List': ('expr', ('elts', 'ctx'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'ListComp': ('expr', ('elt', 'generators'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Load': ('expr_context', (), ()),
    'Lt': ('cmpop', (), ()),
    'LtE': ('cmpop', (), ()),
    'MatMult': ('operator', (), ()),
    'Match': ('stmt', ('subject', 'cases'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'MatchAs': ('pattern', ('pattern', 'name'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'MatchClass': ('pattern', ('cls', 'patterns', 'kwd_attrs', 'kwd_patterns'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'MatchMapping': ('pattern', ('keys', 'patterns', 'rest'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'MatchOr': ('pattern', ('patterns',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'MatchSequence': ('pattern', ('patterns',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'MatchSingleton': ('pattern', ('value',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'MatchStar': ('pattern', ('name',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'MatchValue': ('pattern', ('value',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Mod': ('operator', (), ()),
    'Module': ('mod', ('body', 'type_ignores'), ()),
    'Mult': ('operator', (), ()),
    'Name': ('expr', ('id', 'ctx'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'NamedExpr': ('expr', ('target', 'value'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Nonlocal': ('stmt', ('names',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Not': ('unaryop', (), ()),
    'NotEq': ('cmpop', (), ()),
    'NotIn': ('cmpop', (), ()),
    'Or': ('boolop', (), ()),
    'Param': ('expr_context', (), ()),
    'ParamSpec': ('type_param', ('name', 'default_value'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Pass': ('stmt', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Pow': ('operator', (), ()),
    'RShift': ('operator', (), ()),
    'Raise': ('stmt', ('exc', 'cause'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Return': ('stmt', ('value',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Set': ('expr', ('elts',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'SetComp': ('expr', ('elt', 'generators'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Slice': ('expr', ('lower', 'upper', 'step'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Starred': ('expr', ('value', 'ctx'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Store': ('expr_context', (), ()),
    'Sub': ('operator', (), ()),
    'Subscript': ('expr', ('value', 'slice', 'ctx'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Suite': ('mod', (), ()),
    'TemplateStr': ('expr', ('values',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Try': ('stmt', ('body', 'handlers', 'orelse', 'finalbody'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'TryStar': ('stmt', ('body', 'handlers', 'orelse', 'finalbody'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Tuple': ('expr', ('elts', 'ctx'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'TypeAlias': ('stmt', ('name', 'type_params', 'value'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'TypeIgnore': ('type_ignore', ('lineno', 'tag'), ()),
    'TypeVar': ('type_param', ('name', 'bound', 'default_value'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'TypeVarTuple': ('type_param', ('name', 'default_value'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'UAdd': ('unaryop', (), ()),
    'USub': ('unaryop', (), ()),
    'UnaryOp': ('expr', ('op', 'operand'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'While': ('stmt', ('test', 'body', 'orelse'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'With': ('stmt', ('items', 'body', 'type_comment'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'Yield': ('expr', ('value',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'YieldFrom': ('expr', ('value',), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'alias': ('AST', ('name', 'asname'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'arg': ('AST', ('arg', 'annotation', 'type_comment'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'arguments': ('AST', ('posonlyargs', 'args', 'vararg', 'kwonlyargs', 'kw_defaults', 'kwarg', 'defaults'), ()),
    'boolop': ('AST', (), ()),
    'cmpop': ('AST', (), ()),
    'comprehension': ('AST', ('target', 'iter', 'ifs', 'is_async'), ()),
    'excepthandler': ('AST', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'expr': ('AST', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'expr_context': ('AST', (), ()),
    'keyword': ('AST', ('arg', 'value'), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'match_case': ('AST', ('pattern', 'guard', 'body'), ()),
    'mod': ('AST', (), ()),
    'operator': ('AST', (), ()),
    'pattern': ('AST', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'slice': ('AST', (), ()),
    'stmt': ('AST', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'type_ignore': ('AST', (), ()),
    'type_param': ('AST', (), ('lineno', 'col_offset', 'end_lineno', 'end_col_offset')),
    'unaryop': ('AST', (), ()),
    'withitem': ('AST', ('context_expr', 'optional_vars'), ()),
}


class AST:
    _fields = ()
    _attributes = ()

    def __init__(self, *args, **kwargs):
        if len(args) > len(self._fields):
            raise TypeError(f"{type(self).__name__} constructor takes at most "
                            f"{len(self._fields)} positional argument{'' if len(self._fields) == 1 else 's'}")
        for name, value in zip(self._fields, args):
            setattr(self, name, value)
        for name, value in kwargs.items():
            setattr(self, name, value)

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
        for name, (base, fields, attributes) in list(pending.items()):
            if base not in made:
                continue
            made[name] = type(name, (made[base],), {
                "__module__": "ast", "__qualname__": name, "_fields": fields, "_attributes": attributes,
            })
            del pending[name]
    return made


_CLASSES = _make_classes()
globals().update(_CLASSES)
__all__ += list(_NODES)
AST.__module__ = "ast"


def _build(value):
    if isinstance(value, list):
        return [_build(x) for x in value]
    if isinstance(value, tuple):
        name, fields = value
        node = _CLASSES[name].__new__(_CLASSES[name])
        for k, v in fields.items():
            setattr(node, k, _build(v))
        return node
    return value


def _parse_eval(source):
    """ast.parse(source, mode='eval'), as literal_eval calls it."""
    return _build(_tree(source, "<unknown>", "eval"))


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
    raise AttributeError(f"module 'ast' has no attribute {name!r}")
