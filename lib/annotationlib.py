"""annotationlib (Python 3.14): a definition's annotations, as values, forward references or strings.

CPython 3.14's Lib/annotationlib.py (PSF License; see cdn/LICENSE-CPython.txt): Format, ForwardRef, the stringifier,
get_annotations, call_annotate_function and their helpers. Without the ast module, a stringifier's expression is its
source text (as ast.unparse writes it); without a function's code object, the fake-globals run CPython makes
FORWARDREF and STRING with is the runtime's (sys._sagebrush_fake_annotate, src/emit.ts annotateFn). Sagebrush's
changes are marked "(Sagebrush: ...)".
"""

import builtins
import enum
import keyword
import sys
import types

__all__ = [
    "Format",
    "ForwardRef",
    "call_annotate_function",
    "call_evaluate_function",
    "get_annotate_from_class_namespace",
    "get_annotations",
    "annotations_to_string",
    "type_repr",
]


class Format(enum.IntEnum):
    VALUE = 1
    VALUE_WITH_FAKE_GLOBALS = 2
    FORWARDREF = 3
    STRING = 4


# (CPython 3.14.10's ForwardRef, its names and _rewrite_star_unpack, ported: Sagebrush's changes are marked)
_sentinel = object()
# Following `NAME_ERROR_MSG` in `ceval_macros.h`:
_NAME_ERROR_MSG = "name '{name:.200}' is not defined"


# Slots shared by ForwardRef and _Stringifier. The __forward__ names must be
# preserved for compatibility with the old typing.ForwardRef class. The remaining
# names are private.
_SLOTS = (
    "__forward_is_argument__",
    "__forward_is_class__",
    "__forward_module__",
    "__weakref__",
    "__arg__",
    "__globals__",
    "__extra_names__",
    "__code__",
    "__ast_node__",
    "__cell__",
    "__owner__",
    "__stringifier_dict__",
    "__resolved_str_cache__",
)



class ForwardRef:
    """Wrapper that holds a forward reference.

    Constructor arguments:
    * arg: a string representing the code to be evaluated.
    * module: the module where the forward reference was created.
      Must be a string, not a module object.
    * owner: The owning object (module, class, or function).
    * is_argument: Does nothing, retained for compatibility.
    * is_class: True if the forward reference was created in class scope.

    """

    # (Sagebrush: no __slots__, here and on _Stringifier: one is turned into the other in place, by __class__
    # assignment, which this runtime makes only between classes whose instances have a __dict__)

    def __init__(
        self,
        arg,
        *,
        module=None,
        owner=None,
        is_argument=True,
        is_class=False,
    ):
        if not isinstance(arg, str):
            raise TypeError(f"Forward reference must be a string -- got {arg!r}")

        self.__arg__ = arg
        self.__forward_is_argument__ = is_argument
        self.__forward_is_class__ = is_class
        self.__forward_module__ = module
        self.__owner__ = owner
        # These are always set to None here but may be non-None if a ForwardRef
        # is created through __class__ assignment on a _Stringifier object.
        self.__globals__ = None
        # This may be either a cell object (for a ForwardRef referring to a single name)
        # or a dict mapping cell names to cell objects (for a ForwardRef containing references
        # to multiple names).
        self.__cell__ = None
        self.__extra_names__ = None
        # These are initially None but serve as a cache and may be set to a non-None
        # value later.
        self.__code__ = None
        self.__ast_node__ = None
        self.__resolved_str_cache__ = None

    def __init_subclass__(cls, /, *args, **kwds):
        raise TypeError("Cannot subclass ForwardRef")

    def evaluate(
        self,
        *,
        globals=None,
        locals=None,
        type_params=None,
        owner=None,
        format=Format.VALUE,
    ):
        """Evaluate the forward reference and return the value.

        If the forward reference cannot be evaluated, raise an exception.
        """
        match format:
            case Format.STRING:
                return self.__resolved_str__
            case Format.VALUE:
                is_forwardref_format = False
            case Format.FORWARDREF:
                is_forwardref_format = True
            case _:
                raise NotImplementedError(format)
        if isinstance(self.__cell__, types.CellType):
            try:
                return self.__cell__.cell_contents
            except ValueError:
                pass
        if owner is None:
            owner = self.__owner__

        if globals is None and self.__forward_module__ is not None:
            globals = getattr(
                sys.modules.get(self.__forward_module__, None), "__dict__", None
            )
        if globals is None:
            globals = self.__globals__
        if globals is None:
            if isinstance(owner, type):
                module_name = getattr(owner, "__module__", None)
                if module_name:
                    module = sys.modules.get(module_name, None)
                    if module:
                        globals = getattr(module, "__dict__", None)
            elif isinstance(owner, types.ModuleType):
                globals = getattr(owner, "__dict__", None)
            elif callable(owner):
                globals = getattr(owner, "__globals__", None)

        # If we pass None to eval() below, the globals of this module are used.
        if globals is None:
            globals = {}

        if type_params is None and owner is not None:
            type_params = getattr(owner, "__type_params__", None)

        if locals is None:
            locals = {}
            if isinstance(owner, type):
                locals.update(vars(owner))
        elif (
            type_params is not None
            or isinstance(self.__cell__, dict)
            or self.__extra_names__
        ):
            # Create a new locals dict if necessary,
            # to avoid mutating the argument.
            locals = dict(locals)

        # "Inject" type parameters into the local namespace
        # (unless they are shadowed by assignments *in* the local namespace),
        # as a way of emulating annotation scopes when calling `eval()`
        if type_params is not None:
            for param in type_params:
                locals.setdefault(param.__name__, param)

        # Similar logic can be used for nonlocals, which should not
        # override locals.
        if isinstance(self.__cell__, dict):
            for cell_name, cell in self.__cell__.items():
                try:
                    cell_value = cell.cell_contents
                except ValueError:
                    pass
                else:
                    locals.setdefault(cell_name, cell_value)

        if self.__extra_names__:
            locals.update(self.__extra_names__)

        arg = self.__forward_arg__
        if arg.isidentifier() and not keyword.iskeyword(arg):
            if arg in locals:
                return locals[arg]
            elif arg in globals:
                return globals[arg]
            elif hasattr(builtins, arg):
                return getattr(builtins, arg)
            elif is_forwardref_format:
                return self
            else:
                # (Sagebrush: NameError doesn't take name= here yet: set after)
                error = NameError(_NAME_ERROR_MSG.format(name=arg))
                error.name = arg
                raise error
        else:
            code = self.__forward_code__
            try:
                # (Sagebrush: globals and locals by position: this runtime's eval doesn't take them by name yet)
                return eval(code, globals, locals)
            except Exception:
                if not is_forwardref_format:
                    raise

            # All variables, in scoping order, should be checked before
            # triggering __missing__ to create a _Stringifier.
            new_locals = _StringifierDict(
                {**builtins.__dict__, **globals, **locals},
                globals=globals,
                owner=owner,
                is_class=self.__forward_is_class__,
                format=format,
            )
            try:
                # (Sagebrush: globals and locals by position)
                result = eval(code, globals, new_locals)
            except Exception:
                return self
            else:
                new_locals.transmogrify(self.__cell__)
                return result

    def _evaluate(self, globalns, localns, type_params=_sentinel, *, recursive_guard):
        import typing
        import warnings

        if type_params is _sentinel:
            typing._deprecation_warning_for_no_type_params_passed(
                "typing.ForwardRef._evaluate"
            )
            type_params = ()
        warnings._deprecated(
            "ForwardRef._evaluate",
            "{name} is a private API and is retained for compatibility, but will be removed"
            " in Python 3.16. Use ForwardRef.evaluate() or typing.evaluate_forward_ref() instead.",
            remove=(3, 16),
        )
        return typing.evaluate_forward_ref(
            self,
            globals=globalns,
            locals=localns,
            type_params=type_params,
            _recursive_guard=recursive_guard,
        )

    @property
    def __forward_arg__(self):
        if self.__arg__ is not None:
            return self.__arg__
        if self.__ast_node__ is not None:
            # (Sagebrush: the node is its text, as ast.unparse writes it)
            self.__arg__ = _unparse(self.__ast_node__)
            return self.__arg__
        raise AssertionError(
            "Attempted to access '__forward_arg__' on an uninitialized ForwardRef"
        )

    @property
    def __resolved_str__(self):
        # __forward_arg__ with any names from __extra_names__ replaced
        # with the type_repr of the value they represent
        if self.__resolved_str_cache__ is None:
            resolved_str = self.__forward_arg__
            names = self.__extra_names__

            if names:
                # (Sagebrush: no ast: each extra name, a unique identifier, replaced in the text, as _ExtraNameFixer
                # replaces its Name node)
                resolved_str = _EXTRA_NAME.sub(
                    lambda m: type_repr(names[m.group(0)]) if m.group(0) in names else m.group(0), resolved_str
                )

            self.__resolved_str_cache__ = resolved_str

        return self.__resolved_str_cache__

    @property
    def __forward_code__(self):
        if self.__code__ is not None:
            return self.__code__
        arg = self.__forward_arg__
        try:
            self.__code__ = compile(_rewrite_star_unpack(arg), "<string>", "eval")
        except SyntaxError:
            raise SyntaxError(f"Forward reference must be an expression -- got {arg!r}")
        return self.__code__

    def __eq__(self, other):
        if not isinstance(other, ForwardRef):
            return NotImplemented
        return (
            self.__forward_arg__ == other.__forward_arg__
            and self.__forward_module__ == other.__forward_module__
            # Use "is" here because we use id() for this in __hash__
            # because dictionaries are not hashable.
            and self.__globals__ is other.__globals__
            and self.__forward_is_class__ == other.__forward_is_class__
            # Two separate cells are always considered unequal in forward refs.
            and (
                {name: id(cell) for name, cell in self.__cell__.items()}
                == {name: id(cell) for name, cell in other.__cell__.items()}
                if isinstance(self.__cell__, dict) and isinstance(other.__cell__, dict)
                else self.__cell__ is other.__cell__
            )
            and self.__owner__ == other.__owner__
            and (
                (tuple(sorted(self.__extra_names__.items())) if self.__extra_names__ else None) ==
                (tuple(sorted(other.__extra_names__.items())) if other.__extra_names__ else None)
            )
        )

    def __hash__(self):
        return hash((
            self.__forward_arg__,
            self.__forward_module__,
            id(self.__globals__),  # dictionaries are not hashable, so hash by identity
            self.__forward_is_class__,
            (  # cells are not hashable as well
                tuple(sorted([(name, id(cell)) for name, cell in self.__cell__.items()]))
                if isinstance(self.__cell__, dict) else id(self.__cell__),
            ),
            self.__owner__,
            tuple(sorted(self.__extra_names__.items())) if self.__extra_names__ else None,
        ))

    def __or__(self, other):
        return types.UnionType[self, other]

    def __ror__(self, other):
        return types.UnionType[other, self]

    def __repr__(self):
        extra = []
        if self.__forward_module__ is not None:
            extra.append(f", module={self.__forward_module__!r}")
        if self.__forward_is_class__:
            extra.append(", is_class=True")
        if self.__owner__ is not None:
            extra.append(f", owner={self.__owner__!r}")
        return f"ForwardRef({self.__resolved_str__!r}{''.join(extra)})"


# (what CPython's class body says; set after the class is made, so its instances keep a __dict__)
ForwardRef.__slots__ = _SLOTS


# (Sagebrush: no ast module: a stringifier's node is a name (a str, as CPython's) or a _Node, its source text as
# ast.unparse writes it and the precedence of its outermost operation (ast's _Precedence values); an operand is
# parenthesized where ast.unparse puts parentheses, when the place it is in needs more than its own)
_P_TUPLE, _P_TEST, _P_CMP, _P_EXPR, _P_FACTOR, _P_ATOM = 2, 4, 8, 9, 15, 18
_INFSTR = "1e" + repr(sys.float_info.max_10_exp + 1)


class _Node:
    __slots__ = ("text", "prec")

    def __init__(self, text, prec=_P_ATOM):
        self.text = text
        self.prec = prec


def _unparse(node, need=_P_TEST):
    if isinstance(node, str):
        return node
    return f"({node.text})" if need > node.prec else node.text


def _items(nodes):
    # (ast.unparse's items_view: one item with a trailing comma)
    if len(nodes) == 1:
        return _unparse(nodes[0]) + ","
    return ", ".join(_unparse(n) for n in nodes)


def _constant(value):
    # (ast.unparse's Constant)
    if isinstance(value, tuple):
        return _Node("(" + (_constant(value[0]).text + "," if len(value) == 1 else ", ".join(_constant(v).text for v in value)) + ")")
    if value is ...:
        return _Node("...")
    if isinstance(value, (float, complex)):
        return _Node(repr(value).replace("inf", _INFSTR).replace("nan", f"({_INFSTR}-{_INFSTR})"))
    return _Node(repr(value))


_Template = type(t"")


# (Sagebrush: CPython's _template_to_ast and ast.unparse of it, as text: a t-string literal of each field's expression
# as written, or, when one is blank or doesn't parse, a call of Template and Interpolation)
def _template_text(template):
    literal = all(part.expression.strip() for part in template.interpolations)
    if literal:
        try:
            for part in template.interpolations:
                # (an expression as a coroutine's, so an await is one too: t'{await f()}', as CPython 3.14.10
                # writes it)
                compile(f"async def _():\n return ({part.expression})\n", "<annotation>", "exec")
        except (SyntaxError, ValueError):
            literal = False
    if not literal:
        args = []
        for part in template:
            if isinstance(part, str):
                args.append(_constant(part).text)
            else:
                fields = (part.value, part.expression, part.conversion, part.format_spec)
                args.append("Interpolation(" + ", ".join(_constant(f).text for f in fields) + ")")
        return f"Template({', '.join(args)})"
    # (as CPython 3.14.10 writes it: the text escaped as repr() escapes it and its braces doubled; each expression
    # exactly as written, after a space when it starts with a brace (t'{ {}}', not the escaped brace '{{'); a format
    # spec's braces doubled (t'{1:{{2}}}'); in the first of ', ", three " and three ' that neither the text nor an
    # expression holds, a single quote only when no expression spans lines: t"{'\n'}", and t\"\"\"...\"\"\" for an
    # expression with both quotes; when each is held, in three ' with the text's ' escaped)
    def pieces(escape_quote=False):
        out = []
        for part in template:
            if isinstance(part, str):
                text = _escape_text(part)
                if escape_quote:
                    text = text.replace("'", "\\'")
                out.append(text.replace("{", "{{").replace("}", "}}"))
            else:
                field = "{" + (" " if part.expression.startswith("{") else "") + part.expression
                if part.conversion:
                    field += "!" + part.conversion
                if part.format_spec:
                    field += ":" + _escape_text(part.format_spec).replace("{", "{{").replace("}", "}}")
                out.append(field + "}")
        return "".join(out)

    held = list(template.strings) + [p.expression for p in template.interpolations] + \
        [p.format_spec for p in template.interpolations]
    multiline = any("\n" in p.expression for p in template.interpolations)
    body = pieces()
    for quote in ("'", '"', 3 * '"', 3 * "'"):
        if multiline and len(quote) == 1:
            continue
        # (a triple quote not right after a quote of its own kind, which would close it early)
        if not any(quote in h for h in held) and not body.endswith(quote[0]):
            return "t" + quote + body + quote
    return "t" + 3 * "'" + pieces(escape_quote=True) + 3 * "'"



def _escape_text(text):
    """A string's text as repr() writes it inside its quotes, no quote escaped: backslashes, line breaks, tabs and
    unprintable characters escaped, any other character as it is."""
    out = []
    for ch in text:
        if ch == "\\":
            out.append("\\\\")
        elif ch.isprintable() or ch in "'\"":
            out.append(ch)
        else:
            out.append(repr(ch)[1:-1])
    return "".join(out)


_EXTRA_NAME = __import__("re").compile(r"\b__annotationlib_name_\d+__\b")


class _Stringifier:
    # Must match the slots on ForwardRef, so we can turn an instance of one into an
    # instance of the other in place.
    # (Sagebrush: no __slots__, as ForwardRef has none)

    def __init__(
        self,
        node,
        globals=None,
        owner=None,
        is_class=False,
        cell=None,
        *,
        stringifier_dict,
        extra_names=None,
    ):
        # Either an AST node or a simple str (for the common case where a ForwardRef
        # represent a single name).
        assert isinstance(node, (_Node, str))
        self.__arg__ = None
        self.__forward_is_argument__ = False
        self.__forward_is_class__ = is_class
        self.__forward_module__ = None
        self.__code__ = None
        self.__ast_node__ = node
        self.__globals__ = globals
        self.__extra_names__ = extra_names
        self.__cell__ = cell
        self.__owner__ = owner
        self.__stringifier_dict__ = stringifier_dict
        self.__resolved_str_cache__ = None  # Needed for ForwardRef

    def __convert_to_ast(self, other):
        if isinstance(other, _Stringifier):
            return other.__ast_node__, other.__extra_names__
        elif type(other) is _Template:
            return _Node(_template_text(other)), None
        elif (
            # In STRING format we don't bother with the create_unique_name() dance;
            # it's better to emit the repr() of the object instead of an opaque name.
            self.__stringifier_dict__.format == Format.STRING
            or other is None
            or type(other) in (str, int, float, bool, complex)
        ):
            return _constant(other), None
        elif type(other) is dict:
            extra_names = {}
            items = []
            for key, value in other.items():
                new_key, new_extra_names = self.__convert_to_ast(key)
                if new_extra_names is not None:
                    extra_names.update(new_extra_names)
                new_value, new_extra_names = self.__convert_to_ast(value)
                if new_extra_names is not None:
                    extra_names.update(new_extra_names)
                items.append(f"{_unparse(new_key)}: {_unparse(new_value)}")
            return _Node("{" + ", ".join(items) + "}"), extra_names
        elif type(other) in (list, tuple, set):
            extra_names = {}
            elts = []
            for elt in other:
                new_elt, new_extra_names = self.__convert_to_ast(elt)
                if new_extra_names is not None:
                    extra_names.update(new_extra_names)
                elts.append(new_elt)
            if type(other) is list:
                return _Node("[" + ", ".join(_unparse(e) for e in elts) + "]"), extra_names
            if type(other) is set:
                return _Node("{" + ", ".join(_unparse(e) for e in elts) + "}" if elts else "{*()}"), extra_names
            return (_Node(_items(elts), _P_TUPLE) if elts else _Node("()")), extra_names
        else:
            name = self.__stringifier_dict__.create_unique_name()
            return name, {name: other}

    def __convert_to_ast_getitem(self, other):
        if isinstance(other, slice):
            extra_names = {}

            def conv(obj):
                if obj is None:
                    return ""
                new_obj, new_extra_names = self.__convert_to_ast(obj)
                if new_extra_names is not None:
                    extra_names.update(new_extra_names)
                return _unparse(new_obj)

            text = conv(other.start) + ":" + conv(other.stop)
            if other.step is not None:
                text += ":" + conv(other.step)
            return _Node(text), extra_names
        else:
            return self.__convert_to_ast(other)

    def __make_new(self, node, extra_names=None):
        new_extra_names = {}
        if self.__extra_names__ is not None:
            new_extra_names.update(self.__extra_names__)
        if extra_names is not None:
            new_extra_names.update(extra_names)
        stringifier = _Stringifier(
            node,
            self.__globals__,
            self.__owner__,
            self.__forward_is_class__,
            stringifier_dict=self.__stringifier_dict__,
            extra_names=new_extra_names or None,
        )
        self.__stringifier_dict__.stringifiers.append(stringifier)
        return stringifier

    # Must implement this since we set __eq__. We hash by identity so that
    # stringifiers in dict keys are kept separate.
    def __hash__(self):
        return id(self)

    def __getitem__(self, other):
        # Special case, to avoid stringifying references to class-scoped variables
        # as '__classdict__["x"]'.
        if self.__ast_node__ == "__classdict__":
            raise KeyError
        if isinstance(other, tuple):
            extra_names = {}
            elts = []
            for elt in other:
                new_elt, new_extra_names = self.__convert_to_ast_getitem(elt)
                if new_extra_names is not None:
                    extra_names.update(new_extra_names)
                elts.append(new_elt)
            # (a non-empty tuple's items without parentheses, as ast.unparse's Subscript)
            index = _items(elts) if elts else "()"
        else:
            other, extra_names = self.__convert_to_ast_getitem(other)
            index = _unparse(other)
        return self.__make_new(_Node(f"{_unparse(self.__ast_node__, _P_ATOM)}[{index}]"), extra_names)

    def __getattr__(self, attr):
        return self.__make_new(_Node(f"{_unparse(self.__ast_node__, _P_ATOM)}.{attr}"))

    def __call__(self, *args, **kwargs):
        extra_names = {}
        ast_args = []
        for arg in args:
            new_arg, new_extra_names = self.__convert_to_ast(arg)
            if new_extra_names is not None:
                extra_names.update(new_extra_names)
            ast_args.append(_unparse(new_arg))
        for key, value in kwargs.items():
            new_value, new_extra_names = self.__convert_to_ast(value)
            if new_extra_names is not None:
                extra_names.update(new_extra_names)
            ast_args.append(f"{key}={_unparse(new_value)}")
        return self.__make_new(_Node(f"{_unparse(self.__ast_node__, _P_ATOM)}({', '.join(ast_args)})"), extra_names)

    def __iter__(self):
        yield self.__make_new(_Node("*" + _unparse(self.__ast_node__, _P_EXPR)))

    def __repr__(self):
        if isinstance(self.__ast_node__, str):
            return self.__ast_node__
        return _unparse(self.__ast_node__)

    def __format__(self, format_spec):
        raise TypeError("Cannot stringify annotation containing string formatting")

    # (Sagebrush: each operator's text and precedence, ast.unparse's; ** binds to the right)
    def _make_binop(op, prec):
        left, right = (prec + 1, prec) if op == "**" else (prec, prec + 1)

        def binop(self, other):
            rhs, extra_names = self.__convert_to_ast(other)
            return self.__make_new(
                _Node(f"{_unparse(self.__ast_node__, left)} {op} {_unparse(rhs, right)}", prec), extra_names
            )

        return binop

    __add__ = _make_binop("+", 13)
    __sub__ = _make_binop("-", 13)
    __mul__ = _make_binop("*", 14)
    __matmul__ = _make_binop("@", 14)
    __truediv__ = _make_binop("/", 14)
    __mod__ = _make_binop("%", 14)
    __lshift__ = _make_binop("<<", 12)
    __rshift__ = _make_binop(">>", 12)
    __or__ = _make_binop("|", 9)
    __xor__ = _make_binop("^", 10)
    __and__ = _make_binop("&", 11)
    __floordiv__ = _make_binop("//", 14)
    __pow__ = _make_binop("**", 16)

    del _make_binop

    def _make_rbinop(op, prec):
        left, right = (prec + 1, prec) if op == "**" else (prec, prec + 1)

        def rbinop(self, other):
            new_other, extra_names = self.__convert_to_ast(other)
            return self.__make_new(
                _Node(f"{_unparse(new_other, left)} {op} {_unparse(self.__ast_node__, right)}", prec), extra_names
            )

        return rbinop

    __radd__ = _make_rbinop("+", 13)
    __rsub__ = _make_rbinop("-", 13)
    __rmul__ = _make_rbinop("*", 14)
    __rmatmul__ = _make_rbinop("@", 14)
    __rtruediv__ = _make_rbinop("/", 14)
    __rmod__ = _make_rbinop("%", 14)
    __rlshift__ = _make_rbinop("<<", 12)
    __rrshift__ = _make_rbinop(">>", 12)
    __ror__ = _make_rbinop("|", 9)
    __rxor__ = _make_rbinop("^", 10)
    __rand__ = _make_rbinop("&", 11)
    __rfloordiv__ = _make_rbinop("//", 14)
    __rpow__ = _make_rbinop("**", 16)

    del _make_rbinop

    def _make_compare(op):
        def compare(self, other):
            rhs, extra_names = self.__convert_to_ast(other)
            return self.__make_new(
                _Node(f"{_unparse(self.__ast_node__, _P_EXPR)} {op} {_unparse(rhs, _P_EXPR)}", _P_CMP),
                extra_names,
            )

        return compare

    __lt__ = _make_compare("<")
    __le__ = _make_compare("<=")
    __eq__ = _make_compare("==")
    __ne__ = _make_compare("!=")
    __gt__ = _make_compare(">")
    __ge__ = _make_compare(">=")

    del _make_compare

    def _make_unary_op(op):
        def unary_op(self):
            return self.__make_new(_Node(op + _unparse(self.__ast_node__, _P_FACTOR), _P_FACTOR))

        return unary_op

    __invert__ = _make_unary_op("~")
    __pos__ = _make_unary_op("+")
    __neg__ = _make_unary_op("-")

    del _make_unary_op


class _StringifierDict(dict):
    def __init__(self, namespace, *, globals=None, owner=None, is_class=False, format):
        super().__init__(namespace)
        self.namespace = namespace
        self.globals = globals
        self.owner = owner
        self.is_class = is_class
        self.stringifiers = []
        self.next_id = 1
        self.format = format

    def __missing__(self, key):
        fwdref = _Stringifier(
            key,
            globals=self.globals,
            owner=self.owner,
            is_class=self.is_class,
            stringifier_dict=self,
        )
        self.stringifiers.append(fwdref)
        return fwdref

    # (Sagebrush: _build_closure's stringifier for a closure's name, which the runtime asks for when the fake-globals
    # run reads one it doesn't evaluate: the cell it stands for kept)
    def _sagebrush_cell_name(self, name, cell):
        fwdref = _Stringifier(
            name,
            cell=cell,
            owner=self.owner,
            globals=self.globals,
            is_class=self.is_class,
            stringifier_dict=self,
        )
        self.stringifiers.append(fwdref)
        return fwdref

    def transmogrify(self, cell_dict):
        for obj in self.stringifiers:
            obj.__class__ = ForwardRef
            obj.__stringifier_dict__ = None  # not needed for ForwardRef
            if isinstance(obj.__ast_node__, str):
                obj.__arg__ = obj.__ast_node__
                obj.__ast_node__ = None
            if cell_dict is not None and obj.__cell__ is None:
                obj.__cell__ = cell_dict

    def create_unique_name(self):
        name = f"__annotationlib_name_{self.next_id}__"
        self.next_id += 1
        return name


def _rewrite_star_unpack(arg):
    """If the given argument annotation expression is a star unpack e.g. `'*Ts'`
       rewrite it to a valid expression.
       """
    if arg.lstrip().startswith("*"):
        return f"({arg},)[0]"  # E.g. (*Ts,)[0] or (*tuple[int, int],)[0]
    else:
        return arg


def type_repr(value):
    """Convert a Python value to a format suitable for use with the STRING format.

    This is intended as a helper for tools that support the STRING format but do
    not have access to the code that originally produced the annotations. It uses
    repr() for most objects.

    """
    # (Sagebrush: a builtin's method bound to an object or a class is a method object here, its __func__ the builtin's
    # descriptor or a function of no module; CPython's is a builtin_function_or_method, whose __qualname__ is its
    # receiver's class's (meth_get__qualname__), spelled as the branch below spells it)
    if isinstance(value, types.MethodType) and (not isinstance(value.__func__, types.FunctionType)
                                                or value.__func__.__module__ in (None, "builtins")):
        bound = value.__self__
        cls = bound if isinstance(bound, type) else type(bound)
        qualname = f"{cls.__qualname__}.{value.__name__}"
        module = cls.__module__
        if module is None or module == "builtins":
            return qualname
        return f"{module}.{qualname}"
    if isinstance(value, (type, types.FunctionType, types.BuiltinFunctionType)):
        module = value.__module__
        if module is None:
            # Built-in methods have __module__ set to None; recover the module
            # from the bound object (the class itself for class-bound methods).
            obj = getattr(value, "__self__", None)
            if obj is not None:
                cls = obj if isinstance(obj, type) else type(obj)
                module = cls.__module__
        if module is None or module == "builtins":
            return value.__qualname__
        return f"{module}.{value.__qualname__}"
    elif isinstance(value, _Template):
        return _template_text(value)
    if value is ...:
        return "..."
    return repr(value)


def annotations_to_string(annotations):
    """Convert an annotation dict containing values to approximately the STRING format.

    Always returns a fresh a dictionary.
    """
    return {
        n: t if isinstance(t, str) else type_repr(t)
        for n, t in annotations.items()
    }


# (Sagebrush: CPython's run of the function's code with fake globals and closure, VALUE_WITH_FAKE_GLOBALS, the
# runtime's: a name it reads that its globals and builtins don't have, the stringifier_dict's __missing__'s; and, a
# compiled __annotate__'s, a closure's name unbound, or any name when evaluate is false, a stringifier of its own (for
# a closure's, with its cell). Returns the result and, a compiled __annotate__'s, the dict of its closure's cells,
# _build_closure's cell_dict (else None), and whether it was a compiled one. Another function's names that are found
# are always their values)
def _fake_call(annotate, stringifier_dict, evaluate):
    return sys._sagebrush_fake_annotate(annotate, stringifier_dict, evaluate, Format.VALUE_WITH_FAKE_GLOBALS)


def call_evaluate_function(evaluate, format, *, owner=None):
    """Call an evaluate function. Evaluate functions are normally generated for
    the value of type aliases and the bounds, constraints, and defaults of
    type parameter objects.
    """
    return call_annotate_function(evaluate, format, owner=owner, _is_evaluate=True)


def call_annotate_function(annotate, format, *, owner=None, _is_evaluate=False):
    """Call an __annotate__ function. __annotate__ functions are normally
    generated by the compiler to defer the evaluation of annotations. They
    can be called with any of the format arguments in the Format enum, but
    compiler-generated __annotate__ functions only support the VALUE format.
    This function provides additional functionality to call __annotate__
    functions with the FORWARDREF and STRING formats.

    *annotate* must be an __annotate__ function, which takes a single argument
    and returns a dict of annotations.

    *format* must be a member of the Format enum or one of the corresponding
    integer values.

    *owner* can be the object that owns the annotations (i.e., the module,
    class, or function that the __annotate__ function derives from). With the
    FORWARDREF format, it is used to provide better evaluation capabilities
    on the generated ForwardRef objects.

    """
    if format == Format.VALUE_WITH_FAKE_GLOBALS:
        raise ValueError("The VALUE_WITH_FAKE_GLOBALS format is for internal use only")
    try:
        return annotate(format)
    except NotImplementedError:
        pass
    if format == Format.STRING:
        # STRING is implemented by calling the annotate function in a special
        # environment where every name lookup results in an instance of _Stringifier.
        # _Stringifier supports every dunder operation and returns a new _Stringifier.
        # At the end, we get a dictionary that mostly contains _Stringifier objects (or
        # possibly constants if the annotate function uses them directly). We then
        # convert each of those into a string to get an approximation of the
        # original source.

        # Attempt to call with VALUE_WITH_FAKE_GLOBALS to check if it is implemented
        # See: https://github.com/python/cpython/issues/138764
        # Only fail on NotImplementedError
        try:
            annotate(Format.VALUE_WITH_FAKE_GLOBALS)
        except NotImplementedError:
            # Both STRING and VALUE_WITH_FAKE_GLOBALS are not implemented: fallback to VALUE
            return annotations_to_string(annotate(Format.VALUE))
        except Exception:
            pass

        globals = _StringifierDict({}, format=format)
        annos, _, compiled = _fake_call(annotate, globals, False)
        # (Sagebrush: another function's values for the names it found, which CPython's fake globals would have made
        # stringifiers of: type_repr's)
        single = _stringify_single if compiled else _stringify_found
        if _is_evaluate:
            return single(annos)
        return {
            key: single(val)
            for key, val in annos.items()
        }
    elif format == Format.FORWARDREF:
        # FORWARDREF is implemented similarly to STRING, but there are two changes,
        # at the beginning and the end of the process.
        # First, while STRING uses an empty dictionary as the namespace, so that all
        # name lookups result in _Stringifier objects, FORWARDREF uses the globals
        # and builtins, so that defined names map to their real values.
        # Second, instead of returning strings, we want to return either real values
        # or ForwardRef objects. To do this, we keep track of all _Stringifier objects
        # created while the annotation is being evaluated, and at the end we convert
        # them all to ForwardRef objects by assigning to __class__. To make this
        # technique work, we have to ensure that the _Stringifier and ForwardRef
        # classes share the same attributes.
        # We use this technique because while the annotations are being evaluated,
        # we want to support all operations that the language allows, including even
        # __getattr__ and __eq__, and return new _Stringifier objects so we can accurately
        # reconstruct the source. But in the dictionary that we eventually return, we
        # want to return objects with more user-friendly behavior, such as an __eq__
        # that returns a bool and an defined set of attributes.
        # (Sagebrush: the globals and builtins are the function's own, read by the runtime: the namespace is empty)
        is_class = isinstance(owner, type)
        globals = _StringifierDict(
            {},
            globals=annotate.__globals__,
            owner=owner,
            is_class=is_class,
            format=format,
        )
        try:
            result, cell_dict, _ = _fake_call(annotate, globals, True)
        except NotImplementedError:
            # FORWARDREF and VALUE_WITH_FAKE_GLOBALS not supported, fall back to VALUE
            return annotate(Format.VALUE)
        except Exception:
            pass
        else:
            globals.transmogrify(cell_dict)
            return result

        # Try again, but do not provide any globals. This allows us to return
        # a value in certain cases where an exception gets raised during evaluation.
        globals = _StringifierDict(
            {},
            globals=annotate.__globals__,
            owner=owner,
            is_class=is_class,
            format=format,
        )
        result, cell_dict, _ = _fake_call(annotate, globals, False)
        globals.transmogrify(cell_dict)
        if _is_evaluate:
            if isinstance(result, ForwardRef):
                return result.evaluate(format=Format.FORWARDREF)
            else:
                return result
        else:
            return {
                key: (
                    val.evaluate(format=Format.FORWARDREF)
                    if isinstance(val, ForwardRef)
                    else val
                )
                for key, val in result.items()
            }
    elif format == Format.VALUE:
        # Should be impossible because __annotate__ functions must not raise
        # NotImplementedError for this format.
        raise RuntimeError("annotate function does not support VALUE format")
    else:
        raise ValueError(f"Invalid format: {format!r}")


def _stringify_single(anno):
    if anno is ...:
        return "..."
    # We have to handle str specially to support PEP 563 stringified annotations.
    elif isinstance(anno, str):
        return anno
    elif isinstance(anno, _Template):
        return _template_text(anno)
    else:
        return repr(anno)


# (Sagebrush: _stringify_single for a function not compiled here, whose names found are their values)
def _stringify_found(anno):
    if isinstance(anno, (str, _Stringifier)) or anno is ...:
        return _stringify_single(anno)
    return type_repr(anno)


def get_annotate_from_class_namespace(obj):
    """Retrieve the annotate function from a class namespace dictionary.

    Return None if the namespace does not contain an annotate function.
    This is useful in metaclass ``__new__`` methods to retrieve the annotate function.
    """
    try:
        return obj["__annotate__"]
    except KeyError:
        return obj.get("__annotate_func__", None)


def get_annotations(
    obj, *, globals=None, locals=None, eval_str=False, format=Format.VALUE
):
    """Compute the annotations dict for an object.

    obj may be a callable, class, module, or other object with
    __annotate__ or __annotations__ attributes.
    Passing any other object raises TypeError.

    The *format* parameter controls the format in which annotations are returned,
    and must be a member of the Format enum or its integer equivalent.
    For the VALUE format, the __annotations__ is tried first; if it
    does not exist, the __annotate__ function is called. The
    FORWARDREF format uses __annotations__ if it exists and can be
    evaluated, and otherwise falls back to calling the __annotate__ function.
    The STRING format tries __annotate__ first, and falls back to
    using __annotations__, stringified using annotations_to_string().

    Always returns a freshly-created dict.
    """
    if eval_str and format != Format.VALUE:
        raise ValueError("eval_str=True is only supported with format=Format.VALUE")

    match format:
        case Format.VALUE:
            # For VALUE, we first look at __annotations__
            ann = _get_dunder_annotations(obj)

            # If it's not there, try __annotate__ instead
            if ann is None:
                ann = _get_and_call_annotate(obj, format)
        case Format.FORWARDREF:
            # For FORWARDREF, we use __annotations__ if it exists
            try:
                ann = _get_dunder_annotations(obj)
            except Exception:
                pass
            else:
                if ann is not None:
                    return dict(ann)

            # But if __annotations__ threw a NameError, we try calling __annotate__
            ann = _get_and_call_annotate(obj, format)
            if ann is None:
                # If that didn't work either, we have a very weird object: evaluating
                # __annotations__ threw NameError and there is no __annotate__. In that case,
                # we fall back to trying __annotations__ again.
                ann = _get_dunder_annotations(obj)
        case Format.STRING:
            # For STRING, we try to call __annotate__
            ann = _get_and_call_annotate(obj, format)
            if ann is not None:
                return dict(ann)
            # But if we didn't get it, we use __annotations__ instead.
            ann = _get_dunder_annotations(obj)
            if ann is not None:
                return annotations_to_string(ann)
        case Format.VALUE_WITH_FAKE_GLOBALS:
            raise ValueError("The VALUE_WITH_FAKE_GLOBALS format is for internal use only")
        case _:
            raise ValueError(f"Unsupported format {format!r}")

    if ann is None:
        if isinstance(obj, type) or callable(obj):
            return {}
        raise TypeError(f"{obj!r} does not have annotations")

    if not ann:
        return {}

    if not eval_str:
        return dict(ann)

    if globals is None or locals is None:
        if isinstance(obj, type):
            # class
            obj_globals = None
            module_name = getattr(obj, "__module__", None)
            if module_name:
                module = sys.modules.get(module_name, None)
                if module:
                    obj_globals = getattr(module, "__dict__", None)
            obj_locals = dict(vars(obj))
            unwrap = obj
        elif isinstance(obj, types.ModuleType):
            # module
            obj_globals = getattr(obj, "__dict__")
            obj_locals = None
            unwrap = None
        elif callable(obj):
            # this includes types.Function, types.BuiltinFunctionType,
            # types.BuiltinMethodType, functools.partial, functools.singledispatch,
            # "class funclike" from Lib/test/test_inspect... on and on it goes.
            obj_globals = getattr(obj, "__globals__", None)
            obj_locals = None
            unwrap = obj
        else:
            obj_globals = obj_locals = unwrap = None

        if unwrap is not None:
            # Use an id-based visited set to detect cycles in the __wrapped__
            # and functools.partial.func chain (e.g. f.__wrapped__ = f).
            # On cycle detection we stop and use whatever __globals__ we have
            # found so far, mirroring the approach of inspect.unwrap().
            _seen_ids = {id(unwrap)}
            while True:
                if hasattr(unwrap, "__wrapped__"):
                    candidate = unwrap.__wrapped__
                    if id(candidate) in _seen_ids:
                        break
                    _seen_ids.add(id(candidate))
                    unwrap = candidate
                    continue
                if functools := sys.modules.get("functools"):
                    if isinstance(unwrap, functools.partial):
                        candidate = unwrap.func
                        if id(candidate) in _seen_ids:
                            break
                        _seen_ids.add(id(candidate))
                        unwrap = candidate
                        continue
                break
            if hasattr(unwrap, "__globals__"):
                obj_globals = unwrap.__globals__

        if globals is None:
            globals = obj_globals
        if locals is None:
            locals = obj_locals

    # "Inject" type parameters into the local namespace
    # (unless they are shadowed by assignments *in* the local namespace),
    # as a way of emulating annotation scopes when calling `eval()`
    if type_params := getattr(obj, "__type_params__", ()):
        if locals is None:
            locals = {}
        locals = {param.__name__: param for param in type_params} | locals

    return_value = {
        key: value if not isinstance(value, str)
        else eval(_rewrite_star_unpack(value), globals, locals)
        for key, value in ann.items()
    }
    return return_value


def _get_and_call_annotate(obj, format):
    """Get the __annotate__ function and call it.

    May not return a fresh dictionary.
    """
    annotate = getattr(obj, "__annotate__", None)
    if annotate is not None:
        ann = call_annotate_function(annotate, format, owner=obj)
        if not isinstance(ann, dict):
            raise ValueError(f"{obj!r}.__annotate__ returned a non-dict")
        return ann
    return None


_BASE_GET_ANNOTATIONS = type.__dict__["__annotations__"].__get__


def _get_dunder_annotations(obj):
    """Return the annotations for an object, checking that it is a dictionary.

    Does not return a fresh dictionary.
    """
    # This special case is needed to support types defined under
    # from __future__ import annotations, where accessing the __annotations__
    # attribute directly might return annotations for the wrong class.
    if isinstance(obj, type):
        try:
            ann = _BASE_GET_ANNOTATIONS(obj)
        except AttributeError:
            # For static types, the descriptor raises AttributeError.
            return None
    else:
        ann = getattr(obj, "__annotations__", None)
        if ann is None:
            return None

    if not isinstance(ann, dict):
        raise ValueError(f"{obj!r}.__annotations__ is neither a dict nor None")
    return ann
