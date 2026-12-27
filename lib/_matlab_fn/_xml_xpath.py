"""XPath 1.0 over the nodes of files_xml.py: parse(text) gives a tree of tuples, and evaluate(tree, node, resolve) a
Python str, float, bool or list of nodes in document order.  Written from the W3C Recommendation "XML Path Language
(XPath) Version 1.0" (sections 2 to 5): its grammar, axes, core function library and conversions.

Not here: the namespace axis, variables, and the functions XSLT adds; each is refused in words."""

import math as _math
import re as _re

from _matlab import _err

_NC = "[A-Za-z_\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u02ff\u0370-\u037d\u037f-\u1fff\u200c\u200d\u2070-\u218f\u2c00-\u2fef\u3001-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd\U00010000-\U000effff]"
_NCC = _NC[:-1] + "0-9.\u00b7\u0300-\u036f\u203f\u2040-]"
NCNAME = _NC + _NCC + "*"
_TOKEN = _re.compile(r"[ \t\r\n]*(?:(?P<lit>\"[^\"]*\"|'[^']*')|(?P<num>[0-9]+(?:\.[0-9]*)?|\.[0-9]+)|"
                     r"(?P<sym>\.\.|::|//|!=|<=|>=|[()\[\].@,/|+=<>*$-])|(?P<name>" + NCNAME + r"(?::(?!:)(?:" + NCNAME + r"|\*))?))")
_AXES = ("ancestor", "ancestor-or-self", "attribute", "child", "descendant", "descendant-or-self", "following",
         "following-sibling", "namespace", "parent", "preceding", "preceding-sibling", "self")
_REVERSE = ("ancestor", "ancestor-or-self", "preceding", "preceding-sibling")
_TYPES = ("comment", "text", "processing-instruction", "node")
# (fewest and most arguments of each core function; None: any number)
_FUNCTIONS = {"last": (0, 0), "position": (0, 0), "count": (1, 1), "id": (1, 1), "local-name": (0, 1), "namespace-uri": (0, 1),
              "name": (0, 1), "string": (0, 1), "concat": (2, None), "starts-with": (2, 2), "contains": (2, 2),
              "substring-before": (2, 2), "substring-after": (2, 2), "substring": (2, 3), "string-length": (0, 1),
              "normalize-space": (0, 1), "translate": (3, 3), "boolean": (1, 1), "not": (1, 1), "true": (0, 0),
              "false": (0, 0), "lang": (1, 1), "number": (0, 1), "sum": (1, 1), "floor": (1, 1), "ceiling": (1, 1), "round": (1, 1)}
_XSLT = ("current", "document", "element-available", "format-number", "function-available", "generate-id", "key",
         "system-property", "unparsed-entity-uri")
_LEVELS = (("or",), ("and",), ("=", "!="), ("<", "<=", ">", ">="), ("+", "-"), ("*", "div", "mod"))
_DOS = ("descendant-or-self", ("type", "node", None), ())


def _bad(text, why):
    return _err("XPath expression '%s': %s" % (text, why))


def _tokens(text):
    out, i, n = [], 0, len(text.rstrip(" \t\r\n"))
    while i < n:
        m = _TOKEN.match(text, i)
        if m is None:
            raise _bad(text, "unexpected character '%s'." % text[i:].lstrip()[:1])
        kind = m.lastgroup
        s = m.group(kind)
        # (section 3.7: after an operand * is multiplication, and a name an operator's name)
        operand = bool(out) and not (out[-1][0] == "op" or out[-1][0] == "sym" and out[-1][1] in ("@", "::", "(", "[", ",", "/", "//", "$"))
        if kind == "name" and operand:
            if s not in ("and", "or", "mod", "div"):
                raise _bad(text, "unexpected name '%s'." % s)
            kind = "op"
        elif kind == "sym" and (s in ("|", "+", "-", "=", "!=", "<", "<=", ">", ">=") or s == "*" and operand):
            kind = "op"
        out.append((kind, s))
        i = m.end()
    out.append(("end", ""))
    return out


class _Parser:
    def __init__(self, text):
        self.text, self.t, self.i = text, _tokens(text), 0

    def at(self, kind, s=None):
        k, v = self.t[self.i]
        return k == kind and (s is None or v == s)

    def eat(self, kind, s):
        if self.at(kind, s):
            self.i += 1
            return True
        return False

    def need(self, s):
        if not self.eat("sym", s):
            self.fail()

    def fail(self):
        k, v = self.t[self.i]
        raise _bad(self.text, "unexpected end." if k == "end" else "unexpected '%s'." % v)

    def binary(self, level=0):
        if level == len(_LEVELS):
            return self.unary()
        a = self.binary(level + 1)
        while self.t[self.i][0] == "op" and self.t[self.i][1] in _LEVELS[level]:
            op = self.t[self.i][1]
            self.i += 1
            a = ("op", op, a, self.binary(level + 1))
        return a

    def unary(self):
        n = 0
        while self.eat("op", "-"):
            n += 1
        a = self.path()
        while self.eat("op", "|"):
            a = ("union", a, self.path())
        for _ in range(n):
            a = ("neg", a)
        return a

    def path(self):
        k, v = self.t[self.i]
        nxt = self.t[self.i + 1] if k != "end" else ("end", "")
        base = None
        if k == "lit":
            base = ("lit", v[1:-1])
        elif k == "num":
            base = ("lit", float(v))
        if base is not None:
            self.i += 1
        elif self.eat("sym", "("):
            base = self.binary()
            self.need(")")
        elif self.at("sym", "$"):
            raise _bad(self.text, "variables are not supported.")
        elif k == "name" and nxt == ("sym", "(") and v not in _TYPES:
            base = self.call(v)
        if base is None:
            return self.location()
        preds = self.predicates()
        steps = self.steps() if self.at("sym", "/") or self.at("sym", "//") else ()
        return ("filter", base, preds, steps) if preds or steps else base

    def call(self, name):
        self.i += 2
        args = []
        if not self.eat("sym", ")"):
            args.append(self.binary())
            while self.eat("sym", ","):
                args.append(self.binary())
            self.need(")")
        if name in _XSLT:
            raise _bad(self.text, "the function %s, which XSLT adds to XPath, is not supported in Sagebrush yet." % name)
        if name not in _FUNCTIONS:
            raise _bad(self.text, "unknown function '%s'." % name)
        lo, hi = _FUNCTIONS[name]
        if len(args) < lo or hi is not None and len(args) > hi:
            raise _bad(self.text, "wrong number of arguments for the function '%s'." % name)
        return ("call", name, tuple(args))

    def predicates(self):
        out = []
        while self.eat("sym", "["):
            out.append(self.binary())
            self.need("]")
        return tuple(out)

    def location(self):
        if self.at("sym", "/"):
            k, v = self.t[self.i + 1]
            if not (k == "name" or k == "sym" and v in (".", "..", "@", "*")):
                self.i += 1
                return ("path", True, ())
        if self.at("sym", "/") or self.at("sym", "//"):
            return ("path", True, self.steps())
        return ("path", False, (self.step(),) + self.steps())

    def steps(self):
        out = []
        while True:
            if self.eat("sym", "//"):
                out.append(_DOS)
            elif not self.eat("sym", "/"):
                return tuple(out)
            out.append(self.step())

    def step(self):
        if self.eat("sym", "."):
            return ("self", ("type", "node", None), ())
        if self.eat("sym", ".."):
            return ("parent", ("type", "node", None), ())
        axis = "child"
        if self.eat("sym", "@"):
            axis = "attribute"
        elif self.t[self.i][0] == "name" and self.t[self.i + 1] == ("sym", "::"):
            axis = self.t[self.i][1]
            if axis not in _AXES:
                raise _bad(self.text, "unknown axis '%s'." % axis)
            if axis == "namespace":
                raise _bad(self.text, "the namespace axis is not supported in Sagebrush yet.")
            self.i += 2
        if self.eat("sym", "*"):
            test = ("any",)
        elif self.at("name"):
            name = self.t[self.i][1]
            self.i += 1
            if name in _TYPES and self.eat("sym", "("):
                target = None
                if name == "processing-instruction" and self.at("lit"):
                    target = self.t[self.i][1][1:-1]
                    self.i += 1
                self.need(")")
                test = ("type", name, target)
            else:
                prefix, _, local = name.rpartition(":")
                test = ("name", prefix, local)
        else:
            self.fail()
        return (axis, test, self.predicates())


def parse(text):
    p = _Parser(text)
    tree = p.binary()
    if not p.at("end"):
        p.fail()
    return tree


def prefixes(tree):
    """the namespace prefixes the names in an expression have"""
    out, todo = [], [tree]
    while todo:
        t = todo.pop()
        if type(t) is tuple:
            if len(t) == 3 and t[0] == "name" and type(t[1]) is str and type(t[2]) is str:
                if t[1] and t[1] not in out:
                    out.append(t[1])
            else:
                todo.extend(t)
    return out


# ---- the data model (section 5): a text node is a longest run of Text and CDATASection siblings, its first one here;
# an attribute that declares a namespace is no attribute
# (the context node is made such a first one at the start, and the axes give no others)


def _kids(n):
    out, text = [], False
    for c in n.kids:
        if c.type in (3, 4):
            if not text and c.data:
                out.append(c)
                text = True
        else:
            text = False
            if c.type != 10:
                out.append(c)
    return out


def _run(kids, i):
    """the text of the run that has kids[i], from there on"""
    out = []
    while i < len(kids) and kids[i].type in (3, 4):
        out.append(kids[i].data)
        i += 1
    return "".join(out)


def _whole(n):
    """the node that stands for n: for a Text or a CDATASection the first of its run that isn't empty (DOM Level 3 XPath,
    section 1.2.4)"""
    if n.type not in (3, 4) or n.parent is None:
        return n
    kids = n.parent.kids
    i = n.parent.place(n)
    while i > 0 and kids[i - 1].type in (3, 4):
        i -= 1
    while i < len(kids) - 1 and not kids[i].data and kids[i + 1].type in (3, 4):
        i += 1
    return kids[i]


def _attrs(n):
    return [a for a in n.attrs if a.name != "xmlns" and not a.name.startswith("xmlns:")] if n.type == 1 else []


def _parent(n):
    return n.owner if n.type == 2 else n.parent


def string_value(n):
    if n.type in (3, 4):
        return _run(n.parent.kids, n.parent.place(n)) if n.parent is not None else n.data
    if n.type in (1, 9, 11):
        return n.text()
    return n.data


def _descendants(n):
    out, todo = [], _kids(n)[::-1]
    while todo:
        c = todo.pop()
        out.append(c)
        if c.type == 1:
            todo.extend(reversed(_kids(c)))
    return out


def _siblings(n, after):
    if n.type == 2 or n.parent is None:
        return []
    kids = _kids(n.parent)
    k = next(i for i, x in enumerate(kids) if x is n)
    return kids[k + 1:] if after else kids[:k][::-1]


def _axis(axis, n):
    if axis == "child":
        return _kids(n)
    if axis == "attribute":
        return _attrs(n)
    if axis == "self":
        return [n]
    if axis == "parent":
        p = _parent(n)
        return [] if p is None else [p]
    if axis == "descendant":
        return _descendants(n)
    if axis == "descendant-or-self":
        return [n] + _descendants(n)
    if axis in ("ancestor", "ancestor-or-self"):
        out = [n] if axis == "ancestor-or-self" else []
        p = _parent(n)
        while p is not None:
            out.append(p)
            p = _parent(p)
        return out
    if axis == "following-sibling":
        return _siblings(n, True)
    if axis == "preceding-sibling":
        return _siblings(n, False)
    out = []
    if axis == "following":
        if n.type == 2:
            out, n = _descendants(n.owner), n.owner
        while n is not None:
            for s in _siblings(n, True):
                out.append(s)
                out.extend(_descendants(s))
            n = n.parent
        return out
    if n.type == 2:
        n = n.owner
    while n is not None:
        for s in _siblings(n, False):
            out.extend(reversed(_descendants(s)))
            out.append(s)
        n = n.parent
    return out


def _matches(n, axis, test, ns):
    if test[0] == "type":
        what = test[1]
        if what == "node":
            return True
        if what == "text":
            return n.type in (3, 4)
        if what == "comment":
            return n.type == 8
        return n.type == 7 and (test[2] is None or n.name == test[2])
    if n.type != (2 if axis == "attribute" else 1):
        return False
    if test[0] == "any":
        return True
    # (section 2.3: a name without a prefix is one in no namespace, whatever the default namespace is)
    return (n.ns or "") == (ns[test[1]] if test[1] else "") and (test[2] == "*" or n.local() == test[2])


def ordered(nodes):
    """the distinct nodes in document order; an element's attributes come after it and before its children"""
    seen, keys, tops = set(), [], {}
    places = {}  # (a parent's children's places, so that a wide element is numbered once)
    for n in nodes:
        if id(n) in seen:
            continue
        seen.add(id(n))
        key, x = [], n
        while True:
            p = _parent(x)
            if p is None:
                key.append(tops.setdefault(id(x), len(tops)))
                break
            at = places.get(id(p))
            if at is None:
                at = places[id(p)] = {}
                for i, c in enumerate(getattr(p, "attrs", ())):
                    at[id(c)] = (0, i)
                for i, c in enumerate(p.kids):
                    at[id(c)] = (1, i)
            key.append(at[id(x)])
            x = p
        key.reverse()
        keys.append((key[0], key[1:], len(keys), n))
    keys.sort(key=lambda k: k[:3])
    return [k[3] for k in keys]


# ---- conversions (section 4)


def to_string(v):
    if type(v) is str:
        return v
    if type(v) is bool:
        return "true" if v else "false"
    if type(v) is list:
        return string_value(v[0]) if v else ""
    if v != v:
        return "NaN"
    if v in (_math.inf, -_math.inf):
        return "Infinity" if v > 0 else "-Infinity"
    if v == _math.floor(v):
        return "%d" % int(v)
    # (as many digits as tell the number from the other doubles, never an exponent)
    s = repr(abs(v))
    if "e" in s:
        digits, _, e = s.partition("e")
        a, _, b = digits.partition(".")
        s = "0." + "0" * (-int(e) - 1) + a + (b if b != "0" else "")
    return ("-" if v < 0 else "") + s


_NUMBER = _re.compile(r"[ \t\r\n]*(-?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+))[ \t\r\n]*\Z")


def to_number(v):
    if type(v) is float:
        return v
    if type(v) is bool:
        return 1.0 if v else 0.0
    m = _NUMBER.match(to_string(v))
    return float(m.group(1)) if m else _math.nan


def to_boolean(v):
    if type(v) is float:
        return v == v and v != 0
    return v if type(v) is bool else len(v) > 0


def _compare(op, a, b):
    if type(a) is list or type(b) is list:
        if type(a) is bool or type(b) is bool:
            return _compare2(op, to_boolean(a), to_boolean(b))
        A = [string_value(n) for n in a] if type(a) is list else [a]
        B = [string_value(n) for n in b] if type(b) is list else [b]
        if type(a) is list and type(b) is list and op == "=":
            return not set(A).isdisjoint(B)
        return any(_compare2(op, x, y) for x in A for y in B)
    return _compare2(op, a, b)


def _compare2(op, a, b):
    if op in ("=", "!="):
        if type(a) is bool or type(b) is bool:
            same = to_boolean(a) == to_boolean(b)
        elif type(a) is float or type(b) is float:
            same = to_number(a) == to_number(b)
        else:
            same = a == b
        return same == (op == "=")
    a, b = to_number(a), to_number(b)
    return a < b if op == "<" else a <= b if op == "<=" else a > b if op == ">" else a >= b


def _arith(op, a, b):
    a, b = to_number(a), to_number(b)
    if op == "+":
        return a + b
    if op == "-":
        return a - b
    if op == "*":
        return a * b
    if op == "div":
        if b == 0:
            return _math.nan if a == 0 or a != a else _math.copysign(_math.inf, a) * _math.copysign(1.0, b)
        return a / b
    # (mod: the remainder of a truncating division, with the sign of a)
    if a != a or b != b or b == 0 or abs(a) == _math.inf:
        return _math.nan
    return a if abs(b) == _math.inf else _math.fmod(a, b)


def _round(x):
    if x != x or abs(x) == _math.inf or x == _math.floor(x):
        return x
    f = _math.floor(x)
    r = float(f + 1 if x - f >= 0.5 else f)
    return -0.0 if r == 0 and x < 0 else r


class _Run:
    def __init__(self, ns, text):
        self.ns, self.text = ns, text

    def nodes(self, v):
        if type(v) is not list:
            raise _bad(self.text, "a node-set is needed where the expression gives a string, number or boolean.")
        return v

    def ev(self, t, n, pos, size):
        k = t[0]
        if k == "lit":
            return t[1]
        if k == "path":
            if t[1]:
                while _parent(n) is not None:
                    n = _parent(n)
            return self.steps([n], t[2])
        if k == "op":
            op = t[1]
            a = self.ev(t[2], n, pos, size)
            if op == "or":
                return to_boolean(a) or to_boolean(self.ev(t[3], n, pos, size))
            if op == "and":
                return to_boolean(a) and to_boolean(self.ev(t[3], n, pos, size))
            b = self.ev(t[3], n, pos, size)
            return _compare(op, a, b) if op in ("=", "!=", "<", "<=", ">", ">=") else _arith(op, a, b)
        if k == "neg":
            return -to_number(self.ev(t[1], n, pos, size))
        if k == "union":
            return ordered(self.nodes(self.ev(t[1], n, pos, size)) + self.nodes(self.ev(t[2], n, pos, size)))
        if k == "filter":
            v = self.nodes(self.ev(t[1], n, pos, size))
            for p in t[2]:
                v = self.keep(v, p)
            return self.steps(v, t[3])
        return self.call(t[1], t[2], n, pos, size)

    def keep(self, nodes, pred):
        out, size = [], len(nodes)
        for i, n in enumerate(nodes):
            r = self.ev(pred, n, i + 1, size)
            if (r == i + 1) if type(r) is float else to_boolean(r):
                out.append(n)
        return out

    def steps(self, nodes, steps):
        for i, (axis, test, preds) in enumerate(steps):
            if len(nodes) > 1 and (axis, test, preds) == _DOS:
                # (the nodes below one in the set are in it already; its attributes are not below it)
                have = set(id(n) for n in nodes)
                nodes = [n for n in nodes if n.type == 2 or not self.inside(n, have)]
            out = []
            for n in nodes:
                found = [x for x in _axis(axis, n) if _matches(x, axis, test, self.ns)]
                for p in preds:
                    found = self.keep(found, p)
                out.extend(found)
            single = len(nodes) <= 1 and axis not in _REVERSE or axis in ("self", "attribute")
            nodes = out if single else ordered(out)
        return nodes

    def inside(self, n, have):
        p = _parent(n)
        while p is not None:
            if id(p) in have:
                return True
            p = _parent(p)
        return False

    def call(self, f, args, n, pos, size):
        if f == "last":
            return float(size)
        if f == "position":
            return float(pos)
        if f in ("true", "false"):
            return f == "true"
        a = [self.ev(x, n, pos, size) for x in args]
        if f in ("local-name", "namespace-uri", "name"):
            s = self.nodes(a[0]) if a else [n]
            if not s or s[0].type not in (1, 2, 7):
                return ""
            x = s[0]
            if x.type == 7:
                return "" if f == "namespace-uri" else x.name
            return x.name if f == "name" else x.local() if f == "local-name" else x.ns or ""
        if f == "count":
            return float(len(self.nodes(a[0])))
        if f == "sum":
            return float(sum(to_number(string_value(x)) for x in self.nodes(a[0])))
        if f == "id":
            words = " ".join(string_value(x) for x in a[0]) if type(a[0]) is list else to_string(a[0])
            doc = n if n.type == 9 else n.doc
            found = [doc.by_id(w) for w in words.split()]
            return ordered([x for x in found if x is not None])
        if f == "boolean":
            return to_boolean(a[0])
        if f == "not":
            return not to_boolean(a[0])
        if f == "lang":
            want, x = to_string(a[0]).lower(), n
            while x is not None:
                for at in getattr(x, "attrs", ()):
                    if at.name == "xml:lang":
                        have = at.data.lower()
                        return have == want or have.startswith(want + "-")
                x = _parent(x)
            return False
        if f in ("number", "floor", "ceiling", "round"):
            x = to_number(a[0] if a else [n])
            if f == "number":
                return x
            if f == "round":
                return _round(x)
            return x if x != x or abs(x) == _math.inf else float(_math.floor(x) if f == "floor" else _math.ceil(x))
        s = [to_string(x) for x in a] or [string_value(n)]
        if f == "string":
            return s[0]
        if f == "concat":
            return "".join(s)
        if f == "starts-with":
            return s[0].startswith(s[1])
        if f == "contains":
            return s[1] in s[0]
        if f == "substring-before":
            return s[0].partition(s[1])[0] if s[1] and s[1] in s[0] else ""
        if f == "substring-after":
            return (s[0].partition(s[1])[2] if s[1] else s[0]) if s[1] in s[0] else ""
        if f == "substring":
            # (the characters whose place p has round(b) <= p < round(b) + round(c))
            b = _round(to_number(a[1]))
            e = b + _round(to_number(a[2])) if len(a) > 2 else _math.inf
            if b != b or e != e:
                return ""
            lo = int(max(b, 1.0)) if b != _math.inf else len(s[0]) + 1
            hi = len(s[0]) + 1 if e > len(s[0]) else int(max(e, 1.0))
            return s[0][lo - 1:max(hi, lo) - 1]
        if f == "string-length":
            return float(len(s[0]))
        if f == "normalize-space":
            return " ".join(w for w in _re.split("[ \t\r\n]+", s[0]) if w)
        # (translate: a character's first place in the second string counts)
        table = {}
        for i, c in enumerate(s[1]):
            if ord(c) not in table:
                table[ord(c)] = s[2][i] if i < len(s[2]) else None
        return s[0].translate(table)


def evaluate(tree, node, ns, text):
    """the value of a parsed expression at a node; ns: each prefix's namespace"""
    node = _whole(node)
    if node.type in (3, 4) and not node.data:
        raise _bad(text, "an empty Text or CDATASection node can't be the context: XPath has no empty text nodes.")
    return _Run(ns, text).ev(tree, node, 1, 1)
