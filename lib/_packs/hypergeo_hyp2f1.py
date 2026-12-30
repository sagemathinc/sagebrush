"""The kernel of scipy.special.hyp2f1 (engine/algo-hypergeo-hyp2f1): a complex x, and the real rows that the runtime's own
kernel (src/runtime/hyp2f1.ts) gives up on.  A value has an error below 0.51 of its last place, or is refused."""

import numpy as np
import _algos


def values(a, b, c, x, y=None):
    """F(a, b; c; x + iy), or for a real x without y: float64 columns of one length, C-contiguous.

    The values (complex128 with y), and the index of the first row whose value can't be had in the engine's arithmetic, or
    None.  How long a row takes has no limit: one that needs more than a pass allows goes into the next, which may do 8 times
    as much, and only its precision needs memory (at most 2^24 bits)."""
    cols = [a, b, c, x] + ([] if y is None else [y])
    out = np.empty(x.size, dtype=np.float64 if y is None else np.complex128)
    rows, k, never = None, 0, []
    while True:
        re, im, ended = _algos.call("hypergeo", "hyp2f1", cols if y is not None else cols + [None], (y is None, k))
        # (set apart: re + 1j * im would make nan of an infinite part)
        part = re if y is None else np.empty(re.size, dtype=np.complex128)
        if y is not None:
            part.real, part.imag = re, im
        if rows is None:
            out[:] = part
            rows = np.arange(x.size)
        else:
            out[rows] = part
        never.extend(rows[ended == 1].tolist())
        more = ended == 2
        # (a row without a value refuses the whole call: nothing is gained by finishing the others)
        if never or not more.any():
            return out, min(never, default=None)
        rows, cols, k = rows[more], [col[more] for col in cols], k + 1


def real(cols, quick, first):
    """The real values where the kernel `quick`, which returns the index of the first row it gives up on in place of the
    values, has given up on row `first`: its values, and this kernel's for the rows it gives up on.  (values, bad) as above."""
    a, b, c, x = cols
    out, hard, start = np.empty(x.size, dtype=x.dtype), [], 0
    while start < x.size:
        if first is None:  # (short pieces, copied: the kernel takes whole arrays only, and each try makes its result anew)
            got = quick(*[col[start:start + 4096].copy() for col in cols])
            if not isinstance(got, int):
                out[start:start + 4096] = got
                start += 4096
                continue
            first = start + got
        if first > start:
            for i in range(start, first, 4096):
                stop = min(i + 4096, first)
                out[i:stop] = quick(*[col[i:stop].copy() for col in cols])
        hard.append(first)
        start, first = first + 1, None
    y, bad = values(*[col[hard].astype(np.float64) for col in cols])
    with np.errstate(all="ignore"):
        out[hard] = y
    return out, None if bad is None else hard[bad]
