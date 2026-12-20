"""Exact searches on simple undirected graphs.

Search trees are traversed depth first. Keep only a path and undo records,
never a table of visited subsets. The Python loop back edges are also the
runtime's Stop polls.
"""


def guard(need):
    from _capacity import heap_figure
    limit = heap_figure() // 4
    if need > limit:
        from _memguard import memory_guard
        raise memory_guard("Graph search", need, limit, "one graph computation")


def simple(g):
    if g._loops:
        raise ValueError("This operation requires a graph with loops disabled")


def cover(rows, count):
    """Algorithm X. Break ties by column number, then by row number.

    A covered column keeps its incidence set so it can be restored in
    reverse order. The live and suspended sets together store at most
    the original number of incidences.
    """
    cols = [set() for _ in range(count)]
    for i, row in enumerate(rows):
        for c in row:
            cols[c].add(i)
    path = []
    while True:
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
    edges = g.edges(labels=False)
    if len(edges) == n * (n - 1) // 2:
        return [[v] for v in vs]
    index = {v: i for i, v in enumerate(vs)}
    for k in range(2, 2 + max(map(len, g._adj.values()))):
        # One colour per vertex and at most one endpoint per (edge,
        # colour). A singleton row represents an unused edge colour.
        guard(2048 * k * (n + len(edges)))
        rows = [[i] for i in range(n) for _ in range(k)]
        for j, (u, v) in enumerate(edges):
            for i in range(k):
                c = n + j * k + i
                rows[index[u] * k + i].append(c)
                rows[index[v] * k + i].append(c)
                rows.append([c])
        solution = cover(rows, n + k * len(edges))
        if solution is not None:
            groups = [[] for _ in range(k)]
            for r in solution:
                if r < n * k:
                    groups[r % k].append(vs[r // k])
            return groups


def edge_classes(g):
    simple(g)
    guard(1024 * (len(g) + sum(map(len, g._adj.values()))))
    vs = list(g)
    n = len(vs)
    edges = g.edges(labels=False)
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
    # Vizing's theorem. Each edge gets a colour and each vertex sees
    # each colour at most once (exactly once at vertices of degree k).
    for k in (degree, degree + 1):
        guard(2048 * k * (n + m))
        rows = [[j, m + idx[u] * k + i, m + idx[v] * k + i]
                for j, (u, v) in enumerate(edges) for i in range(k)]
        for v in vs:
            if len(g._adj[v]) < k:
                rows.extend([[m + idx[v] * k + i] for i in range(k)])
        solution = cover(rows, m + n * k)
        if solution is not None:
            groups = [[] for _ in range(k)]
            for r in sorted(solution):
                if r < m * k:
                    groups[r % k].append(edges[r // k])
            return groups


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


def embedding(g, h, induced, root=None, edge_labels=False, pins=None, colour=None):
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
    stack = [iter(vs if root is None else [root])]
    while stack:
        u = order[len(image)]
        v = next(stack[-1], None)
        if v is None:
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
                if y not in g._adj[v] or (edge_labels and h._adj[u][x] != g._adj[v][y]):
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
            parent = next((image[x] for x in h._adj[w] if x in image), None)
            stack.append(iter(vs if parent is None else g._adj[parent]))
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
        v = next(edges, None)
        if v is None:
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
        v = next(stack[-1], None)
        if v is None:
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
    if len(h) > len(g):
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
            w = next(it, None)
            if w is not None:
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

        end = None
        for v in queue:
            for w in reversed(g.neighbors(v)):
                if base[v] == base[w] or mate.get(v) == w:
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
            if end is not None:
                break
        while end is not None:
            v = parent[end]
            prev = mate.get(v)
            mate[v] = end
            mate[end] = v
            end = prev
    return [(u, v, label) for u, v, label in g.edges() if mate.get(u) == v]


def mincut(g):
    """Global unit-capacity cut by rooted s-t flows.

    Every cut separates the root from some t. Stop each flow once it
    reaches the current upper bound. Store only nonzero flow arcs.
    """
    guard(2048 * len(g) + 512 * sum(map(len, g._adj.values())))
    vs = list(g)
    if not vs or not any(g._adj.values()):
        return [], set()
    s = min(vs, key=lambda v: len(g._adj[v]))
    best = len(g._adj[s])
    cut = {s}
    for t in vs:
        if t == s or best == 0:
            continue
        flow = set()
        for value in range(best):
            prev = {s: None}
            queue = [s]
            for u in queue:
                for v in g._adj[u]:
                    if v not in prev and (u, v) not in flow:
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
                if (v, u) in flow:
                    flow.remove((v, u))
                else:
                    flow.add((u, v))
                v = u
    return [(u, v) for u in vs if u in cut for v in g.neighbors(u) if v not in cut], cut


def chromatic(g):
    """DSATUR branch and bound. Try at most one unused colour since
    permutations of unused colours give equivalent search subtrees."""
    simple(g)
    if not len(g):
        return 0
    guard(1024 * len(g) + 128 * sum(map(len, g._adj.values())))
    vs = list(g)
    assigned = {}
    best = len(vs)
    stack = []
    used = 0
    while True:
        if len(assigned) == len(vs):
            best = used
        elif used < best:
            score = (-1, -1)
            for v in vs:
                if v in assigned:
                    continue
                seen = {assigned[w] for w in g._adj[v] if w in assigned}
                key = (len(seen), len(g._adj[v]))
                if key > score:
                    score, vertex, forbidden = key, v, seen
            stack.append((vertex, used, forbidden, 0))
        while stack:
            v, used, forbidden, c = stack.pop()
            assigned.pop(v, None)
            while c in forbidden:
                c += 1
            if c <= used and max(used, c + 1) < best:
                stack.append((v, used, forbidden, c + 1))
                assigned[v] = c
                used = max(used, c + 1)
                break
        else:
            return best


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


def unlabelled(n, graph, predicate=None):
    """Generate one representative per isomorphism class.

    Delete a minimum-degree vertex to get a smaller graph. Conversely
    only add a vertex of minimum degree. Bucket by neighbour degrees,
    then test exact isomorphism within a bucket before accepting.
    """
    from itertools import combinations
    if predicate is not None:
        yield from _filtered(n, graph, predicate)
        return
    guard(1024 * (n + 1) ** 2)
    layer = [graph()]
    previous = 1024
    for v in range(n):
        buckets = {}
        new = []
        need = 0
        for g in layer:
            degrees = [len(g._adj[i]) for i in range(v)]
            for d in range(min(degrees, default=-1) + 2):
                for neighbours in combinations(range(v), d):
                    if any(k < d and i not in neighbours for i, k in enumerate(degrees)):
                        continue
                    h = graph(g)
                    h.add_vertex(v)
                    for i in neighbours:
                        h.add_edge(i, v)
                    if _new_class(h, buckets):
                        need += 1024 * (1 + v + sum(map(len, h._adj.values())))
                        guard(previous + need)
                        new.append(h)
        layer = new
        previous = need
    yield from layer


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
    components = g.connected_components()
    if len(components) > 1:
        return 0, [], [components[-1], [v for c in components[:-1] for v in c]]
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
            if not edge_labels and u not in a and v not in b and all(w == v or w in b for w in a):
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
