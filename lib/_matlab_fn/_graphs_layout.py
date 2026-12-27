"""Where a graph's nodes go in a picture: the layouts of plot(G) and layout (graphs_plot.py).

MATLAB's documentation names the methods and says what each is for, not the coordinates.  These are Sagebrush's own:
- circle: the unit circle about the origin, as documented; the first node at angle 0, the others counterclockwise.
- force: each edge a spring, each pair of nodes repelling, moved a bounded and shrinking distance in each iteration (the
  forces of Fruchterman and Reingold's method, which the documentation names: d^2/k along an edge, k^2/d between nodes;
  "Graph Drawing by Force-directed Placement", Software: Practice and Experience 21 (1991), 1129-1164, page 1133).
- layered: every edge goes from a layer to a later one; the order within the layers by the means of the neighbours'
  places, the places by least squares.
- subspace: derived here.  The distances from a few nodes far from each other, as vectors with an entry for each node,
  span a space; in it, orthogonal to the constant vector, the orthonormal vectors x and y with the least sum of squared
  edge lengths are the coordinates: the first eigenvectors of Q'LQ, Q an orthonormal basis and L the graph's Laplacian.

No random numbers: a graph has the same picture each time.  Nodes are 0-based; s and t are numpy arrays of the edges' ends.
"""

import math

from _matlab import np


def neighbours(n, s, t):
    adj = [[] for _ in range(n)]
    for a, b in zip(s.tolist(), t.tolist()):
        if a != b:
            adj[a].append(b)
            adj[b].append(a)
    return adj


def components(adj):
    """the connected components, each ascending, by their first nodes"""
    seen, out = [False] * len(adj), []
    for r in range(len(adj)):
        if seen[r]:
            continue
        seen[r] = True
        comp = [r]
        for v in comp:
            for w in adj[v]:
                if not seen[w]:
                    seen[w] = True
                    comp.append(w)
        out.append(sorted(comp))
    return out


def acyclic(n, s, t, directed):
    """whether a graph has no cycle (a self-loop is one, and so are two undirected edges between the same nodes)"""
    if not directed:
        return len(s) == n - len(components(neighbours(n, s, t)))
    into, out = [0] * n, [[] for _ in range(n)]
    for a, b in zip(s.tolist(), t.tolist()):
        into[b] += 1
        out[a].append(b)
    free = [v for v in range(n) if not into[v]]
    for v in free:
        for w in out[v]:
            into[w] -= 1
            if not into[w]:
                free.append(w)
    return len(free) == n


def circle(n, center=None):
    ring = [v for v in range(n) if v != center]
    P = np.zeros((n, 2))
    for k, v in enumerate(ring):
        P[v, 0], P[v, 1] = _turned(k, len(ring))
    return P


def _turned(k, n):
    """cos and sin of k/n of a turn, exact at the quarters: from the angle's distance to the nearest quarter"""
    q = (8 * k + n) // (2 * n)
    a = math.pi * (4 * k - q * n) / (2 * n)
    c, s = math.cos(a), math.sin(a)
    if 3 * abs(4 * k - q * n) == n:
        s = math.copysign(0.5, a)  # (30 degrees)
    c, s = [(c, s), (-s, c), (-c, -s), (s, -c)][q % 4]
    return c + 0.0, s + 0.0


# ------------------------------------------------------------------ components beside each other

def _pieces(n, s, t):
    """for each component: its nodes, and its edges with the nodes numbered within it"""
    comps = components(neighbours(n, s, t))
    of, at = np.zeros(n, dtype=np.int64), np.zeros(n, dtype=np.int64)
    for k, c in enumerate(comps):
        of[np.array(c, dtype=np.int64)] = k
        at[np.array(c, dtype=np.int64)] = np.arange(len(c), dtype=np.int64)
    edges = [[] for _ in comps]
    for e, k in enumerate(of[s].tolist() if len(s) else ()):
        edges[k].append(e)
    out = []
    for c, e in zip(comps, edges):
        e = np.array(e, dtype=np.int64)
        out.append((np.array(c, dtype=np.int64), at[s[e]], at[t[e]], e))
    return out


def _grid(n, parts, dim):
    """(nodes, coordinates) of each component put in rows, the largest first, a unit apart"""
    P = np.zeros((n, dim))
    if len(parts) == 1:
        nodes, X = parts[0]
        P[nodes] = X - (X.max(axis=0) + X.min(axis=0)) / 2
        return P
    boxes = [(X.min(axis=0), X.max(axis=0) - X.min(axis=0)) for _, X in parts]
    wide = max([math.sqrt(sum((float(b[1][0]) + 1) * (float(b[1][1]) + 1) for b in boxes))] + [float(b[1][0]) + 1 for b in boxes])
    x = y = high = 0.0
    for k in sorted(range(len(parts)), key=lambda k: (-len(parts[k][0]), k)):
        nodes, X = parts[k]
        low, size = boxes[k]
        if x and x + float(size[0]) + 1 > wide * (1 + 1e-9):
            x, y, high = 0.0, y - high - 1, 0.0
        X = X - low
        X[:, 0] += x
        X[:, 1] += y - float(size[1])
        P[nodes] = X
        x += float(size[0]) + 1
        high = max(high, float(size[1]))
    return P


# ------------------------------------------------------------------ subspace

def _distances(adj, r):
    d = [-1] * len(adj)
    d[r] = 0
    todo = [r]
    for v in todo:
        for w in adj[v]:
            if d[w] < 0:
                d[w] = d[v] + 1
                todo.append(w)
    return d


def _embed(n, s, t, size, dim):
    """a connected graph's coordinates, its edges of mean length about 1"""
    P = np.zeros((n, dim))
    if n < 3:
        P[:, 0] = np.arange(n)
        return P
    adj = neighbours(n, s, t)
    cols, near, r = [], [n] * n, 0
    for _ in range(min(size, n - 1)):
        d = _distances(adj, r)
        cols.append(d)
        near = [min(a, b) for a, b in zip(near, d)]
        r = max(range(n), key=lambda v: (near[v], -v))
    X = np.array(cols, dtype=np.float64).T
    X = X - X.mean(axis=0)
    w, V = np.linalg.eigh(X.T @ X)
    keep = np.nonzero(w > 1e-9 * w.max())[0]
    Q = X @ V[:, keep] / np.sqrt(w[keep])
    D = Q[s] - Q[t]
    _, Y = np.linalg.eigh(D.T @ D)
    k = min(dim, len(keep))
    P[:, :k] = Q @ Y[:, :k]
    # (an eigenvector's sign is free: the first entry that isn't small is made positive)
    for j in range(k):
        c = P[:, j]
        if c[int(np.nonzero(np.abs(c) > 1e-6 * np.abs(c).max())[0][0])] < 0:
            P[:, j] = -c
    return P / (_mean_length(P, s, t) or 1.0)


def _mean_length(P, s, t):
    keep = s != t
    return float(np.sqrt(((P[s] - P[t]) ** 2).sum(axis=1))[keep].mean()) if bool(np.any(keep)) else 0.0


def subspace(n, s, t, size, dim=2):
    return _grid(n, [(c, _embed(len(c), a, b, size, dim)) for c, a, b, _ in _pieces(n, s, t)], dim)


# ------------------------------------------------------------------ force

def _relax(P, s, t, lengths, iterations, gravity=0.0):
    """P after the iterations; an edge alone comes to rest at its length"""
    n, dim = P.shape
    if n < 2:
        return P
    # (nodes at one place would not part: each is moved a little, differently)
    turn = np.arange(n) * 2.399963229728653
    P = P.copy()
    P[:, 0] += 0.05 * np.cos(turn)
    P[:, 1] += 0.05 * np.sin(turn)
    if dim == 3:
        P[:, 2] += 0.05 * np.cos(2.0 * turn + 1.0)
    keep = s != t
    s, t, cube = s[keep], t[keep], lengths[keep] ** 3
    start = 0.1 * math.sqrt(n) + 0.1
    for it in range(iterations):
        F = -gravity * P
        for a in range(0, n, 256):
            # (some rows at a time: the memory of a large graph)
            D = P[a:a + 256, None, :] - P[None, :, :]
            F[a:a + 256] += (D / ((D ** 2).sum(axis=2) + 1e-6)[:, :, None]).sum(axis=1)
        D = P[s] - P[t]
        pull = D * (np.sqrt((D ** 2).sum(axis=1)) / cube)[:, None]
        for j in range(dim):
            F[:, j] += np.bincount(t, weights=pull[:, j], minlength=n) - np.bincount(s, weights=pull[:, j], minlength=n)
        size = np.sqrt((F ** 2).sum(axis=1)) + 1e-300
        P = P + F * (np.minimum(size, start * (1 - it / iterations)) / size)[:, None]
    return P


def force(n, s, t, lengths, iterations=100, gravity=False, start=None, dim=2):
    if start is not None:
        return _relax(start, s, t, lengths, iterations, 0.3 if gravity else 0.0)
    pieces = _pieces(n, s, t)
    if gravity:
        P = _grid(n, [(c, _embed(len(c), a, b, 50, dim)) for c, a, b, _ in pieces], dim)
        return _relax(P - P.mean(axis=0), s, t, lengths, iterations, 0.3)
    return _grid(n, [(c, _relax(_embed(len(c), a, b, 50, dim), a, b, lengths[e], iterations)) for c, a, b, e in pieces], dim)


# ------------------------------------------------------------------ layered

def _core(adj, comp):
    """the node an undirected component hangs from: what is left when leaves are taken off again and again; of several,
    one with the most neighbours, the first of them"""
    deg = {v: len(set(adj[v])) for v in comp}
    left, leaves = set(comp), [v for v in comp if deg[v] == 1]
    while len(left) > 2 and leaves:
        after = []
        for v in leaves:
            left.discard(v)
            for w in set(adj[v]):
                if w in left:
                    deg[w] -= 1
                    if deg[w] == 1:
                        after.append(w)
        leaves = after
    return min(left, key=lambda v: (-len(adj[v]), v))


def _levels(n, adj, roots):
    d = [-1] * n
    todo = list(roots)
    for v in todo:
        d[v] = 0
    for v in todo:
        for w in adj[v]:
            if d[w] < 0:
                d[w] = d[v] + 1
                todo.append(w)
    return d


def _downward(n, s, t, directed, sources, sinks):
    """the edges as pairs that go down, without a cycle: none into a source or out of a sink, none between two sources or
    two sinks"""
    first, last = set(sources), set(sinks)
    pairs = set()
    if not directed:
        adj = neighbours(n, s, t)
        roots = list(sources)
        for c in components(adj):
            if not any(v in first for v in c):
                roots.append(_core(adj, c))
        level = _levels(n, adj, roots)
    for a, b in zip(s.tolist(), t.tolist()):
        if a == b or a in first and b in first or a in last and b in last:
            continue
        if b in first or a in last:
            a, b = b, a
        elif not (a in first or b in last) and not directed and (level[a], a) > (level[b], b):
            a, b = b, a
        pairs.add((a, b))
    if not directed:
        return pairs
    # (an edge back to a node on the way from the start of a depth-first search is turned around)
    out = [[] for _ in range(n)]
    for a, b in sorted(pairs):
        out[a].append(b)
    state, down = [0] * n, set()
    into = set(b for _, b in pairs)
    for r in list(sources) + [v for v in range(n) if v not in into] + list(range(n)):
        if state[r]:
            continue
        state[r] = 1
        way = [(r, iter(out[r]))]
        while way:
            v, rest = way[-1]
            for w in rest:
                down.add((w, v) if state[w] == 1 else (v, w))
                if not state[w]:
                    state[w] = 1
                    way.append((w, iter(out[w])))
                    break
            else:
                state[v] = 2
                way.pop()
    return down


def layers(n, s, t, directed, sources=(), sinks=(), assign="auto"):
    """each node's layer, from 0"""
    pairs = _downward(n, s, t, directed, sources, sinks)
    out, into = [[] for _ in range(n)], [[] for _ in range(n)]
    for a, b in pairs:
        out[a].append(b)
        into[b].append(a)
    left = [len(p) for p in into]
    order = [v for v in range(n) if not left[v]]
    for v in order:
        for w in out[v]:
            left[w] -= 1
            if not left[w]:
                order.append(w)
    early = [0] * n
    for v in order:
        for w in out[v]:
            early[w] = max(early[w], early[v] + 1)
    bottom = max(early, default=0)
    late = [bottom] * n
    for v in reversed(order):
        for w in out[v]:
            late[v] = min(late[v], late[w] - 1)
    for v in range(n):
        if not out[v] and not into[v]:
            late[v] = 0
    for v in sinks:
        early[v] = late[v] = bottom
    for v in sources:
        late[v] = 0
    if assign != "auto":
        return early if assign == "asap" else late

    def size(at):
        wide = {}
        for v in at:
            wide[v] = wide.get(v, 0) + 1
        return max(wide.values(), default=0), sum(abs(at[b] - at[a]) for a, b in pairs)
    return late if size(late) < size(early) else early


def _crossings(up, below):
    """how many pairs of edges between two layers cross: up[k], the places in the layer above of the neighbours of the
    k-th node of the layer below"""
    from bisect import bisect_right, insort
    seen, total = [], 0
    for v in below:
        ps = sorted(up[v])
        for p in ps:
            total += len(seen) - bisect_right(seen, p)
        for p in ps:
            insort(seen, p)
    return total


def _spread(want, weight, gap):
    """the places nearest to want, in weighted squares, each at least gap[k] after the one before: with the gaps taken off,
    the nearest nondecreasing sequence, found by joining neighbours that are out of order"""
    off, blocks = 0.0, []
    offs = []
    for x, w, g in zip(want, weight, gap):
        off += g
        offs.append(off)
        blocks.append([x - off, w, 1])
        while len(blocks) > 1 and blocks[-2][0] > blocks[-1][0]:
            x2, w2, k2 = blocks.pop()
            x1, w1, k1 = blocks[-1]
            blocks[-1] = [(x1 * w1 + x2 * w2) / (w1 + w2), w1 + w2, k1 + k2]
    out = []
    for x, _, k in blocks:
        out += [x] * k
    return [x + o for x, o in zip(out, offs)]


def _arrange(rows, up, down, real):
    """places across for one component: rows, the nodes of each layer; up and down, each node's neighbours in the layers
    before and after; the first real of the nodes are the graph's, the others the bends of long edges"""
    def count():
        total = 0
        for above, below in zip(rows, rows[1:]):
            place = {v: k for k, v in enumerate(above)}
            total += _crossings({v: [place[w] for w in up[v]] for v in below}, below)
        return total

    best, least = [list(r) for r in rows], count()
    for sweep in range(12):
        if not least:
            break
        order = range(1, len(rows)) if sweep % 2 == 0 else range(len(rows) - 2, -1, -1)
        for i in order:
            near = up if sweep % 2 == 0 else down
            place = {v: k for k, v in enumerate(rows[i - 1 if sweep % 2 == 0 else i + 1])}
            key = {v: sum(place[w] for w in near[v]) / len(near[v]) if near[v] else float(k) for k, v in enumerate(rows[i])}
            rows[i].sort(key=lambda v: key[v])
        c = count()
        if c < least:
            best, least = [list(r) for r in rows], c
    x = {}
    gaps = [[0.0] + [1.0 if a < real or b < real else 0.5 for a, b in zip(r, r[1:])] for r in best]
    for r, g in zip(best, gaps):
        at = 0.0
        for v, d in zip(r, g):
            at += d
            x[v] = at
    for sweep in range(16):
        for i in range(len(best)) if sweep % 2 == 0 else range(len(best) - 1, -1, -1):
            r = best[i]
            want, weight = [], []
            for v in r:
                # (in the last sweeps by the neighbours on both sides)
                ns = up[v] + down[v] if sweep > 11 else up[v] if sweep % 2 == 0 else down[v]
                want.append(sum(x[w] for w in ns) / len(ns) if ns else x[v])
                weight.append((1.0 if v < real else 4.0) if ns else 0.01)
            for v, p in zip(r, _spread(want, weight, gaps[i])):
                x[v] = p
    return x


def layered(n, s, t, directed, direction="down", sources=(), sinks=(), assign="auto"):
    """(P, bends): the nodes' coordinates, and for each edge the points it goes through between its ends"""
    level = layers(n, s, t, directed, sources, sinks, assign)
    height = max(level, default=0)
    x, bends = {}, [[] for _ in range(len(s))]
    right = 0.0
    top = n
    for nodes, _, _, edges in _pieces(n, s, t):
        nodes = nodes.tolist()
        lo, hi = min(level[v] for v in nodes), max(level[v] for v in nodes)
        rows = [[] for _ in range(hi - lo + 1)]
        up, down = {v: [] for v in nodes}, {v: [] for v in nodes}
        long = {}

        def join(a, b):
            down[a].append(b)
            up[b].append(a)
        for e in edges.tolist():
            a, b = int(s[e]), int(t[e])
            if level[a] == level[b]:
                continue
            if level[a] > level[b]:
                a, b = b, a
            if (a, b) not in long:
                way = [a]
                for i in range(level[a] + 1, level[b]):
                    up[top], down[top] = [], []
                    join(way[-1], top)
                    way.append(top)
                    top += 1
                join(way[-1], b)
                long[a, b] = way[1:]
        # (the first order: as a walk from the first layer comes to the nodes)
        seen, todo = set(), []
        for r in sorted(nodes, key=lambda v: (level[v], v)):
            if r in seen:
                continue
            seen.add(r)
            todo.append((r, level[r]))
            while todo:
                v, i = todo.pop()
                rows[i - lo].append(v)
                for w, j in [(w, i + 1) for w in reversed(down[v])] + [(w, i - 1) for w in up[v]]:
                    if w not in seen:
                        seen.add(w)
                        todo.append((w, j))
        at = _arrange(rows, up, down, n)
        left = min(at.values())
        for v in at:
            at[v] += right - left
        right = max(at.values()) + 1
        x.update((v, at[v]) for v in nodes)
        for e in edges.tolist():
            a, b = int(s[e]), int(t[e])
            back = level[a] > level[b]
            way = long.get((b, a) if back else (a, b), [])
            if way:
                first = min(level[a], level[b]) + 1
                pts = [(at[v], first + k) for k, v in enumerate(way)]
                bends[e] = pts[::-1] if back else pts

    def put(across, layer):
        if direction in ("down", "up"):
            return across, float(height - layer + 1 if direction == "down" else layer + 1)
        return float(layer + 1 if direction == "right" else height - layer + 1), -across
    P = np.array([put(x[v], level[v]) for v in range(n)], dtype=np.float64).reshape((n, 2))
    return P, [[put(*p) for p in b] for b in bends]
