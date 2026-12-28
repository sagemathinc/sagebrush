"""np.einsum and np.einsum_path, loaded at the first use of one of them.

The parsers, the search for a path and the contraction of two operands are NumPy 2.5.1's (numpy/_core/einsumfunc.py and
numpy/_core/src/multiarray/einsum.cpp, BSD-3-Clause, see NOTICE.md)."""
import itertools
import operator

import numpy as np

_builtins, _np = np._builtins, np._np
_SYMBOLS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"


# ------------------------------------------------------------------ the plain einsum (NumPy's C function)

def _axis_letters(item):
    # (one operand's axes, or the output's, given as a list: its letters, "..." for an Ellipsis)
    if not hasattr(item, "__iter__"):
        raise TypeError("the subscripts for each operand must be a list or a tuple")
    out = []
    for s in item:
        if s is Ellipsis:
            if "..." in out:
                raise ValueError("each subscripts list may have only one ellipsis")
            out.append("...")
            continue
        try:
            s = None if isinstance(s, (_builtins.bool, np.bool_)) else operator.index(s)
        except TypeError:
            s = None
        if s is None or not -2 ** 63 <= s < 2 ** 63:
            raise TypeError("each subscript must be either an integer or an ellipsis")
        if not 0 <= s < 52:
            raise ValueError("subscript is not within the valid range [0, 52)")
        out.append(_SYMBOLS[s])
    return "".join(out)


def _given(args):
    # (the subscripts, a string, and the operands, from either form of the arguments)
    if not args:
        raise ValueError("must specify the einstein sum subscripts string and at least one operand, or at least one operand "
                         "and its corresponding subscripts list")
    if isinstance(args[0], (str, bytes)):
        # (a str's own characters, whatever its class's methods say)
        text = str.encode(args[0], "ascii").decode("ascii") if isinstance(args[0], str) else bytes.decode(args[0], "latin-1")
        if len(args) == 1:
            raise ValueError("must specify the einstein sum subscripts string and at least one operand")
        ops = args[1:]
    else:
        n = len(args) // 2
        if not n:
            raise ValueError("must provide at least an operand and a subscripts list to einsum")
        terms = []
        ops = args[:2 * n:2]
        if n < 64:
            ops = [np.asarray(o) for o in ops]
            terms = [_axis_letters(x) for x in args[1:2 * n:2]]
        text = ",".join(terms) + ("->" + _axis_letters(args[-1]) if len(args) % 2 else "")
    if len(ops) >= 64:
        raise ValueError("too many operands")
    return text, [np.asarray(o) for o in ops]


def _labels(text, where, ndim, info):
    # (one operand's or the output's letters, its spaces dropped, and the place of its ellipsis or None)
    spec, dots, i = "", None, 0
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
            if dots is not None or text[i:i + 3] != "...":
                raise ValueError("einstein sum subscripts string contains a '.' that is not part of an ellipsis "
                                 "('...') in %s" % where)
            dots = len(spec)
            i += 2
        elif c != " ":
            if not c.isascii():  # (a byte past ASCII: CPython's own error for the message's character)
                raise OverflowError("character argument not in range(0x110000)")
            raise ValueError("invalid subscript '%s' in einstein sum subscripts string, subscripts must be letters" % c)
        i += 1
    return spec, dots


def _parse(text, ops):
    # (NumPy's C reader, PyArray_EinsteinSum: the operands' subscripts one after the other, for each the operand count,
    # then its characters in order against its dimensions; then the output's. The string ends at a NUL, as a C string.
    # An axis an ellipsis stands for is a digit's character or one after it, the last axis the same in every operand)
    text = text.partition("\0")[0]
    seen, terms, pos = set(), [], 0
    for k, op in enumerate(ops):
        end = pos
        while end < len(text) and text[end] not in ",-":
            end += 1
        if k == len(ops) - 1 and text[end:end + 1] == ",":
            raise ValueError("more operands provided to einstein sum function than specified in the subscripts string")
        if k < len(ops) - 1 and text[end:end + 1] != ",":
            raise ValueError("fewer operands provided to einstein sum function than specified in the subscripts string")
        spec, dots = _labels(text[pos:end], "operand %d" % k, op.ndim, k)
        if dots is None and len(spec) != op.ndim:
            raise ValueError("operand has more dimensions than subscripts given in einstein sum, but no '...' "
                             "ellipsis provided to broadcast the extra dimensions.")
        seen.update(spec)
        terms.append((spec, dots, op.ndim - len(spec)))
        pos = end + 1 if k < len(ops) - 1 else end
    wide = _builtins.max(n for _, _, n in terms)
    extra = "".join(chr(0xE000 + i) for i in range(wide))
    ins = [spec if not n else spec[:dots] + extra[wide - n:] + spec[dots:] for spec, dots, n in terms]
    rest = text[pos:]
    if rest == "":
        letters = "".join(spec for spec, _, _ in terms)
        return ins, extra + "".join(sorted(c for c in set(letters) if letters.count(c) == 1))
    if rest[:2] != "->":
        raise ValueError("einstein sum subscript string does not contain proper '->' output specified")
    out, dots = _labels(rest[2:], "the output", None, seen)
    if dots is None:
        if wide:
            raise ValueError("output has more dimensions than subscripts given in einstein sum, but no '...' ellipsis "
                             "provided to broadcast the extra dimensions.")
        return ins, out
    return ins, out[:dots] + extra + out[dots:]


def _remapped(ins, out, ops, target):
    # (the shapes as the iterator's axes have them: the output's letters, then the summed ones, in order)
    axes = out + "".join(sorted(set("".join(ins)) - set(out)))
    text = ""
    for spec, op in zip(ins + [out], ops + ([] if target is None else [target])):
        to = [str(op.shape[spec.index(c)]) if c in spec else "newaxis" for c in axes]
        while to and to[0] == "newaxis":
            del to[0]
        text += "%s->(%s) " % (np._shape_text(op.shape), ",".join(to) + ("," if len(axes) == 1 else ""))
    return text


def _flipped(ins, res, ops, out):
    # (into a given array, NumPy's iterator runs an axis whose strides are all negative the other way: the operands and the
    # array reversed over it)
    for c in sorted(set("".join(ins))):
        over = [(k, spec.index(c)) for k, spec in enumerate(ins + [res]) if c in spec]
        steps = [a.strides[i] for a, i in ((([*ops, out])[k], i) for k, i in over) if a.shape[i] != 1]
        if steps and _builtins.max(steps) <= 0 and _builtins.min(steps) < 0:
            for k, i in over:
                turned = (slice(None),) * i + (slice(None, None, -1),)
                if k < len(ops):
                    ops[k] = ops[k][turned]
                else:
                    out = out[turned]
    return ops, out


def _plain(args, out=None, dtype=None, order="K", casting="safe"):
    """einsum(*args) as one sum over all the letters"""
    text, ops = _given(args)
    if out is not None and not isinstance(out, np.ndarray):
        raise TypeError("keyword parameter out must be an array for einsum")
    dtype = None if dtype is None else np.dtype(dtype)
    order, casting = _order(order), _casting(casting)
    ins, res = _parse(text, ops)
    if out is not None and out.ndim != len(res):
        raise ValueError("out parameter does not have the correct number of dimensions, has %d but should have %d"
                         % (out.ndim, len(res)))
    # (a repeated index in one operand, 'ii->i' or 'iij->j': that operand's diagonal over it, as
    # NumPy's.  The lengths are checked first, axis by axis, each repeat against the index's first axis, with NumPy's
    # message, which names a lone operand that is only viewed)
    lone_view = len(ops) == 1 and out is None and set(res) == set(ins[0])
    for k, spec in enumerate(ins):
        op = ops[k]
        for j, c in enumerate(spec):
            i = spec.index(c)
            if i < j and op.shape[i] != op.shape[j]:
                raise ValueError("dimensions in %s for collapsing index '%s' don't match (%d != %d)"
                                 % ("single operand" if lone_view else "operand %d" % k, c, op.shape[i], op.shape[j]))
        while len(set(spec)) != len(spec):
            c = next(c for c in spec if spec.count(c) > 1)
            i = spec.index(c)
            j = spec.index(c, i + 1)
            # (a view of the diagonal, as NumPy's, for every dtype: a lone operand's result left a view of it, writes
            # going through, read-only where it is; where letters are summed or operands multiplied, the sums run
            # over the view's strides, as NumPy's)
            op = np.moveaxis(_np.diagonal_view(op, i, j), -1, i)
            spec = spec[:j] + spec[j + 1:]
        ins[k], ops[k] = spec, op
    if lone_view:
        r = np.transpose(ops[0], [ins[0].index(c) for c in res])
        return r if res else r[()]
    # (each index's length across the operands, a length 1 broadcasting, as NumPy's; else its error)
    dims = {}
    for spec, op in zip(ins, ops):
        for c, n in zip(spec, op.shape):
            if dims.get(c, 1) == 1:
                dims[c] = n
            elif n != 1 and n != dims[c]:
                raise ValueError("operands could not be broadcast together with remapped shapes "
                                 "[original->remapped]: %s" % _remapped(ins, res, ops, out))
    shape = tuple(dims[c] for c in res)
    if out is not None:
        for k, (n, m) in reversed(list(enumerate(zip(shape, out.shape)))):
            if m == 1 != n and _builtins.all(a == b or 1 in (a, b) for a, b in zip(shape, out.shape)):
                raise ValueError("output operand requires a reduction along dimension %d, but the reduction is not enabled. "
                                 "The dimension size of 1 does not match the expected output shape." % k)
        if _builtins.any(n not in (1, m) for n, m in zip(shape, out.shape)):
            raise ValueError("operands could not be broadcast together with remapped shapes "
                             "[original->remapped]: %s" % _remapped(ins, res, ops, out))
        if not out.flags.writeable:
            raise ValueError("operand array with iterator write flag set is read-only")
    # (the products and sums in the operands' common dtype, out's too, as NumPy's: a bool or narrow integer is not
    # widened; strings are not numbers. An array given for the result is read too, though it starts at zeros)
    read = ops if out is None else ops + [out]
    common = dtype if dtype is not None else np.result_type(*read)
    for k, op in enumerate(read):
        if op.dtype != common and not np._can_cast_rule(op.dtype, common, casting):
            raise TypeError("Iterator operand %d dtype could not be cast from %r to %r according to the rule '%s'"
                            % (k, op.dtype, common, casting))
    if out is not None and not np._can_cast_rule(common, out.dtype, casting):
        raise TypeError("Iterator requested dtype could not be cast from %r to %r, the operand %d dtype, according to "
                        "the rule '%s'" % (common, out.dtype, len(ops), casting))
    if common.kind not in "biufcO":
        raise TypeError("invalid data type for einsum")
    numeric = common.kind != "O"
    if numeric and not common.isnative:
        common = np.dtype(common.char)  # (NumPy adds the numbers with their bytes in the wrong order)
    # (objects and strings, and complex numbers for a real sum, are converted first; the other numbers as they are read)
    ops = [op if op.dtype.kind in ("biufc" if common.kind == "c" else "biuf") and numeric or op.dtype == common else op.astype(common)
           for op in ops]
    target = out
    if out is not None and order == "K":
        ops, target = _flipped(ins, res, ops, out)
    letters = sorted(dims)
    eq = ",".join(ins) + "->" + res
    if numeric and _builtins.any(op.size == 0 for op in ops):
        # (an operand with no elements: the result is empty, or zeros where the empty letters are summed, made at its
        # size, laid out as NumPy's einsum allocates its output; nothing is cast or multiplied)
        return _into(out, target, _np.einsum_zeros(ops, eq, common, order, target))
    # (float and complex: NumPy's sums of products, in its iterator's order and its kernels' (einsum_sop); the result
    # laid out as NumPy allocates it)
    if common.kind in "fc":
        return _into(out, target, _np.einsum_sop(ops, eq, common, order, target))
    acc = None
    for spec, op in zip(ins, ops):
        if numeric and op.dtype != common:
            op = op.astype(common)
        o = np.transpose(op, [spec.index(c) for c in letters if c in spec])
        o = o.reshape([o.shape[[c for c in letters if c in spec].index(c)] if c in spec else 1 for c in letters])
        acc = o if acc is None else acc * o
    summed = tuple(i for i, c in enumerate(letters) if c not in res)
    if summed:
        acc = np.broadcast_to(acc, tuple(dims[c] for c in letters))
    if numeric:
        r = np._sum0(acc, axis=summed, dtype=common) if summed else acc
    else:
        # (objects are added to the number 0)
        r = np.add.reduce(acc, axis=summed, initial=0) if summed else 0 + acc
    if not numeric and not isinstance(r, np.ndarray):
        return _into(out, target, r)  # (one object: itself)
    r = np.asarray(r)
    remaining = [c for c in letters if c in res]
    if remaining:
        r = np.transpose(r, [remaining.index(c) for c in res])
    # (a fresh array owning its data, laid out as NumPy's einsum allocates it)
    r = _np.einsum_laid(r, ops, eq, order, target) if numeric else _laid(r, ops, eq, order, target)
    if r.base is not None and numeric:
        r = _np.copy_k(r)
    return _into(out, target, r if r.ndim else r[()])


def _laid(r, ops, eq, order="K", out=None):
    # (_np.einsum_laid of objects)
    if r.ndim < 2:
        return r
    axes = _np.einsum_axes(ops, eq, order, out)
    return np.transpose(np.array(np.transpose(r, axes), order="C"), [axes.index(k) for k in range(r.ndim)])


def _into(out, target, r):
    # (target: out, some of its axes perhaps reversed)
    if out is None:
        return r
    target[...] = r if out.dtype.kind == "O" or not hasattr(r, "astype") else r.astype(out.dtype)
    return out


def _word(name, x):
    # (a keyword's word, a str or bytes)
    if isinstance(x, bytes):
        return x.decode("latin-1")
    if not isinstance(x, str):
        raise TypeError("%s must be str, not %s" % (name, type(x).__name__))
    return x


def _casting(casting):
    word = _word("casting", casting)
    if word not in np._CASTINGS:
        raise ValueError("casting must be one of 'no', 'equiv', 'safe', 'same_kind', 'unsafe' (got %r)" % (casting,))
    return word


def _order(order):
    if order is None:
        return "K"
    word = _word("order", order)
    if word.upper() not in ("C", "F", "A", "K"):
        raise ValueError("order must be one of 'C', 'F', 'A', or 'K' (got %r)" % (order,))
    return word.upper()


# ------------------------------------------------------------------ the path of contractions

def _size(letters, sizes):
    n = 1
    for c in letters:
        n *= sizes[c]
    return n


def _flop_count(contracted, inner, terms, sizes):
    return _size(contracted, sizes) * (_builtins.max(1, terms - 1) + (1 if inner else 0))


def _find_contraction(positions, input_sets, output_set):
    contracted, remain, remaining = set(), set(output_set), []
    for i, s in enumerate(input_sets):
        if i in positions:
            contracted |= s
        else:
            remaining.append(s)
            remain |= s
    new = remain & contracted
    remaining.append(new)
    return new, remaining, contracted - new, contracted


def _optimal_path(input_sets, output_set, sizes, limit):
    n = len(input_sets)
    full = [(0, [], input_sets)]
    for it in range(n - 1):
        results = []
        for cost, positions, remaining in full:
            for con in itertools.combinations(range(n - it), 2):
                new, sets, removed, contracted = _find_contraction(con, remaining, output_set)
                if _size(new, sizes) > limit:
                    continue
                results.append((cost + _flop_count(contracted, removed, len(con), sizes), positions + [con], sets))
        if not results:
            return _builtins.min(full, key=lambda x: x[0])[1] + [tuple(range(n - it))]
        full = results
    return _builtins.min(full, key=lambda x: x[0])[1]


def _greedy_path(input_sets, output_set, sizes, limit):
    n = len(input_sets)
    if n < 3:
        return [tuple(range(n))]
    _, _, removed, contracted = _find_contraction(range(n), input_sets, output_set)
    naive = _flop_count(contracted, removed, n, sizes)

    def possible(positions):
        new, sets, removed, contracted = _find_contraction(positions, input_sets, output_set)
        size = _size(new, sizes)
        if size > limit:
            return
        cost = _flop_count(contracted, removed, len(positions), sizes)
        if path_cost + cost <= naive:
            gone = _builtins.sum(_size(input_sets[p], sizes) for p in positions) - size
            known.append([(-gone, cost), positions, sets])

    pairs = itertools.combinations(range(n), 2)
    known, path, path_cost = [], [], 0
    for _ in range(n - 1):
        for pos in pairs:
            if not input_sets[pos[0]].isdisjoint(input_sets[pos[1]]):
                possible(pos)
        if not known:
            for pos in itertools.combinations(range(len(input_sets)), 2):
                possible(pos)
            if not known:
                path.append(tuple(range(len(input_sets))))
                break
        best = _builtins.min(known, key=lambda x: x[0])
        bx, by = best[1]
        moved = []
        for cost, (x, y), sets in known:
            if x in best[1] or y in best[1]:
                continue
            del sets[by - int(by > x) - int(by > y)]
            del sets[bx - int(bx > x) - int(bx > y)]
            sets.insert(-1, best[2][-1])
            moved.append((cost, (x - int(x > bx) - int(x > by), y - int(y > bx) - int(y > by)), sets))
        known = moved
        input_sets = best[2]
        last = len(input_sets) - 1
        pairs = ((i, last) for i in range(last))
        path.append(best[1])
        path_cost += best[0][1]
    return path


def _list_letters(item):
    text = ""
    for s in item:
        if s is Ellipsis:
            text += "..."
        else:
            try:
                s = operator.index(s)
            except TypeError as e:
                raise TypeError("For this input type lists must contain either int or Ellipsis") from e
            text += _SYMBOLS[s]
    return text


def _once(letters):
    for c in sorted(set(letters)):
        if c not in _SYMBOLS:
            raise ValueError(f"Character {c} is not a valid symbol.")
    return "".join(c for c in sorted(set(letters)) if letters.count(c) == 1)


def _path_input(args):
    # (the operands' letters, the output's and the operands, an ellipsis's axes given letters that aren't used)
    if not args:
        raise ValueError("No input operands")
    if isinstance(args[0], str):
        text = args[0].replace(" ", "")
        ops = [np.asanyarray(v) for v in args[1:]]
        for c in text:
            if c not in ".,->" and c not in _SYMBOLS:
                raise ValueError(f"Character {c} is not a valid symbol.")
    else:
        n = len(args) // 2
        ops = [np.asanyarray(v) for v in args[:2 * n:2]]
        text = ",".join([_list_letters(x) for x in args[1:2 * n:2]])
        if len(args) % 2:
            text += "->" + _list_letters(args[-1])
    if ("-" in text or ">" in text) and not text.count("-") == text.count(">") == text.count("->") == 1:
        raise ValueError("Subscripts can only contain one '->'.")
    ins, arrow, out = text.partition("->")
    if "." in text:
        free = "".join(c for c in _SYMBOLS if c not in text)
        terms, longest = ins.split(","), 0
        for k, spec in enumerate(terms):
            if "." in spec:
                if spec.count(".") != 3 or spec.count("...") != 1:
                    raise ValueError("Invalid Ellipses.")
                n = 0 if ops[k].shape == () else ops[k].ndim - (len(spec) - 3)
                longest = _builtins.max(longest, n)
                if n < 0:
                    raise ValueError("Ellipses lengths do not match.")
                terms[k] = spec.replace("...", free[-n:] if n else "")
        ins = ",".join(terms)
        extra = free[-longest:] if longest else ""
        if arrow:
            out = out.replace("...", extra)
        else:
            out = extra + "".join(sorted(set(_once(ins.replace(",", ""))) - set(extra)))
    elif not arrow:
        out = _once(ins.replace(",", ""))
    for c in out:
        if out.count(c) != 1:
            raise ValueError(f"Output character {c} appeared more than once in the output.")
        if c not in ins:
            raise ValueError(f"Output character {c} did not appear in the input")
    if len(ins.split(",")) != len(ops):
        raise ValueError("Number of einsum subscripts must be equal to the number of operands.")
    return ins, out, ops


def einsum_path(*operands, optimize="greedy", einsum_call=False):
    how, limit = optimize, None
    if how is True:
        how = "greedy"
    if how is None:
        how = False
    explicit = False
    if how is False or isinstance(how, str):
        pass
    elif len(how) and how[0] == "einsum_path":
        explicit = True
    elif len(how) == 2 and isinstance(how[0], str) and isinstance(how[1], (int, float)) and not isinstance(how[1], np.integer):
        limit, how = int(how[1]), how[0]
    else:
        raise TypeError(f"Did not understand the path: {how}")
    ins, out, ops = _path_input(operands)
    terms, count = ins.split(","), len(ops)
    sets, output_set, indices = [set(t) for t in terms], set(out), set(ins.replace(",", ""))
    sizes = {}
    for k, term in enumerate(terms):
        shape = ops[k].shape
        if len(shape) != len(term):
            raise ValueError(f"Einstein sum subscript {ins[k]} does not contain the correct number of indices for operand {k}.")
        for c, n in zip(term, shape):
            if sizes.get(c, 1) == 1:
                sizes[c] = n
            elif n not in (1, sizes[c]):
                raise ValueError(f"Size of label {c!r} for operand {k} ({sizes[c]}) does not match previous terms ({n}).")
    if limit is None:
        limit = _builtins.max(_size(t, sizes) for t in terms + [out])
    if explicit:
        path = how[1:]
    elif how is False or count < 3 or indices == output_set:
        path = [tuple(range(count))]
    elif how == "greedy":
        path = _greedy_path(sets, output_set, sizes, limit)
    elif how == "optimal":
        path = _optimal_path(sets, output_set, sizes, limit)
    else:
        raise KeyError("Path name %s not found", how)
    costs, scales, spaces, steps = [], [], [], []
    for num, positions in enumerate(path):
        positions = tuple(sorted(positions, reverse=True))
        new, sets, removed, contracted = _find_contraction(positions, sets, output_set)
        costs.append(_flop_count(contracted, removed, len(positions), sizes))
        scales.append(len(contracted))
        spaces.append(_size(new, sizes))
        taken = [terms.pop(x) for x in positions]
        made = out if num == len(path) - 1 else "".join(sorted(new, key=lambda c: (sizes[c], c)))
        terms.append(made)
        steps.append((positions, ",".join(taken) + "->" + made, terms[:]))
    if len(terms) != 1:
        raise RuntimeError(f"Invalid einsum_path is specified: {len(terms) - 1} more operands has to be contracted.")
    if einsum_call:
        return ops, steps
    inner = _builtins.sum(len(set(t)) for t in ins.split(",")) - len(indices) > 0
    naive, best = _flop_count(indices, inner, count, sizes), _builtins.sum(costs) + 1
    line = "-" * 74
    text = [f"  Complete contraction:  {ins}->{out}", f"         Naive scaling:  {len(indices)}",
            f"     Optimized scaling:  {_builtins.max(scales)}", f"      Naive FLOP count:  {naive:.3e}",
            f"  Optimized FLOP count:  {best:.3e}", f"   Theoretical speedup:  {naive / best:3.3f}",
            f"  Largest intermediate:  {_builtins.max(spaces):.3e} elements", line,
            f"{'scaling':>6} {'current':>24} {'remaining':>40}", line]
    for scale, (_, eq, left) in zip(scales, steps):
        text.append(f"{scale:4d}    {eq:>24} {','.join(left) + '->' + out:>40}")
    return ["einsum_path"] + path, "\n".join(text)


def einsum(*operands, out=None, optimize=False, **kwargs):
    for k in kwargs:
        if k not in ("dtype", "order", "casting"):
            raise TypeError(f"einsum() got an unexpected keyword argument {k!r}" if optimize is False else
                            f"Did not understand the following kwargs: {[k for k in kwargs if k not in ('dtype', 'order', 'casting')]}")
    if optimize is False:
        return _plain(operands, out, **kwargs)
    ops, steps = einsum_path(*operands, optimize=optimize, einsum_call=True)
    if not steps:
        return _plain(operands, out, **kwargs)  # (a path of no steps, for one operand)
    # (a numpy.matrix is computed with as its array: NumPy's steps reshape it, which a matrix doesn't let them. mats: whether
    # the result of a step is a matrix in NumPy)
    mats = [isinstance(op, np._matrix_type) for op in ops]
    ops = [np.asarray(op) for op in ops]
    for num, (positions, eq, _) in enumerate(steps):
        taken, kept = [ops.pop(x) for x in positions], [mats.pop(x) for x in positions]
        if out is not None and num == len(steps) - 1:
            kwargs["out"] = out
        if len(taken) == 2:
            r, mat = _contract(eq, *taken, kept, **kwargs)
        else:
            r, mat = _plain((eq, *taken), **kwargs), False
        ops.append(r if isinstance(r, np.ndarray) else np.asarray(r) if isinstance(r, np.generic) else np._object0(r))
        mats.append(mat)
    return out if out is not None else np.asmatrix(r) if mat and np.ndim(r) <= 2 else r


def _contract(eq, a, b, mats, out=None, order="K", dtype=None, casting="same_kind"):
    # (NumPy's bmm_einsum and _parse_eq_to_batch_matmul: a two-operand contraction as a matmul of the operands each made
    # 3-D or 2-D (each first given its diagonals, sums and transpose by a one-operand einsum), the product reshaped and
    # transposed to the output; with no letter contracted, a broadcast multiply. The result, and whether NumPy's is a
    # numpy.matrix)
    lhs, res = eq.split("->")
    a_term, b_term = lhs.split(",")
    sizes, singletons, left, right = {}, set(), {}, {}
    for c, n in zip(a_term, a.shape):
        if n == 1:
            singletons.add(c)
            continue
        if sizes.setdefault(c, n) != n:
            raise ValueError(f"Index {c} has mismatched sizes {sizes[c]} and {n}.")
        left[c] = True
    for c, n in zip(b_term, b.shape):
        if n == 1:
            if c not in left:
                singletons.add(c)
            continue
        singletons.discard(c)
        if sizes.setdefault(c, n) != n:
            raise ValueError(f"Index {c} has mismatched sizes {sizes[c]} and {n}.")
        right[c] = True
    bat, con, a_keep, b_keep = [], [], [], []
    for c in left:
        if right.pop(c, False):
            (bat if c in res else con).append(c)
        elif c in res:
            a_keep.append(c)
    b_keep = [c for c in right if c in res]
    order = "K" if order is None else order.upper()
    if order != "K" and order != "A" and order not in "CF":
        raise ValueError(f"ValueError: order must be one of 'C', 'F', 'A', or 'K' (got '{order}')")
    layout = None if order == "K" else order if order != "A" else "F" if a.flags.f_contiguous and b.flags.f_contiguous else "C"
    casting = _casting(casting)

    def as_objects(a, b, ufunc):
        # (objects: the operands made objects, then the ordinary product. Only now: a letter of one operand alone is
        # summed before, in that operand's own type)
        if "O" not in (a.dtype.kind, b.dtype.kind) if dtype is None else np.dtype(dtype).kind != "O":
            return a, b, dtype, False
        for k, x in enumerate((a, b)):
            if not np._can_cast_rule(x.dtype, np.dtype(object), casting):
                raise np._UFuncTypeError(f"Cannot cast ufunc '{ufunc}' input {k} from {x.dtype!r} to {np.dtype(object)!r} with casting rule '{casting}'")
        return a.astype(object), b.astype(object), None, True

    def arranged(x, term, wanted, mat):
        # (a step of its own, of one operand, gives an array)
        return (x, mat) if term == wanted else (_plain((term + "->" + wanted, x)), False)

    if not con:
        shape_a = [a.shape[a_term.index(c)] if c in a_term else 1 for c in res]
        shape_b = [b.shape[b_term.index(c)] if c in b_term else 1 for c in res]
        a, ma = arranged(a, a_term, "".join(c for c in res if c in a_term), mats[0])
        b, mb = arranged(b, b_term, "".join(c for c in res if c in b_term), mats[1])
        a, b, dtype, objects = as_objects(np.reshape(a, shape_a), np.reshape(b, shape_b), "multiply")
        # (a ufunc's 0-d result is a scalar; the product laid out as NumPy's multiply allocates it, order 'K': its axes
        # in the iterator's order over the two operands' strides)
        how = {} if dtype is None else {"dtype": dtype}
        if layout is not None:
            how["order"] = layout
        if casting != "same_kind":
            how["casting"] = casting
        r = np.multiply(a, b, out=out, **how)
        if out is not None or np.ndim(r) < 2:
            return r, ma or mb
        eq = res + "," + res + "->" + res
        return (_laid(r, [a, b], eq, layout or "K") if objects else r if layout is not None else _np.einsum_laid(r, [a, b], eq)), ma or mb
    singletons = [c for c in res if c in singletons]
    a, ma = arranged(a, a_term, "".join(bat + a_keep + con), mats[0])
    b, mb = arranged(b, b_term, "".join(bat + con + b_keep), mats[1])
    mat = ma or mb
    a, b, dtype, objects = as_objects(a, b, "matmul")
    lgroups, rgroups, ogroups = ((bat, a_keep, con), (bat, con, b_keep), (bat, a_keep, b_keep)) if bat else \
        ((a_keep, con), (con, b_keep), (a_keep, b_keep))
    if _builtins.any(len(g) != 1 for g in lgroups):
        a = np.reshape(a, tuple(_size(g, sizes) for g in lgroups))
    if _builtins.any(len(g) != 1 for g in rgroups):
        b = np.reshape(b, tuple(_size(g, sizes) for g in rgroups))
    reshaped = _builtins.any(len(g) != 1 for g in ogroups) or singletons
    produced = "".join(singletons + bat + a_keep + b_keep)
    direct = not reshaped and produced == res
    if dtype is None and casting == "same_kind" and "c" in (a.dtype.kind, b.dtype.kind) and not objects and \
            (a.shape[-2] == 1) != (b.shape[-1] == 1) and a.shape[-1] == b.shape[-2] and \
            (out is None or not direct or out.shape == (*a.shape[:-1], b.shape[-1])):
        # (complex numbers, a matrix times a vector: OpenBLAS's zgemv and cgemv, which matmul doesn't follow yet, add
        # whole products, not the real products apart; so do these sums)
        with np.errstate(all="ignore"):
            ab = np._sum0(a * np.swapaxes(b, -1, -2), axis=(-1,), dtype=np.result_type(a, b))
        ab = ab[..., None, :] if a.shape[-2] == 1 else ab[..., None]
        if np._fp_watch:
            np._np._fp_products("matmul", a, b)
    elif objects or dtype is None and casting == "same_kind":
        if direct and out is not None and not objects:
            return np.matmul(a, b, out=out), mat
        ab = np.matmul(a, b)
    else:
        ab = np.matmul(a, b, dtype=dtype, casting=casting)
    if reshaped:
        ab = np.reshape(ab, (1,) * len(singletons) + tuple(sizes[c] for g in ogroups for c in g))
    if produced != res:
        ab = np.asarray(ab).transpose(tuple(produced.index(c) for c in res))
    if out is not None:
        if direct and not np._can_cast_rule(ab.dtype, out.dtype, casting):
            raise np._UFuncTypeError(f"Cannot cast ufunc 'matmul' output from {ab.dtype!r} to {out.dtype!r} with casting rule '{casting}'")
        out[...] = ab
        return out, mat
    return (ab if layout is None else np.asanyarray(ab, order=layout)), mat


for _f in (einsum, einsum_path):
    _f.__module__ = "numpy"
