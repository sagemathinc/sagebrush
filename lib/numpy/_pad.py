"""np.pad in all its modes, after NumPy 2.5.1's lib/_arraypad_impl.py (BSD-3-Clause, see NOTICE.md): the array of the
final shape with the original in its place, whose new parts are then written axis by axis, from what is there already.
numpy.__getattr__ imports this module at the first use of np.pad (numpy._on_demand's way); its __module__ is "numpy"."""
import numpy as np


def _pad_constants(values, ndim, dt):
    """np.pad's (before, after) constants for each axis, for an array of dtype dt. NumPy assigns one or two of them as
    its own scalars, more as Python's; an int64 or uint64 array can't hold integers past 2**53 here, so those are worked
    out as Python's, in the dtype NumPy gives them together; refused (None) for an array of integers. And what makes a
    constant a value of the array at its assignment, if that isn't the assignment itself"""
    try:
        x = np.asarray(values)
        kind = None
        if dt.kind == "b" and not (x.dtype.kind == "O" and any(
                isinstance(v, (list, tuple, np.ndarray)) for v in x.ravel().tolist())):
            # (its truth, whatever its size; an item that is a sequence is written as one, which its length may not fit)
            x = x.astype(bool)
    except NotImplementedError:
        if dt.kind in "iu":
            return None, None
        if isinstance(values, np.generic):
            items, shape = [values], ()
        else:
            x = np.asarray(values, dtype=object)
            items, shape = x.ravel().tolist(), x.shape

        def found(v):
            if isinstance(v, bool):
                return np.bool_
            if isinstance(v, int) and not isinstance(v, np.generic):
                return np.int64 if -2**63 <= v < 2**63 else np.uint64 if 0 <= v < 2**64 else object
            return np.asarray(v).dtype if not isinstance(v, np.generic) else v.dtype
        kind = np.result_type(*[found(v) for v in items])
        to = {"i": int, "u": int, "f": float, "c": complex, "U": str}.get(kind.kind)
        x = np.empty(shape, dtype=object)
        for i, v in enumerate(items):
            x.flat[i] = v if to is None else to(v)
    few = x.ndim < 3 and (x.size == 1 or x.size == 2 and x.shape != (2, 1))
    if ndim and few and kind is None and x.dtype.kind == "c" and dt.kind in "iuf":
        # (the real parts, with NumPy's warning at each assignment; into a signed integer by Python's int)
        pair = [x.flat[0], x.flat[x.size - 1]]
        if dt.kind == "i":
            return [pair] * ndim, lambda v: int(np.asarray(v).astype(float))
        return [pair] * ndim, lambda v: np.asarray(v).astype(dt)[()]
    if ndim and few and kind is None and x.dtype.kind in "iuf":
        # (NumPy scalars of the constants' own dtype: into an unsigned dtype an integer wraps, -1 to 255 in a uint8
        # array; into a signed one a value goes by its Python int, so one that doesn't fit, a NaN too, is an error)
        pair = [x.flat[0], x.flat[x.size - 1]]
        if dt.kind == "u" and x.dtype.kind != "f":
            return [pair] * ndim, lambda v: np._scalar_cast(v, dt)
        if dt.kind == "u" and x.dtype.kind == "f":
            return [pair] * ndim, None
        if dt.kind == "i" and x.dtype.kind == "f":
            return [pair] * ndim, int
    if few and (dt.kind == "O" or kind is not None):
        pair = [x.flat[0], x.flat[x.size - 1]]
        if kind is not None and dt.kind == "O" and kind.kind != "O":
            pair = [kind.type(v) for v in pair]
        elif kind is not None and dt.kind == "b":
            pair = [v if isinstance(v, (list, tuple, np.ndarray)) else bool(v) for v in pair]
        elif kind is not None and kind.kind in "iu" and dt in (np.float32, np.complex64):
            pair = [_to_24_bits(v) for v in pair]
        return [pair] * ndim, None
    pairs = np.broadcast_to(x, (ndim, 2)).tolist()
    if kind is not None and dt.kind == "b":
        pairs = [[v if isinstance(v, (list, tuple, np.ndarray)) else bool(v) for v in pair] for pair in pairs]
    return pairs, None


def _to_24_bits(v):
    """the integer v rounded once to single precision's 24 bits, half to even: a double between could round twice"""
    extra = abs(v).bit_length() - 24
    if extra <= 0:
        return v
    q, rest = divmod(v, 1 << extra)
    half = 1 << extra - 1
    return q + (rest > half or rest == half and q & 1) << extra


def _round_if_needed(arr, dtype):
    if np.issubdtype(dtype, np.integer):
        arr.round(out=arr)


def _slice_at_axis(sl, axis):
    return (slice(None),) * axis + (sl,) + (...,)


def _view_roi(array, original_area_slice, axis):
    axis += 1
    sl = (slice(None),) * axis + original_area_slice[axis:]
    return array[sl]


def _pad_simple(array, pad_width, fill_value=None):
    # Allocate grown array
    new_shape = tuple(
        left + size + right
        for size, (left, right) in zip(array.shape, pad_width)
    )
    order = 'F' if array.flags.fnc else 'C'  # Fortran and not also C-order
    padded = np._np.empty_moved(lambda: np.empty(new_shape, dtype=array.dtype, order=order), [array])

    if fill_value is not None:
        padded.fill(fill_value)

    # Copy old array into correct space
    original_area_slice = tuple(
        slice(left, left + size)
        for size, (left, right) in zip(array.shape, pad_width)
    )
    padded[original_area_slice] = array

    return padded, original_area_slice


def _set_pad_area(padded, axis, width_pair, value_pair):
    left_slice = _slice_at_axis(slice(None, width_pair[0]), axis)
    padded[left_slice] = value_pair[0]

    right_slice = _slice_at_axis(
        slice(padded.shape[axis] - width_pair[1], None), axis)
    padded[right_slice] = value_pair[1]


def _set_constants(padded, axis, width_pair, value_pair, cast):
    size = padded.shape[axis]
    for sl, width, v in ((slice(None, width_pair[0]), width_pair[0], value_pair[0]),
                         (slice(size - width_pair[1], None), width_pair[1], value_pair[1])):
        try:
            padded[_slice_at_axis(sl, axis)] = v if cast is None else cast(v)
        except NotImplementedError:
            if width:  # (an integer past 2**53, which isn't needed where nothing is written)
                raise


def _get_edges(padded, axis, width_pair):
    left_index = width_pair[0]
    left_slice = _slice_at_axis(slice(left_index, left_index + 1), axis)
    left_edge = padded[left_slice]

    right_index = padded.shape[axis] - width_pair[1]
    right_slice = _slice_at_axis(slice(right_index - 1, right_index), axis)
    right_edge = padded[right_slice]

    return left_edge, right_edge


def _get_linear_ramps(padded, axis, width_pair, end_value_pair):
    edge_pair = _get_edges(padded, axis, width_pair)

    left_ramp, right_ramp = (
        np.linspace(
            start=end_value,
            stop=edge.squeeze(axis),  # Dimension is replaced by linspace
            num=width,
            endpoint=False,
            dtype=padded.dtype,
            axis=axis
        )
        for end_value, edge, width in zip(
            end_value_pair, edge_pair, width_pair
        )
    )

    # Reverse linear space in appropriate dimension
    right_ramp = right_ramp[_slice_at_axis(slice(None, None, -1), axis)]

    return left_ramp, right_ramp


def _get_stats(padded, axis, width_pair, length_pair, stat_func):
    # Calculate indices of the edges of the area with original values
    left_index = width_pair[0]
    right_index = padded.shape[axis] - width_pair[1]
    # as well as its length
    max_length = right_index - left_index

    # Limit stat_lengths to max_length
    left_length, right_length = length_pair
    if left_length is None or max_length < left_length:
        left_length = max_length
    if right_length is None or max_length < right_length:
        right_length = max_length

    if (left_length == 0 or right_length == 0) \
            and stat_func in {np.amax, np.amin}:
        # amax and amin can't operate on an empty array,
        # raise a more descriptive warning here instead of the default one
        raise ValueError("stat_length of 0 yields no value for padding")

    # Calculate statistic for the left side
    left_slice = _slice_at_axis(
        slice(left_index, left_index + left_length), axis)
    left_chunk = padded[left_slice]
    left_stat = stat_func(left_chunk, axis=axis, keepdims=True)
    _round_if_needed(left_stat, padded.dtype)

    if left_length == right_length == max_length:
        # return early as right_stat must be identical to left_stat
        return left_stat, left_stat

    # Calculate statistic for the right side
    right_slice = _slice_at_axis(
        slice(right_index - right_length, right_index), axis)
    right_chunk = padded[right_slice]
    right_stat = stat_func(right_chunk, axis=axis, keepdims=True)
    _round_if_needed(right_stat, padded.dtype)

    return left_stat, right_stat


def _set_reflect_both(padded, axis, width_pair, method,
                      original_period, include_edge=False):
    left_pad, right_pad = width_pair
    old_length = padded.shape[axis] - right_pad - left_pad

    if include_edge:
        # Avoid wrapping with only a subset of the original area
        # by ensuring period can only be a multiple of the original
        # area's length.
        old_length = old_length // original_period * original_period
        # Edge is included, we need to offset the pad amount by 1
        edge_offset = 1
    else:
        # Avoid wrapping with only a subset of the original area
        # by ensuring period can only be a multiple of the original
        # area's length.
        old_length = ((old_length - 1) // (original_period - 1)
            * (original_period - 1) + 1)
        edge_offset = 0  # Edge is not included, no need to offset pad amount
        old_length -= 1  # but must be omitted from the chunk

    if left_pad > 0:
        # Pad with reflected values on left side:
        # First limit chunk size which can't be larger than pad area
        chunk_length = min(old_length, left_pad)
        # Slice right to left, stop on or next to edge, start relative to stop
        stop = left_pad - edge_offset
        start = stop + chunk_length
        left_slice = _slice_at_axis(slice(start, stop, -1), axis)
        left_chunk = padded[left_slice]

        if method == "odd":
            # Negate chunk and align with edge
            edge_slice = _slice_at_axis(slice(left_pad, left_pad + 1), axis)
            left_chunk = 2 * padded[edge_slice] - left_chunk

        # Insert chunk into padded area
        start = left_pad - chunk_length
        stop = left_pad
        pad_area = _slice_at_axis(slice(start, stop), axis)
        padded[pad_area] = left_chunk
        # Adjust pointer to left edge for next iteration
        left_pad -= chunk_length

    if right_pad > 0:
        # Pad with reflected values on right side:
        # First limit chunk size which can't be larger than pad area
        chunk_length = min(old_length, right_pad)
        # Slice right to left, start on or next to edge, stop relative to start
        start = -right_pad + edge_offset - 2
        stop = start - chunk_length
        right_slice = _slice_at_axis(slice(start, stop, -1), axis)
        right_chunk = padded[right_slice]

        if method == "odd":
            # Negate chunk and align with edge
            edge_slice = _slice_at_axis(
                slice(-right_pad - 1, -right_pad), axis)
            right_chunk = 2 * padded[edge_slice] - right_chunk

        # Insert chunk into padded area
        start = padded.shape[axis] - right_pad
        stop = start + chunk_length
        pad_area = _slice_at_axis(slice(start, stop), axis)
        padded[pad_area] = right_chunk
        # Adjust pointer to right edge for next iteration
        right_pad -= chunk_length

    return left_pad, right_pad


def _set_wrap_both(padded, axis, width_pair, original_period):
    left_pad, right_pad = width_pair
    period = padded.shape[axis] - right_pad - left_pad
    # Avoid wrapping with only a subset of the original area by ensuring period
    # can only be a multiple of the original area's length.
    period = period // original_period * original_period

    # If the current dimension of `arr` doesn't contain enough valid values
    # (not part of the undefined pad area) we need to pad multiple times.
    # Each time the pad area shrinks on both sides which is communicated with
    # these variables.
    new_left_pad = 0
    new_right_pad = 0

    if left_pad > 0:
        # Pad with wrapped values on left side
        # First slice chunk from left side of the non-pad area.
        # Use min(period, left_pad) to ensure that chunk is not larger than
        # pad area.
        slice_end = left_pad + period
        slice_start = slice_end - min(period, left_pad)
        right_slice = _slice_at_axis(slice(slice_start, slice_end), axis)
        right_chunk = padded[right_slice]

        if left_pad > period:
            # Chunk is smaller than pad area
            pad_area = _slice_at_axis(slice(left_pad - period, left_pad), axis)
            new_left_pad = left_pad - period
        else:
            # Chunk matches pad area
            pad_area = _slice_at_axis(slice(None, left_pad), axis)
        padded[pad_area] = right_chunk

    if right_pad > 0:
        # Pad with wrapped values on right side
        # First slice chunk from right side of the non-pad area.
        # Use min(period, right_pad) to ensure that chunk is not larger than
        # pad area.
        slice_start = -right_pad - period
        slice_end = slice_start + min(period, right_pad)
        left_slice = _slice_at_axis(slice(slice_start, slice_end), axis)
        left_chunk = padded[left_slice]

        if right_pad > period:
            # Chunk is smaller than pad area
            pad_area = _slice_at_axis(
                slice(-right_pad, -right_pad + period), axis)
            new_right_pad = right_pad - period
        else:
            # Chunk matches pad area
            pad_area = _slice_at_axis(slice(-right_pad, None), axis)
        padded[pad_area] = left_chunk

    return new_left_pad, new_right_pad


def _as_pairs(x, ndim, as_index=False):
    if x is None:
        return ((None, None),) * ndim
    x = np.array(x)
    if as_index:
        x = np.round(x).astype(np.intp, copy=False)
    # (one value, or one for each side: NumPy's scalars; [[1], [2]] is a value for each of two axes)
    if x.ndim < 3 and (x.size == 1 or x.size == 2 and x.shape != (2, 1)):
        x = x.ravel()
        if as_index and (x[0] < 0 or x[-1] < 0):
            raise ValueError("index can't contain negative values")
        return ((x[0], x[-1]),) * ndim
    if as_index and x.min() < 0:
        raise ValueError("index can't contain negative values")
    return np.broadcast_to(x, (ndim, 2)).tolist()


_KEYWORDS = {"empty": (), "edge": (), "wrap": (), "constant": ("constant_values",), "linear_ramp": ("end_values",),
             "maximum": ("stat_length",), "mean": ("stat_length",), "median": ("stat_length",),
             "minimum": ("stat_length",), "reflect": ("reflect_type",), "symmetric": ("reflect_type",)}


def pad(array, pad_width, mode="constant", **kwargs):
    array = np.asarray(array)
    if isinstance(pad_width, dict):
        seq = [(0, 0)] * array.ndim
        for axis, width in pad_width.items():
            if isinstance(width, int) and not isinstance(width, np.generic):
                seq[axis] = width, width
            elif isinstance(width, tuple) and len(width) == 2 and all(
                    isinstance(w, int) and not isinstance(w, np.generic) for w in width):
                seq[axis] = width
            else:
                import typing
                typing.assert_never(width)
        pad_width = seq
    pad_width = np.asarray(pad_width)
    if pad_width.dtype.kind != "i":
        raise TypeError("`pad_width` must be of integral type.")
    given = _as_pairs(pad_width, array.ndim, as_index=True)
    pad_width = [(int(lo), int(hi)) for lo, hi in given]

    if callable(mode):
        # (the caller's function writes into each line of the array padded with zeros; it gets the widths as NumPy has
        # them: a tuple of its integers, the same for each axis, or a list of Python's)
        padded, _ = _pad_simple(array, pad_width, fill_value=0)
        for axis in range(padded.ndim):
            view = np.moveaxis(padded, axis, -1)
            for ind in np.ndindex(view.shape[:-1]):
                mode(view[ind + (Ellipsis,)], given[axis], axis, kwargs)
        return padded

    try:
        unsupported_kwargs = set(kwargs) - set(_KEYWORDS[mode])
    except KeyError:
        raise ValueError(f"mode '{mode}' is not supported") from None
    if unsupported_kwargs:
        raise ValueError(f"unsupported keyword arguments for mode '{mode}': {unsupported_kwargs}")

    if mode == "constant":
        values = kwargs.get("constant_values", 0)
        pairs, cast = _pad_constants(values, array.ndim, array.dtype)
        if pairs is None:
            np.asarray(values)  # (its own words)
    padded, original_area_slice = _pad_simple(array, pad_width)
    axes = range(padded.ndim)

    if mode == "constant":
        for axis, width_pair, value_pair in zip(axes, pad_width, pairs):
            _set_constants(_view_roi(padded, original_area_slice, axis), axis, width_pair, value_pair, cast)
    elif mode == "empty":
        pass
    elif array.size == 0:
        # (only "constant" and "empty" can extend an empty axis)
        for axis, width_pair in zip(axes, pad_width):
            if array.shape[axis] == 0 and any(width_pair):
                raise ValueError(f"can't extend empty axis {axis} using modes other than 'constant' or 'empty'")
    elif mode == "edge":
        for axis, width_pair in zip(axes, pad_width):
            roi = _view_roi(padded, original_area_slice, axis)
            _set_pad_area(roi, axis, width_pair, _get_edges(roi, axis, width_pair))
    elif mode == "linear_ramp":
        end_values = _as_pairs(kwargs.get("end_values", 0), padded.ndim)
        for axis, width_pair, value_pair in zip(axes, pad_width, end_values):
            roi = _view_roi(padded, original_area_slice, axis)
            _set_pad_area(roi, axis, width_pair, _get_linear_ramps(roi, axis, width_pair, value_pair))
    elif mode in ("reflect", "symmetric"):
        method = kwargs.get("reflect_type", "even")
        for axis, (left_index, right_index) in zip(axes, pad_width):
            if array.shape[axis] == 1 and (left_index > 0 or right_index > 0):
                # (an axis of one element: its value, NumPy's older behaviour)
                edge_pair = _get_edges(padded, axis, (left_index, right_index))
                _set_pad_area(padded, axis, (left_index, right_index), edge_pair)
                continue
            roi = _view_roi(padded, original_area_slice, axis)
            while left_index > 0 or right_index > 0:
                # (again while the new part is longer than what there is to reflect)
                left_index, right_index = _set_reflect_both(
                    roi, axis, (left_index, right_index), method, array.shape[axis], mode == "symmetric")
    elif mode == "wrap":
        for axis, (left_index, right_index) in zip(axes, pad_width):
            roi = _view_roi(padded, original_area_slice, axis)
            while left_index > 0 or right_index > 0:
                left_index, right_index = _set_wrap_both(
                    roi, axis, (left_index, right_index), array.shape[axis])
    else:
        func = {"maximum": np.amax, "minimum": np.amin, "mean": np.mean, "median": np.median}[mode]
        length = _as_pairs(kwargs.get("stat_length"), padded.ndim, as_index=True)
        for axis, width_pair, length_pair in zip(axes, pad_width, length):
            roi = _view_roi(padded, original_area_slice, axis)
            _set_pad_area(roi, axis, width_pair, _get_stats(roi, axis, width_pair, length_pair, func))
    return padded


pad.__module__ = "numpy"
