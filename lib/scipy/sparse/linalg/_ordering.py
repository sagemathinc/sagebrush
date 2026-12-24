"""Symbolic ordering on the CSC pattern (including stored zeros)."""


def inverse(order):
    pos = [0] * len(order)
    for i, j in enumerate(order):
        pos[j] = i
    return pos


def tree(columns, order):
    # Elimination tree of A.T @ A, without forming the normal equations.
    n = len(order)
    parent = [n] * n
    ancestor = [n] * n
    last = [n] * n
    for k, j in enumerate(order):
        for row in columns[j]:
            i = last[row]
            while i < k:
                prev = ancestor[i]
                ancestor[i] = k
                if prev == n:
                    parent[i] = k
                i = prev
            last[row] = k
    return parent


def postorder(parent):
    n = len(parent)
    children = [[] for _ in range(n + 1)]
    for i, p in enumerate(parent):
        children[p].append(i)
    todo = [n]
    result = []
    while todo:
        i = todo.pop()
        if i < 0:
            result.append(~i)
        else:
            todo.append(~i)
            todo.extend(reversed(children[i]))
    return result[:-1]


def colamd(columns):
    # A quotient row contains the live columns adjacent to an eliminated
    # pivot. Scores bound the external degree by summing row differences.
    n = len(columns)
    rows = [[] for _ in columns]
    live = [list(c) for c in columns]
    group = [[j] for j in range(n)]
    for j, col in enumerate(live):
        for i in col:
            rows[i].append(j)
    scores = [min(n, sum(len(rows[i]) - 1 for i in col)) for col in live]
    buckets = [dict() for i in range(n + 1)]
    for j in reversed(range(n)):
        buckets[scores[j]][j] = None
    order = []
    least = 0
    while len(order) < n:
        while not buckets[least]:
            least += 1
        j = buckets[least].popitem()[0]
        order.extend(sorted(group[j][1:]) + [j])
        group[j] = []
        adjacent = {}
        for i in live[j]:
            for k in rows[i]:
                if group[k]:
                    adjacent[k] = None
            rows[i] = []
        if not adjacent:
            continue
        degree = {}
        for k in adjacent:
            del buckets[scores[k]][k]
            for i in live[k]:
                if i not in degree:
                    degree[i] = sum(len(group[x]) for x in rows[i] if x not in adjacent)
        # Absorb rows contained in the pivot row. Mass eliminate columns
        # with no other rows. Identical patterns form a single supercolumn.
        same = {}
        for k in adjacent:
            live[k] = [i for i in live[k] if degree[i]]
            if not live[k]:
                order.extend(sorted(group[k][1:]) + [k])
                group[k] = []
            else:
                same.setdefault(tuple(live[k]), []).append(k)
        for twins in same.values():
            root = twins[-1]
            for k in twins[:-1]:
                group[root].extend(group[k])
                group[k] = []
        row = [k for k in adjacent if group[k]]
        width = sum(len(group[k]) for k in row)
        pivot = live[j][0]
        rows[pivot] = row
        for k in row:
            score = min(n - len(order), width + sum(degree[i] for i in live[k])) - len(group[k])
            scores[k] = score
            buckets[score][k] = None
            least = min(least, score)
            live[k].append(pivot)
    return order


def mmd(columns, spec):
    # Multiple minimum degree has a closed elimination order for cliques,
    # stars and bands. Other ties require the full quotient-graph update.
    from .._arrays import _workspace
    from ._operator import _unsupported
    n = len(columns)
    edges = [set() for _ in columns]
    if spec == "MMD_ATA":
        rows = [[] for _ in columns]
        for j, col in enumerate(columns):
            for i in col:
                rows[i].append(j)
        _workspace("Normal equation graph", 96 * min(n*n, sum(len(r)**2 for r in rows)))
        for row in rows:
            for j in row:
                edges[j].update(row)
    else:
        for j, col in enumerate(columns):
            for i in col:
                edges[i].add(j)
                edges[j].add(i)
    for j, row in enumerate(edges):
        row.discard(j)
    active = [i for i in range(n) if edges[i]]
    if not active:
        return list(range(n))
    order = [i for i in reversed(range(n)) if not edges[i]]
    size = len(active)
    if all(len(edges[i]) == size - 1 for i in active):
        return order + [active[-1]] + active[:-1]
    for i in active:
        if len(edges[i]) == size - 1 and all(len(edges[j]) == 1 for j in edges[i]):
            return order + sorted(edges[i], reverse=True) + [i]
    # Each round eliminates the two ends, high end first. For the
    # tridiagonal normal equations the final pair is indistinguishable.
    band = len(edges[active[0]])
    if band in (1, 2) and all(edges[i] == set(active[max(0, j-band):j+band+1]) - {i}
                              for j, i in enumerate(active)):
        if band == 2 and not (spec == "MMD_ATA" and all(
                set(columns[i]) == set(active[max(0, j-1):j+2]) for j, i in enumerate(active))):
            _unsupported(spec + " band tie order")
        lo, hi = 0, size - 1
        while hi - lo >= band:
            order.append(active[hi])
            if hi - lo > band or band == 1:
                order.append(active[lo])
                lo += 1
            hi -= 1
        if band == 2 and (size % 2 or size == 2 * band):
            return order + active[lo:hi+1][::-1]
        return order + active[lo:hi+1]
    _unsupported(spec + " general graph ordering")


def ordering(columns, spec, symmetric):
    if spec == "NATURAL":
        order = list(range(len(columns)))
    elif spec == "COLAMD":
        order = colamd(columns)
    else:
        order = mmd(columns, spec)
    parent = tree(columns, order)
    if not symmetric:
        order = [order[k] for k in postorder(parent)]
        parent = tree(columns, order)
    return order, parent


def blocks(parent, relax):
    # Amalgamate small subtrees rooted above a leaf into rectangular
    # supernodes. The stored count includes their structural zeros.
    n = len(parent)
    size = [1] * (n + 1)
    left = list(range(n + 1))
    for i, p in enumerate(parent):
        size[p] += size[i]
        left[p] = min(left[p], left[i])
    start = 0
    while start < n:
        end = start
        if size[start] == 1:
            while parent[end] < n and size[parent[end]] <= relax:
                end = parent[end]
        if end - left[end] + 1 != size[end]:
            end = start
        yield start, end + 1
        start = end + 1
