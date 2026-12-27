"""graph and digraph: undirected and directed graphs with node names, edge weights and other properties, and the
functions that ask for or change their nodes and edges (lib/_matlab_fn/__init__.py: a file for each area).

A graph holds the end nodes of its edges as two arrays of 0-based numbers, in the order of G.Edges: by first, then by
second end node, parallel edges in the order they came in.  An undirected edge has the smaller node first.  G.Edges and
G.Nodes are tables made when asked for (_graphs_table.py).  An algorithm on graphs in another file finds here: G.n,
G.s, G.t (numpy), G.col("Weight") and ids(G, v).
"""

import _matlab as _m
from _matlab import COLON, Cell, Char, Sparse, Str, StrArr, ValueObj, _dims, _err, np
from _matlab_fn import bi, bs, overload
from _matlab_fn._graphs_table import is_table, make, notes, parts, rows_of

FUNCTIONS = ("addedge", "addnode", "degree", "edgecount", "findedge", "findnode", "flipedge", "indegree", "inedges",
             "ismultigraph", "neighbors", "numedges", "numnodes", "outdegree", "outedges", "predecessors", "reordernodes",
             "rmedge", "rmnode", "simplify", "successors")


_SIGNS = {"plus": "+", "minus": "-", "times": ".*", "mtimes": "*", "rdivide": "./", "mrdivide": "/", "power": ".^", "mpower": "^",
          "uminus": "-", "eq": "==", "ne": "~=", "lt": "<", "le": "<=", "gt": ">", "ge": ">=", "and": "&", "or": "|", "colon": ":"}


class Graph(ValueObj):
    """n nodes; edges s[k] -> t[k]; evars and nvars, [(name, column)]: the variables of Edges after EndNodes and those of
    Nodes; emeta and nmeta: the notes of those two tables (_graphs_table.notes).  Nothing in it is changed in place, so copies
    share the arrays."""
    __slots__ = ("n", "s", "t", "evars", "nvars", "emeta", "nmeta", "_names")
    mclass = "graph"
    directed = False
    shape = (1, 1)
    methods = FUNCTIONS

    def __init__(self, n, s, t, evars=(), nvars=()):
        self.n, self.s, self.t, self.evars, self.nvars, self._names = n, s, t, list(evars), list(nvars), None
        self.emeta = self.nmeta = {}

    def copy(self):
        return kept(type(self)(self.n, self.s, self.t, self.evars, self.nvars), self)

    def col(self, name):
        """the edges' variable of that name, or None"""
        return next((c for x, c in self.evars if x == name), None)

    def names(self):
        """the nodes' names as Python strings, or None"""
        c = next((c for x, c in self.nvars if x == "Name"), None)
        return None if c is None else [x.text() for x in c.a]

    def numbers(self):
        """the number of each name"""
        if self._names is None:
            self._names = {x: k for k, x in enumerate(self.names() or ())}
        return self._names

    # ---- what the runtime asks of a value

    def blocks(self):
        return ["  %s with properties:" % self.mclass], [
            "    Edges: [%d×%d table]\n    Nodes: [%d×%d table]" % (len(self.s), 1 + len(self.evars), self.n, len(self.nvars))], True

    def brief(self, in_cell):
        return "1×1 " + self.mclass if in_cell else "[1×1 %s]" % self.mclass

    def paren(self, args):
        pos, out = _m._positions((1, 1), args)
        if pos.size != 1:
            raise self._array()
        return self.copy()

    def _array(self):
        return _err("Arrays of %s objects are not supported in Sagebrush: use a cell array." % self.mclass)

    def set_paren(self, args, v):
        raise self._array()

    def delete(self, args):
        raise self._array()

    def join(self, vals, dim):
        raise self._array()

    def operator(self, name, a, b):
        raise _err("Operator '%s' is not supported for operands of type '%s'." % (_SIGNS.get(name, name), self.mclass), "MATLAB:UndefinedFunction")

    def equal(self, other, nan_equal):
        def same(p, q):
            return [x for x, _ in p] == [x for x, _ in q] and all(_m._isequal2(a, b, nan_equal) for (_, a), (_, b) in zip(p, q))
        return (type(other) is type(self) and self.n == other.n and len(self.s) == len(other.s)
                and bool(np.all(self.s == other.s)) and bool(np.all(self.t == other.t))
                and same(self.evars, other.evars) and same(self.nvars, other.nvars)
                # (notes that differ: the tables' own rule)
                and (self.emeta == other.emeta == {} == self.nmeta == other.nmeta
                     or all(_m._isequal2(self.getprop(x), other.getprop(x), nan_equal) for x in ("Edges", "Nodes"))))

    def getprop(self, name):
        if name == "Edges":
            return make(len(self.s), ["EndNodes"] + [x for x, _ in self.evars], [self.endnodes()] + [_m.cp(c) for _, c in self.evars], self.emeta)
        if name == "Nodes":
            return make(self.n, [x for x, _ in self.nvars], [_m.cp(c) for _, c in self.nvars], self.nmeta)
        raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, self.mclass), "MATLAB:noSuchMethodOrField")

    def setprop(self, name, v):
        if name not in ("Edges", "Nodes"):
            raise _err("Unrecognized property '%s' for class '%s'." % (name, self.mclass), "MATLAB:noPublicFieldForClass")
        if not is_table(v):
            raise _err("The %s property of a %s must be a table." % (name, self.mclass))
        n, names, cols = parts(v)
        said = notes(v)
        if name == "Nodes":
            if n != self.n:
                raise _err("The number of nodes can't be changed through Nodes: use addnode or rmnode.")
            self.nvars = _node_vars(n, names, cols)
            self.nmeta = said
            self._names = None
            return self
        if n != len(self.s):
            raise _err("The number of edges can't be changed through Edges: use addedge or rmedge.")
        if names[:1] != ["EndNodes"] or not _m._isequal2(cols[0], self.endnodes(), False):
            raise _err("The end nodes of edges can't be changed through Edges: use addedge and rmedge.")
        self.evars = _edge_vars(n, names[1:], cols[1:])
        self.emeta = said
        return self

    def endnodes(self):
        names = self.names()
        if names is None:
            return _m._box(np.array([self.s + 1.0, self.t + 1.0]).reshape((2, len(self.s))))
        return Cell([Char(names[k]) for k in self.s.tolist() + self.t.tolist()], (len(self.s), 2))


class Digraph(Graph):
    __slots__ = ()
    mclass = "digraph"
    directed = True


def kept(H, G):
    """H with the notes of G's tables"""
    H.emeta, H.nmeta = G.emeta, G.nmeta
    return H


# ------------------------------------------------------------------ arguments

def _outputs(nargout, *vals):
    return vals[0] if nargout < 2 else list(vals)


def _need(name, G, *kinds):
    if type(G) not in (kinds or (Graph, Digraph)):
        raise _m._optype(name, G)


def _texts(v):
    """names given as a character vector, a string array or a cell array of character vectors: Python strings"""
    t = type(v)
    if t is Char:
        out = [_m._text(v)] if _dims(v)[0] == 1 and len(_dims(v)) == 2 else None
    elif t is Str:
        out = [v.s]
    elif t is StrArr:
        out = list(v.a)
    elif t is Cell:
        out = [_m._text(x) if type(x) is Char and (_dims(x)[0] == 1 or x.a.size == 0) else None for x in v.a]
    else:
        out = None
    if out is None or any(not x for x in out):
        raise _err("Node names must be nonempty character vectors or strings.")
    return out


def _isnames(v):
    return type(v) in (Char, Str, StrArr, Cell)


def _whole(v, what):
    """positive whole numbers as an array of 0-based ones"""
    if type(v) is Char or type(v) is bool or not _m._isnumlike(v):
        raise _err("%s must be positive integers or node names." % what)
    a = _m._arr(v)
    if a.dtype.kind in "bc":
        raise _err("%s must be positive integers or node names." % what)
    a = a.reshape(-1).astype(np.float64)
    if a.size and not bool(np.all((a >= 1) & (a == np.floor(a)) & (a < 2.0 ** 53))):
        raise _err("%s must be positive integers or node names." % what)
    return a.astype(np.int64) - 1


def _count(v, what):
    x = _m._scalar(v, what) if _m._isnumlike(v) and type(v) is not Char and _m._numel(v) == 1 else -1.0
    if not (0 <= x < 2.0 ** 53 and x == int(x)):
        raise _err("The %s must be a nonnegative integer." % what)
    return int(x)


def ids(G, v, missing=False):
    """the 0-based numbers of the nodes v, numbers or names; one the graph hasn't is an error (missing: -1)"""
    if _isnames(v):
        num = G.numbers()
        out = np.array([num.get(x, -1) for x in _texts(v)], dtype=np.int64)
    else:
        out = _whole(v, "Node IDs")
        out = np.where(out < G.n, out, -1) if out.size else out
    if not missing and bool(np.any(out < 0)):
        k = int(np.nonzero(out < 0)[0][0])
        raise _err("The graph has no node %s." % ("'%s'" % _texts(v)[k] if _isnames(v) else "%d" % (_whole(v, "Node IDs")[k] + 1)))
    return out


def _one(G, v):
    k = ids(G, v)
    if k.size != 1:
        raise _err("The node must be one node number or one node name.")
    return int(k[0])


def _pairs(s, t):
    """the end nodes, one of them repeated when it is a single node"""
    if len(s) != len(t):
        if len(s) == 1:
            s = s * len(t) if type(s) is list else np.full(len(t), s[0], dtype=np.int64)
        elif len(t) == 1:
            t = t * len(s) if type(t) is list else np.full(len(s), t[0], dtype=np.int64)
        else:
            raise _err("The source and target nodes must have the same number of elements, or one of them must be a single node.")
    return s, t


def _col(a, dtype=np.float64):
    """a column vector"""
    a = np.asarray(a, dtype=dtype)
    return _m._box(a.reshape((1, a.size)))


def _cellcol(texts):
    return Cell([Char(x) for x in texts], (len(texts), 1))


def _same_kind(G, like, k):
    """node numbers as like was given: numbers, or names"""
    if not _isnames(like):
        return _col(k + 1.0)
    names = G.names()
    return _cellcol([names[i] for i in k.tolist()])


def _weights(w, m):
    """edge weights as a column of m, or None for []"""
    if not _m._isnumlike(w) or type(w) is Char or type(w) is bool:
        raise _err("Edge weights must be numeric.")
    a = _m._arr(w)
    if a.dtype.kind == "c":
        raise _err("Edge weights must be real.")
    if a.dtype.kind != "f":
        raise _err("Edge weights of class %s are not supported in Sagebrush: they are double or single." % _m.class_(w))
    if a.size == 0:
        return None
    if a.size != m:
        if a.size != 1:
            raise _err("Edge weights must be a scalar or have as many elements as there are edges.")
        return _m._box(np.full((1, m), a.reshape(-1)[0], dtype=a.dtype))
    return _m._box(a.reshape((1, m)).copy())


def _edge_vars(m, names, cols):
    if "EndNodes" in names:
        raise _err("EndNodes must be the first variable of the edges' table, and there once.")
    out = []
    for x, c in zip(names, cols):
        if x == "Weight":
            if type(c) is Char or not _m._isnumlike(c) or _dims(c) != (m, 1) or _m._arr(c).dtype.kind in "cb":
                raise _err("The edges' variable Weight must be a real numeric column vector.")
            if _m._arr(c).dtype.kind != "f":
                raise _err("Edge weights of class %s are not supported in Sagebrush: they are double or single." % _m.class_(c))
        out.append((x, c))
    return out


def _node_vars(n, names, cols):
    out = []
    for x, c in zip(names, cols):
        if x == "Name":
            if type(c) is Char or not _isnames(c) or _dims(c) != (n, 1):
                raise _err("The nodes' variable Name must be a column of node names, a cell array of character vectors or a string array.")
            c = _names_col(_texts(c))
        out.append((x, c))
    return out


def _names_col(names):
    if len(set(names)) < len(names):
        raise _err("Node names must be unique.")
    return _cellcol(names)


def _edge_table(T):
    """an edge table's end nodes, 1st and 2nd (names or numbers), and its other variables"""
    m, names, cols = parts(T)
    if names[:1] != ["EndNodes"]:
        raise _err("The first variable of an edge table must be EndNodes.")
    e = cols[0]
    if _dims(e) != (m, 2) or type(e) is Char:
        raise _err("EndNodes must have two columns.")
    one = [_m.index(e, [COLON, float(j)]) for j in (1, 2)]
    return one[0], one[1], _edge_vars(m, names[1:], cols[1:])


def _build(cls, n, s, t, evars, nvars, loops=True, like=None):
    """the graph of these edges, in order, with the notes of the graph like; and which edge each was"""
    if not cls.directed:
        s, t = np.minimum(s, t), np.maximum(s, t)
    order = np.lexsort((t, s)) if len(s) else np.zeros(0, dtype=np.int64)
    if not loops and len(s):
        order = order[(s != t)[order]]
    s, t = s[order], t[order]
    rows = order.tolist() if evars else ()
    H = cls(n, s, t, [(x, rows_of(c, rows)) for x, c in evars], nvars)
    return H if like is None else kept(H, like), order


def _subset(G, keep):
    """G with the edges of these places, which are ascending"""
    rows = keep.tolist() if G.evars else ()
    return kept(type(G)(G.n, G.s[keep], G.t[keep], [(x, rows_of(c, rows)) for x, c in G.evars], G.nvars), G)


# ------------------------------------------------------------------ construction

def _numbered(a, b):
    """names numbered as the pairs (a[k], b[k]) bring them (our own choice: MathWorks' pages give no rule)"""
    num = {}
    for x, y in zip(a, b):
        num.setdefault(x, len(num))
        num.setdefault(y, len(num))
    return num


def _matrix_edges(A, cls, part):
    """the edges of an adjacency matrix: its nonzeros, by row, then by column"""
    if type(A) is Sparse:
        import _matlab_sparse as sp
        m, n, r, c, v = A.m, A.n, np.asarray(A.ir), np.asarray(sp._cols(A)), np.asarray(A.pr)
    else:
        a = _m._arr(A)
        if a.ndim != 2:
            raise _err("The adjacency matrix must be square.")
        n, m = a.shape
        c, r = np.nonzero(a)
        v = a[c, r]
    if m != n:
        raise _err("The adjacency matrix must be square.")
    if v.dtype.kind not in "fb":
        raise _err("The adjacency matrix must be real, of class double, single or logical.")
    r, c = r.astype(np.int64), c.astype(np.int64)
    if not cls.directed:
        if part is None:
            p, q = np.lexsort((c, r)), np.lexsort((r, c))
            if not (bool(np.all(r[p] == c[q])) and bool(np.all(c[p] == r[q])) and bool(np.all(v[p] == v[q]))):
                raise _err("The adjacency matrix of an undirected graph must be symmetric: use 'upper' or 'lower' for one of its triangles.")
        keep = r >= c if part == "lower" else r <= c
        r, c, v = r[keep], c[keep], v[keep]
    return n, r, c, [] if v.dtype.kind == "b" else [("Weight", _m._box(v.reshape((1, v.size))))]


def _nodes_arg(x):
    """the last argument of a constructor: a number of nodes, names or a table: (n, the nodes' variables, whether n is a number)"""
    if is_table(x):
        n, names, cols = parts(x)
        return n, _node_vars(n, names, cols), False
    if _isnames(x):
        names = _texts(x)
        return len(names), [("Name", _names_col(names))], False
    return _count(x, "number of nodes"), [], True


def _construct(cls, args):
    G = _made(cls, args)
    # (the edges' table is before the nodes')
    for k, a in enumerate(args):
        if is_table(a):
            if k == 0 or k == 2:
                G.emeta = notes(a)
            else:
                G.nmeta = notes(a)
    return G


def _made(cls, args):
    args = list(args)
    name = cls.mclass
    flags = []
    # (two names are the ends of an edge)
    while len(args) > 1 and type(args[-1]) in (Char, Str) and not (len(args) == 2 and _isnames(args[0])):
        f = _m._text(args[-1]).lower()
        if f != "omitselfloops" and not (f in ("upper", "lower") and not cls.directed and len(args) <= 3):
            break
        flags.append(f)
        args.pop()
    tri = [f for f in flags if f != "omitselfloops"]
    if len(set(flags)) < len(flags) or len(tri) > 1:
        raise _err("%s: an option is given twice, or 'upper' and 'lower' together." % name)
    loops = "omitselfloops" not in flags
    if not args:
        none = np.zeros(0, dtype=np.int64)
        return cls(0, none, none)
    first = args[0]
    if is_table(first):
        if len(args) > 2:
            raise _err("%s: too many arguments after an edge table." % name)
        s, t, evars = _edge_table(first)
        rest = args[1:]
    elif len(args) == 1 or _m._isnumlike(first) and type(first) is not Char and (_isnames(args[1]) or is_table(args[1])):
        if len(args) > 2 or type(first) is Char or not _m._isnumlike(first):
            raise _err("%s: the arguments are an adjacency matrix, source and target nodes, or an edge table." % name)
        n, r, c, evars = _matrix_edges(first, cls, tri[0] if tri else None)
        nvars = []
        if len(args) == 2:
            k, nvars, _ = _nodes_arg(args[1])
            if k != n:
                raise _err("There must be as many node names as rows of the adjacency matrix.")
        return _build(cls, n, r, c, evars, nvars, loops)[0]
    else:
        if len(args) > 4:
            raise _err("%s: too many arguments." % name)
        s, t, evars = args[0], args[1], None
        rest = args[3:]
    if tri:
        raise _err("'upper' and 'lower' go with an adjacency matrix only.")
    if _isnames(s) != _isnames(t):
        raise _err("The source and target nodes must both be numbers or both be names.")
    named = _isnames(s)
    s, t = _pairs(*((_texts(s), _texts(t)) if named else (_whole(s, "Node IDs"), _whole(t, "Node IDs"))))
    m = len(s)
    if evars is None:
        w = args[2] if len(args) > 2 else None
        if w is None:
            evars = []
        elif is_table(w):
            k, names, cols = parts(w)
            if k != m:
                raise _err("The edge table must have a row for each edge.")
            evars = _edge_vars(m, names, cols)
        else:
            w = _weights(w, m)
            evars = [] if w is None else [("Weight", w)]
    n, nvars, number = _nodes_arg(rest[0]) if rest else (0, [], True)
    if named:
        if rest:
            col = next((c for x, c in nvars if x == "Name"), None)
            if col is None:
                raise _err("%s: nodes given by name need a list of node names, not a number of nodes." % name)
            num = {x.text(): k for k, x in enumerate(col.a)}
        else:
            num = _numbered(s, t)
            n, nvars = len(num), [("Name", _names_col(list(num)))]
        for x in s + t:
            if x not in num:
                raise _err("The node name '%s' is not in the list of node names." % x)
        s, t = [np.array([num[x] for x in p], dtype=np.int64) for p in (s, t)]
    elif m:
        top = int(max(s.max(), t.max())) + 1
        if rest and top > n:
            raise _err("The number of nodes, %d, is less than the largest node, %d." % (n, top))
        n = max(n, top)
    return _build(cls, n, s, t, evars, nvars, loops)[0]


@bs("graph", sparse=True)
def graph_(*args):
    """graph(), graph(A), graph(s, t, weights, names): an undirected graph"""
    return _construct(Graph, args)


@bs("digraph", sparse=True)
def digraph_(*args):
    """digraph(), digraph(A), digraph(s, t, weights, names): a directed graph"""
    return _construct(Digraph, args)


@overload(Graph, "plot")
@overload(Digraph, "plot")
def plot_(nargout, *args):
    """plot(G) of a graph (graphs_plot.py)"""
    from _matlab_fn.graphs_plot import plot_graph
    return plot_graph(nargout, args)


# ------------------------------------------------------------------ questions

@bs("numnodes")
def numnodes_(G):
    """the number of nodes of a graph"""
    _need("numnodes", G)
    return float(G.n)


@bs("numedges")
def numedges_(G):
    """the number of edges of a graph"""
    _need("numedges", G)
    return float(len(G.s))


@bs("ismultigraph")
def ismultigraph_(G):
    """whether two nodes have more than one edge between them (in one direction)"""
    _need("ismultigraph", G)
    return bool(np.any((G.s[1:] == G.s[:-1]) & (G.t[1:] == G.t[:-1]))) if len(G.s) > 1 else False


def _degrees(G, ends, args):
    d = np.zeros(G.n)
    for e in ends:
        if len(e):
            d = d + np.bincount(e, minlength=G.n)
    if not args:
        return _col(d)
    v = args[0]
    k = ids(G, v)
    shape = (1, 1) if type(v) in (Char, Str) else _dims(v)
    return _m._box(d[k].astype(np.float64).reshape(_m._stored(shape)))


@bs("degree")
def degree_(G, *nodes):
    """the number of edges at each node of an undirected graph, a self-loop counted twice"""
    _need("degree", G, Graph)
    _most("degree", nodes, 1)
    return _degrees(G, (G.s, G.t), nodes)


@bs("indegree")
def indegree_(G, *nodes):
    """the number of edges into each node of a directed graph"""
    _need("indegree", G, Digraph)
    _most("indegree", nodes, 1)
    return _degrees(G, (G.t,), nodes)


@bs("outdegree")
def outdegree_(G, *nodes):
    """the number of edges out of each node of a directed graph"""
    _need("outdegree", G, Digraph)
    _most("outdegree", nodes, 1)
    return _degrees(G, (G.s,), nodes)


def _most(name, args, n):
    if len(args) > n:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")


def _at(G, k, into):
    """the edges at node k (into: those that end there; else those that start there, or, undirected, all) and their
    other ends"""
    if not G.directed:
        e = np.nonzero((G.s == k) | (G.t == k))[0]
        return e, np.where(G.s[e] == k, G.t[e], G.s[e])
    e = np.nonzero((G.t if into else G.s) == k)[0]
    return e, (G.s if into else G.t)[e]


@bs("neighbors")
def neighbors_(G, node):
    """the nodes that an edge joins to a node of an undirected graph, each once"""
    _need("neighbors", G, Graph)
    return _same_kind(G, node, np.unique(_at(G, _one(G, node), False)[1]))


@bs("successors")
def successors_(G, node):
    """the nodes that edges from a node of a directed graph go to, each once"""
    _need("successors", G, Digraph)
    return _same_kind(G, node, np.unique(_at(G, _one(G, node), False)[1]))


@bs("predecessors")
def predecessors_(G, node):
    """the nodes that edges into a node of a directed graph come from, each once"""
    _need("predecessors", G, Digraph)
    return _same_kind(G, node, np.unique(_at(G, _one(G, node), True)[1]))


@bi("outedges")
def outedges_(nargout, G, node):
    """the edges from a node (undirected: at it), and the nodes at their other ends"""
    _need("outedges", G)
    e, k = _at(G, _one(G, node), False)
    return _outputs(nargout, _col(e + 1.0), _same_kind(G, node, k))


@bi("inedges")
def inedges_(nargout, G, node):
    """the edges into a node of a directed graph, and the nodes they come from"""
    _need("inedges", G, Digraph)
    e, k = _at(G, _one(G, node), True)
    return _outputs(nargout, _col(e + 1.0), _same_kind(G, node, k))


@bs("findnode")
def findnode_(G, nodes):
    """the numbers of nodes, 0 for one that the graph hasn't"""
    _need("findnode", G)
    return _col(ids(G, nodes, True) + 1.0)


def _ranges(G, s, t):
    """for each pair of nodes, the first of its edges and how many there are"""
    if not G.directed:
        s, t = np.minimum(s, t), np.maximum(s, t)
    n = max(G.n, 1)
    if n < 2 ** 31:
        key, want = G.s * n + G.t, s * n + t
        lo = np.searchsorted(key, want, side="left")
        return lo, np.searchsorted(key, want, side="right") - lo
    # (s n + t doesn't fit: the pairs themselves)
    at = {}
    for k, p in enumerate(zip(G.s.tolist(), G.t.tolist())):
        at.setdefault(p, []).append(k)
    found = [at.get(p, ()) for p in zip(s.tolist(), t.tolist())]
    return np.array([f[0] if f else 0 for f in found], dtype=np.int64), np.array([len(f) for f in found], dtype=np.int64)


def _edges_of(lo, count):
    """the edges of all pairs, one pair after the other, and the pair of each"""
    pair = np.repeat(np.arange(len(lo), dtype=np.int64), count)
    if not pair.size:
        return pair, pair
    start = np.cumsum(count) - count
    return lo[pair] + np.arange(pair.size, dtype=np.int64) - start[pair], pair


@bs("edgecount")
def edgecount_(G, s, t):
    """the number of edges between pairs of nodes"""
    _need("edgecount", G)
    return _col(_ranges(G, *_pairs(ids(G, s), ids(G, t)))[1])


def _edge_ids(G, v):
    k = _whole(v, "Edge indices")
    if k.size and int(k.max()) >= len(G.s):
        raise _err("The graph has %d edges: there is no edge %d." % (len(G.s), int(k.max()) + 1))
    return k


@bi("findedge")
def findedge_(nargout, G, *args):
    """[s, t] = findedge(G, idx): end nodes of edges; [idx, m] = findedge(G, s, t): the edges between nodes, 0 for none"""
    _need("findedge", G)
    _most("findedge", args, 2)
    if len(args) < 2:
        k = _edge_ids(G, args[0]) if args else np.arange(len(G.s), dtype=np.int64)
        return _outputs(nargout, _col(G.s[k] + 1.0), _col(G.t[k] + 1.0))
    lo, count = _ranges(G, *_pairs(ids(G, args[0]), ids(G, args[1])))
    e, pair = _edges_of(np.where(count > 0, lo, -1), np.maximum(count, 1))
    return _outputs(nargout, _col(e + 1.0), _col(pair + 1.0))


# ------------------------------------------------------------------ changes

def _grow(G, names=None, count=0):
    """the nodes' variables after nodes with these names (or count without one) are added"""
    k = len(names) if names is not None else count
    if not k:
        return G.nvars
    others = [x for x, _ in G.nvars if x != "Name"]
    if others:
        raise _err("The new nodes need values for the nodes' variable %s: add them with addnode(G, NodeProps), a table with every variable of G.Nodes." % others[0])
    old = G.names()
    if old is None and names is None:
        return []
    old = old if old is not None else ["Node%d" % (i + 1) for i in range(G.n)]
    new = names if names is not None else ["Node%d" % (G.n + i + 1) for i in range(k)]
    both = set(old) & set(new)
    if both:
        raise _err("The graph already has a node '%s'." % sorted(both)[0])
    return [("Name", _names_col(old + new))]


@bs("addnode")
def addnode_(G, nodes):
    """a graph with more nodes: a number of them, their names, or a table of their variables"""
    _need("addnode", G)
    if is_table(nodes):
        k, names, cols = parts(nodes)
        have = [x for x, _ in G.nvars]
        new = _node_vars(k, names, cols)
        if (G.n or have) and sorted(names) != sorted(have):
            raise _err("The table of new nodes must have the same variables as G.Nodes.")
        if G.n or have:
            by = dict(new)
            new = [(x, _m._cat([c, by[x]], 1)) for x, c in G.nvars]
            new = [(x, _names_col(_texts(c)) if x == "Name" else c) for x, c in new]
        H = kept(type(G)(G.n + k, G.s, G.t, G.evars, new), G)
        said = notes(nodes)
        if not have:
            H.nmeta = said
        return H
    if _isnames(nodes):
        names = _texts(nodes)
        return kept(type(G)(G.n + len(names), G.s, G.t, G.evars, _grow(G, names)), G)
    k = _count(nodes, "number of new nodes")
    return kept(type(G)(G.n + k, G.s, G.t, G.evars, _grow(G, count=k)), G)


@bs("rmnode")
def rmnode_(G, nodes):
    """a graph without some nodes and the edges at them; the others are numbered again"""
    _need("rmnode", G)
    keep = np.ones(G.n, dtype=bool)
    keep[ids(G, nodes)] = False
    number = np.cumsum(keep) - 1
    H = _subset(G, np.nonzero(keep[G.s] & keep[G.t])[0])
    rows = np.nonzero(keep)[0].tolist()
    return kept(type(G)(len(rows), number[H.s].astype(np.int64), number[H.t].astype(np.int64), H.evars, [(x, rows_of(c, rows)) for x, c in G.nvars]), G)


@bs("addedge")
def addedge_(G, s, *args):
    """a graph with more edges, from nodes s to t with weights or a table of the edges' variables, or an edge table alone;
    nodes that the graph hasn't yet are added"""
    _need("addedge", G)
    new = None
    said = next((notes(x) for x in (s,) + args if is_table(x)), None)
    if is_table(s):
        _most("addedge", args, 0)
        s, t, new = _edge_table(s)
    elif not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    else:
        _most("addedge", args, 2)
        t = args[0]
    if _isnames(s) != _isnames(t):
        raise _err("The source and target nodes must both be numbers or both be names.")
    n, nvars = G.n, G.nvars
    if _isnames(s):
        s, t = _pairs(_texts(s), _texts(t))
        if n and G.names() is None:
            raise _err("This graph's nodes have no names: give node numbers, or set G.Nodes.Name first.")
        num = dict(G.numbers())
        fresh = [x for x in _numbered(s, t) if x not in num]
        for x in fresh:
            num[x] = len(num)
        nvars = _grow(G, fresh)
        n += len(fresh)
        s, t = [np.array([num[x] for x in p], dtype=np.int64) for p in (s, t)]
    else:
        s, t = _pairs(_whole(s, "Node IDs"), _whole(t, "Node IDs"))
        if len(s):
            n = max(n, int(max(s.max(), t.max())) + 1)
        nvars = _grow(G, count=n - G.n)
    m = len(s)
    if new is None:
        w = args[1] if len(args) > 1 else None
        if w is not None and is_table(w):
            k, names, cols = parts(w)
            if k != m:
                raise _err("The edge table must have a row for each new edge.")
            new = _edge_vars(m, names, cols)
        else:
            w = None if w is None else _weights(w, m)
            new = [] if w is None else [("Weight", w)]
    have = [x for x, _ in G.evars]
    if m and (len(G.s) or have) and [x for x, _ in new] != have:
        if not have and [x for x, _ in new] == ["Weight"]:
            raise _err("Unable to add weighted edges to an unweighted graph.")
        if have == ["Weight"] and not new:
            raise _err("The graph has edge weights: adding edges without weights to it is not supported in Sagebrush, so give their weights, addedge(G,s,t,w).")
        raise _err("The new edges need the same variables, in the same order, as G.Edges: %s." % ", ".join(have))
    evars = G.evars if not m else new if not len(G.s) else [(x, _m._cat([c, d], 1)) for (x, c), (_, d) in zip(G.evars, new)]
    H = _build(type(G), n, np.concatenate([G.s, s]), np.concatenate([G.t, t]), evars, nvars, like=G)[0]
    if said is not None and not len(G.s) and not have:
        H.emeta = said
    return H


def _chosen(G, args, missing):
    """the edges that arguments (idx) or (s, t) name, as places (missing: a pair without an edge is none)"""
    if len(args) == 1:
        return _edge_ids(G, args[0])
    lo, count = _ranges(G, *_pairs(ids(G, args[0]), ids(G, args[1])))
    if not missing and bool(np.any(count == 0)):
        raise _err("The graph has no edge between nodes of pair %d." % (int(np.nonzero(count == 0)[0][0]) + 1))
    return _edges_of(lo, count)[0]


@bs("rmedge")
def rmedge_(G, s, *t):
    """a graph without the edges of these indices, or without all edges between these nodes"""
    _need("rmedge", G)
    _most("rmedge", t, 1)
    keep = np.ones(len(G.s), dtype=bool)
    keep[_chosen(G, (s,) + t, True)] = False
    return _subset(G, np.nonzero(keep)[0])


@bs("flipedge")
def flipedge_(G, *args):
    """a directed graph with all edges reversed, or those of these indices or between these nodes"""
    _need("flipedge", G, Digraph)
    _most("flipedge", args, 2)
    turn = np.zeros(len(G.s), dtype=bool)
    turn[_chosen(G, args, False) if args else np.arange(len(G.s), dtype=np.int64)] = True
    return _build(type(G), G.n, np.where(turn, G.t, G.s), np.where(turn, G.s, G.t), G.evars, G.nvars, like=G)[0]


@bi("reordernodes")
def reordernodes_(nargout, G, order):
    """[H, idx]: the graph with node order(k) as its node k, and the edge of G that each edge of H is"""
    _need("reordernodes", G)
    k = ids(G, order)
    if k.size != G.n or not bool(np.all(np.sort(k) == np.arange(G.n))):
        raise _err("The order must have each node of the graph once.")
    number = np.zeros(G.n, dtype=np.int64)
    number[k] = np.arange(G.n, dtype=np.int64)
    rows = k.tolist()
    H, idx = _build(type(G), G.n, number[G.s], number[G.t], G.evars, [(x, rows_of(c, rows)) for x, c in G.nvars], like=G)
    return _outputs(nargout, H, _col(idx + 1.0))


def _numeric(G, name):
    """the numbers of an edges' variable, one row for each edge: (edges, columns), and its class"""
    c = G.col(name)
    if c is None:
        raise _err("The graph's edges have no variable %s." % name)
    if type(c) is Char or not _m._isnumlike(c) or len(_dims(c)) != 2 or _m._arr(c).dtype.kind != "f":
        raise _err("The edges' variable %s must be double or single here." % name)
    return _m._arr(c)


def _groups(first, m):
    return np.cumsum(first) - 1 if m else np.zeros(0, dtype=np.int64)


def _total(col, group, k):
    """the exact sums of a column's groups, rounded once"""
    import math
    out = [[] for _ in range(k)]
    for x, g in zip(col.tolist(), group.tolist()):
        out[g].append(x)
    r = []
    for xs in out:
        try:
            r.append(math.fsum(xs))
        except (OverflowError, ValueError):
            r.append(sum(xs))
    return r


@bi("simplify")
def simplify_(nargout, G, *args):
    """[H, ei, ec]: one edge for all between two nodes, and no self-loops; the edge of H that each edge became, and how many
    each stands for"""
    _need("simplify", G)
    opts = list(args)
    how, loops, over = "first", False, {}
    if opts and type(opts[0]) in (Char, Str) and _m._text(opts[0]).lower() in ("first", "last", "min", "max", "sum", "mean"):
        how = _m._text(opts.pop(0)).lower()
    while opts:
        o = _m._text(opts.pop(0), "option").lower()
        if o in ("keepselfloops", "omitselfloops"):
            loops = o == "keepselfloops"
        elif o in ("pickvariable", "aggregationvariables") and opts:
            over[o] = _texts(opts.pop(0))
        else:
            raise _err("simplify: '%s' is no option." % o)
    if "pickvariable" in over and (how not in ("min", "max") or len(over["pickvariable"]) != 1):
        raise _err("simplify: 'PickVariable' names one variable, for 'min' and 'max'.")
    if "aggregationvariables" in over and how not in ("sum", "mean"):
        raise _err("simplify: 'AggregationVariables' goes with 'sum' and 'mean'.")
    src = G if loops else _subset(G, np.nonzero(G.s != G.t)[0])
    if nargout > 1 and len(src.s) < len(G.s):
        raise _err("simplify: the edge indices and counts of a graph whose self-loops are removed are not supported in Sagebrush: use 'keepselfloops', or remove them first with rmedge.")
    m = len(src.s)
    first = np.ones(m, dtype=bool)
    if m:
        first[1:] = (src.s[1:] != src.s[:-1]) | (src.t[1:] != src.t[:-1])
    group = _groups(first, m)
    at = np.nonzero(first)[0]
    count = np.bincount(group, minlength=len(at)) if m else np.zeros(0)
    if how in ("sum", "mean"):
        want = over.get("aggregationvariables", ["Weight"])
        evars = []
        for name in want:
            a = _numeric(src, name)
            cols = [np.array(_total(c, group, len(at)), dtype=np.float64) for c in a]
            if how == "mean":
                cols = [c / count for c in cols]
            evars.append((name, _m._box(np.array(cols).reshape((len(cols), len(at))).astype(a.dtype))))
        H = kept(type(G)(G.n, src.s[at], src.t[at], evars, G.nvars), G)
    else:
        if how == "last":
            at = at + count.astype(np.int64) - 1
        elif how != "first":
            a = _numeric(src, over.get("pickvariable", ["Weight"])[0])
            if a.shape[0] != 1:
                raise _err("simplify: the variable to choose by must be a column vector.")
            v = a.reshape(-1).astype(np.float64)
            if bool(np.any(np.isnan(v))):
                raise _err("simplify: '%s' of a variable with NaN is not supported in Sagebrush." % how)
            order = np.lexsort((np.arange(m), v if how == "min" else -v, group)) if m else at
            at = order[at]
        H = _subset(src, at)
    return _outputs(nargout, H, _col(group + 1.0), _col(count))
