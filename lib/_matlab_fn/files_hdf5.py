"""h5create, h5write, h5read, h5info, h5disp, h5readatt and h5writeatt (lib/_matlab_hdf5.py reads and writes the files)."""

import os

import numpy as np

import _matlab as _m
import _matlab_hdf5 as h5
from _matlab import Char, Str, StrArr, Struct, _err
from _matlab_fn import _hdf5 as c
from _matlab_fn._hdf5 import bi

_ENCODINGS = ("utf-8", "system")


def _options(args, known, fname):
    """name-value arguments, by the known names"""
    out = {}
    if len(args) % 2:
        raise _err("%s: every option needs a name and a value." % fname)
    low = {k.lower(): k for k in known}
    for i in range(0, len(args), 2):
        k = _m._text(args[i], "for an option's name")
        if k.lower() not in low:
            raise _err("%s: '%s' is not one of its options (%s)." % (fname, k, ", ".join(known)))
        out[low[k.lower()]] = args[i + 1]
    if "TextEncoding" in out and _m._text(out["TextEncoding"]).lower() not in _ENCODINGS:
        raise _err("%s: TextEncoding must be 'UTF-8' or 'system'." % fname)
    return out


def _location(v, fname):
    s = _m._text(v, "for the location")
    if not s.startswith("/"):
        raise _err("%s: a location in an HDF5 file is a full path that starts with '/', not '%s'." % (fname, s))
    return s


def _object(f, path):
    o = f.resolve(f.root, path)
    if o is None:
        raise _err("The object '%s' is not in the file '%s'." % (path, os.path.basename(f.path)))
    return o


def _dataset(f, path):
    o = _object(f, path)
    if o.kind != "dataset":
        raise _err("'%s' is not a dataset." % path)
    return o


# ------------------------------------------------------------------ h5create


_CREATE = ("Datatype", "ChunkSize", "Deflate", "FillValue", "Fletcher32", "Shuffle", "TextEncoding", "CustomFilterID",
           "CustomFilterParameters", "SZIPEncodingMethod", "SZIPPixelsPerBlock")


def _flag(o, k):
    if k not in o:
        return False
    x = c.reals(o[k], k)
    if len(x) != 1 or x[0] not in (0, 1):
        raise _err("h5create: %s must be true or false." % k)
    return bool(x[0])


@bi("h5create")
def h5create_(nargout, filename, ds, sz, *args):
    """h5create(filename, ds, sz, Name, Value): a new dataset, in a new file if there is none, with the groups it needs"""
    o = _options(args, _CREATE, "h5create")
    name = _m._text(filename, "for the file name")
    if c.is_url(name):
        raise _err("Reading or writing HDF5 files over the network is not supported in Sagebrush.")
    path = _location(ds, "h5create")
    parts = [p for p in path.split("/") if p]
    if not parts:
        raise _err("h5create: the dataset needs a name.")
    for k in ("CustomFilterID", "CustomFilterParameters", "SZIPEncodingMethod", "SZIPPixelsPerBlock"):
        if k in o:
            raise _err("h5create: the option %s is not supported in Sagebrush: its filters are deflate, shuffle and fletcher32." % k)
    if _m._dims(sz)[0] != 1 or len(_m._dims(sz)) > 2:
        raise _err("h5create: the size must be a scalar or a row vector.")
    dims = c.whole(sz, "h5create: the size", 1, True)
    if not dims:
        raise _err("h5create: the size must have at least one element.")
    cls = _m._text(o["Datatype"]) if "Datatype" in o else "double"
    if cls == "string":
        t = h5.string_type(None, cset=1)
    else:
        t = c.class_type(cls)
        if t is None:
            raise _err("h5create: '%s' is not a Datatype: use a numeric class or 'string'." % cls)
    chunk = None
    if "ChunkSize" in o:
        chunk = c.whole(o["ChunkSize"], "h5create: ChunkSize", 1)
        if len(chunk) != len(dims):
            raise _err("h5create: ChunkSize must have as many elements as the size.")
        if any(d is not None and k > d for k, d in zip(chunk, dims)):
            raise _err("h5create: ChunkSize must not be larger than the dataset.")
        if h5._prod(chunk) * t.size >= 1 << 32:
            raise _err("h5create: an HDF5 chunk must be smaller than 4 GB.")
    elif None in dims:
        raise _err("h5create: a dataset with an unlimited dimension needs a ChunkSize.")
    level = 0
    if "Deflate" in o:
        x = c.whole(o["Deflate"], "h5create: Deflate", 0)
        if len(x) != 1 or x[0] > 9:
            raise _err("h5create: Deflate must be a whole number from 0 to 9.")
        level = x[0]
    filters = []
    if _flag(o, "Shuffle"):
        filters.append((h5.SHUFFLE, 1, "", [t.size]))
    if level:
        filters.append((h5.DEFLATE, 1, "", [level]))
    if _flag(o, "Fletcher32"):
        filters.append((h5.FLETCHER32, 0, "", []))
    if filters and chunk is None:
        raise _err("h5create: Deflate, Shuffle and Fletcher32 need a ChunkSize.")
    fill = "default"
    if "FillValue" in o:
        if cls == "string":
            raise _err("h5create: FillValue is for numeric datasets.")
        a = c.numeric(o["FillValue"], "FillValue")
        if a.size != 1:
            raise _err("h5create: FillValue must be a scalar.")
        fill = c.pack_numbers(t, a)
    fresh = not os.path.exists(name)
    space = h5.Space([0 if d is None else d for d in reversed(dims)], [d for d in reversed(dims)])
    with c.opened(name, True, fresh) as f:
        g = f.root
        for i, p in enumerate(parts[:-1]):
            k = g.links().get(p)
            if k is None:
                g = new_group(f, g, p)
            else:
                g = f.follow(g, k)
                if g is None or g.kind != "group":
                    raise _err("h5create: '/%s' is not a group." % "/".join(parts[:i + 1]))
        if parts[-1] in g.links():
            raise _err("h5create: the dataset '%s' already exists." % path)
        x = f.new_object(h5.dataset_messages(f, t, space, h5.CHUNKED if chunk else h5.CONTIGUOUS,
                                             tuple(reversed(chunk)) if chunk else (), filters, fill))
        g.add_link(h5.Link(parts[-1], "hard", x.addr, cset=cset_of(parts[-1])))
    return _m.NOVAL


def cset_of(name):
    return 0 if all(ord(x) < 128 for x in name) else 1


def new_group(f, g, name, tracked=False):
    x = f.new_object(h5.group_messages(tracked))
    g.add_link(h5.Link(name, "hard", x.addr, cset=cset_of(name)))
    return x


# ------------------------------------------------------------------ h5write, h5read


def _region(start, count, stride, dims, fname):
    """start (from 0), count (None: to the end) and stride, in HDF5's order"""
    n = max(1, len(dims))
    if start is None:
        return [0] * n, [None] * n, [1] * n
    if count is None:
        raise _err("%s: start needs count." % fname)
    out = [c.whole(start, fname + ": start", 1), c.whole(count, fname + ": count", 1, True),
           c.whole(stride, fname + ": stride", 1) if stride is not None else [1] * n]
    for what, x in zip(("start", "count", "stride"), out):
        if len(x) != n:
            raise _err("%s: %s must have %d element%s, one for each dimension of the dataset." % (fname, what, n, "" if n == 1 else "s"))
    return [s - 1 for s in reversed(out[0])], list(reversed(out[1])), list(reversed(out[2]))


def _same_size(size, shape):
    """whether MATLAB's size is that of HDF5's dimensions; a vector may lie either way for one dimension"""
    if len(shape) <= 1:
        return h5._prod(size) == h5._prod(shape) and sum(1 for d in size if d != 1) <= 1
    return tuple(_m._canon_dims(size)) == tuple(_m._canon_dims(tuple(reversed(shape))))


@bi("h5write")
def h5write_(nargout, filename, ds, data, start=None, count=None, stride=None):
    """h5write(filename, ds, data, start, count, stride): data into an existing dataset, or a part of it"""
    path = _location(ds, "h5write")
    with c.opened(c.find_file(filename), True) as f:
        o = _dataset(f, path)
        sp, t = o.space, o.type
        if sp.dims is None:
            raise _err("h5write: the dataset has no elements.")
        if start is None and None in sp.maxdims:
            raise _err("h5write: a dataset with an unlimited dimension needs start and count.")
        if not (c.is_text(t) or t.cls in (h5.INT, h5.FLOAT)):
            raise _err("h5write writes numeric and string datasets only: use H5D.write for this one.")
        size = _m._dims(data)
        if c.is_text(t) and type(data) not in (Str, StrArr, _m.Cell):
            raise _err("h5write: the data for a string dataset must be a string array.")
        shape = sp.shape()
        lo, cnt, step = _region(start, count, stride, shape, "h5write")
        if start is None:
            cnt = list(shape)
        elif None in cnt:
            raise _err("h5write: count must be the size of the data.")
        if not _same_size(size, cnt):
            raise _err("h5write: the data is %s, and the part of the dataset to write %s." % (
                "x".join("%d" % d for d in size), "x".join("%d" % d for d in reversed(cnt))))
        hi = [s + (n - 1) * k + 1 if n else s for s, n, k in zip(lo, cnt, step)]
        grown = tuple(max(a, b) for a, b in zip(shape, hi))
        if any(m is not None and g > m for g, m in zip(grown, sp.maxdims or (1,))):
            raise _err("h5write: start, count and stride go beyond the dataset's largest size.")
        a = c.elements(o, c.from_matlab(f, t, data, h5._prod(cnt)), cnt)
        if grown != shape:
            o.set_extent(grown)
        if all(k == 1 for k in step):
            o.write_box(tuple(lo), a)
        elif a.size:
            b = np.array(o.read_box(tuple(lo), tuple(hi)))
            at = tuple(slice(0, None, k) for k in step)
            pick = np.zeros([h - s for s, h in zip(lo, hi)], dtype=bool)
            b[at] = a
            pick[at] = True
            o.write_box(tuple(lo), b, pick)
    return _m.NOVAL


@bi("h5read")
def h5read_(nargout, filename, ds, start=None, count=None, stride=None):
    """h5read(filename, ds, start, count, stride): a dataset's data, or a part of it"""
    path = _location(ds, "h5read")
    with c.opened(c.find_file(filename)) as f:
        o = _dataset(f, path)
        sp, t = o.space, o.type
        if sp.dims is None:
            return c.empty_of(t)
        shape = sp.shape()
        lo, cnt, step = _region(start, count, stride, shape, "h5read")
        for i, (s, n, k, d) in enumerate(zip(lo, cnt, step, shape)):
            if n is None:
                cnt[i] = n = max(0, -(-(d - s) // k))
            if start is not None and (s >= d or s + (n - 1) * k >= d):
                raise _err("h5read: start, count and stride go beyond the dataset, whose size is %s." % "x".join(
                    "%d" % x for x in reversed(shape)))
        hi = tuple(s + (n - 1) * k + 1 if n else s for s, n, k in zip(lo, cnt, step))
        a = o.read_box(tuple(lo), hi)
        if any(k != 1 for k in step):
            a = a[tuple(slice(0, None, k) for k in step)]
        return c.to_matlab(f, t, np.array(a, order="C").tobytes(), cnt if sp.dims else ())


# ------------------------------------------------------------------ attributes


def _attr_value(f, a):
    if a.space.dims is None:
        return c.empty_of(a.type)
    v = c.to_matlab(f, a.type, a.raw, a.space.dims)
    # (one string is a character vector, h5readatt's page)
    return Char(v.s) if type(v) is Str else v


@bi("h5readatt")
def h5readatt_(nargout, filename, loc, attr):
    """h5readatt(filename, loc, attr): the value of an attribute of a group or dataset"""
    path = _location(loc, "h5readatt")
    name = _m._text(attr, "for the attribute's name")
    with c.opened(c.find_file(filename)) as f:
        a = _object(f, path).attr(name)
        if a is None:
            raise _err("h5readatt: '%s' has no attribute '%s'." % (path, name))
        return _attr_value(f, a)


@bi("h5writeatt")
def h5writeatt_(nargout, filename, loc, attr, val, *args):
    """h5writeatt(filename, loc, attr, val): an attribute of a group or dataset, new or in place of the old one"""
    _options(args, ("TextEncoding",), "h5writeatt")
    path = _location(loc, "h5writeatt")
    name = _m._text(attr, "for the attribute's name")
    if not name:
        raise _err("h5writeatt: the attribute needs a name.")
    size = _m._dims(val)
    n = h5._prod(size)
    vector = sum(1 for d in size if d != 1) <= 1
    t = type(val)
    with c.opened(c.find_file(filename), True) as f:
        o = _object(f, path)
        if t is Char or t is Str:
            if t is Char and size[0] > 1:
                raise _err("h5writeatt: a char value must be one row: use a string array for several strings.")
            s = c.texts(val)[0]
            b = s.encode("utf-8", "surrogatepass")
            space, ty = h5.Space(()), h5.string_type(max(1, len(b)), cset=1, strpad=1)
            raw = b or b"\0"
        else:
            if n == 0:
                raise _err("h5writeatt: an empty value is not supported in Sagebrush.")
            # (a vector has one dimension, as attributes have by HDF5's conventions; a matrix keeps its two)
            space = h5.Space(() if n == 1 else (n,) if vector else tuple(reversed(size)))
            if t is StrArr:
                ty = h5.string_type(None, cset=1)
            else:
                ty = c.class_type(str(c.numeric(val, "The attribute's value").dtype.name).replace("float64", "double").replace("float32", "single"))
            raw = c.from_matlab(f, ty, val, n)
        o.set_attr(h5.Attr(name, ty, space, raw, cset_of(name)))
    return _m.NOVAL


# ------------------------------------------------------------------ h5info


def _struct(**k):
    return Struct([k], (1, 1), list(k))


def _structs(items):
    """a column of structures, or [] for none"""
    if not items:
        return np.zeros((0, 0))
    return Struct([s.a[0] for s in items], (len(items), 1), list(items[0].fields))


def _size(dims):
    return c.row([float("inf") if d is None else d for d in reversed(dims)])


def type_info(t, f=None, name="", attrs=None):
    std = c.std_name(t)
    if std is not None:
        kind = Char(std)
    elif c.is_text(t):
        kind = _struct(Length=Char("H5T_VARIABLE") if t.cls == h5.VLEN else float(t.size), Padding=Char(c._STR_PAD[t.strpad]),
                       CharacterSet=Char(c._CSETS[t.cset]), CharacterType=Char("H5T_C_S1"))
    elif t.cls == h5.COMPOUND:
        kind = _struct(Member=_structs([_struct(Name=Char(n), Datatype=type_info(m)) for n, _, m in t.members]))
    elif t.cls == h5.ENUM:
        kind = _struct(Type=Char(c.std_name(t.base) or h5.CLASS_NAMES[t.base.cls]), Member=_structs(
            [_struct(Name=Char(n), Value=_m._box(np.array(c.numbers(t.base, v).reshape((1, 1))))) for n, v in zip(t.names, t.values)]))
    elif t.cls == h5.ARRAY:
        kind = _struct(Dims=_size(t.dims), Datatype=type_info(t.base))
    elif t.cls == h5.VLEN:
        kind = type_info(t.base)
    elif t.cls == h5.OPAQUE:
        kind = _struct(Length=float(t.size), Tag=Char(t.tag.decode("utf-8", "replace")))
    else:
        kind = Char(h5.CLASS_NAMES[t.cls])
    return _struct(Name=Char(name), Class=Char("H5T_STRING" if c.is_text(t) else h5.CLASS_NAMES[t.cls]), Type=kind, Size=float(t.size),
                   Attributes=_structs(attrs or []))


def _space_info(sp):
    if sp.dims is None:
        return _struct(Size=np.zeros((0, 0)), MaxSize=np.zeros((0, 0)), Type=Char("null"))
    if not sp.dims:
        return _struct(Size=1.0, MaxSize=1.0, Type=Char("scalar"))
    return _struct(Size=_size(sp.dims), MaxSize=_size(sp.maxdims), Type=Char("simple"))


def _attr_infos(f, o):
    return [_struct(Name=Char(a.name), Datatype=type_info(a.type), Dataspace=_space_info(a.space), Value=_attr_value(f, a)) for a in o.attrs()]


def _fill_value(f, o, t):
    v = o.fill()
    if v is None:
        return np.zeros((0, 0))
    if c.is_text(t):
        return Char("" if v == "default" or t.cls == h5.VLEN else c.text_of(v, t))
    if t.cls in (h5.INT, h5.FLOAT):
        return c.to_matlab(f, t, b"\0" * t.size if v == "default" else v, ())
    return np.zeros((0, 0))


def _filter_data(x):
    return c.row(x[3])


def _dataset_info(f, o, name):
    t = o.type
    cls, lay = o.layout()
    return _struct(Name=Char(name), Datatype=type_info(t), Dataspace=_space_info(o.space),
                   ChunkSize=_size(lay["chunk"]) if cls == h5.CHUNKED else np.zeros((0, 0)), FillValue=_fill_value(f, o, t),
                   Filters=_structs([_struct(Name=Char(x[2]), Data=_filter_data(x)) for x in o.filters]),
                   Attributes=_structs(_attr_infos(f, o)))


def _members(f, g, path, seen):
    """a group's (groups, datasets, datatypes, links), by name; an object met before is a hard link to it"""
    out = [], [], [], []
    for k in g.sorted_links():
        full = path.rstrip("/") + "/" + k.name
        if k.kind == "hard":
            if k.target in seen:
                out[3].append((k.name, "hard link", seen[k.target]))
                continue
            o = f.object(k.target)
            seen[k.target] = full
            out[{"group": 0, "dataset": 1, "datatype": 2}[o.kind]].append((k.name, o, full))
        else:
            out[3].append((k.name, k.kind + " link" if k.kind != "user" else "user-defined link", k.target))
    return out


def _link_value(v):
    if type(v) is tuple:
        return _m.Cell([Char(x) for x in v], (len(v), 1))
    return Char(v) if type(v) is str else _m.Cell([], (0, 0))


def _group_info(f, g, path, seen):
    groups, sets, types, links = _members(f, g, path, seen)
    return _struct(Name=Char(path), Groups=_structs([_group_info(f, o, p, seen) for _, o, p in groups]),
                   Datasets=_structs([_dataset_info(f, o, n) for n, o, _ in sets]),
                   Datatypes=_structs([type_info(o.type, f, n, _attr_infos(f, o)) for n, o, _ in types]),
                   Links=_structs([_struct(Name=Char(n), Type=Char(k), Value=_link_value(v)) for n, k, v in links]),
                   Attributes=_structs(_attr_infos(f, g)))


@bi("h5info")
def h5info_(nargout, filename, loc=None, *args):
    """h5info(filename, loc): a structure that describes a file, group, dataset or named datatype"""
    _options(args, ("TextEncoding",), "h5info")
    p = c.find_file(filename)
    path = _location(loc, "h5info") if loc is not None else "/"
    with c.opened(p) as f:
        o = _object(f, path)
        path = "/" + "/".join(x for x in path.split("/") if x)
        name = path.split("/")[-1]
        if o.kind == "group":
            r = _group_info(f, o, path, {o.addr: path})
        elif o.kind == "dataset":
            r = _dataset_info(f, o, name)
        else:
            r = type_info(o.type, f, name, _attr_infos(f, o))
    d = {"Filename": Char(os.path.abspath(p))}
    d.update(r.a[0])
    return Struct([d], (1, 1), list(d))


# ------------------------------------------------------------------ h5disp


def _x(dims):
    return "x".join("Inf" if d is None else "%d" % d for d in reversed(dims))


def _type_lines(t):
    """a datatype after its label, and the lines below it"""
    std, cls = c.std_name(t), c.matlab_class(t)
    if c.is_text(t):
        return "H5T_STRING", ["String Length: %s" % ("variable" if t.cls == h5.VLEN else t.size), "Padding: " + c._STR_PAD[t.strpad],
                              "Character Set: " + c._CSETS[t.cset], "Character Type: H5T_C_S1"]
    if std is not None:
        return std + (" (%s)" % cls if cls else ""), []
    name = h5.CLASS_NAMES[t.cls]
    out = []
    if t.cls == h5.COMPOUND:
        for n, _, m in t.members:
            head, more = _type_lines(m)
            out += ["Member '%s': %s" % (n, head)] + ["    " + x for x in more]
    elif t.cls == h5.ENUM:
        out = ["Base Type: " + (c.std_name(t.base) or h5.CLASS_NAMES[t.base.cls])]
        out += ["Member '%s': %d" % (n, c.numbers(t.base, v)[0]) for n, v in zip(t.names, t.values)]
    elif t.cls in (h5.ARRAY, h5.VLEN):
        head, more = _type_lines(t.base)
        out = (["Size: " + _x(t.dims)] if t.cls == h5.ARRAY else []) + ["Base Type: " + head] + ["    " + x for x in more]
    return name, out


def _attr_line(f, a):
    t, dims = a.type, a.space.dims
    head = "'%s':  " % a.name
    n = a.space.count()
    if dims is not None and c.is_text(t) and n == 1:
        return head + "'%s'" % c.strings(f, t, a.raw)[0]
    if dims is not None and t.cls in (h5.INT, h5.FLOAT) and sum(1 for d in dims if d != 1) <= 1:
        # (more than ten numbers: the first nine)
        x = c.numbers(t, a.raw).tolist()
        s = "".join([_number(t, v) + " " for v in (x if n <= 10 else x[:9])])
        return head + s + ("..." if n > 10 else "")
    size = "null" if dims is None else "x".join("%d" % d for d in c.msize(dims))
    return head + size + " " + ("H5T_STRING" if c.is_text(t) else h5.CLASS_NAMES[t.cls])


def _number(t, v):
    if t.cls == h5.INT:
        return "%d" % v
    return "NaN" if v != v else ("Inf" if v > 0 else "-Inf") if v in (float("inf"), float("-inf")) else "%f" % v


def _show_attrs(f, o, pad, out):
    attrs = o.attrs()
    if attrs:
        out.append(pad + "Attributes:")
        out.extend(pad + "    " + _attr_line(f, a) for a in attrs)


def _show_dataset(f, o, name, pad, out, brief):
    out.append(pad + "Dataset '%s' " % name)
    if brief:
        return
    pad += "    "
    t, sp = o.type, o.space
    size = ("null", "null") if sp.dims is None else ("scalar", "scalar") if not sp.dims else (_x(sp.dims), _x(sp.maxdims))
    out += [pad + "Size:  " + size[0], pad + "MaxSize:  " + size[1]]
    head, more = _type_lines(t)
    out.append(pad + "Datatype:   " + head)
    out.extend(pad + "    " + x for x in more)
    cls, lay = o.layout()
    out.append(pad + "ChunkSize:  " + (_x(lay["chunk"]) if cls == h5.CHUNKED else "[]"))
    fs = [x[2] + ("(%d)" % x[3][0] if x[0] == h5.DEFLATE and x[3] else "") for x in o.filters]
    out.append(pad + "Filters:  " + (", ".join(fs) or "none"))
    v = o.fill()
    if v is not None:
        if t.cls in (h5.INT, h5.FLOAT):
            s = _number(t, c.numbers(t, b"\0" * t.size if v == "default" else v)[0])
        elif c.is_text(t):
            s = "'%s'" % _m._text(_fill_value(f, o, t))
        else:
            s = h5.CLASS_NAMES[t.cls]
        out.append(pad + "FillValue:  " + s)
    _show_attrs(f, o, pad, out)


def _show_group(f, g, path, pad, out, brief, seen):
    out.append(pad + "Group '%s' " % path)
    pad += "    "
    if not brief:
        _show_attrs(f, g, pad, out)
    groups, sets, types, links = _members(f, g, path, seen)
    for n, o, _ in sets:
        _show_dataset(f, o, n, pad, out, brief)
    if not brief:
        for n, o, _ in types:
            _show_type(f, o, n, pad, out)
        for n, k, v in links:
            out += [pad + "Link:  '%s'" % n, pad + "    Type:  '%s'" % k]
            if v:
                out.append(pad + "    Target:  " + (", ".join("'%s'" % x for x in v) if type(v) is tuple else "'%s'" % v))
    for _, o, p in groups:
        _show_group(f, o, p, pad, out, brief, seen)


def _show_type(f, o, name, pad, out):
    head, more = _type_lines(o.type)
    out.append(pad + "Datatype '%s'" % name)
    out.append(pad + "    Class: " + head)
    out.extend(pad + "        " + x for x in more)
    _show_attrs(f, o, pad + "    ", out)


@bi("h5disp")
def h5disp_(nargout, filename, *args):
    """h5disp(filename, loc, mode): what an HDF5 file, or an object in it, has"""
    args = list(args)
    if len(args) >= 2 and _m._istext(args[-2]) and _m._text(args[-2]).lower() == "textencoding":
        _options(args[-2:], ("TextEncoding",), "h5disp")
        args = args[:-2]
    if len(args) > 2:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    p = c.find_file(filename)
    path = _location(args[0], "h5disp") if args else "/"
    mode = _m._text(args[1], "for the mode").lower() if len(args) > 1 else "simple"
    if mode not in ("simple", "min"):
        raise _err("h5disp: the mode must be 'simple' or 'min'.")
    out = ["HDF5 %s " % os.path.basename(p)]
    with c.opened(p) as f:
        o = _object(f, path)
        path = "/" + "/".join(x for x in path.split("/") if x)
        if o.kind == "group":
            _show_group(f, o, path, "", out, mode == "min", {o.addr: path})
        elif o.kind == "dataset":
            _show_dataset(f, o, path.split("/")[-1], "", out, mode == "min")
        else:
            _show_type(f, o, path.split("/")[-1], "", out)
    _m._write("\n".join(out) + "\n")
    return _m.NOVAL
