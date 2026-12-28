"""Exact searches on simple undirected graphs.

Search trees are traversed depth first. Keep only a path and undo records,
never a table of visited subsets. The Python loop back edges are also the
runtime's Stop polls.
"""


_END = object()  # no more vertices; a vertex can be None (after a relabel)


def guard(need):
    from _capacity import heap_figure
    limit = heap_figure() // 4
    if need > limit:
        from _memguard import memory_guard
        raise memory_guard("Graph search", need, limit, "one graph computation")


def simple(g):
    if g._loops:
        raise ValueError("This method is not known to work on graphs with loops.")


def solver(name, what):
    """solver= names Sage's own linear programming solver, GLPK, or none: the
    answers here don't come from one, and are the same."""
    if name not in (None, "GLPK"):
        raise NotImplementedError("%s solver selection" % what)


def single(g):
    if g._multiedges:
        raise ValueError("This method is not known to work on graphs with multiedges.")


def cover(rows, count, steps):
    """Algorithm X. Break ties by column number, then by row number.
    Return None without a cover, False if that takes more steps.

    A covered column keeps its incidence set so it can be restored in
    reverse order. The live and suspended sets together store at most
    the original number of incidences.
    """
    cols = [set() for _ in range(count)]
    for i, row in enumerate(rows):
        for c in row:
            cols[c].add(i)
    path = []
    work = 0
    while True:
        work += count // 8
        if work > steps:
            return False
        best = None
        for col in cols:
            if col is not None and (best is None or len(col) < len(best)):
                best = col
                if not best:
                    break
        if best is None:
            return [r for _, r, _ in path]
        choices = iter(sorted(best))
        while True:
            r = next(choices, None)
            if r is not None:
                break
            if not path:
                return None
            choices, _, removed = path.pop()
            for c, col in reversed(removed):
                cols[c] = col
                for j in col:
                    for other in rows[j]:
                        if other != c:
                            cols[other].add(j)
        removed = []
        for c in rows[r]:
            col = cols[c]
            work += len(col) * len(rows[r])
            for j in col:
                for other in rows[j]:
                    if other != c:
                        cols[other].remove(j)
            removed.append((c, col))
            cols[c] = None
        path.append((choices, r, removed))


def vertex_classes(g):
    simple(g)
    guard(1024 * (len(g) + sum(map(len, g._adj.values()))))
    vs = list(g)
    n = len(vs)
    if not n:
        return []
    if not any(g._adj.values()):
        return [vs]
    edges = list(dict.fromkeys(g.edges(labels=False)))  # (parallel edges once)
    if len(edges) == n * (n - 1) // 2:
        return [[v] for v in vs]
    # The exact cover only has to choose among the colourings with the
    # least number of colours. If that takes long, any of them will do.
    best = _dsatur(g)
    k = len(best)
    index = {v: i for i, v in enumerate(vs)}
    # One colour per vertex and at most one endpoint per (edge, colour).
    # A singleton row represents an unused edge colour.
    guard(2048 * k * (n + len(edges)))
    rows = [[i] for i in range(n) for _ in range(k)]
    for j, (u, v) in enumerate(edges):
        for i in range(k):
            c = n + j * k + i
            rows[index[u] * k + i].append(c)
            rows[index[v] * k + i].append(c)
            rows.append([c])
    solution = cover(rows, n + k * len(edges), 4000000)
    if solution:
        best = [[] for _ in range(k)]
        for r in solution:
            if r < n * k:
                best[r % k].append(vs[r // k])
    return best


def edge_classes(g):
    simple(g)
    guard(1024 * (len(g) + sum(map(len, g._adj.values()))))
    vs = list(g)
    n = len(vs)
    edges = list(g.edges(labels=False))
    m = len(edges)
    if not m:
        return []
    if 2 * m == n * (n - 1):
        # Circle method. For odd n, the unpaired player gets a bye.
        rounds = n if n % 2 else n - 1
        result = [[] for _ in range(rounds)]
        idx = {v: i for i, v in enumerate(vs)}
        for u, v in edges:
            a, b = sorted((idx[u], idx[v]))
            day = a if b == rounds else (a + b) * ((rounds + 1) // 2) % rounds
            result[day].append((u, v))
        return result
    degree = max(map(len, g._adj.values()))
    idx = {v: i for i, v in enumerate(vs)}
    ends = [(idx[u], idx[v]) for u, v in edges]
    guard(1024 * (degree + 1) * n + 512 * m)
    colours = _edge_blocks(n, ends, degree) or _edge_fans(n, ends, degree + 1)
    groups = {}
    for edge, c in zip(edges, colours):
        groups.setdefault(c, []).append(edge)
    return list(groups.values())


def _flip(at, ends, colours, v, a, b):
    """Swap the colours a and b on the path that starts at v with a."""
    path = []
    x, c = v, a
    while at[x][c] is not None:
        j = at[x][c]
        path.append(j)
        p, q = ends[j]
        x = q if x == p else p
        c = b if c == a else a
    for j in path:
        for x in ends[j]:
            at[x][colours[j]] = None
    for j in path:
        colours[j] = b if colours[j] == a else a
        for x in ends[j]:
            at[x][colours[j]] = j


def _path_end(at, ends, v, a, b):
    while at[v][a] is not None:
        p, q = ends[at[v][a]]
        v = q if v == p else p
        a, b = b, a
    return v


def _edge_blocks(n, ends, k):
    """Colour with k = the largest degree colours, or None if that is
    impossible.

    Where two blocks (2-connected parts) meet, the colours of one can be
    renamed to fit. So each block is searched on its own, and only those
    with a vertex of degree k: the others have a colour to spare.
    """
    colours = _edge_paths(n, ends, k)
    if colours or _overfull(n, ends, k):
        return colours
    adj = [[] for _ in range(n)]
    for j, (u, v) in enumerate(ends):
        adj[u].append((v, j))
        adj[v].append((u, j))
    # Depth-first search: the edges below a child that has no way past u
    # are a block, joined at u to those that are found after it.
    blocks = []
    depth = [None] * n
    low = [0] * n
    seen = []
    for root in range(n):
        if depth[root] is not None:
            continue
        depth[root] = 0
        stack = [(root, None, iter(adj[root]), 0)]
        while stack:
            u, by, edges, start = stack[-1]
            step = next(edges, None)
            if step is None:
                stack.pop()
                if stack:
                    parent = stack[-1][0]
                    low[parent] = min(low[parent], low[u])
                    if low[u] >= depth[parent]:
                        blocks.append((parent, seen[start:]))
                        del seen[start:]
                continue
            v, j = step
            if j == by:
                continue
            if depth[v] is None:
                depth[v] = low[v] = depth[u] + 1
                stack.append((v, j, iter(adj[v]), len(seen)))
                seen.append(j)
            elif depth[v] < depth[u]:
                low[u] = min(low[u], depth[v])
                seen.append(j)
    colours = [None] * len(ends)
    at = [set() for _ in range(n)]
    for joint, block in reversed(blocks):
        names = {}
        part = [tuple(names.setdefault(x, len(names)) for x in ends[j]) for j in block]
        size = len(names)
        degree = [0] * size
        for u, v in part:
            degree[u] += 1
            degree[v] += 1
        if max(degree) < k:
            found = _edge_fans(size, part, k)
        else:
            found = _edge_paths(size, part, k) or _edge_search(size, part, k)
            if found is None:
                return None
        # Rename the colours that this block has at the joint first.
        here = {c for e, c in zip(part, found) if names[joint] in e}
        free = [c for c in range(k) if c not in at[joint]]
        rename = {c: free.pop() for c in here}
        free = [c for c in range(k) if c not in rename.values()]
        for c in range(k):
            if c not in rename:
                rename[c] = free.pop()
        for j, c in zip(block, found):
            colours[j] = rename[c]
            for x in ends[j]:
                at[x].add(rename[c])
    return colours


def _overfull(n, ends, k):
    """Whether an odd number 2 r + 1 of vertices has more than k r edges
    among them, too many for k colours.

    Join each vertex to an extra one by k - degree edges. The odd sets in
    question are those with fewer than k edges leaving them. A cut tree
    contains a least odd cut (Padberg and Rao, 1982); it is made by
    Gusfield's method (1990), with one flow for each vertex.
    """
    graph = [{} for _ in range(n + 1)]
    degree = [0] * n
    for u, v in ends:
        graph[u][v] = graph[v][u] = 1
        degree[u] += 1
        degree[v] += 1
    for v, d in enumerate(degree):
        if d < k:
            graph[v][n] = graph[n][v] = k - d
    tree = [n] * n + [None]
    for s in range(n):
        t = tree[s]
        room = [dict(row) for row in graph]
        while True:
            before = {s: None}
            queue = [s]
            for u in queue:
                for v, c in room[u].items():
                    if c and v not in before:
                        before[v] = u
                        queue.append(v)
                if t in before:
                    break
            if t not in before:
                break
            path = [t]
            while path[-1] != s:
                path.append(before[path[-1]])
            path.reverse()
            c = min(room[u][v] for u, v in zip(path, path[1:]))
            for u, v in zip(path, path[1:]):
                room[u][v] -= c
                room[v][u] += c
        for i in before:
            if i != s and tree[i] == t:
                tree[i] = s
        if tree[t] in before:
            tree[s], tree[t] = tree[t], s
    below = [[] for _ in range(n + 1)]
    for v, up in enumerate(tree):
        if up is not None:
            below[up].append(v)
    for v in range(n + 1):
        side = {v}
        queue = [v]
        for u in queue:
            side.update(below[u])
            queue.extend(below[u])
        if n in side:
            side = set(range(n)) - side
        if len(side) % 2 and sum(u in side and w in side for u, w in ends) > k * (len(side) // 2):
            return True
    return False


def _edge_paths(n, ends, k):
    """Colour by alternating paths, with k = the largest degree.

    A colour a free at u and a colour b free at v can both be made a,
    unless the a-b path from v ends in u. In a bipartite graph it never
    does (Koenig). In others, walk to another colouring of the rest and
    try again, a bounded number of times. None: undecided.
    """
    degree = [0] * n
    for u, v in ends:
        degree[u] += 1
        degree[v] += 1
    # A colour class has at most one edge for two vertices.
    if len(ends) > k * ((n - degree.count(0)) // 2):
        return None
    at = [[None] * k for _ in range(n)]
    colours = [None] * len(ends)
    todo = list(range(len(ends)))[::-1]
    walk = 2000 + 10 * len(ends)
    seed = 1
    while todo:
        j = todo[-1]
        u, v = ends[j]
        above = [c for c in range(k) if at[u][c] is None]
        below = [c for c in range(k) if at[v][c] is None]
        c = next((c for c in above if at[v][c] is None), None)
        if c is None:
            for a in above:
                b = next((b for b in below if _path_end(at, ends, v, a, b) != u), None)
                if b is not None:
                    _flip(at, ends, colours, v, a, b)
                    c = a
                    break
        if c is not None:
            colours[j] = c
            at[u][c] = at[v][c] = j
            todo.pop()
            continue
        walk -= 1
        if walk < 0:
            return None
        # A linear congruential generator: the same graph, the same answer.
        seed = (1103515245 * seed + 12345) % 2147483648
        a = above[(seed >> 8) % len(above)]
        c = (seed >> 16) % k
        if at[u][c] is None:
            continue
        if seed >> 30:
            _flip(at, ends, colours, u, c, a)
        else:
            # Give this edge the colour of another one at u.
            i = at[u][c]
            for x in ends[i]:
                at[x][c] = None
            colours[i] = None
            todo[-1:] = [j, i]
            i = at[v][c]
            if i is not None:
                for x in ends[i]:
                    at[x][c] = None
                colours[i] = None
                todo[-1:] = [i, todo[-1]]
            colours[j] = c
            at[u][c] = at[v][c] = j
            todo.remove(j)
    return colours


def _edge_search(n, ends, k):
    """Decide by exhaustion whether k colours are enough.

    Take the edge with the fewest colours left. Unused colours are
    alike, so try only one of them. A colour that is still free at f
    vertices colours at most f // 2 more edges.
    """
    free = [(1 << k) - 1] * n
    degree = [0] * n
    for u, v in ends:
        degree[u] += 1
        degree[v] += 1
    room = [n - degree.count(0)] * k
    left = [d for d in degree]
    colours = [None] * len(ends)
    # (edge, colours to try, number of colours used before)
    stack = []
    used = 0
    done = 0
    while True:
        if done == len(ends):
            return colours
        best = None
        if sum(f // 2 for f in room) >= len(ends) - done:
            fewest = k + 1
            for j, (u, v) in enumerate(ends):
                if colours[j] is None:
                    both = free[u] & free[v]
                    count = bin(both).count("1")
                    if count < fewest or count == fewest and left[u] + left[v] < weight:
                        fewest, best, choices, weight = count, j, both, left[u] + left[v]
                        if not count:
                            break
        if best is not None:
            stack.append([best, choices & ((2 << used) - 1), used])
        while stack:
            j, choices, used = top = stack[-1]
            u, v = ends[j]
            c = colours[j]
            if c is not None:
                colours[j] = None
                done -= 1
                for x in (u, v):
                    free[x] |= 1 << c
                    left[x] += 1
                room[c] += 2
            if choices:
                bit = choices & -choices
                c = bit.bit_length() - 1
                top[1] = choices ^ bit
                colours[j] = c
                done += 1
                for x in (u, v):
                    free[x] ^= bit
                    left[x] -= 1
                room[c] -= 2
                used = max(used, c + 1)
                break
            stack.pop()
        else:
            return None


def _edge_fans(n, ends, k):
    """Vizing's theorem as an algorithm (Misra and Gries, 1992), for k
    above every degree."""
    at = [[None] * k for _ in range(n)]
    colours = [None] * len(ends)

    def other(j, u):
        p, q = ends[j]
        return q if u == p else p

    for j, (u, v) in enumerate(ends):
        # Each edge of the fan has a colour that is free at the end of
        # the edge before it.
        fan = [j]
        while True:
            tip = at[other(fan[-1], u)]
            step = next((at[u][c] for c in range(k) if tip[c] is None
                         and at[u][c] is not None and at[u][c] not in fan), None)
            if step is None:
                break
            fan.append(step)
        c = at[u].index(None)
        d = tip.index(None)
        if at[u][d] is not None:
            _flip(at, ends, colours, u, d, c)
        # The flip may have cut the fan short. Up to its first end where d
        # is free, it is still one.
        for size, i in enumerate(fan):
            if size and at[other(fan[size - 1], u)][colours[i]] is not None:
                raise ArithmeticError("edge colouring")
            if at[other(i, u)][d] is None:
                break
        for i, after in zip(fan[:size], fan[1:size + 1]):
            c = colours[after]
            at[other(after, u)][c] = None
            colours[i] = c
            at[u][c] = at[other(i, u)][c] = i
        colours[i := fan[size]] = d
        at[u][d] = at[other(i, u)][d] = i
    return colours


def independent(g, clique=False):
    """Search for a largest clique in the graph or its complement using greedy colouring bounds."""
    simple(g)
    n = len(g)
    guard(n * (2048 + 128 * n))
    vs = sorted(g, key=lambda v: len(g._adj[v]))
    idx = {v: i for i, v in enumerate(vs)}
    full = (1 << n) - 1
    neighbours = [sum(1 << idx[u] for u in g._adj[v]) for v in vs]
    if not clique:
        neighbours = [full ^ (1 << i) ^ row for i, row in enumerate(neighbours)]

    def bounds(mask):
        # The first c colour classes can contribute at most c vertices.
        order = []
        c = 0
        while mask:
            c += 1
            available = mask
            while available:
                bit = available & -available
                v = bit.bit_length() - 1
                order.append((v, c))
                mask ^= bit
                available &= ~(neighbours[v] | bit)
        return order

    best = []
    path = []
    stack = [(full, bounds(full))]
    while stack:
        mask, order = stack.pop()
        if not order or len(path) + order[-1][1] <= len(best):
            if path:
                path.pop()
            continue
        v, _ = order.pop()
        mask ^= 1 << v
        stack.append((mask, order))
        path.append(v)
        if len(path) > len(best):
            best = path[:]
        child = mask & neighbours[v]
        stack.append((child, bounds(child)))
    return [vs[i] for i in best]


def _alike(a, b, edge_labels):
    """Whether as many edges join two vertices as two others, with
    edge_labels=True with the same labels, in any order."""
    if len(a) != len(b):
        return False
    if not edge_labels or a == b:
        return True
    left = list(b)
    for x in a:
        if x not in left:
            return False
        left.remove(x)
    return True


def embedding(g, h, induced, root=_END, edge_labels=False, pins=None, colour=None):
    """Inject h into g, optionally prescribing images and colour classes."""
    if len(h) > len(g):
        return None
    if not len(h):
        return {}
    guard(1024 * (len(g) + len(h)))
    order = list(h) if pins is None else list(pins) + [x for x in h if x not in pins]
    # Grow a connected prefix where possible. This matters in particular
    # for regular graphs where degree refinement alone cannot help.
    prefix = set(pins or ())
    for i in range(len(prefix), len(order)):
        v = max(order[i:], key=lambda x: sum(y in prefix for y in h._adj[x]))
        order.remove(v)
        order.insert(i, v)
        prefix.add(v)
    image = {}
    used = set()
    vs = list(g)
    if pins:
        root = pins[order[0]]
    stack = [iter(vs if root is _END else [root])]
    while stack:
        u = order[len(image)]
        v = next(stack[-1], _END)
        if v is _END:
            stack.pop()
            if stack:
                used.remove(image.pop(order[len(image) - 1]))
            continue
        if v in used or len(h._adj[u]) > len(g._adj[v]):
            continue
        if colour is not None and colour[u] != colour[v]:
            continue
        image[u] = v
        for x, y in image.items():
            if x in h._adj[u]:
                if y not in g._adj[v] or not _alike(h._adj[u][x], g._adj[v][y], edge_labels):
                    break
            elif induced and y in g._adj[v]:
                break
        else:
            if len(image) == len(order):
                return image
            used.add(v)
            w = order[len(image)]
            if pins and w in pins:
                stack.append(iter([pins[w]]))
                continue
            parent = next((image[x] for x in h._adj[w] if x in image), _END)
            stack.append(iter(vs if parent is _END else g._adj[parent]))
            continue
        del image[u]
    return None


def _cycle_possible(adj, start):
    """A spanning cycle needs one block and, if bipartite, equal parts."""
    # Iterative DFS. A non-root vertex separates a child subtree if
    # the subtree has no back edge reaching above the vertex.
    depth = {start: 0}
    low = {start: 0}
    stack = [(start, iter(adj[start]))]
    bipartite = True
    while stack:
        u, edges = stack[-1]
        v = next(edges, _END)
        if v is _END:
            stack.pop()
            if stack:
                parent = stack[-1][0]
                if parent != start and low[u] >= depth[parent]:
                    return False
                low[parent] = min(low[parent], low[u])
        elif v in depth:
            low[u] = min(low[u], depth[v])
            if (depth[u] - depth[v]) % 2 == 0:
                bipartite = False
        else:
            if u == start and len(depth) > 1:
                return False
            depth[v] = low[v] = depth[u] + 1
            stack.append((v, iter(adj[v])))
    return len(depth) == len(adj) and (
        not bipartite or 2 * sum(d % 2 for d in depth.values()) == len(adj))


def hamiltonian(g):
    """A spanning cycle, rooted at a minimum-degree vertex."""
    guard(4096 * len(g) + 256 * sum(map(len, g._adj.values())))
    adj = {v: [w for w in row if w != v] for v, row in g._adj.items()}
    degree = {v: len(row) for v, row in adj.items()}
    if not degree or min(degree.values()) < 2:
        return None
    start = min(g, key=degree.get)
    if not _cycle_possible(adj, start):
        return None
    path = [start]
    used = {start}
    stack = [iter(sorted(adj[start], key=degree.get))]
    while stack:
        v = next(stack[-1], _END)
        if v is _END:
            stack.pop()
            u = path.pop()
            if u == start:
                break
            used.remove(u)
            for w in adj[u]:
                degree[w] += 1
            continue
        if len(path) + 1 == len(g):
            if start in adj[v]:
                return path + [v, start]
            continue
        used.add(v)
        path.append(v)
        # Remove v from the remaining graph, keeping start available
        # for the closing edge. A neighbour left with only one other
        # edge must follow v immediately. Two such demands conflict.
        choices = []
        forced = []
        for w in adj[v]:
            degree[w] -= 1
            if w not in used:
                choices.append(w)
                if degree[w] == 1:
                    forced.append(w)
        if not degree[start] or len(forced) > 1:
            stack.append(iter(()))
        else:
            stack.append(iter(forced or sorted(choices, key=degree.get)))
    return None


def _cycles(g):
    """The number of independent cycles: edges - vertices + components."""
    return int(g.size()) - len(g) + len(g._components())


def minor(g, h, induced):
    """Each branch set is a connected subset, disjoint from earlier ones.

    Try small sets first. A boundary smaller than the target degree can
    never reach all the required distinct neighbouring branch sets.
    """
    from itertools import combinations
    simple(g)
    simple(h)
    if not len(h):
        return {}
    # (deleting and contracting edges never adds an independent cycle)
    if len(h) > len(g) or _cycles(h) > _cycles(g):
        raise ValueError("This graph has no minor isomorphic to H !")
    guard(1024 * (len(g) + 1) * (len(h) + 1))
    order = sorted(h, key=lambda v: -len(h._adj[v]))
    parts = {}
    used = set()

    def candidates(v):
        free = [x for x in g if x not in used]
        for size in range(1, len(free) - len(h) + len(parts) + 2):
            for group in combinations(free, size):
                reached = {group[0]}
                queue = [group[0]]
                boundary = set()
                for x in queue:
                    for y in g._adj[x]:
                        if y not in group:
                            boundary.add(y)
                        elif y not in reached:
                            reached.add(y)
                            queue.append(y)
                if len(reached) != size or len(boundary) < len(h._adj[v]):
                    continue
                if all((not boundary.isdisjoint(part)) if w in h._adj[v]
                       else (not induced or boundary.isdisjoint(part)) for w, part in parts.items()):
                    yield list(group)

    stack = [candidates(order[0])]
    while stack:
        group = next(stack[-1], None)
        if group is None:
            stack.pop()
            if stack:
                used.difference_update(parts.pop(order[len(parts) - 1]))
        else:
            parts[order[len(parts)]] = group
            if len(parts) == len(h):
                return {v: parts[v] for v in h}
            used.update(group)
            stack.append(candidates(order[len(parts)]))
    raise ValueError("This graph has no minor isomorphic to H !")


def planar(g):
    """Left-right criterion, with parity union-find for the constraints.

    For two branches at the same DFS vertex, consider the return edges
    from each that end strictly above the other's lowest return. Each set
    lies on one side, even if the other set is empty. When both sets
    are nonempty they must lie on opposite sides. Individual back edges
    count as branches. A loop is immaterial.
    """
    n = len(g)
    m = sum(len(nb) - (v in nb) for v, nb in g._adj.items()) // 2
    if n < 5:
        return True
    if m > 3 * n - 6:
        return False
    guard(2048 * (n + m))
    parent = []
    parity = []
    rank = []

    def side(i):
        p = 0
        while i != parent[i]:
            p ^= parity[i]
            i = parent[i]
        return i, p

    def constrain(i, j, different):
        a, x = side(i)
        b, y = side(j)
        if a == b:
            return x ^ y == different
        if rank[a] > rank[b]:
            a, b = b, a
        parent[a] = b
        parity[a] = x ^ y ^ different
        if rank[a] == rank[b]:
            rank[b] += 1
        return True

    depth = {}
    for root in g:
        if root in depth:
            continue
        depth[root] = 0
        stack = [(root, iter(g._adj[root]), [])]
        while stack:
            v, it, branches = stack[-1]
            w = next(it, _END)
            if w is not _END:
                if w not in depth:
                    depth[w] = depth[v] + 1
                    stack.append((w, iter(g._adj[w]), []))
                elif depth[w] < depth[v] - 1:
                    i = len(parent)
                    parent.append(i)
                    parity.append(0)
                    rank.append(0)
                    branches.append([(depth[w], i)])
                continue
            stack.pop()
            for k, a in enumerate(branches):
                lo_a = min(a)[0]
                for b in branches[:k]:
                    lo_b = min(b)[0]
                    left = [i for d, i in a if d > lo_b]
                    right = [j for d, j in b if d > lo_a]
                    for group in (left, right):
                        if not all(constrain(i, group[0], 0) for i in group[1:]):
                            return False
                    if left and right and not constrain(left[0], right[0], 1):
                        return False
            if stack:
                returns = [(d, i) for branch in branches for d, i in branch if d < depth[v] - 1]
                if returns:
                    stack[-1][2].append(returns)
    return True


def matching(g):
    """Edmonds' augmenting paths. Contract odd blossoms in the BFS
    forest by redirecting parent links and merging their bases.
    """
    guard(2048 * len(g) + 512 * sum(map(len, g._adj.values())))
    vertices = list(g)
    mate = {}
    for root in vertices:
        if root in mate:
            continue
        base = {v: v for v in vertices}
        parent = {}
        outer = {root}
        queue = [root]

        def ancestors(v):
            while True:
                v = base[v]
                yield v
                if v == root:
                    return
                v = parent[mate[v]]

        def mark(v, w, top, blossom):
            while base[v] != top:
                blossom.add(base[v])
                blossom.add(base[mate[v]])
                parent[v] = w
                w = mate[v]
                v = parent[w]

        end = _END
        for v in queue:
            for w in reversed(g.neighbors(v)):
                if base[v] == base[w] or mate.get(v, _END) == w:
                    continue
                if w in outer:
                    path = set(ancestors(v))
                    top = next(u for u in ancestors(w) if u in path)
                    blossom = set()
                    mark(v, w, top, blossom)
                    mark(w, v, top, blossom)
                    for u in vertices:
                        if base[u] in blossom:
                            base[u] = top
                            if u not in outer:
                                queue.append(u)
                                outer.add(u)
                elif w not in parent:
                    parent[w] = v
                    if w not in mate:
                        end = w
                        break
                    outer.add(mate[w])
                    queue.append(mate[w])
            if end is not _END:
                break
        while end is not _END:
            v = parent[end]
            prev = mate.get(v, _END)
            mate[v] = end
            mate[end] = v
            end = prev
    # One edge for each pair, of parallel ones the first.
    return list({(u, v): (u, v, label) for u, v, label in reversed(list(g.edges())) if mate.get(u, _END) == v}.values())[::-1]


def mincut(g):
    """Global cut by rooted s-t flows; an edge's capacity is the number of
    parallel edges.

    Every cut separates the root from some t. Stop each flow once it
    reaches the current upper bound. Store only nonzero flow arcs.
    """
    guard(2048 * len(g) + 512 * sum(map(len, g._adj.values())))
    vs = list(g)
    if not vs or not any(g._adj.values()):
        return [], set()

    def ends(v):
        return sum(len(labels) for w, labels in g._adj[v].items() if w != v)
    s = min(vs, key=ends)
    best = ends(s)
    cut = {s}
    for t in vs:
        if t == s or best == 0:
            continue
        flow = {}
        for value in range(best):
            prev = {s: None}
            queue = [s]
            for u in queue:
                for v, labels in g._adj[u].items():
                    if v not in prev and flow.get((u, v), 0) < len(labels):
                        prev[v] = u
                        queue.append(v)
                if t in prev:
                    break
            if t not in prev:
                best = value
                cut = set(prev)
                break
            v = t
            while v != s:
                u = prev[v]
                # (what flows from u to v is minus what flows from v to u)
                for arc, change in ((u, v), 1), ((v, u), -1):
                    size = flow.pop(arc, 0) + change
                    if size:
                        flow[arc] = size
                v = u
    return [(u, v) for u in vs if u in cut for v in g.neighbors(u) if v not in cut for _ in g._adj[u][v]], cut


def chromatic(g):
    simple(g)
    return len(_dsatur(g))


def _dsatur(g):
    """A partition into as few independent sets as possible: DSATUR
    branch and bound, down to the size of a clique. Try at most one unused
    colour since permutations of unused colours give equivalent subtrees."""
    if not len(g):
        return []
    guard(1024 * len(g) + 128 * sum(map(len, g._adj.values())))
    vs = sorted(g, key=lambda v: -len(g._adj[v]))
    n = len(vs)
    idx = {v: i for i, v in enumerate(vs)}
    adj = [[idx[w] for w in g._adj[v]] for v in vs]
    clique = 0
    for i in range(n):
        common = set(adj[i])
        size = 1
        while common:
            common &= set(adj[min(common)])
            size += 1
        clique = max(clique, size)
    # seen[v][c]: how many neighbours of v have the colour c.
    seen = [{} for _ in vs]
    colours = [None] * n
    best, answer = n, list(range(n))
    stack = []
    used = 0
    while best > clique:
        if len(stack) == n:
            best, answer = used, colours[:]
        elif used < best:
            v = max((i for i in range(n) if colours[i] is None), key=lambda i: len(seen[i]))
            stack.append((v, used, 0))
        while stack:
            v, used, c = stack.pop()
            if colours[v] is not None:
                for w in adj[v]:
                    row = seen[w]
                    row[colours[v]] -= 1
                    if not row[colours[v]]:
                        del row[colours[v]]
                colours[v] = None
            while c in seen[v]:
                c += 1
            if c <= used and max(used, c + 1) < best:
                stack.append((v, used, c + 1))
                colours[v] = c
                for w in adj[v]:
                    seen[w][c] = seen[w].get(c, 0) + 1
                used = max(used, c + 1)
                break
        else:
            break
    groups = [[] for _ in range(best)]
    for v in g:
        groups[answer[idx[v]]].append(v)
    return groups


def _new_class(h, buckets):
    """Bucket by neighbour degrees, then test exact isomorphism."""
    sig = tuple(sorted(tuple(sorted(len(h._adj[u]) for u in nb))
                       for nb in h._adj.values()))
    bucket = buckets.setdefault(sig, [])
    if any(embedding(other, h, True) is not None for other in bucket):
        return False
    bucket.append(h)
    return True


def _filtered(n, graph, predicate):
    """Grow by edges at fixed order, pruning on edge-hereditary properties."""
    from itertools import combinations
    previous = 1024 * (1 + n)
    guard(previous)
    root = graph(n)
    if not predicate(root):
        return
    yield graph(root)
    layer = [root]
    while layer:
        buckets = {}
        new = []
        need = 0
        for g in layer:
            # All pairs of isolated vertices are equivalent in the empty graph.
            pairs = combinations(range(n), 2)
            for u, v in pairs:
                if v in g._adj[u]:
                    continue
                h = graph(g)
                h.add_edge(u, v)
                if _new_class(h, buckets):
                    need += 1024 * (1 + n + sum(map(len, h._adj.values())))
                    guard(previous + need)
                    if predicate(h):
                        new.append(h)
                        yield graph(h)
                if g is root:
                    break
        layer = new
        previous = need


def _refine(rows, cells):
    """Split the ordered cells (bit masks) by the numbers of neighbours in
    each other cell until nothing changes. Renaming the vertices renames
    the result."""
    queue = cells[:]
    for by in queue:
        if len(cells) == len(rows):
            break
        out = []
        for cell in cells:
            if not cell & (cell - 1):
                out.append(cell)
                continue
            parts = {}
            rest = cell
            while rest:
                bit = rest & -rest
                rest ^= bit
                count = bin(rows[bit.bit_length() - 1] & by).count("1")
                parts[count] = parts.get(count, 0) | bit
            if len(parts) == 1:
                out.append(cell)
            else:
                parts = [parts[count] for count in sorted(parts)]
                out.extend(parts)
                queue.extend(parts)
        cells = out
    return cells


def _canonical(rows, cells):
    """The same tuple for two coloured graphs exactly if one is the other
    renamed: the least adjacency matrix over the search tree (McKay 1981)
    that gives a vertex of the first cell with several a cell of its own.
    """
    n = len(rows)
    best = None
    maps = []

    def leaf(cells):
        place = {cell: 1 << i for i, cell in enumerate(cells)}
        code = []
        for cell in cells:
            row = rows[cell.bit_length() - 1]
            value = 0
            while row:
                bit = row & -row
                row ^= bit
                value |= place[bit]
            code.append(value)
        return tuple(code)

    cells = _refine(rows, cells)
    # (cells, position of the cell, vertices left, vertices tried)
    stack = []
    fixed = []
    while True:
        i = next((i for i, cell in enumerate(cells) if cell & (cell - 1)), None)
        if i is not None:
            stack.append([cells, i, cells[i], []])
        else:
            code = leaf(cells)
            if best is None or code < best[0]:
                best = code, cells, fixed[:]
            elif code == best[0]:
                # Two leaves with one matrix give an automorphism. Below
                # the vertex where their paths part, all is seen already.
                maps.append(dict(zip(best[1], cells)))
                common = 0
                while common < len(fixed) and fixed[common] == best[2][common]:
                    common += 1
                del stack[common + 1:]
        while stack:
            cells, i, left, tried = top = stack[-1]
            depth = len(stack) - 1
            del fixed[depth:]
            if tried and left:
                # Leave out images of the vertices that were tried.
                keep = [f for f in maps if all(f[v] == v for v in fixed)]
                orbit = tried[:]
                for v in orbit:
                    for f in keep:
                        if f[v] not in orbit:
                            orbit.append(f[v])
                for v in orbit:
                    left &= ~v
                row = rows[tried[-1].bit_length() - 1]
                rest = left
                while rest:
                    bit = rest & -rest
                    rest ^= bit
                    # Twins: swapping them is an automorphism.
                    if (row ^ rows[bit.bit_length() - 1]) & ~(bit | tried[-1]) == 0:
                        left ^= bit
            if not left:
                stack.pop()
                continue
            bit = left & -left
            top[2] = left ^ bit
            tried.append(bit)
            fixed.append(bit)
            cells = _refine(rows, cells[:i] + [bit, cells[i] ^ bit] + cells[i + 1:])
            break
        else:
            return best[0]


def unlabelled(n, graph, predicate=None):
    """Generate one representative per isomorphism class.

    McKay's canonical augmentation (Isomorph-free exhaustive generation,
    1998), depth first: only one path is stored. A graph on v + 1 vertices
    is accepted from the graph on v vertices that a certain one of its
    vertices of largest degree leaves when it is deleted.
    """
    from itertools import combinations
    if predicate is not None:
        yield from _filtered(n, graph, predicate)
        return
    guard(1024 * (n + 1) ** 2)

    def rooted(rows, v):
        full = (1 << len(rows)) - 1
        return _canonical(rows, [1 << v, full ^ (1 << v)] if len(rows) > 1 else [1])

    def children(rows):
        v = len(rows)
        degrees = [bin(row).count("1") for row in rows]
        top = max(degrees, default=0)
        heavy = sum(1 << i for i, d in enumerate(degrees) if d == top)
        # The candidates that are equivalent under the parent's group.
        seen = set()
        rigid = v and len(_refine(rows, [(1 << v) - 1])) == v
        for d in range(top, v + 1):
            for chosen in combinations(range(v), d):
                mask = sum(1 << i for i in chosen)
                if d == top and mask & heavy:
                    continue
                child = [row | (mask >> i & 1) << v for i, row in enumerate(rows)] + [mask]
                rivals = [i for i in range(v) if degrees[i] + (mask >> i & 1) == d]
                # Neighbours' degrees decide most cases.
                if rivals:
                    size = [e + (mask >> i & 1) for i, e in enumerate(degrees)] + [d]
                    key = [sorted(size[j] for j in range(v + 1) if child[i] >> j & 1) for i in rivals + [v]]
                    own = key.pop()
                    if any(k > own for k in key):
                        continue
                    rivals = [i for i, k in zip(rivals, key) if k == own]
                code = None
                if rivals or not rigid:
                    code = rooted(child, v)
                if not rigid:
                    if code in seen:
                        continue
                    seen.add(code)
                if all(rooted(child, i) <= code for i in rivals):
                    yield child

    stack = [iter([[]])]
    while stack:
        rows = next(stack[-1], None)
        if rows is None:
            stack.pop()
        elif len(rows) < n:
            stack.append(children(rows))
        else:
            h = graph()
            h.add_vertices(range(n))
            for i, row in enumerate(rows):
                for j in range(i + 1, n):
                    if row >> j & 1:
                        h.add_edge(i, j)
            yield h


def vertex_cut(g, k):
    """Minimum separator by integral flows on a vertex-split network.

    A cut smaller than the minimum degree either separates a fixed
    minimum-degree vertex from a non-neighbour, or deletes it and
    separates two of its neighbours. Adjacent pairs cannot be separated.
    """
    guard(4096 * len(g) + 1024 * sum(map(len, g._adj.values())))
    vs = list(g)
    if not vs:
        return 0, [], [[], []]
    components = g._components()
    if len(components) > 1:
        last = set(components[-1])
        return 0, [], [[v for v in vs if v in last], [v for v in vs if v not in last]]
    index = {v: i for i, v in enumerate(vs)}
    adj = [[index[w] for w in g._adj[v] if w != v] for v in vs]
    root = min(range(len(vs)), key=lambda i: len(adj[i]))
    neighbours = adj[root]
    best = len(neighbours)
    if best == len(vs) - 1:
        return best, [], [[], []]
    cut = set(neighbours)
    sides = [[vs[root]], [v for i, v in enumerate(vs) if i != root and i not in cut]]

    if best == 1 or k == 1:
        return best, [vs[i] for i in neighbours], sides

    def pairs():
        for i in range(len(vs)):
            if i != root and i not in adj[root]:
                yield root, i
        for i, u in enumerate(neighbours):
            for v in neighbours[:i]:
                if v not in adj[u]:
                    yield u, v

    # Start at the source's out-node and end at the sink's in-node.
    # Only in -> out arcs have unit capacity. Stop as soon as a pair
    # cannot improve the incumbent (or proves the requested threshold).
    bound = min(best, k) if k is not None else best
    for a, b in pairs():
        residual = [{} for _ in range(2 * len(vs))]
        for u, row in enumerate(adj):
            residual[2 * u][2 * u + 1] = 1
            for v in row:
                residual[2 * u + 1][2 * v] = len(vs)
        source, target = 2 * a + 1, 2 * b
        flow = 0
        while flow < bound:
            prev = {source: None}
            queue = [source]
            for x in queue:
                for y, capacity in residual[x].items():
                    if capacity and y not in prev:
                        prev[y] = x
                        queue.append(y)
                if target in prev:
                    break
            if target not in prev:
                break
            y = target
            while y != source:
                x = prev[y]
                residual[x][y] -= 1
                residual[y][x] = residual[y].get(x, 0) + 1
                y = x
            flow += 1
        if flow < bound:
            bound = best = flow
            cut = {i for i in range(len(vs)) if 2 * i in prev and 2 * i + 1 not in prev}
            sides = [[], []]
            for i, v in enumerate(vs):
                if i not in cut:
                    sides[int(2 * i + 1 not in prev)].append(v)
            if best == 1 or k is not None:
                break
    return best, [vs[i] for i in sorted(cut)], sides


def automorphisms(g, partition, edge_labels, return_group):
    """Orbit-stabilizer chain. At each level find one automorphism per
    possible image of the next vertex fixing the earlier vertices.
    These transversals generate the group, so merging their point pairs
    gives the full orbits without storing or enumerating the group.
    """
    guard(4096 * len(g))
    vs = list(g)
    cell = {}
    if partition is not None:
        for i, part in enumerate(partition):
            for u in part:
                if u not in g or u in cell:
                    raise ValueError("invalid vertex partition")
                cell[u] = i
        for u in vs:
            if u not in cell:
                raise KeyError(u)
    colour = {u: (cell.get(u), len(g._adj[u])) for u in vs}
    parent = {v: v for v in vs}

    def root(v):
        # A vertex may be non-reflexive (for example, float("nan")).
        while parent[v] is not v:
            parent[v] = parent[parent[v]]
            v = parent[v]
        return v

    positions = {v: i for i, v in enumerate(vs)}
    generators = []

    def record(image):
        if return_group:
            guard(len(vs) * (4096 + 64 * (len(generators) + 1)))
            generators.append(tuple(positions[image.get(u, u)] for u in vs))

    order = 1
    fixed = {}
    for i, u in enumerate(vs):
        count = 1
        twin = False
        for v in vs[i + 1:]:
            if colour[u] != colour[v]:
                continue
            # A transposition of twins also fixes every earlier vertex.
            a, b = g._adj[u], g._adj[v]
            if not edge_labels and u not in a and v not in b and all(
                    w == v or (w in b and len(a[w]) == len(b[w])) for w in a):
                # Consecutive swaps generate the whole twin class.
                if not twin:
                    record({u: v, v: u})
                    twin = True
                parent[root(v)] = root(u)
            else:
                fixed[u] = v
                image = embedding(g, g, True, edge_labels=edge_labels, pins=fixed, colour=colour)
                if image is None:
                    continue
                record(image)
                for x, y in image.items():
                    parent[root(x)] = root(y)
            count += 1
        order *= count
        fixed[u] = u
        # The next stabilizer preserves adjacency to this vertex.
        # Intern the refined classes to keep their storage linear.
        classes = {}
        for v in vs:
            key = (colour[v], v in g._adj[u])
            colour[v] = classes.setdefault(key, len(classes))
    orbits = {}
    for v in vs:
        orbits.setdefault(root(v), []).append(v)
    return order, list(orbits.values()), generators
