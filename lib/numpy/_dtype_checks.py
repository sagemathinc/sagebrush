"""Validate compound dtype descriptions before refusing them (NumPy 2.5.1).
Check sizes, alignment, overlapping object fields and buffer bounds.
No dtype or array is constructed for an unsupported format.
"""

import operator
import re

from _numpy import dtype, shape_dims, _scalar_layout


def _subarray(base, shape, align):
    size, alignment, objects = layout(base, align)
    if isinstance(shape, (str, dict, type, dtype)) or shape is None or (isinstance(shape, list) and shape and isinstance(shape[0], tuple)):
        try:
            other = layout(shape, align)
        except (TypeError, ValueError):
            pass
        else:
            if size and size != other[0]:
                raise ValueError("mismatch in size of old and new data-descriptor")
            return other
    if not size:
        if not isinstance(shape, int) or shape < 0 or shape * alignment >= 2**31:
            raise ValueError("invalid itemsize in generic type tuple")
        return shape * alignment, alignment, objects
    try:
        dims = shape_dims(shape)
    except (TypeError, ValueError, OverflowError):
        raise ValueError("invalid shape in fixed-type tuple.") from None
    for d in dims:
        if d < 0:
            raise ValueError("invalid shape in fixed-type tuple: dimension smaller then zero.")
        # NumPy stores a dimension and the subarray itemsize as C ints.
        if d >= 2**31:
            raise ValueError("invalid shape in fixed-type tuple: dimension does not fit into a C int.")
        size *= d
        if size >= 2**31:
            raise ValueError("invalid shape in fixed-type tuple: dtype size in bytes must fit into a C int.")
    return size, alignment, objects


def _formats(text):
    # A repeat may contain commas itself, e.g. '(2,3)f8,i4'. Parse only
    # decimal dimensions, never evaluate a user-supplied expression.
    field = re.compile(r'([<>=|]?)( *\(?[ 0-9,]*\)? *)([<>=|]?)([a-zA-Z0-9.?]*(?:\[[a-zA-Z0-9.]+\])?)')
    sep = re.compile(r'\s*,\s*')
    pos = 0
    number = 0
    while pos < len(text):
        number += 1
        m = field.match(text, pos)
        first, repeat, second, code = m.groups()
        pos = m.end()
        comma = sep.match(text, pos)
        if comma:
            pos = comma.end()
        elif text[pos:].strip():
            raise ValueError(f'format number {number} of "{text}" is not recognized')
        else:
            pos = len(text)
        if first and second and first.replace('=', '<') != second.replace('=', '<'):
            raise ValueError(f"inconsistent byte-order specification {first.replace('=', '<')} and {second.replace('=', '<')}")
        if (first or second) == '>':
            code = '>' + code
        if repeat:
            dims = repeat.strip()
            if not dims:
                raise SyntaxError("invalid syntax (<unknown>, line 0)")
            if dims.startswith('('):
                if not dims.endswith(')'):
                    raise SyntaxError("'(' was never closed (<unknown>, line 1)")
                dims = dims[1:-1].strip()
            elif dims.endswith(')'):
                raise SyntaxError("unmatched ')' (<unknown>, line 1)")
            if re.search(r'(^|,) *0[0-9]*[1-9]', dims):
                raise SyntaxError("leading zeros in decimal integer literals are not permitted; use an 0o prefix for octal integers (<unknown>, line 1)")
            try:
                shape = tuple(int(n) for n in dims.removesuffix(',').split(',')) if dims else ()
            except ValueError:
                raise SyntaxError("invalid syntax (<unknown>, line 1)") from None
            code = (code, shape if ',' in dims or not shape else shape[0])
        yield '', code, None, None


def _fields(spec):
    if isinstance(spec, str):
        yield from _formats(spec)
    elif isinstance(spec, list):
        for entry in spec:
            if not isinstance(entry, tuple) or len(entry) < 2:
                raise TypeError(f"Field elements must be 2- or 3-tuples, got '{entry!r}'")
            if len(entry) > 3:
                raise TypeError(f"Field elements must be tuples with at most 3 elements, got '{entry!r}'")
            name, fmt = entry[:2]
            title = None
            if isinstance(name, tuple):
                if len(name) != 2:
                    raise TypeError(f"If a tuple, the first element of a field tuple must have two elements, not {len(name)}")
                title, name = name
                if not isinstance(name, str):
                    raise TypeError("Field name must be a str")
                if title == '':
                    raise TypeError("Field titles must be non-empty strings")
            elif not isinstance(name, str):
                raise TypeError("First element of field tuple is neither a tuple nor str")
            yield name, (fmt, entry[2]) if len(entry) == 3 else fmt, None, title
    elif 'names' in spec and 'formats' in spec:
        names, formats = list(spec['names']), list(spec['formats'])
        if any(len(spec[key]) != len(names) for key in ('formats', 'offsets', 'titles') if key in spec):
            raise ValueError("'names', 'formats', 'offsets', and 'titles' dict entries must have the same length")
        for i, name in enumerate(names):
            if not isinstance(name, str):
                raise ValueError("field names must be strings")
            offset = operator.index(spec['offsets'][i]) if 'offsets' in spec else None
            yield name, formats[i], offset, spec['titles'][i] if 'titles' in spec else None
    else:
        for name, entry in spec.items():
            if not isinstance(entry, tuple) or len(entry) not in (2, 3):
                raise ValueError("entry not a 2- or 3- tuple")
            offset = int(entry[1])
            if offset < 0:
                raise ValueError("invalid offset.")
            yield name, entry[0], offset, entry[2] if len(entry) == 3 else None


def layout(spec, align=False):
    if isinstance(spec, tuple):
        if len(spec) != 2:
            raise TypeError(f"Tuple must have size 2, but has size {len(spec)}")
        return _subarray(*spec, align)
    if isinstance(spec, str):
        if ',' not in spec and not re.match(r'[<>=|]?(?:[0-9]|\(\))', spec):
            return _scalar_layout(spec)
    elif not isinstance(spec, (list, dict)):
        return _scalar_layout(spec)
    named = isinstance(spec, dict) and 'names' in spec and 'formats' in spec
    if named and 'aligned' in spec:
        if not isinstance(spec['aligned'], bool):
            raise ValueError("NumPy dtype descriptor includes 'aligned' entry, but its value is neither True nor False")
        align = align or spec['aligned']
    used = set()
    objects = False
    intervals = []
    end, alignment = 0, 1
    for i, (name, fmt, offset, title) in enumerate(_fields(spec)):
        size, unit, has_object = layout(fmt, align)
        objects |= has_object
        if not name and not named:
            name = f'f{i}'
        if name in used:
            if named:
                raise ValueError("name already used as a name or title")
            raise ValueError(f"field '{name}' occurs more than once")
        used.add(name)
        if isinstance(title, str):
            if title in used:
                raise ValueError("title already used as a name or title.")
            used.add(title)
        if not align:
            unit = 1
        alignment = max(unit, alignment)
        if offset is None:
            offset = end + (-end % unit)
        elif offset < 0:
            raise ValueError(f"offset {offset} cannot be negative")
        elif offset % unit:
            raise ValueError(f"offset {offset} for NumPy dtype with fields is not divisible by the field alignment {unit} with align=True")
        if isinstance(spec, dict) and size:
            intervals.append((offset, offset + size, has_object))
        end = max(end, offset + size)
    if objects and intervals:
        # Non-object fields can overlap each other, but no other field
        # may share even one byte of an object reference.
        last_end = object_end = 0
        for start, stop, has_object in sorted(intervals):
            if start < object_end or (has_object and start < last_end):
                raise TypeError("Cannot create a NumPy dtype with overlapping object fields")
            if has_object:
                object_end = stop
            last_end = max(last_end, stop)
    end += -end % alignment
    if named and 'itemsize' in spec:
        size = operator.index(spec['itemsize'])
        if size < end:
            raise ValueError(f"NumPy dtype descriptor requires {end} bytes, cannot override to smaller itemsize of {size}")
        if size % alignment:
            raise ValueError(f"NumPy dtype descriptor requires alignment of {alignment} bytes, which is not divisible into the specified itemsize {size}")
        end = size
    return end, alignment, objects
