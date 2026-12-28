"""numpy's functions few programs call: np.einsum, np.block and the readers and writers of files. numpy.__getattr__
imports this module at the first use of one of them, so that a start of numpy loads none of their code. They are numpy's
own (their __module__ is "numpy"), and read its names at each call, as they would there: a name replaced in numpy for a
while (a test's patch) is not kept."""
import numpy as np


# NumPy 2.5.1, _core/shape_base.py (BSD-3-Clause, see NOTICE.md).
# Check all list depths before joining anything. An empty list counts as
# another level for mismatch diagnostics, then fails at its own location.
def _block_depth(arrays, path=()):
    if isinstance(arrays, tuple):
        raise TypeError(f"{_block_path(path)} is a tuple. Only lists can be used to arrange blocks, "
                        "and np.block does not allow implicit conversion from tuple to ndarray.")
    if not isinstance(arrays, list):
        a = np.asarray(arrays)
        return path, a.ndim, a.size
    if not arrays:
        return path + (None,), 0, 0
    first, rank, total = _block_depth(arrays[0], path + (0,))
    for i in range(1, len(arrays)):
        leaf, dim, count = _block_depth(arrays[i], path + (i,))
        total += count
        if len(first) != len(leaf):
            raise ValueError(f"List depths are mismatched. First element was at depth {len(first)}, "
                             f"but there is an element at depth {len(leaf)} ({_block_path(leaf)})")
        if leaf[-1] is None:
            first = leaf
        rank = np._builtins.max(rank, dim)
    return first, rank, total


def _block_path(path):
    return "arrays" + "".join(f"[{i}]" for i in path if i is not None)


def _block_join(arrays, depth, rank):
    if not depth:
        return np.array(np.asarray(arrays), ndmin=rank, copy=False)
    return np._index_join([_block_join(a, depth - 1, rank) for a in arrays], -depth)


def _block_layout(arrays, depth, rank):
    if not depth:
        a = np.array(np.asarray(arrays), ndmin=rank, copy=False)
        return a.shape, [((), a)]
    axis = rank - depth
    shape, pieces, offset = None, [], 0
    for child in arrays:
        dims, leaves = _block_layout(child, depth - 1, rank)
        outer = dims[:axis] + dims[axis + 1:]
        if shape is not None and outer != shape:
            raise ValueError(f"Mismatched array shapes in block along axis {axis}.")
        shape = outer
        end = offset + dims[axis]
        pieces.extend(((slice(offset, end),) + key, a) for key, a in leaves)
        offset = end
    return shape[:axis] + (offset,) + shape[axis:], pieces


def block(arrays):
    """Assemble nested lists of blocks, joining innermost lists on the last axis."""
    leaf, rank, total = _block_depth(arrays)
    if not leaf:
        return np.array(arrays, copy=True)
    if leaf[-1] is None:
        raise ValueError(f"List at {_block_path(leaf)} cannot be empty")
    depth = len(leaf)
    rank = np._builtins.max(rank, depth)
    # NumPy's crossover changes observable promotion: the slicing path
    # combines all leaf dtypes at once and casts each leaf directly.
    if depth * total <= 2 * 512 * 512:
        return _block_join(arrays, depth, rank)
    shape, pieces = _block_layout(arrays, depth, rank)
    dtypes = [a.dtype for _, a in pieces]
    if np._builtins.any(dt.kind in "OU" for dt in dtypes):
        # The runtime implements string promotion in concatenate.
        dt = np.concatenate([np.empty(0, t) for t in dtypes]).dtype
    else:
        dt = np.result_type(*dtypes)
    f = np._builtins.all(a.flags.f_contiguous for _, a in pieces)
    c = np._builtins.all(a.flags.c_contiguous for _, a in pieces)
    out = np.empty(shape, dtype=dt, order="F" if f and not c else "C")
    for key, a in pieces:
        out[(Ellipsis,) + key] = a
    return out


def _einsum_plain(subscripts, ops):
    # (NumPy's C reader, PyArray_EinsteinSum: the operands' subscripts one after the other, for each the operand count,
    # then its characters in order against its dimensions; then the output's. The string ends at a NUL, as a C string)
    text = subscripts.partition("\0")[0]
    counts, terms, pos, dots = set(), [], 0, {}
    for k, op in enumerate(ops):
        end = pos
        while end < len(text) and text[end] not in ",-":
            end += 1
        if k == len(ops) - 1 and text[end:end + 1] == ",":
            raise ValueError("more operands provided to einstein sum function than specified in the subscripts string")
        if k < len(ops) - 1 and text[end:end + 1] != ",":
            raise ValueError("fewer operands provided to einstein sum function than specified in the subscripts string")
        spec, dotted = _einsum_labels(text[pos:end], "operand %d" % k, op.ndim, k)
        if len(spec) != op.ndim:
            if not dotted:
                raise ValueError("operand has more dimensions than subscripts given in einstein sum, but no '...' "
                                 "ellipsis provided to broadcast the extra dimensions.")
            dots[k] = True
        counts.update(spec)
        terms.append(spec)
        pos = end + 1 if k < len(ops) - 1 else end
    rest = text[pos:]
    if rest == "":
        letters = "".join(terms)
        out = "".join(sorted(c for c in set(letters) if letters.count(c) == 1))
    else:
        if rest[:2] != "->":
            raise ValueError("einstein sum subscript string does not contain proper '->' output specified")
        out = _einsum_labels(rest[2:], "the output", None, counts)[0]
    if dots:
        raise NotImplementedError("einsum with '...' standing for axes is not supported yet")
    return ",".join(terms), out


def _einsum_labels(text, where, ndim, info):
    # (one operand's or the output's letters, its spaces dropped, and whether it has an ellipsis)
    spec, dotted, i = "", False, 0
    while i < len(text):
        c = text[i]
        if c.isascii() and c.isalpha():
            if ndim is None:
                if c in text[i + 1:]:
                    raise ValueError("einstein sum subscripts string includes output subscript '%s' multiple times" % c)
                if c not in info:
                    raise ValueError("einstein sum subscripts string included output subscript '%s' which never "
                                     "appeared in an input" % c)
            elif len(spec) >= ndim:
                raise ValueError("einstein sum subscripts string contains too many subscripts for operand %d" % info)
            spec += c
        elif c == ".":
            if dotted or text[i:i + 3] != "...":
                raise ValueError("einstein sum subscripts string contains a '.' that is not part of an ellipsis "
                                 "('...') in %s" % where)
            dotted = True
            i += 2
        elif c != " ":
            if not c.isascii():  # (a byte past ASCII: CPython's own error for the message's character)
                raise OverflowError("character argument not in range(0x110000)")
            raise ValueError("invalid subscript '%s' in einstein sum subscripts string, subscripts must be letters" % c)
        i += 1
    return spec, dotted


def einsum(subscripts, *operands, optimize=False):
    if optimize:
        if not isinstance(subscripts, str):
            raise TypeError("For this input type lists must contain either int or Ellipsis")
        subscripts = subscripts.replace(" ", "")
        ops = [np.asarray(o) for o in operands]
        for c in subscripts:
            if c not in ".,->" and not (c.isascii() and c.isalpha()):
                raise ValueError("Character %s is not a valid symbol." % c)
        if ("-" in subscripts or ">" in subscripts) and not (
                subscripts.count("-") == subscripts.count(">") == subscripts.count("->") == 1):
            raise ValueError("Subscripts can only contain one '->'.")
        ins, arrow, out = subscripts.partition("->")
        if "." in ins:
            terms = ins.split(",")
            for k, spec in enumerate(terms):
                if "." in spec:
                    if spec.count(".") != 3 or "..." not in spec:
                        raise ValueError("Invalid Ellipses.")
                    extra = ops[k].ndim - (len(spec) - 3) if ops[k].ndim else 0
                    if extra < 0:
                        raise ValueError("Ellipses lengths do not match.")
                    if extra:
                        raise NotImplementedError("einsum with '...' standing for axes is not supported yet")
                    terms[k] = spec.replace("...", "")
            ins = ",".join(terms)
        if "." in subscripts:
            out = out.replace("...", "")
        if not arrow:
            letters = ins.replace(",", "")
            out = "".join(sorted(c for c in set(letters) if letters.count(c) == 1))
    else:
        # (a str's own characters, whatever its class's methods say, or bytes)
        if isinstance(subscripts, str):
            text = str.encode(subscripts, "ascii").decode("ascii")
        elif isinstance(subscripts, bytes):
            text = bytes.decode(subscripts, "latin-1")
        else:
            raise TypeError("einsum's subscripts must be a str or bytes: its form with lists of axes is not supported "
                            "yet")
        ops = [np.asarray(o) for o in operands]
        if not ops:
            raise ValueError("must specify the einstein sum subscripts string and at least one operand")
        ins, out = _einsum_plain(text, ops)
    if optimize:
        # (the optimizing path's checks, einsum_path's, in its order and words: the output's letters, the operand
        # count, each operand's subscripts against its dimensions (naming the subscripts string's character at the
        # operand's number, as NumPy's does), then each letter's length across the operands, a length 1 broadcasting)
        for c in out:
            if out.count(c) != 1:
                raise ValueError("Output character %s appeared more than once in the output." % c)
            if c not in ins:
                raise ValueError("Output character %s did not appear in the input" % c)
        if len(ins.split(",")) != len(ops):
            raise ValueError("Number of einsum subscripts must be equal to the number of operands.")
        sizes = {}
        for k, (spec, op) in enumerate(zip(ins.split(","), ops)):
            if len(spec) != op.ndim:
                raise ValueError("Einstein sum subscript %s does not contain the correct number of indices for "
                                 "operand %d." % (ins[k], k))
            for c, n in zip(spec, op.shape):
                if sizes.get(c, 1) == 1:
                    sizes[c] = n
                elif n not in (1, sizes[c]):
                    raise ValueError("Size of label '%s' for operand %d (%d) does not match previous terms (%d)."
                                     % (c, k, sizes[c], n))
        # (two operands: one contraction, NumPy's bmm_einsum, of the second operand with the first, as its path
        # takes them; one, or every letter kept: its plain einsum. Not complex operands: NumPy's matmul runs
        # OpenBLAS's zgemv/cgemv for them, which Sagebrush's complex matmul does not follow; they keep the products
        # and sums below, as before)
        if len(ops) == 2 and np._builtins.all(op.dtype.kind in "biuf" for op in ops):
            a_term, b_term = ins.split(",")
            return _bmm_einsum(b_term + "," + a_term + "->" + out, ops[1], ops[0])
        # (three or more operands, a letter summed: NumPy's path of contractions (einsum_path's greedy or optimal,
        # its memory limit the largest operand or output), each pair by bmm_einsum and any other step by its plain
        # einsum, so each intermediate, and the result, are laid out as NumPy's. Not complex operands, as above)
        path = _einsum_opt_path(ins, out, sizes, ops, optimize)
        if path is not None and np._builtins.all(op.dtype.kind in "biuf" for op in ops):
            terms, pending = ins.split(","), list(ops)
            for num, inds in enumerate(path):
                inds = tuple(sorted(inds, reverse=True))
                tmp = [pending.pop(x) for x in inds]
                tmp_terms = [terms.pop(x) for x in inds]
                if num == len(path) - 1:
                    res = out
                else:
                    keep = set(out).union(*[set(t) for t in terms])
                    res = "".join(sorted(set("".join(tmp_terms)) & keep, key=lambda c: (sizes[c], c)))
                eq = ",".join(tmp_terms) + "->" + res
                pending.append(_bmm_einsum(eq, tmp[0], tmp[1]) if len(tmp) == 2 else einsum(eq, *tmp))
                terms.append(res)
            # (as NumPy's: the last step's result as it is, a 0-d matmul product left a 0-d array)
            return pending[0]
    ins = ins.split(",")
    # (a repeated index in one operand, 'ii->i' or 'iij->j': that operand's diagonal over it, its axis last, as
    # NumPy's.  The lengths are checked first, axis by axis, each repeat against the index's first axis, with NumPy's
    # message: the optimizing path's wording, or the plain one's, which names a lone operand that is only viewed)
    lone_view = len(ops) == 1 and set(out) == set(ins[0])
    for k, spec in enumerate(ins):
        op = ops[k]
        for j, c in enumerate(spec):
            i = spec.index(c)
            if i < j and op.shape[i] != op.shape[j]:
                if optimize:
                    raise ValueError("Size of label '%s' for operand %d (%d) does not match previous terms (%d)."
                                     % (c, k, op.shape[i], op.shape[j]))
                raise ValueError("dimensions in %s for collapsing index '%s' don't match (%d != %d)"
                                 % ("single operand" if lone_view else "operand %d" % k, c, op.shape[i], op.shape[j]))
        while len(set(spec)) != len(spec):
            c = next(c for c in spec if spec.count(c) > 1)
            i = spec.index(c)
            j = spec.index(c, i + 1)
            # (a view of the diagonal, as NumPy's, for every dtype: a lone operand's result left a view of it, writes
            # going through, read-only where it is; where letters are summed or operands multiplied, the sums run
            # over the view's strides, as NumPy's)
            op = np._np.diagonal_view(op, i, j)
            spec = spec[:i] + spec[i + 1:j] + spec[j + 1:] + c
        ins[k], ops[k] = spec, op
    # (each index's length across the operands, a length 1 broadcasting, as NumPy's; else its error)
    dims = {}
    for spec, op in zip(ins, ops):
        for c, n in zip(spec, op.shape):
            if dims.get(c, 1) == 1:
                dims[c] = n
            elif n != 1 and n != dims[c]:
                shapes = " ".join("%s->%s" % (t, t) for t in (
                    "(" + ",".join(str(m) for m in o.shape) + ("," if o.ndim == 1 else "") + ")" for o in ops))
                raise ValueError("operands could not be broadcast together with remapped shapes "
                                 "[original->remapped]: %s " % shapes)
    letters = sorted(dims)
    # (the products and sums in the operands' common dtype, as NumPy's: a bool or narrow integer is not widened; an
    # operand already of it is used as it is, so a lone operand's result stays a view of it; strings are not numbers)
    numeric = np._builtins.all(op.dtype.kind in "biufc" for op in ops)
    common = np.result_type(*ops) if numeric else None
    # (an operand with no elements: the result is empty, or zeros where the empty letters are summed, made at its
    # size; nothing is cast or multiplied)
    # (not for a lone operand only viewed, no letter summed: that stays a view, read-only where it is, as NumPy's)
    viewed = len(ops) == 1 and set(out) == set(ins[0]) and (common is None or ops[0].dtype == common)
    if numeric and not viewed and np._builtins.any(op.size == 0 for op in ops):
        # (laid out as NumPy's einsum allocates its output: its axes in the iterator's order)
        return np._np.einsum_zeros(ops, ",".join(ins) + "->" + out, common)
    # (float and complex: NumPy's sums of products, in its iterator's order and its kernels' (einsum_sop); the result
    # laid out as NumPy allocates it. Not an optimized einsum of three or more operands, whose path of pairwise
    # contractions is not followed here, nor an optimized complex one of two, whose matmul is zgemv's or cgemv's:
    # those are summed as before)
    # (summed as before: an optimized complex contraction, its products and sums left as they come out, transposed to
    # the output, as before; NumPy's matmul of its path's last step leaves its result much the same way)
    summed_before = optimize and ((len(ops) > 2 and set(out) != set(letters)) or (len(ops) == 2 and common is not None
                                                                                   and common.kind == "c"))
    if numeric and not viewed and common.kind in "fc" and not summed_before:
        return np._np.einsum_sop(ops, ",".join(ins) + "->" + out, common)
    acc = None
    for spec, op in zip(ins, ops):
        if numeric and op.dtype != common:
            op = op.astype(common)
        o = np.transpose(op, [spec.index(c) for c in letters if c in spec])
        o = o.reshape([o.shape[[c for c in letters if c in spec].index(c)] if c in spec else 1 for c in letters])
        acc = o if acc is None else acc * o
    summed = tuple(i for i, c in enumerate(letters) if c not in out)
    if summed:
        acc = np.broadcast_to(acc, tuple(dims[c] for c in letters))
    r = np.asarray((np._sum0(acc, axis=summed, dtype=common) if common is not None else np._sum0(acc, axis=summed)) if summed else acc)
    remaining = [c for c in letters if c in out]
    if remaining:
        r = np.transpose(r, [remaining.index(c) for c in out])
    # (a result computed, not a lone operand's view: a fresh array owning its data, laid out as NumPy's einsum
    # allocates it)
    if not viewed and numeric and not summed_before:
        r = np._np.einsum_laid(r, ops, ",".join(ins) + "->" + out)
    if not viewed and r.base is not None and not summed_before:
        r = np._np.copy_k(r)
    return r if r.ndim else r[()]


def _einsum_opt_path(ins, out, sizes, ops, optimize):
    # (einsum_path's path, numpy/_core/einsumfunc.py (NumPy 2.5.1, BSD-3-Clause): None for one or two operands, where
    # every letter is kept, or where the optimize argument is not one followed here; else a list of tuples of operand
    # positions)
    import itertools as _it
    terms = ins.split(",")
    if len(terms) < 3:
        return None
    kind, limit = optimize, None
    if kind is True:
        kind = "greedy"
    if isinstance(kind, (list, tuple)) and len(kind) and kind[0] == "einsum_path":
        return [tuple(p) for p in kind[1:]]
    if isinstance(kind, (list, tuple)) and len(kind) == 2 and isinstance(kind[0], str) \
            and isinstance(kind[1], (int, float)) and not isinstance(kind[1], np.bool):
        kind, limit = kind[0], int(kind[1])
    if kind not in ("greedy", "optimal"):
        return None
    sets, oset = [set(t) for t in terms], set(out)
    if set("".join(terms)) == oset:
        return None
    def size(ix):
        n = 1
        for c in ix:
            n *= sizes[c]
        return n
    if limit is None:
        limit = np._builtins.max(size(t) for t in terms + [out])
    def flops(contract, inner, nterms):
        f = np._builtins.max(1, nterms - 1)
        return size(contract) * (f + 1 if inner else f)
    def find(pos, isets):
        contract, remain, rest = set(), set(oset), []
        for i, s in enumerate(isets):
            if i in pos:
                contract |= s
            else:
                rest.append(s)
                remain |= s
        new = remain & contract
        rest.append(new)
        return new, rest, contract - new, contract
    n = len(sets)
    if kind == "optimal":
        full = [(0, [], sets)]
        for it in range(n - 1):
            results = []
            for cost, positions, remaining in full:
                for con in _it.combinations(range(n - it), 2):
                    new, nsets, removed, contract = find(con, remaining)
                    if size(new) > limit:
                        continue
                    results.append((cost + flops(contract, removed, len(con)), positions + [con], nsets))
            if results:
                full = results
            else:
                return np._builtins.min(full, key=lambda x: x[0])[1] + [tuple(range(n - it))]
        return np._builtins.min(full, key=lambda x: x[0])[1]
    _, _, removed, contract = find(range(n), sets)
    naive = flops(contract, removed, n)
    def parse(pos, isets, path_cost):
        new, nsets, removed, contract = find(pos, isets)
        nsize = size(new)
        if nsize > limit:
            return None
        cost = flops(contract, removed, len(pos))
        if path_cost + cost > naive:
            return None
        return [(-(np._builtins.sum(size(isets[p]) for p in pos) - nsize), cost), pos, nsets]
    combos = _it.combinations(range(n), 2)
    known, path, path_cost = [], [], 0
    for it in range(n - 1):
        for pos in combos:
            if sets[pos[0]].isdisjoint(sets[pos[1]]):
                continue
            r = parse(pos, sets, path_cost)
            if r is not None:
                known.append(r)
        if not known:
            for pos in _it.combinations(range(len(sets)), 2):
                r = parse(pos, sets, path_cost)
                if r is not None:
                    known.append(r)
            if not known:
                path.append(tuple(range(len(sets))))
                break
        best = np._builtins.min(known, key=lambda x: x[0])
        bx, by = best[1]
        moved = []
        for cost, (x, y), csets in known:
            if x in best[1] or y in best[1]:
                continue
            del csets[by - int(by > x) - int(by > y)]
            del csets[bx - int(bx > x) - int(bx > y)]
            csets.insert(-1, best[2][-1])
            moved.append((cost, (x - int(x > bx) - int(x > by), y - int(y > bx) - int(y > by)), csets))
        known = moved
        sets = best[2]
        last = len(sets) - 1
        combos = ((i, last) for i in range(last))
        path.append(best[1])
        path_cost += best[0][1]
    return path


def _bmm_einsum(eq, a, b):
    # (NumPy's bmm_einsum and _parse_eq_to_batch_matmul, numpy/_core/einsumfunc.py (NumPy 2.5.1, BSD-3-Clause, after
    # jcmgray/einsum_bmm): a two-operand contraction as a matmul of the operands each made 3-D or 2-D (each first
    # given its diagonals, sums and transpose by a one-operand einsum), the product reshaped and transposed to the
    # output; with no letter contracted, a broadcast multiply)
    lhs, out = eq.split("->")
    a_term, b_term = lhs.split(",")
    sizes, singletons, left, right = {}, set(), {}, {}
    for ix, d in zip(a_term, a.shape):
        if d == 1:
            singletons.add(ix)
            continue
        sizes.setdefault(ix, d)
        left[ix] = True
    for ix, d in zip(b_term, b.shape):
        if d == 1:
            if ix not in left:
                singletons.add(ix)
            continue
        singletons.discard(ix)
        sizes.setdefault(ix, d)
        right[ix] = True
    bat, con, a_keep, b_keep = [], [], [], []
    for ix in left:
        if right.pop(ix, False):
            (bat if ix in out else con).append(ix)
        elif ix in out:
            a_keep.append(ix)
    for ix in right:
        if ix in out:
            b_keep.append(ix)
    def size(group):
        n = 1
        for ix in group:
            n *= sizes[ix]
        return n
    if not con:
        desired_a = "".join(ix for ix in out if ix in a_term)
        desired_b = "".join(ix for ix in out if ix in b_term)
        shape_a = [a.shape[a_term.index(ix)] if ix in a_term else 1 for ix in out]
        shape_b = [b.shape[b_term.index(ix)] if ix in b_term else 1 for ix in out]
        if desired_a != a_term:
            a = einsum(a_term + "->" + desired_a, a)
        a = np.reshape(a, shape_a)
        if desired_b != b_term:
            b = einsum(b_term + "->" + desired_b, b)
        b = np.reshape(b, shape_b)
        # (a ufunc's 0-d result is a scalar; the product laid out as NumPy's multiply allocates it, order 'K': its axes
        # in the iterator's order over the two operands' strides)
        r = np.multiply(a, b)
        if r.ndim < 2:
            return r if r.ndim else r[()]
        return np._np.einsum_laid(r, [a, b], out + "," + out + "->" + out)
    singletons = [ix for ix in out if ix in singletons]
    desired_a = "".join(bat + a_keep + con)
    desired_b = "".join(bat + con + b_keep)
    if a_term != desired_a:
        a = einsum(a_term + "->" + desired_a, a)
    if b_term != desired_b:
        b = einsum(b_term + "->" + desired_b, b)
    lgroups, rgroups, ogroups = ((bat, a_keep, con), (bat, con, b_keep), (bat, a_keep, b_keep)) if bat else \
        ((a_keep, con), (con, b_keep), (a_keep, b_keep))
    if np._builtins.any(len(g) != 1 for g in lgroups):
        a = np.reshape(a, tuple(size(g) for g in lgroups))
    if np._builtins.any(len(g) != 1 for g in rgroups):
        b = np.reshape(b, tuple(size(g) for g in rgroups))
    ab = np._np.matmul(a, b)
    if np._builtins.any(len(g) != 1 for g in ogroups) or singletons:
        ab = np.reshape(ab, (1,) * len(singletons) + tuple(sizes[ix] for g in ogroups for ix in g))
    produced = "".join(singletons + bat + a_keep + b_keep)
    if produced != out:
        ab = np.asarray(ab).transpose(tuple(produced.index(ix) for ix in out))
    return ab


class _StrArray(list):
    """A read-only array of strings (dtype '<Un', from np.load): sagebrush's
    numpy has no string arrays, so this indexes, iterates and prints like one."""

    def __init__(self, items, shape, n):
        super().__init__(items)
        self.shape, self.ndim, self.size = tuple(shape), len(shape), len(items)
        self.dtype = "<U%d" % n

    def tolist(self):
        return list(self)

    def __repr__(self):
        return "array([%s], dtype='%s')" % (", ".join(repr(x) for x in self), self.dtype)

    def __str__(self):
        return "[%s]" % " ".join(repr(x) for x in self)


_NPY_TYPES = {"c8": "complex64", "c16": "complex128", "f8": "float64", "f4": "float32", "i8": "int64", "i4": "int32", "i2": "int16", "i1": "int8",
              "u8": "uint64", "u4": "uint32", "u2": "uint16", "u1": "uint8", "b1": "bool"}


def load(file, mmap_mode=None, allow_pickle=False, fix_imports=True, encoding="ASCII"):
    """An array saved by np.save (the .npy format, version 1, 2 or 3):
    numbers and booleans, either byte order, C or Fortran order; and arrays
    of strings ('<Un'), read only."""
    if isinstance(file, (bytes, bytearray)):
        data = bytes(memoryview(file))
    elif hasattr(file, "read"):
        data = file.read()
    else:
        with open(file, "rb") as f:
            data = f.read()
    if data[:6] != b"\x93NUMPY":
        if data[:2] == b"PK":
            raise ValueError("np.load: .npz archives are not supported yet")
        raise ValueError("np.load: not a .npy file (the pickle format is not supported)")
    major = data[6]
    if major == 1:
        hlen, start = data[8] | (data[9] << 8), 10
    else:
        hlen, start = int.from_bytes(data[8:12], "little"), 12
    import re as _re
    header = data[start:start + hlen].decode("latin1")
    m_d = _re.search(r"'descr':\s*'([^']*)'", header)
    m_f = _re.search(r"'fortran_order':\s*(True|False)", header)
    m_s = _re.search(r"'shape':\s*\(([^)]*)\)", header)
    if not (m_d and m_f and m_s):
        raise ValueError("np.load: cannot read the header %r" % header)
    descr, fortran = m_d.group(1), m_f.group(1) == "True"
    shape = tuple(int(x) for x in m_s.group(1).replace(" ", "").split(",") if x)
    body = data[start + hlen:]
    count = 1
    for d in shape:
        count *= d
    order, kind = descr[0], descr[1:]
    if kind.startswith("U"):
        n = int(kind[1:])
        bo = "big" if order == ">" else "little"
        items = ["".join(chr(int.from_bytes(body[4 * (n * i + k):4 * (n * i + k + 1)], bo)) for k in range(n)).rstrip("\x00")
                 for i in range(count)]
        return _StrArray(items, shape, n)
    if kind not in _NPY_TYPES:
        raise ValueError("np.load: dtype %r is not supported" % descr)
    a = np.frombuffer(body, dtype=(">" if order == ">" else "<") + kind if kind != "b1" else "bool", count=count)
    # (a writeable array of its own, as NumPy's load reads into one:
    # frombuffer's of bytes is read-only)
    a = a.copy()
    if fortran:
        return a.reshape(tuple(reversed(shape))).T
    return a.reshape(shape)


def save(file, arr, allow_pickle=True, fix_imports=True):
    """Write an array in the .npy format (version 1.0)."""
    a = np.asarray(arr)
    kinds = {v: k for k, v in _NPY_TYPES.items()}
    kind = kinds.get(a.dtype.name)
    if kind is None:
        raise ValueError("np.save: dtype %s is not supported" % a.dtype)
    descr = a.dtype.str
    shape = tuple(a.shape)
    fortran = a.flags.fnc
    header = "{'descr': '%s', 'fortran_order': %s, 'shape': %s, }" % (descr, fortran, "(%s,)" % shape[0] if len(shape) == 1 else str(shape))
    pad = 64 - (10 + len(header) + 1) % 64
    header = header + " " * pad + "\n"
    out = b"\x93NUMPY\x01\x00" + bytes([len(header) & 255, len(header) >> 8]) + header.encode("latin1") + a.tobytes(order="A")
    if hasattr(file, "write"):
        file.write(out)
        return
    if not str(file).endswith(".npy"):
        file = str(file) + ".npy"
    with open(file, "wb") as f:
        f.write(out)


def _gz_bytes(data):
    """data (bytes) as a gzip file (RFC 1952), from zlib's deflate stream."""
    import zlib
    import struct
    z = zlib.compress(data)
    raw = z[2:-4]  # without the zlib header and Adler-32 trailer
    return b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\xff" + raw + struct.pack("<II", zlib.crc32(data) & 0xFFFFFFFF, len(data) & 0xFFFFFFFF)


def _read_lines(fname, encoding=None, ahead=True):
    """An iterator of fname's lines, each with its end, where the file itself ends them, as NumPy takes them, and what to
    call when no more are read (or None): a path's end at \\n, \\r\\n and \\r; anything else gives its own lines, one by
    one, a TypeError if it can't. An open file may be read ahead, which is faster: the call puts it back after the last
    line taken"""
    import os
    if isinstance(fname, os.PathLike):
        fname = os.fspath(fname)
    if isinstance(fname, str):
        t = _read_text(str(fname), encoding)
        if fname.endswith(".gz"):
            t = t.replace("\r\n", "\n").replace("\r", "\n")
        return iter(_split_lines(t)), None
    at = _file_place(fname) if ahead else None
    t = None if at is None else _read_whole(fname, encoding or "latin1")
    if t is None:
        return iter(fname), None
    lines = _split_lines(t)
    left = iter(lines)

    def done():
        n = len(lines) - len(list(left))
        if n < len(lines):
            fname.seek(at)
            for _ in range(n):
                fname.readline()
    return left, done


def _split_lines(t):
    lines = t.split("\n")
    last = lines.pop()
    lines = [l + "\n" for l in lines]
    return lines + [last] if last else lines


def _file_place(f):
    """Where an open file of io's own classes or open()'s is, None for any other or one that can't be moved, or opened to
    append (its reads begin at its end)"""
    import io, sys
    files = sys.modules.get("_pyjs_open")
    kind = type(f)
    if kind is not io.BytesIO and kind is not io.StringIO and (files is None or kind is not files.BinaryFile and kind is not files.TextFile):
        return None
    if "a" in getattr(f, "mode", ""):
        return None
    try:
        at = f.tell()
        f.seek(at)
        return at
    except (OSError, ValueError):
        return None


def _read_whole(f, encoding):
    """The rest of an open file read at once, which is faster, where its lines are surely those ended by \\n; else None,
    the file where it was. Only for io's own classes and open()'s: a subclass may iterate as it likes"""
    import io, sys
    files = sys.modules.get("_pyjs_open")
    kind = type(f)
    if kind is io.BytesIO or files is not None and kind is files.BinaryFile:
        # (another encoding is decoded line by line, as NumPy does: \n may not be one byte there, or a mark begin the text)
        return f.read().decode(encoding) if encoding.lower() in ("latin1", "latin-1", "utf-8", "utf8", "ascii") else None
    if kind is not io.StringIO and (files is None or kind is not files.TextFile):
        return None
    try:
        at = f.tell()
    except OSError:
        return None  # (not seekable, or its iteration has begun)
    t = f.read()
    # (a text without \r: a StringIO's lines end at \n whatever its newline setting, which its text went through; a
    # file's do with newline None or "")
    if "\r" not in t and (kind is io.StringIO or f._newline in (None, "")):
        return t
    f.seek(at)
    return None


def _read_text(fname, encoding=None):
    if str(fname).endswith(".gz"):
        # every member of the file, as gzip.open reads it (zlib.decompress
        # stops after the first: rows were dropped, the systematic review's
        # R2-DOC-F5); each member's CRC and length are checked
        import zlib
        with open(fname, "rb") as f:
            data = f.read()
        parts, pos = [], 0
        while pos < len(data):
            if data[pos:].strip(b"\x00") == b"":
                break  # trailing zero padding, which gzip allows
            out, pos = zlib._gzip_member(data, pos)
            parts.append(out)
        data = b"".join(parts)
        _utf16_mark(data[:2], encoding)
        return data.decode(encoding or "utf-8")
    if encoding is not None:
        with open(fname, "rb") as f:
            _utf16_mark(f.read(2), encoding)
    with open(fname, encoding=encoding) as f:
        return f.read()


def _utf16_mark(b, encoding):
    # (a file read as utf-16 begins with its byte order mark, as CPython's StreamReader and TextIOWrapper have it)
    if encoding is not None and encoding.lower().replace("_", "-") in ("utf-16", "utf16") and len(b) == 2 and b not in (b"\xff\xfe", b"\xfe\xff"):
        raise UnicodeDecodeError("utf-16", b, 0, 2, "Stream does not start with BOM")


def savetxt(fname, X, fmt="%.18e", delimiter=" ", newline="\n", header="", footer="", comments="# ", encoding=None):
    X = np.asarray(X)
    X = X.reshape(-1, 1) if X.ndim == 1 else X
    lines = []
    # every line of a multiline header/footer is a comment (never data)
    if header:
        lines.append(comments + header.replace("\n", "\n" + comments))
    for row in X.tolist():
        lines.append(delimiter.join(fmt % v for v in row))
    if footer:
        lines.append(comments + footer.replace("\n", "\n" + comments))
    text = newline.join(lines) + newline
    if hasattr(fname, "write"):
        fname.write(text)
    elif str(fname).endswith(".gz"):
        # NumPy's convention: a .gz name is written gzip-compressed
        with open(fname, "wb") as f:
            f.write(_gz_bytes(text.encode()))
    else:
        with open(fname, "w") as f:
            f.write(text)


def _loadtxt_int(dtype):
    """The reader of an integer field: one the dtype can't hold is a ValueError, as in NumPy's C reader (bool: an int64)"""
    lo, hi = (-2 ** 63, 2 ** 63 - 1) if dtype.kind == "b" else (int(np.iinfo(dtype).min), int(np.iinfo(dtype).max))

    def conv(t):
        v = int(t)
        if lo <= v <= hi:
            return v
        raise ValueError
    return conv


def _loadtxt_field(t, conv, dtype, row, col):
    """One field as NumPy's C reader reads it: Python's whitespace around an ASCII number with no underscores (a complex
    one by its own grammar, which may have such whitespace inside its parentheses)"""
    s = t.strip()
    if conv is _loadtxt_complex or s.isascii() and "_" not in s:
        try:
            return conv(s)
        except ValueError:
            pass
    raise ValueError("could not convert string %r to %s at row %d, column %d." % (t, dtype, row, col + 1))


def _loadtxt_complex(t):
    """The complex number of a field as NumPy's C reader reads it (to_complex_int): a number, a number and j, or two with
    a sign between (+ and then the second's own sign too: 1+-2j, 1++2j), parentheses around it, whitespace only inside
    and outside those"""
    import re
    t = t.strip()
    if t[:1] == "(":
        if t[-1] != ")":
            raise ValueError
        t = t[1:-1].strip()
    num = r"([+-]?(?:(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?|[iI][nN][fF](?:[iI][nN][iI][tT][yY])?|[nN][aA][nN]))"
    m = re.fullmatch(num + r"(?:(j)|(?:\+|(?=-))" + num + "j)?", t)
    if m is None:
        raise ValueError
    a, j, b = m.groups()
    return complex(0.0, float(a)) if j else complex(float(a), float(b) if b else 0.0)


def loadtxt(fname, dtype=float, comments="#", delimiter=None, skiprows=0, usecols=None, unpack=False, ndmin=0):
    if ndmin not in (0, 1, 2):
        raise ValueError("Illegal value of ndmin keyword: %s" % (ndmin,))
    if isinstance(delimiter, bytes):
        delimiter = delimiter.decode("latin1")
    if delimiter is not None:
        if not isinstance(delimiter, str) or len(delimiter) != 1:
            raise TypeError("Text reading control character must be a single unicode character or None; but got: %r" % (delimiter,))
        if delimiter in "\r\n":
            raise TypeError("control character 'delimiter' cannot be a newline (`\\r` or `\\n`).")
    if usecols is not None:
        # (read once: a map or a generator gives its columns one time)
        try:
            usecols = list(usecols)
        except TypeError:
            usecols = [usecols]
    # (one character, or several markers or longer ones, which NumPy cuts off before it reads the line)
    comment, markers = None, ()
    if comments is not None:
        markers = tuple([c.decode("latin1") if isinstance(c, bytes) else c for c in ([comments] if isinstance(comments, (str, bytes)) else comments)])
        if "" in markers:
            raise ValueError("comments cannot be an empty string. Use comments=None to disable comments.")
        if len(markers) == 1 and isinstance(markers[0], str) and len(markers[0]) == 1:
            comment, markers = markers[0], ()
        elif len(markers) > 1 and delimiter in markers:
            raise TypeError("Comment characters '%s' cannot include the delimiter '%s'" % (markers, delimiter))
    import operator
    if isinstance(skiprows, bool):
        raise TypeError("an integer is required")
    try:
        operator.index(skiprows)
    except TypeError:
        raise TypeError("argument must be an integer") from None
    if skiprows < 0:
        raise ValueError("argument must be nonnegative")
    try:
        lines, done = _read_lines(fname)
    except TypeError:
        raise ValueError("fname must be a string, filehandle, list of strings,\nor generator. Got %s instead." % type(fname)) from None
    try:
        a = _loadtxt_rows(lines, dtype, comment, markers, delimiter, skiprows, usecols)
    finally:
        if done is not None:
            done()
    # NumPy: squeeze extra dimensions, then at least ndmin of them
    if a.ndim > ndmin and 1 in a.shape:
        a = np.squeeze(a)
    if a.ndim < ndmin:
        a = np.atleast_1d(a) if ndmin == 1 else np.atleast_2d(a).T
    if a.shape[0:1] == (0,):
        import warnings
        warnings.warn(f'loadtxt: input contained no data: "{fname}"', UserWarning, stacklevel=2)
    return a.T if unpack else a


def _loadtxt_rows(lines, dtype, comment, markers, delimiter, skiprows, usecols):
    import numpy as _self
    if comment is not None:
        # (the checks of NumPy's C reader, whose delimiter None is any whitespace)
        if comment in "\r\n":
            raise TypeError("control character 'comment' cannot be a newline (`\\r` or `\\n`).")
        if comment == delimiter:
            raise TypeError("The values for control characters 'comment' and 'delimiter' are incompatible")
        if delimiter is None and comment.isspace():
            raise TypeError("The values for control characters 'delimiter' and 'comment' are incompatible")
    kind = _self.dtype(dtype).kind
    conv = str if kind in "UO" else _loadtxt_complex if kind == "c" else _loadtxt_int(_self.dtype(dtype)) if kind in "iub" else float
    rows, ncols = [], None
    # (as NumPy's C reader: a line ends at a newline only, not at str.splitlines' other ends; with a delimiter, a
    # line of blanks is a row, and a field's blanks are its own)
    i = -1
    while True:
        # (next, not a for loop, which would ask the iterator for its iterator again)
        try:
            line = next(lines)
        except StopIteration:
            break
        i += 1
        if isinstance(line, bytes):
            line = line.decode("latin1")
        for c in markers:
            line = line.split(c, 1)[0]
        if not isinstance(line, str):
            raise TypeError("non-string returned while reading data")
        if i < skiprows:
            continue
        # (a comment ends the line whatever follows it, else its own end does; an end before a comment isn't the line's)
        cut = comment is not None and comment in line
        if cut:
            line = line.split(comment, 1)[0]
        if not cut:
            if line[-1:] == "\n":
                line = line[:-1]
            if line[-1:] == "\r":
                line = line[:-1]
        if "\r" in line or "\n" in line:
            raise ValueError("Found an unquoted embedded newline within a single line of input.  This is currently not supported.")
        parts = line.split(delimiter) if line else []
        if not parts:
            continue
        if ncols is None:
            ncols = len(parts)
        width = len(parts)
        if usecols is not None:
            try:
                parts = [parts[c] for c in usecols]
            except IndexError:
                c = next(c for c in usecols if not -width <= c < width)
                raise ValueError("invalid column index %d at row %d with %d columns" % (c, len(rows) + 1, width)) from None
        elif width != ncols:
            raise ValueError("the number of columns changed from %d to %d at row %d; use `usecols` to select a subset and avoid this error" % (ncols, width, len(rows) + 1))
        try:
            # (float() also reads underscores and Unicode digits, and doesn't strip \x1c-\x1f: _loadtxt_field)
            if conv is not str and ("_" in line or not line.isascii()):
                raise ValueError
            rows.append([conv(p) for p in parts])
        except ValueError:
            # (the column in the file, which usecols may count from its end)
            at = range(width) if usecols is None else [c + width if c < 0 else c for c in usecols]
            rows.append([_loadtxt_field(p, conv, _self.dtype(dtype), len(rows), j) for j, p in zip(at, parts)])
    # (no rows still have usecols' columns: shape (0, 2) for two of them)
    shape = (len(rows), len(rows[0]) if rows else 1 if usecols is None else len(usecols))
    return np.array(rows, dtype=dtype) if rows and rows[0] else np.empty(shape, dtype=dtype)


def genfromtxt(fname, dtype=float, comments="#", delimiter=None, skip_header=0, skip_footer=0,
               converters=None, missing_values=None, filling_values=None, usecols=None,
               names=None, excludelist=None, deletechars=None, replace_space="_",
               autostrip=False, case_sensitive=True, defaultfmt="f%i", unpack=None,
               usemask=False, loose=True, invalid_raise=True, max_rows=None,
               encoding=None, *, ndmin=0, like=None):
    """An array from a text file (or a list of lines) whose fields may be
    missing, as NumPy 2.5's genfromtxt: missing fields ('' or missing_values)
    and fields that don't convert take filling_values (nan for floats, -1
    for integers); a row with another number of columns is an error, or is
    skipped with a ConversionWarning (invalid_raise=False).

    Examples:
        >>> import numpy as np, io
        >>> np.genfromtxt(io.StringIO("1,2,3\\n4,,6\\n"), delimiter=",")
        array([[ 1.,  2.,  3.],
               [ 4., nan,  6.]])
        >>> np.genfromtxt(io.StringIO("x,y\\n1,2\\n3,N/A\\n"), delimiter=",", skip_header=1, missing_values="N/A", filling_values=0)
        array([[1., 2.],
               [3., 0.]])
    """
    import numpy as _self
    if names is not None:
        raise NotImplementedError("genfromtxt with names=: structured arrays are not supported by sagebrush's numpy yet")
    if usemask:
        raise NotImplementedError("genfromtxt with usemask=True: masked arrays are not supported by sagebrush's numpy yet")
    if ndmin not in (0, 1, 2):
        raise ValueError("Illegal value of ndmin keyword: %s" % (ndmin,))
    if max_rows is not None:
        if skip_footer:
            raise ValueError("The keywords 'skip_footer' and 'max_rows' can not be specified at the same time.")
        if max_rows < 1:
            raise ValueError("'max_rows' must be at least 1.")
    # (a column name as a dictionary key: NumPy looks it up in names=, which
    # this numpy doesn't have, so the key is refused in words, never ignored)
    for opt in (missing_values, filling_values, converters):
        if isinstance(opt, dict):
            for c in opt:
                if isinstance(c, str):
                    raise ValueError("genfromtxt: column name key %r needs names=" % (c,))
    if encoding == "bytes":
        encoding = None
    try:
        # (with max_rows the lines after the last row stay unread)
        lines, done = _read_lines(fname, encoding, max_rows is None)
    except TypeError:
        raise TypeError("fname must be a string, a filehandle, a sequence of strings,\nor an iterator of strings. Got %s instead." % type(fname)) from None
    if isinstance(dtype, (list, tuple, dict)):
        raise NotImplementedError("genfromtxt with a structured dtype: structured arrays are not supported by sagebrush's numpy yet")
    if dtype is not None:
        # (str, bytes, object and the like: string arrays, which this numpy doesn't have)
        try:
            kind = _self.dtype(dtype).kind
        except TypeError:
            kind = "U"
        if kind not in "biufc":
            raise NotImplementedError("string arrays are not supported by sagebrush's numpy yet")
    # the splitting, as NumPy's LineSplitter: a string (empty: whitespace),
    # widths (a list: one per field; an int: every field; 0: whitespace)
    if type(delimiter) is bytes:
        delimiter = delimiter.decode("latin1")
    if type(comments) is bytes:
        comments = comments.decode("latin1")
    if delimiter is not None and not isinstance(delimiter, str) and not hasattr(delimiter, "__iter__"):
        delimiter = int(delimiter) or None
    if isinstance(delimiter, str):
        delimiter = delimiter or None
    slices = None
    if delimiter is not None and not isinstance(delimiter, (str, int)):
        slices, at = [], 0
        for w in delimiter:
            slices.append((at, at + w))
            at += w

    def split_line(line):
        # (whatever the line is, its own methods: an item that is no str fails where NumPy's does)
        if type(line) is bytes:
            line = line.decode(encoding or "latin1")
        if comments is not None:
            line = line.split(comments)[0]
        if delimiter is None or isinstance(delimiter, str):
            line = line.strip(" \r\n")
            fields = line.split(delimiter) if line else []
        elif slices is None:
            line = line.strip("\r\n")
            fields = [line[i:i + delimiter] for i in range(0, len(line), delimiter)]
        else:
            # (the line keeps its newline, so a field that reaches it has it, which a converter sees, and a blank line
            # is a row of missing fields: only a comment's or a bare one is nothing)
            fields = [line[a:b] for a, b in slices] if line else []
        return [f.strip() for f in fields] if autostrip else fields
    # the data rows, as NumPy reads them: the first line with fields says how many columns there are; a row of another
    # number is an error, or skipped (invalid_raise=False); lines are counted from that first one, plus skip_header
    kept, errors, cols, found = [], [], [], True
    try:
        try:
            for _ in range(skip_header):
                next(lines)
            fields = None
            while not fields:
                fields = split_line(next(lines))
        except StopIteration:
            found = False
            lines = iter(lines)
        if usecols is not None and not isinstance(usecols, str):
            try:
                usecols = list(usecols) or None  # (none named: every column, as NumPy's)
            except TypeError:
                usecols = [usecols]
        if found:
            ncols = len(fields)
            # (usecols as NumPy normalizes it: a negative column counted from the end of the first row)
            cols = [c + ncols if c < 0 else c for c in usecols] if usecols is not None else list(range(ncols))
            k = skip_header
            while True:
                k += 1
                n = len(fields)
                if n:
                    if usecols is not None:
                        try:
                            kept.append([fields[c] for c in cols])
                        except IndexError:
                            errors.append((k, n))
                    elif n != ncols:
                        errors.append((k, n))
                    else:
                        kept.append(fields)
                    if max_rows is not None and len(kept) == max_rows:
                        break
                if k == skip_header + 1:
                    lines = iter(lines)  # (asked for again here, as NumPy's itertools.chain does)
                try:
                    line = next(lines)
                except StopIteration:
                    break
                fields = split_line(line)
    finally:
        if done is not None:
            done()
    if errors:
        if skip_footer > 0:
            last = len(kept) + len(errors) - skip_footer + skip_header
            n = len([k for k, _ in errors if k > last])
            errors = errors[:len(errors) - n]
            skip_footer -= n
        if errors:
            msg = "Some errors were detected !\n" + "\n".join(["    Line #%d (got %d columns instead of %d)" % (k, n, len(cols)) for k, n in errors])
            if invalid_raise:
                raise ValueError(msg)
            import warnings
            warnings.warn(np._ConversionWarning(msg), stacklevel=2)
    if skip_footer > 0:
        kept = kept[:-skip_footer]
    if not kept and not errors:
        # (no data at all: NumPy's warning; data all in the footer: none)
        if not found:
            import warnings
            warnings.warn('genfromtxt: Empty input file: "%s"' % (fname,), UserWarning, stacklevel=2)
        a = np.array([], dtype=float if dtype is None else dtype)
        if ndmin == 2:
            a = a.reshape((0, 1))
        return a.T if unpack else a
    width = len(cols)
    # a dictionary key's slot, as NumPy's: a column usecols selects is its
    # position there; any other key is a position itself (negative from the end)
    slot = lambda c: cols.index(c) if c in cols else c
    # each column's missing strings: '' and missing_values (a dict: by column,
    # None for all; a list or tuple: one per column; a string: split at commas)
    missings = [{""} for _ in range(width)]
    if isinstance(missing_values, bytes):
        missing_values = missing_values.decode("latin1")
    if isinstance(missing_values, dict):
        for c, v in missing_values.items():
            vals = {str(x) for x in v} if isinstance(v, (list, tuple)) else {str(v)}
            if c is None:
                for m in missings:
                    m |= vals
            else:
                missings[slot(c)] |= vals
    elif isinstance(missing_values, (list, tuple)):
        for m, v in zip(missings, missing_values):
            m.add(str(v))
    elif isinstance(missing_values, str):
        for m in missings:
            m |= set(missing_values.split(","))
    elif missing_values:
        for m in missings:
            m.add(str(missing_values))
    # the filling values given (a dict: by column; a list or tuple: one per column; else every column's), None where
    # the dtype's default fills
    fills = [None] * width
    if isinstance(filling_values, dict):
        for c, v in filling_values.items():
            j = slot(c)
            if not -width <= j < width:
                raise IndexError("list assignment index out of range")
            fills[j] = v
    elif isinstance(filling_values, (list, tuple)):
        for j, v in enumerate(filling_values[:width]):
            fills[j] = v
    elif filling_values is not None:
        fills = [filling_values] * width
    # the columns with their own converters (through usecols when given)
    locked = {}
    for c, f in (converters or {}).items():
        if usecols:
            if c in cols:
                locked[cols.index(c)] = f
        elif -width <= c < width:
            locked[c % width] = f

    def conv_dtype(j):
        # (NumPy's StringConverter.update: the type of the column's filling value when one is given, else of the
        # converter's value for the first row's field ('1' when it's empty); None for a failed call or anything but a
        # number, NumPy's object type)
        v = fills[j]
        if v is None:
            t = kept[0][j] if kept else ""
            try:
                v = locked[j](t or "1")
            except (TypeError, ValueError):
                return None
        try:
            d = np.asarray(v).dtype
        except Exception:
            return None
        return d if d.kind in "biufc" else None
    # the column types: dtype=None infers one (each column's own would be a structured array)
    if dtype is None:
        # (as NumPy's: a column's own converter is locked, so with dtype=None a
        # value it rejects (ValueError) that isn't a missing value is
        # ConverterError, the column in order, then the row; its line is
        # counted from the first row read, plus skip_header, as NumPy counts it)
        for j, f in sorted(locked.items()):
            for i, fields in enumerate(kept):
                t = fields[j]
                try:
                    f(t)
                except ValueError:
                    if t.strip() not in missings[j]:
                        raise np._ConverterError("Converter #%i is locked and cannot be upgraded: (occurred line #%i for value '%s')" % (j, i + 1 + skip_header, t)) from None

        def col_type(j):
            if j in locked:
                # (a converter's column has its converter's type, as NumPy's; one with a missing value, a structured
                # array in NumPy, and one of objects are refused)
                d = conv_dtype(j)
                if d is None:
                    raise NotImplementedError("genfromtxt with dtype=None and a converter whose values aren't numbers: object arrays from genfromtxt are not supported by sagebrush's numpy yet")
                if np._builtins.any(r[j].strip() in missings[j] for r in kept):
                    raise NotImplementedError("genfromtxt with dtype=None and a missing value in a converter's column: structured arrays are not supported by sagebrush's numpy yet")
                return d
            vals = [r[j] for r in kept if r[j].strip() not in missings[j]]
            def ok(conv):
                try:
                    for v in vals:
                        conv(v)
                    return True
                except ValueError:
                    return False
            return np.int64 if ok(int) else np.float64 if ok(float) else np.complex128 if ok(complex) else "U"
        types = [col_type(j) for j in range(width)]
        if "U" in types:
            raise NotImplementedError("genfromtxt with dtype=None and text fields: string arrays are not supported by sagebrush's numpy yet")
        if len({_self.dtype(t) for t in types}) > 1:
            raise NotImplementedError("genfromtxt with dtype=None and columns of different types: structured arrays are not supported by sagebrush's numpy yet")
        dtype = types[0]
    elif locked:
        # (as NumPy's: a converter whose values aren't of the dtype changes it, to its own type for one column, else to
        # a structured array (refused, as is an object one))
        given = _self.dtype(dtype)
        for j in sorted(locked):
            d = conv_dtype(j)
            if d is None or d != given:
                if width != 1 or d is None:
                    raise NotImplementedError("genfromtxt: a converter whose values aren't of the dtype %s makes an object or structured array, which sagebrush's numpy doesn't support yet" % (given,))
                dtype = d
    kind = _self.dtype(dtype).kind
    default_fill = False if kind == "b" else -1 if kind in "iu" else complex(float("nan"), 0) if kind == "c" else float("nan")
    # (None: the dtype's own default, as NumPy's)
    fills = [default_fill if f is None else f for f in fills]
    def str2bool(t):
        # (NumPy's: TRUE or FALSE, in any case; nothing else is a bool)
        if t.upper() == "TRUE":
            return True
        if t.upper() == "FALSE":
            return False
        raise ValueError("Invalid boolean")
    # (as NumPy's: a field of a 64-bit integer dtype is an integer's text; of a narrower one any number, cut to an int)
    conv = str2bool if kind == "b" else (int if _self.dtype(dtype).itemsize == 8 else lambda t: int(float(t))) if kind in "iu" else complex if kind == "c" else float
    convs = [conv] * width
    # (a converter's column: through usecols when given, an unselected one unused, as NumPy's)
    for c, f in (converters or {}).items():
        if usecols:
            if c in cols:
                convs[cols.index(c)] = f
        else:
            # (NumPy reads its converter list first: a column past the row is IndexError's
            # "list index out of range", not the assignment's)
            convs[c]
            convs[c] = f
    out = []
    for fields in kept:
        row = []
        for j, t in enumerate(fields):
            # (as NumPy's converters: the conversion first, so a missing value that
            # converts is that value; one that doesn't is filled, and with
            # loose=False, so is only one of its column's missing values)
            try:
                row.append(convs[j](t))
            except (ValueError, TypeError):
                if not loose and t.strip() not in missings[j]:
                    raise ValueError("Cannot convert string '%s'" % t)
                row.append(fills[j])
        out.append(row)
    # (squeezed only when there are more than ndmin dimensions: one column stays one with ndmin=2)
    a = np.array(out, dtype=dtype)
    if a.ndim > ndmin and 1 in a.shape:
        a = np.squeeze(a)
    if a.ndim < ndmin:
        a = np.atleast_1d(a) if ndmin == 1 else np.atleast_2d(a).T
    return a.T if unpack else a


block = np._keeps_matrix(block, nested=True)  # (blocks of a numpy.matrix give one)
for _f in (block, einsum, genfromtxt, load, loadtxt, save, savetxt):
    _f.__module__ = "numpy"
del _f


# NumPy 2.5.1, lib/_function_base_impl.py (BSD-3-Clause, see NOTICE.md): the signature of a vectorize, and its call.
def _gufunc_signature(signature):
    import re
    text = re.sub(r"\s+", "", signature)
    argument = r"\((?:\w+(?:,\w+)*)?\)"
    if not re.match(f"^{argument}(?:,{argument})*->{argument}(?:,{argument})*$", text):
        raise ValueError(f"not a valid gufunc signature: {text}")
    return [[tuple(re.findall(r"\w+", a)) for a in re.findall(argument, side)] for side in text.split("->")]


def _core_sizes(sizes, arg, dims):
    if arg.ndim < len(dims):
        raise ValueError(f"{arg.ndim}-dimensional argument does not have enough dimensions for all core dimensions {dims!r}")
    for dim, size in zip(dims, arg.shape[arg.ndim - len(dims):]):
        if sizes.setdefault(dim, size) != size:
            raise ValueError(f"inconsistent size for core dimension {dim!r}: {size!r} vs {sizes[dim]!r}")


def _vectorize_signature(func, dims, otypes, args):
    ins, outs = dims
    if len(args) != len(ins):
        raise TypeError(f"wrong number of positional arguments: expected {len(ins)!r}, got {len(args)!r}")
    args = [np.asarray(a) for a in args]
    sizes = {}
    for a, d in zip(args, ins):
        _core_sizes(sizes, a, d)
    shape = np.broadcast_shapes(*[a.shape[:a.ndim - len(d)] for a, d in zip(args, ins)])
    args = [np.broadcast_to(a, shape + tuple(sizes[n] for n in d)) for a, d in zip(args, ins)]
    nout = len(outs)
    outputs = None

    def arrays(dtypes):
        return tuple(np.empty(shape + tuple(sizes[n] for n in d), dtype=t) for d, t in zip(outs, dtypes))
    for index in np.ndindex(*shape):
        results = func(*[a[index] for a in args])
        count = len(results) if isinstance(results, tuple) else 1
        if count != nout:
            raise ValueError(f"wrong number of outputs from pyfunc: expected {nout!r}, got {count!r}")
        if nout == 1:
            results = (results,)
        if outputs is None:
            for r, d in zip(results, outs):
                if d:
                    _core_sizes(sizes, r, d)
            outputs = arrays(otypes or [np.asarray(r).dtype for r in results])
        for o, r in zip(outputs, results):
            o[index] = r
    if outputs is None:  # (not one call)
        if otypes is None:
            raise ValueError("cannot call `vectorize` on size 0 inputs unless `otypes` is set")
        if not all(n in sizes for d in outs for n in d):
            raise ValueError("cannot call `vectorize` with a signature including new output dimensions on size 0 inputs")
        outputs = arrays(otypes)
    return outputs[0] if nout == 1 else outputs


# NumPy 2.5.1, lib/_histograms_impl.py (BSD-3-Clause, see NOTICE.md): the width of a bin by each named rule.
def _hist_sturges(x, range):
    return np.ptp(x) / (np.log2(x.size) + 1.0)


def _hist_sqrt(x, range):
    return np.ptp(x) / np.sqrt(x.size)


def _hist_rice(x, range):
    return np.ptp(x) / (2.0 * x.size ** (1.0 / 3))


def _hist_scott(x, range):
    return (24.0 * np.pi ** 0.5 / x.size) ** (1.0 / 3.0) * np.std(x)


def _hist_fd(x, range):
    q = np.percentile(x, [75, 25])
    return 2.0 * (q[0] - q[1]) * x.size ** (-1.0 / 3.0)


def _hist_auto(x, range):
    return np._builtins.min(np._builtins.max(_hist_fd(x, range), _hist_sqrt(x, range) / 2), _hist_sturges(x, range))


def _hist_doane(x, range):
    n, sigma = x.size, np.std(x)
    if n > 2 and sigma > 0.0:
        g1 = np.mean(((x - np.mean(x)) / sigma) ** 3)
        sg1 = np.sqrt(6.0 * (n - 2) / ((n + 1.0) * (n + 3)))
        return np.ptp(x) / (1.0 + np.log2(n) + np.log2(1.0 + abs(g1) / sg1))
    return 0.0


def _hist_stone(x, range):
    n, span = x.size, np.ptp(x)
    if n <= 1 or span == 0:
        return 0

    def score(count):
        p = np.histogram(x, bins=count, range=range)[0] / n
        return (2 - (n + 1) * p.dot(p)) / (span / count)

    most = np._builtins.max(100, int(np.sqrt(n)))
    best = np._builtins.min(np._builtins.range(1, most + 1), key=score)
    if best == most:
        import warnings
        warnings.warn("The number of bins estimated may be suboptimal.", RuntimeWarning, stacklevel=5)
    return span / best


_HIST_RULES = {"stone": _hist_stone, "auto": _hist_auto, "doane": _hist_doane, "fd": _hist_fd, "rice": _hist_rice,
               "scott": _hist_scott, "sqrt": _hist_sqrt, "sturges": _hist_sturges}


def _histogram_estimate(a, name, range, weights):
    """np.histogram's outer edges and number of bins for a named rule."""
    if name not in _HIST_RULES:
        raise ValueError(f"{name!r} is not a valid estimator for `bins`")
    if weights is not None:
        raise TypeError("Automated estimation of the number of bins is not supported for weighted data")
    lo, hi = np._histogram_range(a, range)
    x = a if range is None else a[(a >= lo) & (a <= hi)]
    if x.size == 0:
        return lo, hi, 1
    # (an integer type's span and differences don't fit it: 127 - (-128) in int8)
    if x.dtype.kind in "iu":
        x = x.astype(np.float64)
    width = _HIST_RULES[name](x, (lo, hi))
    if not width:
        return lo, hi, 1
    if a.dtype.kind in "iu" and width < 1:
        width = 1
    # (of integers, in the unsigned type of their size, which holds it; np.subtract: of two Python floats, a float64)
    dt = np.result_type(lo, hi)
    span = np.dtype("u%d" % dt.itemsize).type(int(hi) - int(lo)) if dt.kind in "iu" else np.subtract(hi, lo)
    return lo, hi, int(np.ceil(span / width))


def _histogram_complex(a, weights, edges):
    """np.histogram's counts for equal bins between complex edges: the order is by the real part, then the imaginary."""
    n = edges.size - 1
    lo, hi = edges[0], edges[-1]
    keep = (a >= lo) & (a <= hi)
    a = a[keep].astype(edges.dtype)
    k = ((a - lo) / (hi - lo) * n).astype(np.int64)
    k[k == n] -= 1
    k[a < edges[k]] -= 1
    k[(a >= edges[k + 1]) & (k != n - 1)] += 1
    if weights is None:
        return np.bincount(k, minlength=n)
    w = weights[keep]
    if w.dtype.kind == "c":
        return (np.bincount(k, w.real, n) + 1j * np.bincount(k, w.imag, n)).astype(w.dtype)
    return np.bincount(k, w, n).astype(w.dtype)


class _TwoOutputs(np.ufunc):
    """A ufunc of two outputs, each computed by another ufunc's loop under this one's name: np.divmod."""

    def __init__(self, name, *ops):
        np.ufunc.__init__(self, name, 2)
        self.nout = 2
        self._parts = [np.ufunc(name, 2, op) for op in ops]

    def __call__(self, *args, out=np._omitted, **kw):
        name = self.__name__
        if not 2 <= len(args) <= 4:
            raise TypeError(f"{name}() takes from 2 to 4 positional arguments but {len(args)} "
                            f"{'was' if len(args) == 1 else 'were'} given")
        args, more = args[:2], args[2:]
        if more:
            if out is not np._omitted:
                raise TypeError("cannot specify 'out' as both a positional and keyword argument")
            out = more + (None,) * (2 - len(more))
        scalar = out is not Ellipsis
        outs = self._pair(out)
        self._keywords(name, kw)
        r = self._ask("__call__", args, outs, kw)
        if r is not np._NOOVR:
            return r
        for o in outs:
            if o is Ellipsis:
                raise TypeError("must use `...` as `out=...` and not per-operand/in a tuple")
            if o is not None and not isinstance(o, np.ndarray):
                raise TypeError("return arrays must be of ArrayType")
            np._out_writeable(o)
        where, casting = kw.pop("where", True), kw.pop("casting", "same_kind")
        subok = np._check_subok(kw.pop("subok", True))
        order = kw.get("order")
        loop, named = self._loop_code(name, kw)
        if casting not in np._CASTINGS:
            raise ValueError(f"casting must be one of 'no', 'equiv', 'safe', 'same_kind', 'unsafe' (got {casting!r})")
        inputs, args = args, np._default_operands(args)
        if loop is None:
            if np._builtins.any(getattr(x, "dtype", None) is not None and x.dtype.kind in "Oc" or type(x) is np._builtins.complex for x in args):
                raise TypeError(f"ufunc '{name}' not supported for the input types, and the inputs could not be safely "
                                "coerced to any supported types according to the casting rule ''safe''")
        else:
            kw["signature"] = (loop,) * 3
            if casting == "unsafe":
                # (objects and complex numbers too: the numbers or the real parts, converted once)
                args = tuple(x.astype(loop) if isinstance(x, (np.ndarray, np.generic)) and x.dtype.kind in "OcU"
                             else np.array(x).astype(loop) if type(x) is np._builtins.complex else x for x in args)
            for k, x in enumerate(args):
                have = np.dtype("F") if type(x) is np._builtins.complex and loop.char == "f" else np.asarray(x).dtype
                # (a Python float is cut to an integer only where signature= names that input's type)
                cut = loop.kind in "iu" and casting != "unsafe" and named[k] is None and isinstance(x, np._builtins.float)
                if cut and named != (None, None):
                    raise TypeError(f"No loop matching the specified signature and casting was found for ufunc {name}")
                if have.kind in "Oc" or cut:
                    raise np._UFuncTypeError(f"Cannot cast ufunc '{name}' input {k} from {have!r} to {loop!r} with casting rule '{casting}'")
        kw.update(casting=casting, subok=False, out=Ellipsis)
        if where is not True:
            # (a copy: the mask may be one of the outputs)
            where = np.array(np._where_mask(None, False if where is None else where, None), dtype=np.bool_)
            kw["where"] = where
        # (NumPy's iterator: the shape of operands, mask and outputs together, no output stretched)
        shapes = [getattr(x, "shape", ()) for x in args] + [o.shape for o in outs if o is not None]
        shape = np._float_out_shape(shapes, None, None if where is True else where)
        for o in outs:
            if o is not None and o.shape != shape:
                raise ValueError(f"non-broadcastable output operand with shape {np._shape_text(o.shape)} doesn't match "
                                 f"the broadcast shape {np._shape_text(shape)}")

        def compute():
            # (both computed, and converted to the outputs' types, before either is stored: an output may be an operand,
            # and a refused conversion leaves both as they were)
            res = [p(*args, **kw) for p in self._parts]
            dt = res[0].dtype
            for k, o in enumerate(outs):
                if o is not None and not np._can_cast_rule(dt, o.dtype, casting):
                    raise np._UFuncTypeError(f"Cannot cast ufunc '{name}' output {2 + k} from {dt!r} to {o.dtype!r} with casting rule '{casting}'")
            for k, o in enumerate(outs):
                if o is not None and o.dtype != dt:
                    r = res[k] if where is True else np._np.where3(where, res[k], np.zeros((), dt), True)
                    res[k] = np.empty(r.shape, o.dtype)
                    np._store(res[k], r, name)
            return dt, res

        (dt, res), held = np._np._fp_catch(compute)
        kinds = {e[0] for e in held} if 0 not in shape else ()
        # (an output that shares an operand's memory is a copy to NumPy, which an error leaves unread)
        kept = [(o, o.copy()) for o in outs if kinds and o is not None and np._builtins.any(
            isinstance(x, np.ndarray) and np._np._fp_overlaps(x, o) for x in args + (where,))]
        got = [None, None]
        # (one array given for both outputs ends with the remainder, but in a float loop of its own dtype with the quotient)
        last = dt.kind == "f" and np._builtins.all(o is None or o.dtype == dt for o in outs)
        for k in ((1, 0) if last else (0, 1)):
            r, o = res[k], outs[k]
            if o is None:
                if r.shape != shape:
                    # (in the order asked for, or that of the output given)
                    like = order.upper() if order else "K"
                    if like in "KA":
                        given = outs[1 - k].flags
                        like = "F" if given.f_contiguous and not given.c_contiguous else "C"
                    r = np.array(np.broadcast_to(r, shape), order=like)
                got[k] = np._ufunc_result(self, inputs, r, subok, scalar, k)
            else:
                np._store(o, r if where is True else np._np.where3(where, r, o, True), name)
                got[k] = o
        try:
            np._np._fp_say([(k, name) for k in ("divide", "over", "under", "invalid") if k in kinds])
        except (FloatingPointError, NameError):
            for o, old in kept:
                o[...] = old
            raise
        return tuple(got)

    def _pair(self, out):
        """out= as the two outputs"""
        if out is np._omitted or out is Ellipsis:
            return None, None
        if not isinstance(out, tuple):
            raise TypeError("'out' must be a tuple of arrays")
        if len(out) != 2:
            raise ValueError("The 'out' tuple must have exactly one entry per ufunc output")
        return out

    def _keywords(self, name, kw):
        """NumPy's refusals of the keywords themselves, before any operand's override is asked"""
        for k in kw:
            if k not in ("where", "casting", "order", "dtype", "subok", "signature", "sig"):
                raise TypeError(f"{name}() got an unexpected keyword argument {k!r}")
        if "sig" in kw:
            if "signature" in kw:
                raise TypeError("cannot specify both 'sig' and 'signature'")
            kw["signature"] = kw.pop("sig")
        if "signature" in kw and "dtype" in kw:
            raise TypeError("cannot specify both 'signature' and 'dtype'")

    def _ask(self, method, args, outs, kw):
        """An operand's, output's or mask's __array_ufunc__ (NEP 13), else np._NOOVR"""
        found = np._overriders(args + outs + ((kw["where"],) if "where" in kw else ()))
        if not found:
            return np._NOOVR
        given = {} if outs[0] is None and outs[1] is None else {"out": outs}
        return np._dispatch(self, method, args, dict(given, **kw), found)

    def _loop_code(self, name, kw):
        """The one type dtype= or signature= names for the whole loop, or None (its loops have one type throughout),
        and what signature= names for the two inputs"""
        if "signature" in kw:
            s = kw.pop("signature")
            if isinstance(s, str):
                left, arrow, right = s.partition("->")
                if not arrow and len(s) == 1:
                    raise TypeError("Use `dtype` or  fill the tuple with more than one 'None'.")
                if not arrow or len(left) != 2 or len(right) != 2:
                    raise ValueError(f"a type-string for {name}, 2 typecode(s) before and 2 after the -> sign")
                s = tuple(left + right)
            elif not isinstance(s, tuple):
                raise TypeError("the signature object to ufunc must be a string or a tuple.")
            elif len(s) == 1:
                raise TypeError("Use `dtype` or  fill the tuple with more than one 'None'.")
            elif len(s) != 4:
                raise ValueError(f"a type-tuple must be specified of length 4 for ufunc '{name}'")
        else:
            s = kw.pop("dtype", None)
            if isinstance(s, tuple):
                # (a pair is one dtype to NumPy too, np.dtype's (dtype, new dtype), whose None is float64)
                if len(s) != 2:
                    raise TypeError(f"Tuple must have size 2, but has size {len(s)}")
                s, new = np.dtype(s[0]), s[1]
                if new is not None and np.dtype(new) != s:
                    raise ValueError("mismatch in size of old and new data-descriptor")
            s = (s,)
        inputs = s[:2] if len(s) == 4 else (None, None)
        named = {np.dtype(c) for c in s if c is not None}
        if not named:
            return None, inputs
        dt = named.pop()
        if named or dt.kind not in "iuf":
            raise TypeError(f"No loop matching the specified signature and casting was found for ufunc {name}")
        return dt, inputs

    def outer(self, a, b, /, *, out=np._omitted, **kw):
        self._keywords(self.__name__, kw)
        r = self._ask("outer", (a, b), self._pair(out), kw)
        if r is not np._NOOVR:
            return r
        a, b = np.asarray(a), np.asarray(b)
        return self(a.reshape(a.shape + (1,) * b.ndim), b, out=out, **kw)

    def reduce(self, *args, **kw):
        raise ValueError("reduce only supported for functions returning a single value")

    def accumulate(self, *args, **kw):
        raise ValueError("accumulate only supported for functions returning a single value")

    def reduceat(self, *args, **kw):
        raise ValueError("reduceat only supported for functions returning a single value")

    def at(self, *args, **kw):
        raise ValueError("Only single output ufuncs supported at this time")


divmod = _TwoOutputs("divmod", "floor_divide", "remainder")


def fix(x, out=None):
    import warnings
    warnings.warn("numpy.fix is deprecated. Use numpy.trunc instead, which is faster and follows the Array API standard.",
                  DeprecationWarning, stacklevel=2)
    return np.trunc(x, out=out)



def copyto(dst, src, casting="same_kind", where=True):
    if isinstance(dst, np.matrix):
        dst = np.asarray(dst)
    if not isinstance(dst, np.ndarray):
        raise TypeError("copyto() argument 1 must be numpy.ndarray, not %s" % type(dst).__name__)
    if casting not in np._CASTINGS:
        raise ValueError("casting must be one of 'no', 'equiv', 'safe', 'same_kind', 'unsafe' (got %r)" % (casting,))
    # (a Python int, float or complex is weak: its kind alone has to fit, but for 'equiv' its own type)
    weak, to = type(src) in (int, float, complex), dst.dtype
    v = np.asarray(src)
    own = np.dtype(type(src)) if weak else v.dtype
    if weak and to.kind in "biufcO" and casting != "unsafe":
        fits = to.kind == "O" or (to == own if casting == "equiv" else np._can_cast_rule(own, to, "same_kind")
                                  or type(src) is int and to.kind == "u")
    else:
        fits = np._can_cast_rule(own, to, casting)
    if not fits:
        raise TypeError("Cannot cast %s from %r to %r according to the rule '%s'" % (
            "scalar" if v.ndim == 0 else "array data", own, dst.dtype, casting))
    if weak and to.kind in "biufc":
        v = np.asarray(src, dtype=to) if type(src) is int and to.kind != "b" else v.astype(to)
    if not dst.flags.writeable:
        raise ValueError("assignment destination is read-only")
    # (one value for several elements is converted once, before any is written)
    if v.ndim == 0 and dst.size > 1 and v.dtype != to and to.kind != "O":
        v = v.astype(to)
    while v.ndim > dst.ndim and v.shape[0] == 1:
        v = v[0]  # (assignment drops the value's leading dimensions of 1)
    if v.ndim > dst.ndim or np.broadcast_shapes(v.shape, dst.shape) != dst.shape:
        raise ValueError("could not broadcast input array from shape %s into shape %s"
                         % (np._shape_text(v.shape), np._shape_text(dst.shape)))
    if where is True:
        dst[...] = v
        return
    m = np._where_mask(None, where, None)
    if np.broadcast_shapes(m.shape, dst.shape) != dst.shape:
        raise ValueError("could not broadcast where mask from shape %s into shape %s" % (np._shape_text(m.shape), np._shape_text(dst.shape)))
    m = np.broadcast_to(m, dst.shape)
    # (only the elements chosen are cast)
    if dst.ndim == 0:
        if m:
            dst[...] = v
    else:
        dst[m] = np.broadcast_to(v, dst.shape)[m]


fix.__module__ = copyto.__module__ = "numpy"
