"""matlab.io.xml.dom and matlab.io.xml.xpath: documents and their nodes, Parser, DOMWriter, FileWriter and Evaluator.

The classes' documentation pages say what each method gives; where a page leaves it open, W3C's Document Object Model
(DOM) Level 3 Core (Recommendation of 7 April 2004) does.  The markup is read by pyexpat, imported at the first parse; XPath 1.0 is _xml_xpath.py.

A node is one handle object: every variable that holds it shares it (copy gives the object itself)."""

import re as _re

import numpy as np

import _matlab as _m
from _matlab import Char, NOVAL, Str, ValueObj, _box, _dims, _err, _isnumlike, _istext, _numel, _scalar, _text
from _matlab_fn import bi, overload
from _matlab_fn._xml_xpath import NCNAME as _NCNAME

_DOM = "matlab.io.xml.dom."
_XPATH = "matlab.io.xml.xpath."
_XMLNS = "http://www.w3.org/2000/xmlns/"
_XML = "http://www.w3.org/XML/1998/namespace"
_NAME = _re.compile(r"(?::|%s)(?::|%s)*\Z" % (_NCNAME, _NCNAME))
_QNAME = _re.compile(r"(?:%s:)?%s\Z" % (_NCNAME, _NCNAME))
# (characters no XML 1.0 document can hold, not even as a reference)
_NOT_XML = _re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]")


def _later(what):
    return _err("%s is not supported in Sagebrush yet." % what)


def _arg(v, what="argument"):
    """a text argument as a Python string"""
    if not _istext(v) or type(v) is Str and v.s is None:
        raise _err("The %s must be a character vector or a string scalar." % what)
    return _text(v)


def _flag(v, what):
    if not (type(v) is bool or _isnumlike(v) and _numel(v) == 1 and float(_scalar(v)) in (0.0, 1.0)):
        raise _err("%s must be true or false." % what)
    return bool(_scalar(v))


def _count(v, what="index"):
    """a whole number that is not negative"""
    x = _scalar(v) if _isnumlike(v) and _numel(v) == 1 else None
    if x is None or isinstance(x, complex) or not 0 <= x < 2 ** 53 or x != int(x):
        raise _err("The %s must be a nonnegative integer." % what)
    return int(x)


def _named(s, qualified=False):
    if not (_QNAME if qualified else _NAME).match(s):
        raise _err("'%s' is not a valid XML name." % s)
    return s


# ------------------------------------------------------------------ objects


class _Handle(ValueObj):
    """what every object here has: it is a handle, its properties are read by get_NAME and set by set_NAME"""
    mclass = "handle"
    shape = (1, 1)
    shown = ()  # (its properties, in the order the display lists them)
    bases = ()

    def copy(self):
        return self

    def getprop(self, name):
        f = getattr(self, "get_" + name, None)
        if f is None:
            raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, self.mclass), "MATLAB:noSuchMethodOrField")
        return _value(f())

    def setprop(self, name, v):
        f = getattr(self, "set_" + name, None)
        if f is None:
            self.getprop(name)
            raise _err("Unable to set the '%s' property of class '%s' because it is read-only." % (name, self.mclass),
                       "MATLAB:class:SetProhibited")
        f(v)
        return self

    def blocks(self):
        short = self.mclass.split(".")[-1]
        if not self.shown:
            return ["  %s with no properties." % short], [], True
        w = max(len(p) for p in self.shown) + 4
        return ["  %s with properties:" % short], ["\n".join("%s: %s" % (p.rjust(w), _shown(self, p)) for p in self.shown)], True

    def brief(self, in_cell):
        return ("%s" if in_cell else "[%s]") % ("1×1 " + self.mclass)

    def paren(self, args):
        return _Array([self]).paren(args)

    def set_paren(self, args, v):
        return _Array([self]).set_paren(args, v)

    def empty(self):
        return _Array([], (0, 0))

    def join(self, vals, dim):
        return _joined(vals, dim)

    def operator(self, name, a, b):
        return _operator(name, a, b)

    def equal(self, other, nan_equal):
        if other is self:
            return True
        if not isinstance(other, (_Handle, _Array)) or other.mclass != self.mclass or tuple(other.shape) != (1, 1):
            return False
        raise _later("isequal of two different %s objects (isSameNode and isEqualNode compare nodes)" % self.mclass)


def _shown(obj, p):
    v = obj.getprop(p)
    if type(v) is np.ndarray and v.size == 0:
        return "[]"
    return _m._brief(v, False)


class _Array(ValueObj):
    """an array of these objects, other than 1-by-1 (that is the object itself)"""
    methods = ()

    def __init__(self, items, shape=None, of=None):
        self.a = items
        self.shape = (1, len(items)) if shape is None else _m._canon_dims(shape)
        self.of = of or _DOM + "Node"

    @property
    def mclass(self):
        kinds = set(x.mclass for x in self.a)
        return kinds.pop() if len(kinds) == 1 else self.of

    def copy(self):
        return _Array(list(self.a), self.shape, self.of)

    def _like(self, items, shape):
        # (a for loop's columns)
        return _Array(list(items), shape, self.mclass).one()

    def one(self):
        return self.a[0] if self.shape == (1, 1) else self

    def blocks(self):
        short = self.mclass.split(".")[-1]
        kinds = []
        for x in self.a:
            if x.mclass.split(".")[-1] not in kinds:
                kinds.append(x.mclass.split(".")[-1])
        if len(kinds) > 1:
            short = "heterogeneous %s (%s)" % (short, ", ".join(kinds))
            names = [p for p in self.a[0].shown if all(p in x.shown for x in self.a)]
        else:
            names = self.a[0].shown if self.a else _CLASSES.get(self.of, _Node).shown
        head = "  %s %s array with %s" % (_m._dimstr(self.shape), short, "properties:" if names else "no properties.")
        return [head], ["\n".join("    " + p for p in names)] if names else [], True

    def brief(self, in_cell):
        return ("%s %s" if in_cell else "[%s %s]") % (_m._dimstr(self.shape), self.mclass)

    def getprop(self, name):
        raise _later("Dot indexing into an array of XML objects, other than one element of it,")

    def setprop(self, name, v):
        return self.getprop(name)

    def paren(self, args):
        pos, out = _m._positions(self.shape, args)
        return _Array([self.a[int(k)] for k in pos.reshape(-1)], out, self.mclass).one()

    def set_paren(self, args, v):
        if not isinstance(v, (_Handle, _Array)):
            raise _err("Only XML objects can be assigned into an array of XML objects.")
        vals = v.a if type(v) is _Array else [v]
        if len(args) == 1 and _isnumlike(args[0]) and _numel(args[0]) == 1 and len(vals) == 1 and min(self.shape) <= 1:
            k, n = float(_scalar(args[0])), len(self.a)
            if k == n + 1:
                shape = (n + 1, 1) if self.shape[1] == 1 and n > 1 else (1, n + 1)
                return _Array(self.a + vals, shape, self.of).one()
            if k > n + 1:
                raise _later("Growing an array of XML objects by more than one element")
        pos, _ = _m._positions(self.shape, args)
        pos = [int(k) for k in pos.reshape(-1)]
        if len(vals) not in (1, len(pos)):
            raise _err("Unable to perform assignment because the left and right sides have a different number of elements.")
        a = list(self.a)
        for i, k in enumerate(pos):
            a[k] = vals[0] if len(vals) == 1 else vals[i]
        return _Array(a, self.shape, self.of).one()

    def delete(self, args):
        if len(args) != 1:
            raise _later("Deleting elements of an array of XML objects by more than one subscript")
        pos, _ = _m._positions(self.shape, args)
        gone = set(int(k) for k in pos.reshape(-1))
        a = [x for i, x in enumerate(self.a) if i not in gone]
        return _Array(a, (len(a), 1) if self.shape[1] == 1 and self.shape[0] > 1 else (1, len(a)), self.mclass).one()

    def empty(self):
        return _Array([], (0, 0))

    def join(self, vals, dim):
        return _joined(vals, dim)

    def operator(self, name, a, b):
        return _operator(name, a, b)

    def equal(self, other, nan_equal):
        if type(other) is not _Array:
            return False
        if tuple(other.shape) != tuple(self.shape) or other.mclass != self.mclass:
            return False
        return all(x.equal(y, nan_equal) for x, y in zip(self.a, other.a))


def _joined(vals, dim):
    parts = []
    for v in vals:
        if _numel(v) == 0:
            continue
        if not isinstance(v, (_Handle, _Array)):
            raise _err("XML objects can be concatenated only with XML objects.")
        parts.append(v if type(v) is _Array else _Array([v]))
    d = 0 if dim == 1 else 1
    if dim > 2 or any(len(p.shape) > 2 or p.shape[1 - d] != 1 for p in parts):
        raise _later("Concatenating arrays of XML objects into a matrix")
    a = [x for p in parts for x in p.a]
    if not a:
        return _Array([], (0, 0))
    return _Array(a, (len(a), 1) if d == 0 else (1, len(a))).one()


def _operator(name, a, b):
    if name not in ("eq", "ne") or not all(isinstance(x, (_Handle, _Array)) for x in (a, b)):
        raise _err("Operator '%s' is not supported for operands of type '%s'." % (name, _m.class_(a if isinstance(a, (_Handle, _Array)) else b)),
                   "MATLAB:UndefinedFunction")
    A, B = [x.a if type(x) is _Array else [x] for x in (a, b)]
    if len(A) != 1 and len(B) != 1 and tuple(a.shape) != tuple(b.shape):
        raise _err("Arrays have incompatible sizes for this operation.", "MATLAB:sizeDimensionsMustMatch")
    shape = b.shape if len(A) == 1 else a.shape
    n = len(B) if len(A) == 1 else len(A)
    r = [(A[0 if len(A) == 1 else i] is B[0 if len(B) == 1 else i]) == (name == "eq") for i in range(n)]
    return r[0] if tuple(shape) == (1, 1) else _box(np.array(r, dtype=bool).reshape(tuple(reversed(shape))))


def _none(of="Node"):
    """the empty object a method gives where there is no node"""
    return _Array([], (0, 0), _DOM + of)


def _value(r):
    """a method's Python result as a MATLAB value"""
    if type(r) is str:
        return Char(r)
    if type(r) is int:
        return float(r)
    return NOVAL if r is None else r


# ------------------------------------------------------------------ nodes

# (what every node has; a class's page lists those that do something for it)
_NODE_METHODS = ("cloneNode", "compareDocumentPosition", "getAttributes", "getBaseURI", "getChildNodes", "getChildren", "getFirstChild",
                 "getLastChild", "getLocalName", "getNamespaceURI", "getNextSibling", "getNodeName", "getNodeType",
                 "getNodeTypeName", "getNodeValue", "getOwnerDocument", "getParentNode", "getPrefix",
                 "getPreviousSibling", "getTextContent", "hasAttributes", "hasChildNodes", "isDefaultNamespace", "isEqualNode",
                 "isSameNode", "lookupNamespaceURI", "lookupPrefix", "normalize", "setNodeValue", "setTextContent",
                 "DOCUMENT_POSITION_DISCONNECTED", "DOCUMENT_POSITION_PRECEDING", "DOCUMENT_POSITION_FOLLOWING",
                 "DOCUMENT_POSITION_CONTAINS", "DOCUMENT_POSITION_CONTAINED_BY", "getNodeIndex")
_CHILD_METHODS = ("appendChild", "insertBefore", "removeChild", "replaceChild")
_CONTAINER_METHODS = ("getElementsByTagName", "getElementsByTagNameNS")
_made = [0]


class _Node(_Handle):
    mclass = _DOM + "Node"
    shown = ("TextContent", "Children")
    methods = _NODE_METHODS
    type = 0
    name = ""
    data = ""
    ns = None
    parent = None
    owner = None
    kids = ()
    attrs = ()

    def __init__(self, doc):
        self.doc = doc
        _made[0] += 1
        self.serial = _made[0]

    # (the tree)

    def local(self):
        return self.name.rpartition(":")[2] if self.type in (1, 2) else ""

    def prefix(self):
        return self.name.rpartition(":")[0] if self.type in (1, 2) else ""

    def below(self):
        """the nodes under this one, in document order"""
        out, todo = [], list(reversed(self.kids))
        while todo:
            n = todo.pop()
            out.append(n)
            if n.kids:
                todo.extend(reversed(n.kids))
        return out

    def text(self):
        return "".join(n.data for n in self.below() if n.type in (3, 4))

    def document(self):
        return self if self.type == 9 else self.doc

    def changed(self):
        self.document().ver += 1

    def beside(self, step, elements=False):
        if self.parent is None:
            return _none("Element" if elements else "Node")
        kids = self.parent.kids
        i = self.parent.place(self) + step
        while 0 <= i < len(kids):
            if not elements or kids[i].type == 1:
                return kids[i]
            i += step
        return _none("Element" if elements else "Node")

    def place(self, child):
        """a child's place among the children"""
        ver = self.document().ver
        if getattr(self, "places_ver", None) != ver:
            self.places = {id(c): i for i, c in enumerate(self.kids)}
            self.places_ver = ver
        return self.places[id(child)]

    def allowed(self, new, but=None):
        raise _err("A %s node has no children." % self.mclass.split(".")[-1])

    def insert(self, new, before=None, replacing=False):
        """new (a fragment: its children) put before the child `before`, or in its place, or at the end"""
        if not isinstance(new, _Node):
            raise _err("The new child must be a node.")
        if before is not None and (not isinstance(before, _Node) or before.parent is not self):
            raise _err("The given node is not a child of this node.")
        if new is before:
            return
        items = list(new.kids) if new.type == 11 else [new]
        if new.document() is not self.document():
            raise _err("The node belongs to another document: import it with importNode first.")
        self.allowed(items, before if replacing else None)
        up = self
        while up is not None:
            if up is new:
                raise _err("A node cannot be put inside itself or one of its descendants.")
            up = up.parent
        if new.type == 11:
            new.kids = []
            new.changed()
        elif new.parent is not None:
            new.parent.drop(new)
        i = len(self.kids) if before is None else self.place(before)
        self.kids[i:i + (1 if replacing else 0)] = items
        for n in items:
            n.parent = self
        if replacing:
            before.parent = None
        self.changed()

    def drop(self, child):
        del self.kids[self.place(child)]
        child.parent = None
        self.changed()

    # (the methods every node has)

    def do_getNodeName(self):
        return self.name

    def do_getNodeType(self):
        return self.type

    def do_getNodeTypeName(self):
        return _TYPE_NAMES[self.type]

    def do_getNodeValue(self):
        return self.data

    def do_setNodeValue(self, value):
        _arg(value, "node value")

    def do_getTextContent(self):
        return self.data

    def do_setTextContent(self, text):
        _arg(text, "text content")

    def do_getChildNodes(self):
        return _NodeList(self, lambda: self.kids)

    def do_getChildren(self):
        return _Array(list(self.kids)).one()

    def do_hasChildNodes(self):
        return len(self.kids) > 0

    def do_getFirstChild(self):
        return self.kids[0] if self.kids else _none()

    def do_getLastChild(self):
        return self.kids[-1] if self.kids else _none()

    def do_getNextSibling(self):
        return self.beside(1)

    def do_getPreviousSibling(self):
        return self.beside(-1)

    def do_getParentNode(self):
        return self.parent if self.parent is not None else _none()

    def do_getOwnerDocument(self):
        return self.document()

    def do_getBaseURI(self):
        return self.document().uri

    def based(self):
        """for a node whose own page and W3C's say nothing of an xml:base around it: only without one"""
        e = self.owner if self.type == 2 else self.parent
        while e is not None and e.type == 1:
            if e.find("xml:base") is not None:
                raise _later("getBaseURI of a %s node inside an element with an xml:base attribute (that of the element gives the element's)"
                             % self.mclass.split(".")[-1])
            e = e.parent
        return self.document().uri

    def do_getLocalName(self):
        return self.local()

    def do_getPrefix(self):
        return self.prefix()

    def do_getNamespaceURI(self):
        return self.ns or ""

    def do_getAttributes(self):
        return _NodeMap(self, lambda: self.attrs)

    def do_hasAttributes(self):
        return len(self.attrs) > 0

    def do_normalize(self):
        pass

    def do_isSameNode(self, other):
        return other is self

    def do_isEqualNode(self, other):
        return isinstance(other, _Node) and other.type == self.type and other.name == self.name and other.data == self.data

    def element(self):
        """the element whose namespaces hold here"""
        return self.parent if self.parent is not None and self.parent.type == 1 else None

    def do_lookupNamespaceURI(self, prefix):
        prefix, e = _arg(prefix, "prefix"), self.element()
        return (_namespace(e, prefix) if e is not None else None) or ""

    def do_lookupPrefix(self, uri):
        uri, e = _arg(uri, "namespace URI"), self.element()
        return _prefix(e, uri) if e is not None and uri else ""

    def do_isDefaultNamespace(self, uri):
        uri, e = _arg(uri, "namespace URI"), self.element()
        return _is_default(e, uri)

    def do_DOCUMENT_POSITION_DISCONNECTED(self):
        return 1

    def do_DOCUMENT_POSITION_PRECEDING(self):
        return 2

    def do_DOCUMENT_POSITION_FOLLOWING(self):
        return 4

    def do_DOCUMENT_POSITION_CONTAINS(self):
        return 8

    def do_DOCUMENT_POSITION_CONTAINED_BY(self):
        return 16

    def do_compareDocumentPosition(self, other):
        if not isinstance(other, _Node):
            raise _err("compareDocumentPosition: the other node must be a node.")
        if other is self:
            return 0
        a, b = _line(self), _line(other)
        if a[0] is not b[0]:
            # (32: the order of two nodes in different trees is the implementation's own; here, the older first)
            return 1 + 32 + (4 if self.serial < other.serial else 2)
        k = 0
        while k < len(a) and k < len(b) and a[k] is b[k]:
            k += 1
        if k == len(b):
            return 8 + 2
        if k == len(a):
            return 16 + 4
        x, y, p = a[k], b[k], a[k - 1]
        if x.type == 2 or y.type == 2:
            if x.type == y.type:
                return 32 + (4 if _index(p.attrs, x) < _index(p.attrs, y) else 2)
            return 4 if x.type == 2 else 2
        return 4 if p.place(x) < p.place(y) else 2

    def do_getNodeIndex(self):
        # (its page doesn't say whether the first node is 0 or 1)
        raise _later("getNodeIndex")

    def do_cloneNode(self, deep):
        return _copied(self, _flag(deep, "deep"), self.document())

    def do_getSchemaTypeInfo(self):
        raise _later("getSchemaTypeInfo (validation with a schema)")

    # (children)

    def do_appendChild(self, child):
        self.insert(child)
        return child

    def do_insertBefore(self, new, ref):
        self.insert(new, None if type(ref) is _Array and not ref.a or type(ref) is np.ndarray and ref.size == 0 else ref)
        return new

    def do_removeChild(self, child):
        if not isinstance(child, _Node) or child.parent is not self:
            raise _err("The given node is not a child of this node.")
        self.drop(child)
        return child

    def do_replaceChild(self, new, old):
        if old is None:
            raise _err("The given node is not a child of this node.")
        self.insert(new, old, True)
        return new

    def do_getElementsByTagName(self, name):
        name = _arg(name, "tag name")
        return _NodeList(self, lambda: [n for n in self.below() if n.type == 1 and (name == "*" or n.name == name)])

    def do_getElementsByTagNameNS(self, uri, local):
        uri, local = _arg(uri, "namespace URI"), _arg(local, "local name")
        return _NodeList(self, lambda: [n for n in self.below() if n.type == 1 and (uri == "*" or (n.ns or "") == uri)
                                        and (local == "*" or n.local() == local)])

    def get_TextContent(self):
        return self.do_getTextContent()

    def get_Children(self):
        return self.do_getChildren()


_TYPE_NAMES = {1: "ELEMENT_NODE", 2: "ATTRIBUTE_NODE", 3: "TEXT_NODE", 4: "CDATA_SECTION_NODE", 7: "PROCESSING_INSTRUCTION_NODE",
               8: "COMMENT_NODE", 9: "DOCUMENT_NODE", 10: "DOCUMENT_TYPE_NODE", 11: "DOCUMENT_FRAGMENT_NODE"}


def _index(items, x):
    for i, y in enumerate(items):
        if y is x:
            return i
    return -1


def _line(n):
    """a node's ancestors from the top, and the node"""
    out = []
    while n is not None:
        out.append(n)
        n = n.owner if n.type == 2 else n.parent
    return out[::-1]


def _base(e):
    """an element's base URI, by the xml:base attributes on it and around it (XML Base, sections 4.1 and 4.2)"""
    refs = []
    while e is not None and e.type == 1:
        a = e.find("xml:base")
        if a is not None:
            refs.append(a.data)
        e = e.parent
    return refs


def _resolved(base, ref):
    """a URI reference as an absolute URI without a fragment (RFC 3986, sections 5.1 and 5.2), "" if base isn't absolute"""
    def parts(s):
        return _re.match(r"(?:([A-Za-z][A-Za-z0-9+.-]*):)?(?://([^/?#]*))?([^?#]*)(?:\?([^#]*))?", s, _re.S).groups()

    def clean(path):
        # (5.2.4: the segments . and ..)
        out, segments = [], path.split("/")
        for i, s in enumerate(segments):
            if s == ".." and len(out) > (path[:1] == "/"):
                out.pop()
            elif s not in (".", ".."):
                out.append(s)
            if s in (".", "..") and i == len(segments) - 1:
                out.append("")
        return "/".join(out)
    scheme, host, path, query = parts(ref)
    if scheme is None:
        scheme, h, p, q = parts(base)
        if scheme is None:
            return ""
        if host is None:
            host = h
            if not path:
                path, query = p, q if query is None else query
            elif path[0] != "/":
                path = "/" + path if h is not None and not p else p[:p.rfind("/") + 1] + path
                path = clean(path)
            else:
                path = clean(path)
        else:
            path = clean(path)
    else:
        path = clean(path)
    return scheme + ":" + ("" if host is None else "//" + host) + path + ("" if query is None else "?" + query)


def _wrong_binding(prefix, uri):
    """why a declaration can't bind a prefix ('': the default namespace) to a namespace, or None (Namespaces in XML 1.0,
    sections 3 and 5)"""
    if prefix == "xmlns":
        return "the prefix xmlns can't be declared"
    if (prefix == "xml") != (uri == _XML):
        return "the prefix xml and the namespace %s belong together" % _XML
    if uri == _XMLNS:
        return "the namespace %s can't be declared" % _XMLNS
    if prefix and not uri:
        return "the namespace prefix '%s' is declared empty" % prefix
    return None


def _namespace(e, prefix):
    """the namespace a prefix ('': the default) has at an element, or None (DOM Level 3 Core, appendix B.4)"""
    if prefix == "xml":
        return _XML
    if prefix == "xmlns":
        return _XMLNS
    decl = "xmlns:" + prefix if prefix else "xmlns"
    while e is not None and e.type == 1:
        if e.ns and e.prefix() == prefix:
            return e.ns
        for a in e.attrs:
            if a.name == decl:
                return a.data or None
        e = e.parent
    return None


def _is_default(e, uri):
    """whether a namespace is the default one at an element (appendix B.3, which passes over what createElement made)"""
    while e is not None and e.type == 1:
        if not e.level1 and not e.prefix():
            return (e.ns or "") == uri
        for a in e.attrs:
            if a.name == "xmlns":
                return a.data == uri
        e = e.parent
    return False


def _prefix(e, uri):
    """a prefix that has a namespace at an element, or '' (appendix B.2)"""
    x = e
    while x is not None and x.type == 1:
        found = [x.prefix()] if x.ns == uri else []
        found += [a.name[6:] for a in x.attrs if a.name.startswith("xmlns:") and a.data == uri]
        for p in found:
            if p and _namespace(e, p) == uri:
                return p
        x = x.parent
    return ""


def _copied(top, deep, doc):
    """a copy of a node, with everything under it when deep, owned by doc"""
    if top.type == 9:
        doc = new = _Document()
        for k in ("uri", "input", "encoding", "standalone", "version", "defaults"):
            setattr(new, k, getattr(top, k))
    elif top.type == 10:
        raise _later("Copying a DocumentType node")
    else:
        new = _shallow(top, doc)
    todo = [(top, new)] if deep else []
    while todo:
        old, to = todo.pop()
        for c in old.kids:
            if c.type == 10:
                raise _later("Copying a document with a document type")
            n = _shallow(c, doc)
            n.parent = to
            to.kids.append(n)
            if c.kids:
                todo.append((c, n))
    return new


def _shallow(n, doc):
    if n.type == 1:
        new = _Element(doc, n.name, n.ns)
        new.level1 = n.level1
        for a in n.attrs:
            b = _shallow(a, doc)
            b.owner = new
            new.attrs.append(b)
        return new
    if n.type == 2:
        new = _Attr(doc, n.name, n.data, n.ns)
        new.id = n.id
        return new
    if n.type == 11:
        return _Fragment(doc)
    if n.type == 7:
        return _PI(doc, n.name, n.data)
    return type(n)(doc, n.data)


class _Parent(_Node):
    """a node that has children"""

    def __init__(self, doc):
        _Node.__init__(self, doc)
        self.kids = []

    def allowed(self, new, but=None):
        for n in new:
            if n.type in (2, 9, 10):
                raise _err("A %s node cannot be a child of a %s node." % (n.mclass.split(".")[-1], self.mclass.split(".")[-1]))

    def do_getTextContent(self):
        return self.text()

    def do_setTextContent(self, text):
        text = _arg(text, "text content")
        for c in self.kids:
            c.parent = None
        self.kids = []
        if text:
            t = _TextNode(self.doc, text)
            t.parent = self
            self.kids.append(t)
        self.changed()

    def set_TextContent(self, v):
        self.do_setTextContent(v)

    def do_normalize(self):
        for p in [self] + [n for n in self.below() if n.type == 1]:
            out = []
            for c in p.kids:
                if c.type == 3 and (not c.data or out and out[-1].type == 3):
                    if c.data:
                        out[-1].data += c.data
                    c.parent = None
                else:
                    out.append(c)
            p.kids = out
        self.changed()


class _Element(_Parent):
    mclass = _DOM + "Element"
    shown = ("TagName", "HasAttributes", "TextContent", "Children")
    type = 1
    methods = _NODE_METHODS + _CHILD_METHODS + _CONTAINER_METHODS + (
        "getAttribute", "getAttributeNS", "getAttributeNode", "getAttributeNodeNS", "getChildElementCount",
        "getFirstElementChild", "getLastElementChild", "getNextElementSibling", "getPreviousElementSibling", "getTagName",
        "hasAttribute", "hasAttributeNS", "removeAttribute", "removeAttributeNS", "removeAttributeNode", "setAttribute",
        "setAttributeNS", "setAttributeNode", "setAttributeNodeNS", "setIDAttribute", "setIDAttributeNS", "setIDAttributeNode",
        "getSchemaTypeInfo")

    def __init__(self, doc, name, ns=None):
        _Parent.__init__(self, doc)
        self.name, self.ns, self.attrs = name, ns, []
        # (made by createElement, which knows no namespaces: written as it is named)
        self.level1 = False

    def get_TagName(self):
        return self.name

    def get_HasAttributes(self):
        return len(self.attrs) > 0

    def element(self):
        return self

    def do_getBaseURI(self):
        base = self.document().uri
        for ref in reversed(_base(self)):
            base = _resolved(base, ref)
        return base

    def find(self, name):
        for a in self.attrs:
            if a.name == name:
                return a
        return None

    def find_ns(self, uri, local):
        uri, local = _arg(uri, "namespace URI"), _arg(local, "local name")
        for a in self.attrs:
            if (a.ns or "") == uri and a.local() == local:
                return a
        return None

    def take(self, a):
        """an attribute removed"""
        if self.document().defaults:
            raise _later("Removing an attribute in a document whose DTD gives attributes default values")
        del self.attrs[_index(self.attrs, a)]
        a.owner = None
        self.changed()

    def put(self, a, old):
        """an attribute added, in the place of old"""
        if not isinstance(a, _Attr):
            raise _err("The attribute must be a matlab.io.xml.dom.Attr object.")
        if a.document() is not self.document():
            raise _err("The attribute belongs to another document: import it with importNode first.")
        if a.owner is self:
            return a
        if a.owner is not None:
            raise _err("The attribute belongs to another element: set a copy of it (cloneNode).")
        a.owner = self
        if old is None:
            self.attrs.append(a)
        else:
            self.attrs[_index(self.attrs, old)] = a
            old.owner = None
        self.changed()
        return a if old is None else old

    def do_getTagName(self):
        return self.name

    def do_getAttribute(self, name):
        a = self.find(_arg(name, "attribute name"))
        return a.data if a is not None else ""

    def do_getAttributeNS(self, uri, local):
        a = self.find_ns(uri, local)
        return a.data if a is not None else ""

    def do_getAttributeNode(self, name):
        return self.find(_arg(name, "attribute name")) or _none("Attr")

    def do_getAttributeNodeNS(self, uri, local):
        return self.find_ns(uri, local) or _none("Attr")

    def do_hasAttribute(self, name):
        return self.find(_arg(name, "attribute name")) is not None

    def do_hasAttributeNS(self, uri, local):
        return self.find_ns(uri, local) is not None

    def do_setAttribute(self, name, value):
        name, value = _arg(name, "attribute name"), _arg(value, "attribute value")
        a = self.find(name)
        if a is None:
            self.put(_Attr(self.doc, _named(name), value), None)
        else:
            a.do_setValue(Char(value))

    def do_setAttributeNS(self, uri, name, value):
        uri, name, value = _arg(uri, "namespace URI"), _arg(name, "attribute name"), _arg(value, "attribute value")
        _check_ns(uri, name)
        a = self.find_ns(Char(uri), Char(name.rpartition(":")[2]))
        if a is None:
            self.put(_Attr(self.doc, name, value, uri or None), None)
        else:
            a.name = name
            a.do_setValue(Char(value))

    def do_setAttributeNode(self, a):
        return self.put(a, self.find(a.name) if isinstance(a, _Attr) else None)

    def do_setAttributeNodeNS(self, a):
        return self.put(a, self.find_ns(Char(a.ns or ""), Char(a.local())) if isinstance(a, _Attr) else None)

    def do_removeAttribute(self, name):
        a = self.find(_arg(name, "attribute name"))
        if a is not None:
            self.take(a)

    def do_removeAttributeNS(self, uri, local):
        a = self.find_ns(uri, local)
        if a is not None:
            self.take(a)

    def own(self, a):
        if not isinstance(a, _Attr) or a.owner is not self:
            raise _err("The element does not have the given attribute.")
        return a

    def do_removeAttributeNode(self, a):
        self.take(self.own(a))
        return a

    def do_setIDAttribute(self, name, tf):
        self.own(self.find(_arg(name, "attribute name"))).id = _flag(tf, "The last argument")

    def do_setIDAttributeNS(self, uri, local, tf):
        self.own(self.find_ns(uri, local)).id = _flag(tf, "The last argument")

    def do_setIDAttributeNode(self, a, tf):
        self.own(a).id = _flag(tf, "The last argument")

    def elements(self):
        return [c for c in self.kids if c.type == 1]

    def do_getChildElementCount(self):
        return len(self.elements())

    def do_getFirstElementChild(self):
        return (self.elements() or [_none("Element")])[0]

    def do_getLastElementChild(self):
        return (self.elements() or [_none("Element")])[-1]

    def do_getNextElementSibling(self):
        return self.beside(1, True)

    def do_getPreviousElementSibling(self):
        return self.beside(-1, True)

    def do_isEqualNode(self, other):
        # (the page compares the names, the namespace and the base URI, and says attributes' values don't matter; W3C's
        # isEqualNode compares everything: answered where both agree)
        if other is self:
            return True
        if not isinstance(other, _Element) or (other.name, other.ns, other.do_getBaseURI()) != (self.name, self.ns, self.do_getBaseURI()):
            return False
        if _same_tree(self, other):
            return True
        raise _later("isEqualNode of two elements with the same name and different attributes or children")


def _same_tree(a, b):
    todo = [(a, b)]
    while todo:
        x, y = todo.pop()
        if x.type != y.type or x.name != y.name or x.data != y.data or x.ns != y.ns or len(x.kids) != len(y.kids):
            return False
        if sorted((t.name, t.ns or "", t.data) for t in x.attrs) != sorted((t.name, t.ns or "", t.data) for t in y.attrs):
            return False
        todo.extend(zip(x.kids, y.kids))
    return True


def _check_ns(uri, name):
    """the namespace errors of DOM Level 3 Core's createElementNS and setAttributeNS"""
    _named(name, True)
    p = name.rpartition(":")[0]
    if p and not uri or p == "xml" and uri != _XML or ("xmlns" in (p, name)) != (uri == _XMLNS):
        raise _err("The name '%s' does not agree with the namespace '%s'." % (name, uri))


class _Attr(_Node):
    mclass = _DOM + "Attr"
    shown = ("IsID", "Name", "Value", "TextContent", "Children")
    type = 2
    methods = tuple(m for m in _NODE_METHODS if m not in ("getAttributes", "getChildNodes", "getFirstChild", "getLastChild", "hasAttributes")) + (
        "getName", "getOwnerElement", "getSchemaTypeInfo", "getSpecified", "getValue", "isID", "setValue")

    def __init__(self, doc, name, value="", ns=None):
        _Node.__init__(self, doc)
        self.name, self.data, self.ns, self.id = name, value, ns, False

    def get_IsID(self):
        return self.id

    def get_Name(self):
        return self.name

    def get_Value(self):
        return self.data

    def set_Value(self, v):
        self.do_setValue(v)

    def element(self):
        return self.owner

    def do_getBaseURI(self):
        return self.based()

    def do_getChildren(self):
        # (W3C: an attribute's value is a Text node under it)
        raise _later("The Text node under an Attr node (getValue gives its text)")

    def get_Children(self):
        return _Hidden() if self.data else _Array([])

    def do_hasChildNodes(self):
        return self.data != ""

    def do_getName(self):
        return self.name

    def do_getValue(self):
        return self.data

    def do_setValue(self, v):
        self.data = _arg(v, "attribute value")
        self.changed()

    do_setNodeValue = do_setTextContent = do_setValue

    def do_isID(self):
        return self.id

    def do_getOwnerElement(self):
        return self.owner if self.owner is not None else _none("Element")

    def do_getSpecified(self):
        if self.document().defaults:
            raise _later("getSpecified in a document whose DTD gives attributes default values")
        return True

    def do_isEqualNode(self, other):
        return isinstance(other, _Attr) and other.name == self.name


class _Hidden(_Handle):
    """an attribute's Text node, for the display only"""
    mclass = _DOM + "Text"


class _Data(_Node):
    """Text, CDATASection and Comment"""
    shown = ("Length", "TextContent")
    methods = _NODE_METHODS + ("appendData", "deleteData", "getData", "getLength", "insertData", "replaceData", "setData", "substringData")

    def __init__(self, doc, data):
        _Node.__init__(self, doc)
        self.data = data

    def get_Length(self):
        return len(self.data)

    def do_getBaseURI(self):
        return self.based()

    def do_getData(self):
        return self.data

    def do_getLength(self):
        return len(self.data)

    def do_setData(self, v):
        self.data = _arg(v, "data")
        self.changed()

    do_setNodeValue = do_setTextContent = do_setData

    def at(self, index):
        i = _count(index)
        if i > len(self.data):
            raise _err("The index %d is past the end of the node's %d characters." % (i, len(self.data)))
        return i

    def do_appendData(self, v):
        self.data += _arg(v, "data")
        self.changed()

    def do_substringData(self, index, count):
        i = self.at(index)
        return self.data[i:i + _count(count, "count")]

    def do_replaceData(self, index, count, v):
        i, n, v = self.at(index), _count(count, "count"), _arg(v, "data")
        self.data = self.data[:i] + v + self.data[i + n:]
        self.changed()

    def do_insertData(self, index, v):
        self.do_replaceData(index, 0.0, v)

    def do_deleteData(self, index, count):
        self.do_replaceData(index, count, Char(""))


class _TextNode(_Data):
    mclass = _DOM + "Text"
    type = 3
    name = "#text"
    methods = _Data.methods + ("splitText",)

    def do_splitText(self, index):
        i = self.at(index)
        new = type(self)(self.doc, self.data[i:])
        self.data = self.data[:i]
        self.changed()
        if self.parent is not None:
            nxt = self.do_getNextSibling()
            self.parent.insert(new, nxt if isinstance(nxt, _Node) else None)
        return new


class _CDATA(_TextNode):
    mclass = _DOM + "CDATASection"
    type = 4
    name = "#cdata-section"

    def set_TextContent(self, v):
        self.do_setData(v)


class _Comment(_Data):
    mclass = _DOM + "Comment"
    type = 8
    name = "#comment"


class _PI(_Node):
    mclass = _DOM + "ProcessingInstruction"
    shown = ("Target", "Data")
    type = 7
    methods = _NODE_METHODS + ("getData", "getTarget", "setData")

    def __init__(self, doc, target, data):
        _Node.__init__(self, doc)
        self.name, self.data = target, data

    def get_Target(self):
        return self.name

    def get_Data(self):
        return self.data

    def set_Data(self, v):
        self.do_setData(v)

    def do_getTarget(self):
        return self.name

    def do_getData(self):
        return self.data

    def do_setData(self, v):
        self.data = _arg(v, "data")
        self.changed()

    do_setNodeValue = do_setTextContent = do_setData

    def do_getBaseURI(self):
        # (XML Base, section 4.3: that of the element it is in, or of the document)
        return (self.element() or self.document()).do_getBaseURI()


class _Fragment(_Parent):
    mclass = _DOM + "DocumentFragment"
    type = 11
    name = "#document-fragment"
    methods = _NODE_METHODS + _CHILD_METHODS + ("child", "getLength", "item")

    def do_getLength(self):
        return len(self.kids)

    def do_item(self, index):
        i = _count(index)
        return self.kids[i] if i < len(self.kids) else _none()

    def do_child(self, index):
        return _one_based(self.kids, index)


def _one_based(items, index):
    i = _count(index)
    if i == 0:
        raise _err("The index must be a positive integer.")
    return items[i - 1] if i <= len(items) else _none()


class _DocType(_Node):
    mclass = _DOM + "DocumentType"
    shown = ("Name", "PublicID", "SystemID", "InternalSubset", "TextContent", "Children")
    type = 10
    methods = ("getName", "getEntities", "getInternalSubset", "getNotations", "getPublicID", "getSystemID", "getNodeName",
               "getNodeType", "getNodeTypeName", "getNextSibling", "getPreviousSibling", "getParentNode", "getOwnerDocument", "isSameNode")

    def __init__(self, doc, name, public, system, subset=False):
        _Node.__init__(self, doc)
        self.name, self.public, self.system, self.subset = name, public, system, subset

    def get_Name(self):
        return self.name

    def get_PublicID(self):
        return self.public

    def get_SystemID(self):
        return self.system

    def get_InternalSubset(self):
        return self.do_getInternalSubset()

    do_getName, do_getPublicID, do_getSystemID = get_Name, get_PublicID, get_SystemID

    def internal(self, what):
        if self.subset:
            raise _later("%s of a document type with declarations of its own (an internal subset)" % what)

    def do_getInternalSubset(self):
        self.internal("The internal subset")
        return ""

    def do_getEntities(self):
        self.internal("The entities")
        return _NodeMap(self, lambda: ())

    def do_getNotations(self):
        self.internal("The notations")
        return _NodeMap(self, lambda: ())

    def blocks(self):
        if self.subset:
            show = [p for p in self.shown if p != "InternalSubset"]
            return ["  DocumentType with properties:"], ["\n".join("%s: %s" % (p.rjust(18), _shown(self, p)) for p in show)], True
        return _Node.blocks(self)


class _Document(_Parent):
    mclass = _DOM + "Document"
    shown = ("Children", "InputEncoding", "XMLEncoding", "XMLStandalone", "XMLVersion", "DocumentURI", "TextContent")
    type = 9
    name = "#document"
    methods = _NODE_METHODS + _CHILD_METHODS + _CONTAINER_METHODS + (
        "createAttribute", "createAttributeNS", "createCDATASection", "createComment", "createDocumentFragment", "createElement",
        "createElementNS", "createProcessingInstruction", "createTextNode", "getDoctype", "getDocumentElement", "getDocumentURI",
        "getElementByID", "getInputEncoding", "getXMLStandalone", "getXMLVersion", "getXmlEncoding", "importNode", "renameNode",
        "setDocumentURI", "setXMLStandalone", "createNSResolver", "getDOMConfig", "normalizeDocument")

    def __init__(self):
        self.ver = 0
        _Parent.__init__(self, None)
        self.uri = self.input = self.encoding = self.version = ""
        self.standalone = False
        self.defaults = False  # (its DTD gives attributes default values)

    def root(self):
        for c in self.kids:
            if c.type == 1:
                return c
        return None

    element = root

    def allowed(self, new, but=None):
        for n in new:
            if n.type not in (1, 7, 8):
                raise _err("A %s node cannot be a child of a Document node." % n.mclass.split(".")[-1])
        old = [c for c in self.kids if c.type == 1 and c is not but and not any(c is n for n in new)]
        if len(old) + sum(1 for n in new if n.type == 1) > 1:
            raise _err("The document has a root element already.")

    def by_id(self, value):
        for n in self.below():
            for a in n.attrs:
                if a.id and a.data == value:
                    return n
        return None

    def get_InputEncoding(self):
        return self.input

    def get_XMLEncoding(self):
        return self.encoding

    def get_XMLStandalone(self):
        return self.standalone

    def set_XMLStandalone(self, v):
        self.standalone = _flag(v, "XMLStandalone")

    def get_XMLVersion(self):
        return self.version

    def get_DocumentURI(self):
        return self.uri

    def get_Configuration(self):
        raise _later("A document's Configuration (the options of normalizeDocument)")

    do_getInputEncoding, do_getXmlEncoding, do_getXMLStandalone, do_getXMLVersion, do_getDocumentURI = (
        get_InputEncoding, get_XMLEncoding, get_XMLStandalone, get_XMLVersion, get_DocumentURI)
    do_setXMLStandalone = set_XMLStandalone

    def do_setDocumentURI(self, uri):
        self.uri = _arg(uri, "document URI")

    def do_createNSResolver(self, node):
        raise _later("createNSResolver")

    do_getDOMConfig = get_Configuration

    def do_normalizeDocument(self):
        raise _later("normalizeDocument (normalize of an element joins its Text nodes)")

    # (the page: a document has no text, and setTextContent and normalize do nothing)

    def do_getTextContent(self):
        return ""

    def set_TextContent(self, v):
        _arg(v, "text content")

    do_setTextContent = set_TextContent

    def do_normalize(self):
        pass

    def do_lookupNamespaceURI(self, prefix):
        _arg(prefix, "prefix")
        return ""

    def do_lookupPrefix(self, uri):
        _arg(uri, "namespace URI")
        return ""

    def do_isEqualNode(self, other):
        return isinstance(other, _Document) and other.uri == self.uri and _same_tree(self, other)

    def do_getDocumentElement(self):
        return self.root() or _none("Element")

    def do_getDoctype(self):
        for c in self.kids:
            if c.type == 10:
                return c
        return _none("DocumentType")

    def do_getElementByID(self, value):
        return self.by_id(_arg(value, "ID")) or _none("Element")

    def do_createElement(self, name):
        if self.defaults:
            raise _later("createElement in a document whose DTD gives attributes default values")
        e = _Element(self, _named(_arg(name, "element name")))
        e.level1 = True
        return e

    def do_createElementNS(self, uri, name):
        uri, name = _arg(uri, "namespace URI"), _arg(name, "element name")
        if self.defaults:
            raise _later("createElementNS in a document whose DTD gives attributes default values")
        _check_ns(uri, name)
        return _Element(self, name, uri or None)

    def do_createAttribute(self, name):
        return _Attr(self, _named(_arg(name, "attribute name")))

    def do_createAttributeNS(self, uri, name):
        uri, name = _arg(uri, "namespace URI"), _arg(name, "attribute name")
        _check_ns(uri, name)
        return _Attr(self, name, "", uri or None)

    def do_createTextNode(self, data):
        return _TextNode(self, _arg(data, "text"))

    def do_createCDATASection(self, data):
        return _CDATA(self, _arg(data, "text"))

    def do_createComment(self, data):
        return _Comment(self, _arg(data, "comment"))

    def do_createProcessingInstruction(self, target, data):
        return _PI(self, _named(_arg(target, "target")), _arg(data, "data"))

    def do_createDocumentFragment(self):
        return _Fragment(self)

    def do_importNode(self, node, deep=True):
        if not isinstance(node, _Node) or node.type in (9, 10):
            raise _err("importNode: the node must be a node other than a document or a document type.")
        return _copied(node, _flag(deep, "deep"), self)

    def do_renameNode(self, node, uri, name):
        uri, name = _arg(uri, "namespace URI"), _arg(name, "name")
        if not isinstance(node, (_Element, _Attr)) or node.document() is not self:
            raise _err("renameNode: the node must be an element or an attribute of this document.")
        _check_ns(uri, name)
        if node.type == 2 and node.owner is not None and any(a is not node and a.name == name for a in node.owner.attrs):
            raise _err("The element has an attribute named '%s' already." % name)
        if node.type == 2 and uri and node.owner is not None and node.owner.find_ns(Char(uri), Char(name.rpartition(":")[2])) not in (None, node):
            raise _err("The element has an attribute with the local name '%s' in the namespace '%s' already." % (name.rpartition(":")[2], uri))
        node.name, node.ns, node.level1 = name, uri or None, False
        self.changed()
        return node


# ------------------------------------------------------------------ lists of nodes


class _Items(_Handle):
    """a list that follows the document: its items are found again after a change"""

    def __init__(self, of, find):
        self.of, self.find, self.ver, self.found = of, find, None, ()

    def items(self):
        ver = self.of.document().ver
        if ver != self.ver:
            self.found, self.ver = list(self.find()), ver
        return self.found

    def get_Length(self):
        return len(self.items())

    do_getLength = get_Length

    def do_item(self, index):
        i, a = _count(index), self.items()
        return a[i] if i < len(a) else _none()


class _NodeList(_Items):
    mclass = _DOM + "NodeList"
    shown = ("Length", "TextContent")
    methods = ("getLength", "getTextContent", "item", "node")

    def get_TextContent(self):
        return "".join(n.do_getTextContent() for n in self.items())

    do_getTextContent = get_TextContent

    def do_node(self, index):
        return _one_based(self.items(), index)


class _NodeMap(_Items):
    mclass = _DOM + "NamedNodeMap"
    shown = ("Length",)
    methods = ("getLength", "getNamedItem", "getNamedItemNS", "item")

    def do_getNamedItem(self, name):
        name = _arg(name, "name")
        for n in self.items():
            if n.name == name:
                return n
        return _none()

    def do_getNamedItemNS(self, uri, name):
        uri, name = _arg(uri, "namespace"), _arg(name, "name")
        for n in self.items():
            if (n.ns or "") == uri and n.local() == name:
                return n
        return _none()


# ------------------------------------------------------------------ options


class _Options(_Handle):
    """options with their default values; only those in `works` can have another value here"""
    options = ()
    works = ()

    def __init__(self):
        self.v = dict(self.options)
        self.shown = tuple(self.v)

    def getprop(self, name):
        if name not in self.v:
            return _Handle.getprop(self, name)
        v = self.v[name]
        return np.zeros((0, 0)) if v is None else v

    def setprop(self, name, v):
        old = self.getprop(name)
        if type(old) is bool:
            v = _flag(v, name)
            if name not in self.works and v != self.v[name]:
                raise _later("%s = %s" % (name, "true" if v else "false"))
            self.v[name] = v
        elif not (type(v) is np.ndarray and v.size == 0):
            raise _later("The option %s" % name)
        return self


class _ParserOptions(_Options):
    mclass = _DOM + "ParserConfiguration"
    works = ("Namespaces", "LoadExternalDTD", "DisallowDoctype", "Comments")
    options = (("Namespaces", True), ("LoadExternalDTD", True), ("DisableEntityResolution", False), ("DisallowDoctype", False),
               ("Entities", True), ("StandardURIConformant", False), ("Validate", False), ("SkipDTDValidation", False),
               ("Comments", True), ("DoXInclude", False), ("ExternalSchemaLocation", None),
               ("ExternalNoNamespaceSchemaLocation", None), ("LoadSchema", True), ("Schema", False), ("ValidateIfSchema", False),
               ("SchemaFullChecking", False), ("DatatypeNormalization", False), ("IgnoreAnnotations", False),
               ("ValidateAnnotations", False), ("GenerateSyntheticAnnotations", False), ("CacheGrammarFromParse", False),
               ("UseCachedGrammarInParse", False), ("HandleMultipleImports", False), ("HasPSVI", False),
               ("IdentityConstraintChecking", True), ("EntityResolver", None), ("ErrorHandler", None))


class _WriterOptions(_Options):
    mclass = _DOM + "WriterConfiguration"
    works = ("XMLDeclaration", "DTD", "BOM", "DiscardDefaultContent", "SplitCDATASections")
    options = (("FormatPrettyPrint", False), ("XMLDeclaration", True), ("DTD", True), ("BOM", False),
               ("DiscardDefaultContent", True), ("SplitCDATASections", True))


# ------------------------------------------------------------------ parsing


class _Parser(_Handle):
    mclass = _DOM + "Parser"
    shown = ("Configuration",)
    methods = ("parseFile", "parseString")

    def __init__(self):
        self.conf = _ParserOptions()

    def get_Configuration(self):
        return self.conf

    def set_Configuration(self, v):
        if v is not self.conf:
            raise _err("Unable to set the 'Configuration' property of class '%s' because it is read-only." % self.mclass,
                       "MATLAB:class:SetProhibited")

    def do_parseString(self, text):
        return _parsed(_arg(text, "XML markup"), self.conf.v, "")

    def do_parseFile(self, path):
        return _parsed_file(_arg(path, "file path"), self.conf.v)


def _parsed_file(path, conf):
    import os
    name = path
    if not os.path.isfile(name) and not os.path.isabs(name):
        import _matlab_files
        name = _matlab_files.find_file(path) or path
    try:
        with open(name, "rb") as f:
            data = f.read()
    except OSError:
        raise _err("Unable to open the file '%s'." % path)
    from urllib.parse import quote
    full = os.path.abspath(name)
    return _parsed(data, conf, "file://" + quote(full))


# (what markup holds, each a whole: comments, CDATA sections, processing instructions, declarations, start tags)
_MARKUP = _re.compile(r"""<!--.*?-->|<!\[CDATA\[.*?\]\]>|<\?.*?\?>|<(?:!ATTLIST|!ENTITY|!NOTATION|[^!?/])(?:[^"'>]|"[^"]*"|'[^']*')*>""", _re.S)
_REFERENCE = _re.compile("&([^#;&<][^;&<]*);")


def _attribute_entity(data, encoding):
    """the name of the first entity, other than XML's own five, that an attribute's value or its default refers to; None
    without one.  data: a document that has a document type declaration"""
    if type(data) is not str:
        wide = {b"\xff\xfe": "utf-16", b"\xfe\xff": "utf-16", b"<\0": "utf-16-le", b"\0<": "utf-16-be"}.get(data[:2])
        try:
            data = data.decode(wide or encoding, "replace")
        except LookupError:
            data = data.decode("latin-1")
    if "&" not in data:
        return None
    for m in _MARKUP.finditer(data):
        s = m.group()
        if "&" in s and s[1] not in "!?" or s.startswith("<!ATTLIST"):
            for name in _REFERENCE.findall(s):
                if name not in ("amp", "lt", "gt", "quot", "apos"):
                    return name
    return None


def _parsed(data, conf, uri):
    """the document of XML markup, a string or a file's bytes"""
    import pyexpat
    doc = _Document()
    doc.uri = uri
    if type(data) is not str:
        doc.input = "UTF-16" if data[:2] in (b"\xff\xfe", b"\xfe\xff") else "UTF-8"
    p = pyexpat.ParserCreate()
    p.ordered_attributes = True
    p.buffer_text = True
    where = [doc]  # (the open elements)
    # (each open element's prefixes: a dictionary shared with its parent when it declares none)
    scopes = [{"": None, "xml": _XML, "xmlns": _XMLNS}]
    ids = set()
    state = {"cdata": False}

    def bad(why):
        return _err("XML parse error at line %d, column %d: %s." % (p.CurrentLineNumber, p.CurrentColumnNumber + 1, why))

    def add(n):
        n.parent = where[-1]
        where[-1].kids.append(n)

    def declaration(version, encoding, standalone):
        doc.version, doc.encoding, doc.standalone = version or "", encoding or "", standalone == 1
        if encoding and type(data) is not str:
            doc.input = encoding

    def doctype(name, system, public, subset):
        if conf["DisallowDoctype"]:
            raise bad("a document type declaration is not allowed (DisallowDoctype is true)")
        if system is not None and conf["LoadExternalDTD"]:
            raise _later("Loading an external DTD (set the parser's Configuration.LoadExternalDTD to false to ignore it)")
        # (pyexpat puts an entity's text into an attribute's value without a word)
        found = _attribute_entity(data, doc.input)
        if found:
            entity(found, 0)
        add(_DocType(doc, name, public or "", system or "", bool(subset)))

    def attlist(element, name, kind, default, required):
        if kind == "ID":
            ids.add((element, name))
        if default is not None:
            doc.defaults = True

    def uri_of(name, scope, attribute):
        prefix, colon, _ = name.rpartition(":")
        if attribute and not colon:
            return _XMLNS if name == "xmlns" else None
        if prefix not in scope:
            if conf["Namespaces"]:
                raise bad("the namespace prefix '%s' is not declared" % prefix)
            return None
        return scope[prefix]

    def start(name, flat):
        scope, pairs = scopes[-1], [(flat[i], flat[i + 1]) for i in range(0, len(flat), 2)]
        decl = [(k, v) for k, v in pairs if k == "xmlns" or k.startswith("xmlns:")]
        if decl:
            scope = dict(scope)
            for k, v in decl:
                why = _wrong_binding(k[6:], v) if conf["Namespaces"] else None
                if why:
                    raise bad(why)
                scope[k[6:]] = v or None
        if conf["Namespaces"]:
            for n in [name] + [k for k, _ in pairs]:
                if not _QNAME.match(n):
                    raise bad("'%s' is not a qualified name" % n)
            if name.startswith("xmlns:"):
                raise bad("an element can't have the prefix xmlns")
        e = _Element(doc, name, uri_of(name, scope, False))
        seen = set()
        for k, v in pairs:
            a = _Attr(doc, k, v, uri_of(k, scope, True))
            if a.ns:
                if (a.ns, a.local()) in seen:
                    raise bad("two attributes have the same name and namespace")
                seen.add((a.ns, a.local()))
            a.owner = e
            a.id = (name, k) in ids
            e.attrs.append(a)
        add(e)
        where.append(e)
        scopes.append(scope)

    def end(name):
        where.pop()
        scopes.pop()

    def text(s):
        kids = where[-1].kids
        if state["cdata"]:
            kids[-1].data += s
        elif kids and kids[-1].type == 3:
            kids[-1].data += s
        else:
            add(_TextNode(doc, s))

    def cdata_start():
        add(_CDATA(doc, ""))
        state["cdata"] = True

    def cdata_end():
        state["cdata"] = False

    def comment(s):
        # (one inside the document type is part of its internal subset)
        if conf["Comments"] and not state.get("dtd"):
            add(_Comment(doc, s))

    def instruction(target, s):
        if ":" in target and conf["Namespaces"]:
            raise bad("the target of a processing instruction can't have a colon")
        if not state.get("dtd"):
            add(_PI(doc, target, s))

    def doctype_start(*args):
        doctype(*args)
        state["dtd"] = True

    def doctype_end():
        state["dtd"] = False

    def entity(name, parameter):
        raise _later("A reference to an entity the document declares (&%s;)" % name)

    def rest(s):
        # (an external entity's reference comes here as text)
        if len(where) > 1 and s[:1] == "&":
            entity(s[1:-1], 0)

    p.XmlDeclHandler, p.StartDoctypeDeclHandler, p.EndDoctypeDeclHandler = declaration, doctype_start, doctype_end
    p.AttlistDeclHandler, p.StartElementHandler, p.EndElementHandler = attlist, start, end
    p.CharacterDataHandler, p.StartCdataSectionHandler, p.EndCdataSectionHandler = text, cdata_start, cdata_end
    p.CommentHandler, p.ProcessingInstructionHandler = comment, instruction
    p.DefaultHandler, p.SkippedEntityHandler = rest, entity
    try:
        p.Parse(data, True)
    except pyexpat.ExpatError as e:
        raise _err("XML parse error at line %d, column %d: %s." % (e.lineno, e.offset + 1, pyexpat.ErrorString(e.code)))
    return doc


# ------------------------------------------------------------------ writing

_ENCODINGS = {"UTF-8": "utf-8", "UTF8": "utf-8", "US-ASCII": "ascii", "ASCII": "ascii", "ISO-8859-1": "latin-1", "LATIN1": "latin-1",
              "UTF-16": "utf-16-le", "UTF-16LE": "utf-16-le", "UTF-16BE": "utf-16-be"}
_BOMS = {"utf-8": b"\xef\xbb\xbf", "utf-16-le": b"\xff\xfe", "utf-16-be": b"\xfe\xff"}


def _codec(name):
    c = _ENCODINGS.get(name.upper())
    if c is None:
        raise _later("The encoding '%s'" % name)
    return c


def _writable(s):
    m = _NOT_XML.search(s)
    if m is not None:
        raise _err("The character U+%04X cannot be part of an XML document." % ord(m.group()))
    return s


def _escaped(s, attribute):
    s = _writable(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\r", "&#xD;")
    if attribute:
        # (as references, a parser gives them back; as they are, it would make spaces of them)
        s = s.replace('"', "&quot;").replace("\t", "&#x9;").replace("\n", "&#xA;")
    return s


def _plain(s, codec):
    """a name, comment or processing instruction, where no reference can stand for a character"""
    try:
        s.encode(codec)
    except UnicodeEncodeError:
        raise _err("A name, comment or processing instruction holds a character the encoding does not have.")
    return _writable(s)


def _cdata(s, codec, split):
    """a CDATA section, split around ]]> and around characters the encoding lacks"""
    whole = "]]>" not in s
    try:
        s.encode(codec)
        lacking = False
    except UnicodeEncodeError:
        lacking = True
    if (lacking or not whole) and not split:
        raise _err("A CDATA section holds ']]>' or a character the encoding does not have, and SplitCDATASections is false.")
    out = "<![CDATA[" + _writable(s).replace("]]>", "]]]]><![CDATA[>") + "]]>"
    if lacking:
        done = []
        for c in out:
            try:
                c.encode(codec)
                done.append(c)
            except UnicodeEncodeError:
                done.append("]]>&#x%X;<![CDATA[" % ord(c))
        out = "".join(done)
    return out


def _check_attributes(e, attrs, scope):
    """an error for what no reader of XML with namespaces takes: a wrong declaration, or one name twice (Namespaces in XML
    1.0, sections 3, 5 and 6.3)"""
    seen = set()
    for k, v in attrs:
        prefix, colon, local = k.rpartition(":")
        if prefix == "xmlns" or k == "xmlns":
            why = _wrong_binding(local if colon else "", v)
            if why:
                raise _err("<%s> can't be written: %s." % (e.name, why))
        names = {k, (scope[prefix], local)} if colon and scope.get(prefix) else {k}
        if not seen.isdisjoint(names):
            raise _err("<%s> can't be written: two of its attributes have the same name, '%s'%s."
                       % (e.name, local if k not in seen else k, " in one namespace" if k not in seen else ""))
        seen |= names


def _start_tag(e, scope):
    """an element's start tag without its end, and the namespaces inside it: a namespace that no attribute declares is
    declared here (DOM Level 3 Core, appendix B.1), but not for an element createElement made"""
    attrs, new = [(a.name, a.data) for a in e.attrs], {}
    for k, v in attrs:
        if k == "xmlns" or k.startswith("xmlns:"):
            new[k[6:]] = v
    add, used = {}, {}
    if not e.level1:
        p, have = e.prefix(), dict(scope, **new)
        used[p] = e.ns or ""
        if have.get(p, "") != (e.ns or "") and p != "xml":
            if p in new:
                raise _err("The attribute that declares the prefix of <%s> does not agree with the element's namespace." % e.name)
            add[p] = e.ns or ""
    for a in e.attrs:
        p = a.prefix()
        if a.ns and p not in ("", "xml", "xmlns"):
            have = dict(scope, **new)
            have.update(add)
            if used.setdefault(p, a.ns) != a.ns or have.get(p, "") != a.ns and (p in new or p in add):
                raise _err("Two namespaces have the prefix '%s' in <%s>." % (p, e.name))
            if have.get(p, "") != a.ns:
                add[p] = a.ns
        elif a.ns and p == "" and a.name != "xmlns":
            raise _err("The attribute '%s' of <%s> is in a namespace and has no prefix." % (a.name, e.name))
    attrs += [("xmlns:" + p if p else "xmlns", v) for p, v in add.items()]
    if new or add:
        scope = dict(scope, **new)
        scope.update(add)
    if attrs:
        _check_attributes(e, attrs, scope)
    return "<" + e.name + "".join(' %s="%s"' % (k, _escaped(v, True)) for k, v in attrs), scope


def _markup(doc, conf, encoding, codec, newline):
    if not isinstance(doc, _Document):
        raise _err("The document must be a matlab.io.xml.dom.Document object.")
    if doc.defaults and conf["DiscardDefaultContent"]:
        raise _later("Writing a document whose DTD gives attributes default values, with DiscardDefaultContent true,")
    out = []
    if conf["XMLDeclaration"]:
        out.append('<?xml version="1.0" encoding="%s" standalone="%s" ?>' % (encoding, "yes" if doc.standalone else "no"))
    todo = [(n, {}) for n in reversed(doc.kids)]
    while todo:
        n, scope = todo.pop()
        if type(n) is str:
            out.append(n)
        elif n.type == 1:
            _plain(" ".join([n.name] + [a.name for a in n.attrs]), codec)
            tag, scope = _start_tag(n, scope)
            if n.kids:
                out.append(tag + ">")
                todo.append(("</%s>" % n.name, None))
                todo.extend((c, scope) for c in reversed(n.kids))
            else:
                out.append(tag + "/>")
        elif n.type == 3:
            out.append(_escaped(n.data, False))
        elif n.type == 4:
            out.append(_cdata(n.data, codec, conf["SplitCDATASections"]))
        elif n.type == 8:
            if "--" in n.data or n.data.endswith("-"):
                raise _err("A comment that holds '--' or ends with '-' cannot be written as XML.")
            out.append("<!--%s-->" % _plain(n.data, codec))
        elif n.type == 7:
            if "?>" in n.data:
                raise _err("A processing instruction that holds '?>' cannot be written as XML.")
            if n.name.lower() == "xml":
                raise _err("A processing instruction with the target '%s' cannot be written as XML: that name is reserved." % n.name)
            out.append("<?%s?>" % _plain(n.name + (" " + n.data if n.data else ""), codec))
        elif conf["DTD"]:
            raise _later("Writing a document type (set the writer's Configuration.DTD to false to leave it out)")
    s = "".join(out)
    return s if newline == "\n" else s.replace("\n", newline)


class _Writer(_Handle):
    mclass = _DOM + "DOMWriter"
    shown = ("Configuration",)
    methods = ("getNewLine", "setNewLine", "write", "writeToFile", "writeToString")

    def __init__(self):
        self.conf, self.newline = _WriterOptions(), "\n"

    get_Configuration = _Parser.get_Configuration
    set_Configuration = _Parser.set_Configuration

    def do_getNewLine(self):
        return self.newline

    def do_setNewLine(self, s):
        s = _arg(s, "new line")
        if s not in ("", "\n", "\r", "\r\n"):
            raise _err("The new line must be '', newline, char(13) or [char(13) newline].")
        self.newline = s or "\n"

    def do_writeToString(self, doc):
        return _markup(doc, self.conf.v, "UTF-16", "utf-16-le", self.newline)

    def do_writeToFile(self, doc, path, encoding=Char("UTF-8")):
        path, encoding = _arg(path, "file path"), _arg(encoding, "encoding")
        codec = _codec(encoding)
        data = _encoded(_markup(doc, self.conf.v, encoding, codec, self.newline), codec)
        if self.conf.v["BOM"] or encoding.upper() == "UTF-16":
            # (UTF-16 without a byte order in its name begins with the mark: XML 1.0, section 4.3.3)
            data = _BOMS.get(codec, b"") + data
        _open_elsewhere(path)
        _save(path, data, "wb")

    def do_write(self, doc, to):
        if type(to) is not _FileWriter:
            raise _err("write: the last argument must be a matlab.io.xml.dom.FileWriter object.")
        if self.conf.v["BOM"]:
            raise _later("write to a FileWriter with BOM = true")
        to.add(_encoded(_markup(doc, self.conf.v, to.encoding, to.codec, self.newline), to.codec))


def _encoded(s, codec):
    """the markup's bytes; a character the encoding lacks is a reference (_markup lets one only into text and
    attributes' values, where a reference stands for it)"""
    try:
        return s.encode(codec)
    except UnicodeEncodeError:
        pass
    out = []
    for c in s:
        try:
            out.append(c.encode(codec))
        except UnicodeEncodeError:
            out.append(("&#x%X;" % ord(c)).encode(codec))
    return b"".join(out)


def _save(path, data, mode):
    try:
        with open(path, mode) as f:
            f.write(data)
    except OSError:
        raise _err("Unable to write the file '%s'." % path)


_open_files = {}  # {the place of a file, or what the file system calls it: the FileWriter it is open in}


def _marks(path):
    """what tells a file from others, by whatever name or link it is given"""
    import os
    from _matlab_fn._files import real
    path = real(path)
    try:
        st = os.stat(path)
    except OSError:
        return [path]
    return [path, (st.st_dev, st.st_ino)] if st.st_ino else [path]


def _open_elsewhere(path):
    if any(m in _open_files for m in _marks(path)):
        raise _err("The file '%s' is open in another FileWriter: close that one first." % path)


class _FileWriter(_Handle):
    mclass = _DOM + "FileWriter"
    shown = ("FileEncoding",)
    methods = ("close", "flush", "write")

    def __init__(self, path, encoding):
        import os
        self.path, self.encoding, self.codec = os.path.abspath(path), encoding, _codec(encoding)
        _open_elsewhere(path)
        _save(self.path, b"", "wb")
        for m in _marks(self.path):
            _open_files[m] = self
        self.isopen, self.begun = True, False

    def get_FileEncoding(self):
        return self.encoding

    def add(self, data):
        if not self.isopen:
            raise _err("The FileWriter is closed.")
        if data and not self.begun and self.encoding.upper() == "UTF-16":
            data = _BOMS[self.codec] + data
        _save(self.path, data, "ab")
        self.begun = self.begun or data != b""

    def do_write(self, text):
        try:
            data = _arg(text, "text").encode(self.codec)
        except UnicodeEncodeError:
            raise _err("The text holds a character the encoding %s does not have." % self.encoding)
        self.add(data)

    def do_flush(self):
        pass

    def do_close(self):
        # (closed again, it closes no other writer of the file)
        self.isopen = False
        for m in [m for m, w in _open_files.items() if w is self]:
            del _open_files[m]


# ------------------------------------------------------------------ XPath


class _ResultType(_Handle):
    mclass = _XPATH + "EvalResultType"
    members = {}

    def __init__(self, name):
        self.name = name

    def blocks(self):
        return ["  EvalResultType enumeration"], ["    " + self.name], True

    def brief(self, in_cell):
        return self.name


class _ResultTypes(_Handle):
    """EvalResultType, the class named: its members by name"""
    mclass = _XPATH + "EvalResultType"

    def getprop(self, name):
        if name not in _ResultType.members:
            raise _err("The class %s has no member named '%s'." % (self.mclass, name))
        return _ResultType.members[name]


_ResultType.members = {n: _ResultType(n) for n in ("Node", "NodeSet", "Number", "Boolean", "String")}


class _Compiled(_Handle):
    mclass = _XPATH + "CompiledExpression"
    shown = ("Source",)

    def __init__(self, source):
        from _matlab_fn import _xml_xpath as x
        self.source, self.tree = source, x.parse(source)
        self.prefixes = x.prefixes(self.tree)

    def get_Source(self):
        return self.source


class _Evaluator(_Handle):
    mclass = _XPATH + "Evaluator"
    shown = ("PrefixResolver", "ResolvePrefixes")
    methods = ("compileExpression", "evaluate")
    resolve = True

    def get_PrefixResolver(self):
        return np.zeros((0, 0))

    def set_PrefixResolver(self, v):
        if not (type(v) is np.ndarray and v.size == 0):
            raise _later("A PrefixResolver")

    def get_ResolvePrefixes(self):
        return self.resolve

    def set_ResolvePrefixes(self, v):
        self.resolve = _flag(v, "ResolvePrefixes")

    def do_compileExpression(self, source):
        c = _Compiled(_arg(source, "XPath expression"))
        if c.prefixes:
            raise _later("compileExpression of an expression with namespace prefixes, which needs a PrefixResolver,")
        return c

    def do_evaluate(self, expr, context, kind=None):
        from _matlab_fn import _xml_xpath as x
        if type(expr) is not _Compiled:
            expr = _Compiled(_arg(expr, "XPath expression"))
        if kind is not None and type(kind) is not _ResultType:
            raise _err("evaluate: the result type must be a matlab.io.xml.xpath.EvalResultType member.")
        if _istext(context):
            context = _parsed_file(_arg(context, "file path"), dict(_ParserOptions.options))
        if not isinstance(context, _Node) or context.type == 10:
            raise _err("evaluate: the context must be a node or the path of an XML file.")
        ns = {}
        if expr.prefixes and not self.resolve:
            raise _later("An expression with namespace prefixes, with ResolvePrefixes false,")
        at = context.element() or context.document().root()
        for p in expr.prefixes:
            ns[p] = _namespace(at, p) if at is not None else None
            if ns[p] is None:
                raise _err("XPath expression '%s': the namespace prefix '%s' is not declared." % (expr.source, p))
        v = x.evaluate(expr.tree, context, ns, expr.source)
        what = kind.name if kind is not None else "String"
        if what == "String":
            return Str(x.to_string(v))
        if what == "Number":
            return x.to_number(v)
        if what == "Boolean":
            return x.to_boolean(v)
        if type(v) is not list:
            raise _err("XPath expression '%s' gives no nodes: its value is a string, number or boolean." % expr.source)
        if what == "Node":
            return v[0] if v else _none()
        return _Array(v).one()


# ------------------------------------------------------------------ the functions


@bi("matlab.io.xml.dom.Document")
def Document_(nargout, *args):
    """doc = Document(), Document(rootName), Document(rootName, doctypeName, publicId, systemId), Document(uri, rootName)
    or Document(uri, rootName, doctypeName, publicId, systemId): a new XML document"""
    a = [_arg(v) for v in args]
    if len(a) not in (0, 1, 2, 4, 5):
        raise _err("Document takes 0, 1, 2, 4 or 5 inputs.")
    doc = _Document()
    if len(a) in (4, 5):
        t = _DocType(doc, _named(a[-3]), a[-2], a[-1])
        t.parent = doc
        doc.kids.append(t)
    if a:
        doc.insert(doc.do_createElementNS(args[0], args[1]) if len(a) in (2, 5) else doc.do_createElement(args[0]))
    return doc


@bi("matlab.io.xml.dom.Parser")
def Parser_(nargout):
    """p = Parser(): reads XML markup with parseFile(p, path) and parseString(p, text); its options are p.Configuration"""
    return _Parser()


@bi("matlab.io.xml.dom.DOMWriter")
def DOMWriter_(nargout):
    """w = DOMWriter(): writes a document with writeToString(w, doc) and writeToFile(w, doc, path); its options are
    w.Configuration"""
    return _Writer()


@bi("matlab.io.xml.dom.FileWriter")
def FileWriter_(nargout, path, encoding=Char("UTF-8")):
    """w = FileWriter(path, encoding): a text file that write(w, text) and write(DOMWriter, doc, w) add to"""
    return _FileWriter(_arg(path, "file path"), _arg(encoding, "encoding"))


@bi("matlab.io.xml.xpath.Evaluator")
def Evaluator_(nargout):
    """e = Evaluator(): evaluate(e, expression, fileOrNode, resultType) gives an XPath 1.0 expression's value"""
    return _Evaluator()


@bi("matlab.io.xml.xpath.EvalResultType")
def EvalResultType_(nargout):
    """EvalResultType.Node, NodeSet, Number, Boolean and String: what evaluate gives"""
    return _ResultTypes()


@bi("matlab.io.xml.transform.Transformer")
def Transformer_(nargout, *args):
    """Transformer(): not supported yet (XSLT); an error that says so"""
    raise _later("matlab.io.xml.transform.Transformer (XSLT)")


_CLASSES = {c.mclass: c for c in (_Node, _Element, _Attr, _TextNode, _CDATA, _Comment, _PI, _Fragment, _DocType, _Document)}
_OBJECTS = tuple(_CLASSES.values()) + (_NodeList, _NodeMap, _Parser, _ParserOptions, _Writer, _WriterOptions, _FileWriter,
                                      _Evaluator, _Compiled, _ResultType)


def _call(name, nargout, args):
    x = args[0] if args else None
    f = getattr(x, "do_" + name, None) if isinstance(x, _Handle) and name in x.methods else None
    if f is None:
        if not args:
            raise _m._undefined(name)
        if type(x) is _Array and x.a and all(name in y.methods for y in x.a):
            raise _later("%s of an array of nodes, other than one element of it," % name)
        raise _err("Undefined function '%s' for input arguments of type '%s'." % (name, _m.class_(x)), "MATLAB:UndefinedFunction")
    lo, hi = _m._arity(f.__func__, 1)
    if len(args) - 1 > hi:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if len(args) - 1 < lo:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    return _value(f(*args[1:]))


# (the methods, each a function of its object: the lines register the names, the loop below gives each its own function)
@bi("appendChild", "removeChild", "replaceChild", "cloneNode", "importNode", "renameNode", "child", "item", "node")
@bi("createAttribute", "createAttributeNS", "createCDATASection", "createComment", "createDocumentFragment", "createElement")
@bi("createElementNS", "createProcessingInstruction", "createTextNode", "getElementByID", "getElementsByTagName", "getElementsByTagNameNS")
@bi("getAttribute", "getAttributeNS", "getAttributeNode", "getAttributeNodeNS", "getAttributes", "hasAttribute", "hasAttributeNS", "hasAttributes")
@bi("setAttribute", "setAttributeNS", "setAttributeNode", "setAttributeNodeNS", "removeAttribute", "removeAttributeNS", "removeAttributeNode")
@bi("setIDAttribute", "setIDAttributeNS", "setIDAttributeNode", "isID", "getOwnerElement", "getSpecified", "getName", "getValue", "setValue")
@bi("getBaseURI", "getChildElementCount", "getChildNodes", "getChildren", "getFirstChild", "getFirstElementChild", "getLastChild", "getLastElementChild")
@bi("getNextSibling", "getNextElementSibling", "getPreviousSibling", "getPreviousElementSibling", "getParentNode", "getOwnerDocument", "hasChildNodes")
@bi("getLocalName", "getNamespaceURI", "getNodeName", "getNodeType", "getNodeTypeName", "getNodeValue", "getPrefix", "getTagName", "getTextContent")
@bi("setNodeValue", "setTextContent", "isDefaultNamespace", "lookupNamespaceURI", "lookupPrefix", "isEqualNode", "isSameNode", "compareDocumentPosition")
@bi("DOCUMENT_POSITION_DISCONNECTED", "DOCUMENT_POSITION_PRECEDING", "DOCUMENT_POSITION_FOLLOWING", "DOCUMENT_POSITION_CONTAINS")
@bi("DOCUMENT_POSITION_CONTAINED_BY", "getDoctype", "getDocumentElement", "getDocumentURI", "setDocumentURI", "getInputEncoding", "getXmlEncoding")
@bi("getXMLStandalone", "setXMLStandalone", "getXMLVersion", "getEntities", "getInternalSubset", "getNotations", "getPublicID", "getSystemID")
@bi("appendData", "deleteData", "insertData", "replaceData", "substringData", "splitText", "getData", "setData", "getTarget", "getLength")
@bi("getNamedItem", "getNamedItemNS", "parseFile", "parseString", "getNewLine", "setNewLine", "writeToFile", "writeToString", "write", "flush")
@bi("compileExpression", "evaluate", "getNodeIndex", "getSchemaTypeInfo", "createNSResolver", "getDOMConfig", "normalizeDocument")
def _method(nargout, *args):
    """a method of matlab.io.xml's objects: name(object, ...) or object.name(...)"""
    raise _err("Undefined function.", "MATLAB:UndefinedFunction")


def _bind(name):
    def method(nargout, *args):
        return _call(name, nargout, args)
    method.__doc__ = "%s(object, ...): a method of matlab.io.xml's objects, object.%s(...) too" % (name, name)
    return method


# (by their names, not by _method: once sparse matrices are in use, a function registered is wrapped)
for _name in sorted(set().union(*[_c.methods for _c in _OBJECTS]) - {"insertBefore", "normalize", "close"}):
    bi(_name)(_bind(_name))


# (built-ins of their own too, on text and on numbers)
for _c in _OBJECTS:
    for _name in ("insertBefore", "normalize"):
        if _name in _c.methods:
            overload(_c, _name)(_bind(_name))
overload(_FileWriter, "close")(_bind("close"))


def _isa(nargout, x, name):
    name = _text(name)
    if name in (x.mclass, "handle"):
        return True
    items = x.a if type(x) is _Array else [x]
    if name == _DOM + "Node":
        return all(isinstance(y, _Node) for y in items)
    if name == _DOM + "Text" and any(type(y) is _CDATA for y in items):
        raise _later("isa of a CDATASection and matlab.io.xml.dom.Text")
    return bool(items) and all(y.mclass == name for y in items)


def _isvalid(nargout, x):
    return True if type(x) is not _Array else _box(np.ones(tuple(reversed(x.shape)), dtype=bool))


for _c in _OBJECTS + (_Array,):
    overload(_c, "isa")(_isa)
    overload(_c, "isvalid")(_isvalid)
