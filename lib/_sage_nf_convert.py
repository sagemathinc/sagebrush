"""Tower conversions shared by absolute and relative number fields."""

# rewritten from public sources: Lang, Algebra V §1, Cohen, Advanced Topics ch. 2
from _sage_nf_relative import _RelativeElement, _TowerOverTower, _below


def _descend(x, F):
    """Recover the unique preimage under a sequence of constant inclusions."""
    while x.parent() is not F:
        if not isinstance(x, _RelativeElement) or x._p.degree() > 0:
            raise ValueError("the element is outside this base field")
        x = x._p[0]
    return x


def _descends(x, F):
    if not _below(x.parent(), F):
        return False
    try:
        _descend(x, F)
        return True
    except ValueError:
        return False


def _restore_extension(base, coefficients, variable, name, place=None):
    S = base.extension(base[variable](coefficients), name)
    if place is None:
        return S
    from _sage_nf_relative import _interned
    P = _Extension(S._R, S._f, name)
    P._place = place
    return _interned(P, lambda: True)


class _Extension(_TowerOverTower):
    """Keep coefficients in the immediate base, including on reconstruction."""

    def __call__(self, x=0):
        if isinstance(x, _RelativeElement) and _below(x.parent(), self):
            return _descend(x, self)
        return super().__call__(x)

    def __reduce__(self):
        if self._source is not None:
            return super(_TowerOverTower, self).__reduce__()
        return _restore_extension, (self.base_field(), self._f.list(), self._f.variable_name(), self._name, self._place)


class _PolynomialMod:
    # rewritten from public sources: Sage 10.10 printed answers, Lang, Algebra V §1
    def __init__(self, text):
        import ast
        import operator
        from _sage_poly import QQ
        call = ast.parse(text.strip().replace("^", "**"), mode="eval").body
        if not (isinstance(call, ast.Call) and isinstance(call.func, ast.Name) and call.func.id == "Mod"
                and len(call.args) == 2 and not call.keywords):
            raise NotImplementedError("expected a polynomial Mod literal")
        names = {node.id for arg in call.args for node in ast.walk(arg) if isinstance(node, ast.Name)}
        if len(names) != 1:
            raise NotImplementedError("expected a single polynomial variable")
        R = QQ[names.pop()]
        ops = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul}

        def polynomial(node):
            if isinstance(node, ast.Name):
                return R.gen()
            if isinstance(node, ast.Constant) and type(node.value) is int:
                return R(node.value)
            if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
                v = polynomial(node.operand)
                return v if isinstance(node.op, ast.UAdd) else -v
            if isinstance(node, ast.BinOp):
                if type(node.op) in ops:
                    return ops[type(node.op)](polynomial(node.left), polynomial(node.right))
                if isinstance(node.op, ast.Pow) and isinstance(node.right, ast.Constant) and type(node.right.value) is int:
                    return polynomial(node.left) ** node.right.value
                if isinstance(node.op, ast.Div):
                    d = polynomial(node.right)
                    if d.degree() <= 0:
                        return polynomial(node.left) * (QQ(1) / d[0])
            raise NotImplementedError("expected rational polynomial arithmetic")

        self.modulus = polynomial(call.args[1])
        if self.modulus.degree() < 1:
            raise NotImplementedError("expected a nonconstant polynomial modulus")
        self.value = polynomial(call.args[0]) % self.modulus

    def __repr__(self):
        return "Mod(%s, %s)" % (self.value, self.modulus)
