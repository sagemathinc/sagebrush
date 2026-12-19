"""plotly.express for Sagebrush: line_3d, drawn by the notebook's lazy Plotly.js renderer (see the plotly package's docstring).

    px.line_3d(x=t, y=y, z=z, labels=dict(x="t", y="y", z="z")).show()
    px.line_3d(data, x="R", y="J", z="T", color="group").show()   # data: a dict of columns or a DataFrame
    fig.update_traces(line_width=4, mode="lines+markers", selector=dict(name="a"))
"""

import copy
import sys

from plotly.colors import qualitative as _qualitative
from plotly import _validators as _v

__all__ = ["line_3d", "Figure"]

# Plotly's line width in CSS pixels.
_WIDTH = 2.0

# plotly 7.1.0's property names of a scatter3d trace, nested (_scatter3d_names.TREE): valid in plotly; those without
# a validator below are not drawn by Sagebrush's plotly, and setting one raises NotImplementedError
from plotly._scatter3d_names import TREE as _TREE


def _underscore_names(tree, out):
    for k, v in tree.items():
        if "_" in k:
            out.add(k)
        if isinstance(v, dict):
            _underscore_names(v, out)
    return out


# (plotly's property names that hold an underscore, kept whole in a key path)
_UNDERSCORE_NAMES = tuple(sorted(_underscore_names(_TREE, set()), key=len, reverse=True))


def _bad_property(cls_path, valid, name):
    return ValueError("Invalid property specified for object of type plotly.graph_objs.%s: %r\n\nDid you mean \"%s\"?"
                      % (cls_path, name, _v.find_closest_string(name if isinstance(name, (str, tuple)) else str(name),
                                                                valid)))


class _Props:
    """A trace's line or marker, as plotly's compound property: the values set (to_plotly_json), None for any
    other valid name."""
    _path = _names = _validators = None

    def __init__(self, values=None):
        """plotly's constructor: its own properties first, in its (alphabetical) order, a None skipped, then each
        other key (a path, or a name plotly hasn't) checked and set in turn, so line=dict(width=-8, bogus=7) is
        the width's ValueError.  A property Sagebrush's plotly doesn't draw is refused after the rest are set, so
        a value plotly refuses (line=dict(width=-8, cmin=0)) is its ValueError first."""
        object.__setattr__(self, "_set", {})
        rest = dict(values or {})
        refused = []
        for key in [n for n in sorted(self._names) if rest.get(n) is not None] + [k for k in rest if k not in self._names]:
            if key not in self._names:
                _resolve(self, key, "check")
            try:
                _put(self, key, rest[key], False)
            except NotImplementedError as e:
                refused.append(e)
        if refused:
            raise refused[0]

    def __getattr__(self, name):
        if not name.startswith("_") and name in self._names:
            return self._set.get(name)
        raise AttributeError("'%s' object has no attribute '%s'" % (type(self).__name__.lstrip("_"), name))

    def __setattr__(self, name, value):
        if name not in self._names:
            raise _bad_property(self._path, self._names, name)
        if name not in self._validators:
            raise NotImplementedError("update_traces: %s.%s is not in Sagebrush's plotly" % (self._parent, name))
        value = self._validators[name].validate_coerce(value)
        if value is None:
            self._set.pop(name, None)
        else:
            self._set[name] = value

    def __contains__(self, name):
        return name in self._names

    def __getitem__(self, name):
        return getattr(self, name)

    def to_plotly_json(self):
        return dict(self._set)

    def __eq__(self, other):
        return isinstance(other, type(self)) and self._set == other._set

    def __repr__(self):
        return "%s(%r)" % (self._path, self._set)


class _Line(_Props):
    _path, _parent, _names = "scatter3d.Line", "scatter3d.line", frozenset(_TREE["line"])
    _validators = {"color": _v.Color("color", "scatter3d.line", "scatter3d.line.colorscale", array_ok=True),
                   "width": _v.Number("width", "scatter3d.line", min=0),
                   "dash": _v.Enumerated("dash", "scatter3d.line",
                                         ["dash", "dashdot", "dot", "longdash", "longdashdot", "solid"])}


class _Marker(_Props):
    _path, _parent, _names = "scatter3d.Marker", "scatter3d.marker", frozenset(_TREE["marker"])
    _validators = {"size": _v.Number("size", "scatter3d.marker", min=0, array_ok=True),
                   "color": _v.Color("color", "scatter3d.marker", "scatter3d.marker.colorscale", array_ok=True),
                   "symbol": _v.Enumerated("symbol", "scatter3d.marker",
                                           ["circle", "circle-open", "cross", "diamond", "diamond-open", "square",
                                            "square-open", "x"], array_ok=True),
                   "opacity": _v.Number("opacity", "scatter3d.marker", min=0, max=1)}


_COMPOUNDS = {"line": (_Line, _v.Compound("line", "scatter3d", "Line")),
              "marker": (_Marker, _v.Compound("marker", "scatter3d", "Marker"))}
_TRACE_VALIDATORS = {
    "mode": _v.Flaglist("mode", "scatter3d", ["lines", "markers", "text"], ["none"]),
    "name": _v.String("name", "scatter3d"),
    "showlegend": _v.Boolean("showlegend", "scatter3d"),
    "opacity": _v.Number("opacity", "scatter3d", min=0, max=1),
    "visible": _v.Enumerated("visible", "scatter3d", [True, False, "legendonly"]),
    "connectgaps": _v.Boolean("connectgaps", "scatter3d"),
    "legendgroup": _v.String("legendgroup", "scatter3d"),
    "hovertemplate": _v.String("hovertemplate", "scatter3d", array_ok=True),
    "uid": _v.String("uid", "scatter3d"),
    "x": _v.DataArray("x", "scatter3d"), "y": _v.DataArray("y", "scatter3d"), "z": _v.DataArray("z", "scatter3d")}


def _chomp(strings):
    """plotly's chomp_empty_strings(strings, "_", reverse=True): each empty string (an extra '_') joins the next
    name as a leading '_' (line__width is line, _width), or a name of its own at the end (line_ is line, _)"""
    if not any(strings):
        return ["_" * (len(strings) - 1)]
    out, extra = [], ""
    for x in strings:
        if x:
            out.append(extra + x)
            extra = ""
        else:
            extra += "_"
    return out + [extra] if extra else out


def _full_path(key):
    """plotly's _str_to_dict_path_full: parts separated by '.', '[' or ']' (line.width, line[width]; an empty part,
    as in line..width, dropped), each split at its underscores (line_width is line.width) unless it is a name that
    holds one, then each '-' read as '_', and a number read as one"""
    parts = []
    for piece in key.replace("[", ".").replace("]", ".").split("."):
        if piece:
            if "_" in piece[1:]:
                for name in _UNDERSCORE_NAMES:
                    piece = piece.replace(name, name.replace("_", "-"))
            parts.extend(p.replace("-", "_") for p in _chomp(piece.split("_")))
    return [_int_part(p) for p in parts]


def _int_part(part):
    """a part read as a number where it is one, as plotly's (line[0] is line, 0: an index, not a name)"""
    try:
        return int(part)
    except ValueError:
        return part


def _str_path(key):
    """plotly's _str_to_dict_path: a tuple its own parts (("line", "width")), a key with no '.', '[' or '_' whole
    (its fast path: line-width and line]width are no property), any other its full path"""
    if isinstance(key, tuple):
        return list(key) or [key]
    if not isinstance(key, str):
        return [key]
    return _full_path(key) if any(c in key for c in ".[_") else [key]


def _tuple_str(key):
    """plotly's _remake_path_from_tuple, as its check reads a tuple key: the parts joined by '.', a number as
    [n]"""
    parts = ["[%d]" % p if isinstance(p, int) and not isinstance(p, bool) else str(p) for p in key]
    return "".join(parts[:1] + [p if p.startswith("[") else "." + p for p in parts[1:]])


def _expand(part):
    """a part read again as plotly's own lookup of it reads it (line_width, from line-width, is line.width)"""
    if not isinstance(part, str) or "_" not in part:
        return [part]
    sub = _full_path(part)
    return [part] if sub == [part] else [x for p in sub for x in _expand(p)]


def _key_path(key, how="set"):
    """key's names from the object, as plotly reads key for each use (how):
    check  its check of every key before any is set (_check_path_in_prop_tree): the full path, each part read
           again (line-width passes as line.width);
    set    a set or a lookup (obj[key] = v, obj[key]): one name whole, several each read again (line-width is
           then no property);
    in     key in obj: each name as it is;
    merge  the set in a merge (_perform_update without overwrite): the parts before the last read again, the
           last as it is."""
    parts = _str_path(key)
    if how == "check":
        parts = _full_path(_tuple_str(key) if isinstance(key, tuple) else key) if isinstance(key, (str, tuple)) else parts
        return [x for p in parts for x in _expand(p)]
    if how == "in" or (how == "set" and len(parts) == 1):
        return parts
    return [x for p in parts[:-1] for x in _expand(p)] + parts[-1:] if how == "merge" else \
        [x for p in parts for x in _expand(p)]


def _class_path(parts):
    """plotly's class of the compound at parts (a path from the trace): Scatter3d, scatter3d.Marker,
    scatter3d.marker.Line"""
    if not parts:
        return "Scatter3d"
    return ".".join(["scatter3d"] + parts[:-1] + ["".join(w[:1].upper() + w[1:] for w in parts[-1].split("_"))])


def _resolve(obj, key, how="set"):
    """(the object holding key's last property or None where Sagebrush's plotly has none, that property's
    name, its node in _TREE, the path's names), checking each name against plotly's tree as plotly does: a name
    plotly hasn't raises its ValueError.  obj is the trace, its line or its marker; how: _key_path's.  A key of no
    names ('.') is None: plotly's check passes it, its lookup is the object itself, and setting it is the
    KeyError (IndexError in a merge) plotly raises."""
    parts = _key_path(key, how)
    if not parts:
        if how == "merge":
            raise IndexError("tuple index out of range")
        return None
    if isinstance(obj, _Trace):
        node, prefix = _TREE, []
    else:
        node, prefix = _TREE[obj._parent.split(".")[1]], [obj._parent.split(".")[1]]
    for i, name in enumerate(parts):
        if not isinstance(name, str) or name not in node:
            if how == "merge" and i == len(parts) - 1:
                # (plotly's merge finds no validator for a name its check took apart, as line-width)
                raise TypeError("'NoneType' object is not subscriptable")
            raise _bad_property(_class_path(prefix + parts[:i]), list(node), name)
        child = node[name]
        if i == len(parts) - 1:
            return obj, name, child, prefix + parts
        if not isinstance(child, dict):
            raise ValueError("Invalid property path %r: the %r property of %s does not support subscripting"
                             % (key, name, ".".join(["scatter3d"] + prefix + parts[:i])))
        # (into the line or the marker; any other compound is one Sagebrush's plotly doesn't draw: none)
        obj = getattr(obj, name) if isinstance(obj, _Trace) and name in _COMPOUNDS else None
        node = child


def _walk(node, parts, path):
    """the node in _TREE at parts from node (path from the trace), a name plotly hasn't its ValueError"""
    for i, part in enumerate(parts):
        if not isinstance(node, dict) or not isinstance(part, str) or part not in node:
            raise _bad_property(_class_path(path + parts[:i]), list(node) if isinstance(node, dict) else [], part)
        node = node[part]
    return node


def _check_names(value, node, path):
    """A dict for a compound Sagebrush's plotly doesn't draw: its keys checked as plotly's constructor checks them
    (its own names, then each other key's path checked and then set), nested, so an invalid one is plotly's
    ValueError (a key of no names, '.', its KeyError) before the refusal."""
    if isinstance(value, dict) and isinstance(node, dict):
        own = sorted(k for k in value if isinstance(k, str) and k in node)
        for k in own + [k for k in value if k not in own]:
            if k not in own:
                _walk(node, _key_path(k, "check"), path)
            parts = _key_path(k)
            if not parts:
                raise KeyError(k)
            _check_names(value[k], _walk(node, parts, path), path + parts)


def _put(obj, key, value, merge, before=None):
    """obj[key] = value as plotly's set (merge: as its merge sets it) of a key already checked"""
    found = _resolve(obj, key, "merge" if merge else "set")
    if found is None:
        raise KeyError(key)
    holder, name, node, path = found
    _set(holder, name, value, not merge, path, node, before)


def _same(v1, v2):
    try:
        return bool(_vals_equal(v1, v2))
    except Exception:
        return False  # (a value == can't compare: the set validates it and raises plotly's error)


def _snapshot(trace):
    """the trace's values when an update starts, by path: plotly's batch records a value set only where it differs
    from these (None: unset), so line=dict(width=3, **{"width.": None}) keeps the width"""
    out = {(n,): getattr(trace, n) for n in _TRACE_VALIDATORS}
    for c in _COMPOUNDS:
        out.update(((c, k), v) for k, v in getattr(trace, c)._set.items())
    return out


def _set(obj, name, value, overwrite, path, node=None, before=None):
    if obj is None or (isinstance(obj, _Props) and name not in obj._validators) or \
            (isinstance(obj, _Trace) and name not in _TRACE_VALIDATORS and name not in _COMPOUNDS and name != "type"):
        if value is None and not (isinstance(obj, _Trace) and name == "scene"):
            return  # (unset, as Sagebrush's plotly always has it; its scene it always has, so clearing it is refused)
        _check_names(value, node, path)
        raise NotImplementedError("update_traces: scatter3d.%s is not in Sagebrush's plotly" % ".".join(path))
    if isinstance(obj, _Trace) and name in _COMPOUNDS:
        cls, validator = _COMPOUNDS[name]
        if isinstance(value, dict) and not overwrite:
            _update(getattr(obj, name), value, before=before)
        elif isinstance(value, dict) and not all(isinstance(k, str) for k in value):
            raise TypeError("keywords must be strings")  # (plotly's Line(**value): a path key only merges in)
        elif value is None or isinstance(value, (dict, cls)):
            object.__setattr__(obj, name, cls(value._set if isinstance(value, cls) else value))
        else:
            validator.raise_invalid_val(value)
    elif isinstance(obj, _Trace):
        if name == "type":
            if value != "scatter3d":
                raise ValueError("    The 'type' property of scatter3d is read-only")
            return  # (its own type again: nothing changes, as plotly's)
        value = _TRACE_VALIDATORS[name].validate_coerce(value)
        if name in ("x", "y", "z") and value is not None:
            # (the trace's own copy: the caller's array changed later doesn't move its points; None removes the
            # coordinate, as plotly's)
            value = value.copy() if hasattr(value, "dtype") and hasattr(value, "copy") else tuple(value)
            # (always set: plotly compares with the arrays plotly express stored, which a list Sagebrush compares
            # equal, as [1, None] or an int past 2**53, need not equal)
            setattr(obj, name, value)
        elif before is None or not _same(before.get(tuple(path)), value):
            setattr(obj, name, value)
    else:
        value = obj._validators[name].validate_coerce(value)
        if before is None or not _same(before.get(tuple(path)), value):
            setattr(obj, name, value)


def _update(obj, values, before=None):
    """plotly's BaseFigure._perform_update without overwrite: every key checked first, then each set in order,
    found again as it is set (a line replaced by an earlier key takes a later line_width), a dict merged into a
    line or marker.  before: the trace's _snapshot when its update began."""
    if values is None:
        return
    for key in values:
        _resolve(obj, key, "check")
    for key in values:
        _put(obj, key, values[key], True, before)


# (the properties plotly express doesn't set when it makes a trace: set later, they follow its "type" in to_dict)
_LATE = ("opacity", "visible", "connectgaps", "uid")


class _Trace:
    """One line of a figure: its points, name and color (plotly's scatter3d trace, in brief)."""
    type = "scatter3d"

    def __setattr__(self, name, value):
        # Public coordinate assignments must override the construction-time
        # encoding, without losing the untouched axes' original dtype metadata.
        if name in ("x", "y", "z"):
            cached = getattr(self, "_json_coords", None)
            if cached is not None:
                cached[("x", "y", "z").index(name)] = None
        # (a property set after the trace was made comes after its "type" in to_dict, in the order first set, as
        # plotly's trace keeps its properties in the order they were set)
        order = self.__dict__.get("_order")
        if order is not None and name in _LATE and value is not None and name not in order:
            order.append(name)
        elif order is not None and name in _LATE and value is None and name in order:
            order.remove(name)
        object.__setattr__(self, name, value)

    def __init__(self, x, y, z, name, color, json_coords=None):
        self.x, self.y, self.z = x, y, z
        self.mode = "lines"
        self.name = name
        self.line = _Line({"color": color, "dash": "solid"})
        self.marker = _Marker({"symbol": "circle"})
        self.showlegend = bool(name)
        self.legendgroup = name
        # (Figure fills in plotly express's hover template)
        self.hovertemplate = self.opacity = self.visible = self.connectgaps = self.uid = None
        self._json_coords = list(json_coords) if json_coords is not None else [None, None, None]
        self._json_snapshot = tuple(repr(v) for v in (x, y, z))
        self._order = []

    def update(self, dict1=None, overwrite=False, **kwargs):
        """plotly's trace update: dict1's properties, then the keywords' (line_width is line.width).  With
        overwrite, as plotly's batch applies them, a whole line or marker (line=...) is replaced first, from
        either, and the paths into it (line_width) are set after, in whatever order they were given.  A value
        refused stops the batch there: the ones given before it are set, and none after."""
        # (a property first set by this call takes its place after the others in name order, as plotly's; a value
        # refused gives the places back to those the batch didn't set)
        kept = list(self._order)
        for k in sorted(k for k in set(dict1 or ()) | set(kwargs) if isinstance(k, str)):
            v = (kwargs if k in kwargs else dict1)[k]
            if k in _LATE and v is not None and k not in self._order:
                self._order.append(k)
        try:
            return self._update_values(dict1, overwrite, kwargs)
        except Exception:
            self._order[:] = [k for k in self._order if k in kept or getattr(self, k, None) is not None]
            raise

    def _update_values(self, dict1, overwrite, kwargs):
        if not overwrite:
            before = _snapshot(self)
            _update(self, dict1, before)
            _update(self, kwargs, before)
            return self
        items = [(k, v) for part in (dict1, kwargs) if part is not None for k, v in part.items()]
        for part in (dict1, kwargs):
            for key in part or ():
                _resolve(self, key, "check")
        # (plotly's batch records the values in the order given and stops at the first it refuses: found by
        # setting them in that order on a copy of the trace, so a refused value changes nothing after it)
        error, trial = None, self._copy()
        for i, (key, value) in enumerate(items):
            try:
                _put(trial, key, value, False)
            except Exception as e:
                error, items = e, items[:i]
                break
        first = [i for i, (k, _) in enumerate(items) if len(_str_path(k)) == 1 and _str_path(k)[0] in _COMPOUNDS]
        # (a path, or a whole line or marker, set to the value it already has records nothing in plotly's batch,
        # so another key's value for it stands)
        same = [i for i in range(len(items)) if _unchanged(self, *items[i])]
        for i in [i for i in first if i not in same] + [i for i in range(len(items)) if i not in first and i not in same]:
            _put(self, items[i][0], items[i][1], False)
        if error is not None:
            raise error
        return self

    def _copy(self):
        """a copy to set keys on: its own line, marker and coordinate cache"""
        t = copy.copy(self)
        object.__setattr__(t, "_json_coords", list(self._json_coords))
        for name in _COMPOUNDS:
            c = copy.copy(getattr(self, name))
            object.__setattr__(c, "_set", dict(c._set))
            object.__setattr__(t, name, c)
        return t

    @property
    def scene(self):
        return "scene"

    def __contains__(self, key):
        try:
            _resolve(self, key, "in")
        except ValueError:
            return False
        return True

    def __getitem__(self, key):
        found = _resolve(self, key)
        if found is None:
            return self  # (a key of no names, '.': plotly's lookup is the trace itself)
        holder, name, node, _ = found
        if holder is None or (isinstance(holder, _Trace) and name not in _TRACE_VALIDATORS and name not in _COMPOUNDS
                              and name not in ("type", "scene")) or (isinstance(holder, _Props) and name not in holder._validators):
            # (a valid property Sagebrush's plotly never sets: an empty compound, or None, as plotly's unset ones)
            return {} if isinstance(node, dict) else () if node == "array" else None
        return getattr(holder, name)

    def __repr__(self):
        # (a trace missing a coordinate has no points: Plotly.js draws a scatter3d trace only with x, y and z)
        n = 0 if any(v is None for v in (self.x, self.y, self.z)) else len(self.x)
        return "Scatter3d(name=%r, %d points)" % (self.name, n)


# (the layout properties Sagebrush's plotly keeps from update_layout: a validator, or a compound (a dict of its own),
# "*" naming whether every property of that compound is here (then an unknown name is plotly's ValueError, else it is
# not in Sagebrush yet), "/" the plotly class path for its errors, "=" a title's string shorthand (its text))
def _xyz(path, cls, min=None):
    return {"*": True, "/": path + "." + cls, **{a: _v.Number(a, path + "." + cls.lower(), min=min) for a in "xyz"}}


def _title(parent):
    return {"*": False, "/": parent + ".Title", "=": "text", "text": _v.String("text", parent + ".title")}


def _axis(name):
    return {"*": False, "/": "layout.scene." + name.capitalize(), "title": _title("layout.scene." + name),
            "visible": _v.Boolean("visible", "layout.scene." + name)}


_LAYOUT = {
    "*": False, "/": "Layout",
    "title": _title("layout"),
    "width": _v.Number("width", "layout", min=10), "height": _v.Number("height", "layout", min=10),
    "showlegend": _v.Boolean("showlegend", "layout"),
    "margin": {"*": True, "/": "layout.Margin", "autoexpand": _v.Boolean("autoexpand", "layout.margin"),
               **{k: _v.Number(k, "layout.margin", min=0) for k in ("b", "l", "pad", "r", "t")}},
    "legend": {"*": False, "/": "layout.Legend", "title": _title("layout.legend"),
               "x": _v.Number("x", "layout.legend"), "y": _v.Number("y", "layout.legend")},
    "scene": {"*": False, "/": "layout.Scene",
              # (every Camera property is here, so an unknown name is plotly's ValueError, #16301)
              "camera": {"*": True, "/": "layout.scene.Camera",
                         "eye": _xyz("layout.scene.camera", "Eye"), "center": _xyz("layout.scene.camera", "Center"),
                         "up": _xyz("layout.scene.camera", "Up"),
                         "projection": {"*": True, "/": "layout.scene.camera.Projection",
                                        "type": _v.Enumerated("type", "layout.scene.camera.projection",
                                                              ["perspective", "orthographic"])}},
              "aspectratio": _xyz("layout.scene", "Aspectratio", min=0),
              "xaxis": _axis("xaxis"), "yaxis": _axis("yaxis"), "zaxis": _axis("zaxis")},
}


# (Layout's subplot properties whose first one may be named with its number, as plotly's: scene1 is scene)
_SUBPLOT_ONE = {"scene1": "scene"}


def _layout_path(node, key):
    """plotly's path of key from node (_check_path_in_prop_tree): the names it walks, each a child of the one
    before, and the schema node it ends at.  key a tuple of names, or a string of parts separated by '.', '[' or
    ']' (scene.camera.eye.x, scene[camera][eye][x]), each part read at its underscores, a name holding one
    whole (#16301)."""
    start, names = node, []
    if isinstance(key, tuple):
        pieces = [str(p) for p in key]
    elif isinstance(key, str):
        pieces = [p for p in key.replace("[", ".").replace("]", ".").split(".") if p] or [key]
    else:
        pieces = [str(key)]
    for piece in pieces:
        node = _layout_piece(start, node, piece, names)
    return names, node


def _layout_piece(start, node, piece, names):
    """one part of a layout path read from node at its underscores (_layout_path), its names put in names; the
    schema node it ends at"""
    parts = piece.split("_")
    while parts:
        for n in range(len(parts), 0, -1):
            name = "_".join(parts[:n])
            if node is _LAYOUT:
                name = _SUBPLOT_ONE.get(name, name)
            if isinstance(node, dict) and name in node and name not in ("*", "/", "="):
                names.append(name)
                node, parts = node[name], parts[n:]
                break
        else:
            if isinstance(node, dict) and node["*"]:
                raise _bad_property(node["/"], [k for k in node if k not in ("*", "/", "=")], parts[0])
            raise NotImplementedError("update_layout: %s is not in Sagebrush's plotly yet"
                                      % ".".join([_child_where(start)] + names + ["_".join(parts)]))
    return node


def _child_where(node):
    """plotly's parent name for node's properties: layout.scene.camera for Camera's"""
    cls = node["/"]
    return "layout" if node is _LAYOUT else cls.rsplit(".", 1)[0] + "." + cls.rsplit(".", 1)[1].lower()


class _Lazy:
    """A compound's properties as plotly keeps them (BasePlotlyType._props): put in its parent's only when a
    property is set in it, so an update that sets nothing leaves no empty dict behind."""

    __slots__ = ("parent", "name", "props")

    def __init__(self, parent, name):
        self.parent, self.name = parent, name
        if isinstance(parent, _Lazy):
            props = parent.props.get(name) if parent.props is not None else None
            self.props = props if isinstance(props, dict) else None
        else:
            self.props = parent  # (the root: a dict of its own)

    def init(self):
        if self.props is None:
            self.parent.init()
            self.props = self.parent.props[self.name] = {}
        return self.props

    def child(self, name):
        return _Lazy(self, name)


def _layout_set(node, obj, names, value):
    """plotly's obj[path] = value (BasePlotlyType.__setitem__) on a compound being made (not a figure's, so not in
    a batch): down the path's compounds, then the last name set: None removes a value, a compound takes a new one
    made from value as its constructor makes it (an empty one is no property), a value is checked by its
    validator."""
    for n in names[:-1]:
        node, obj = node[n], obj.child(n)
    name, child = names[-1], node[names[-1]]
    if not isinstance(child, dict):
        if value is None:
            if obj.props is not None and name in obj.props:
                del obj.props[name]
            return
        obj.init()[name] = child.validate_coerce(value)
        return
    made = _layout_make(child, value, _child_where(node), name)
    if made:
        obj.init()[name] = made
    elif obj.props is not None:
        obj.props.pop(name, None)


def _layout_make(node, value, where, name):
    """a compound's properties made from value as plotly's constructor makes them: None none, a title's string or
    number its text, another layout's compound (fig.layout.scene.camera) its properties, a dict's properties of
    its own in its (alphabetical) order, a None skipped, then its other keys (paths) set in turn; anything else
    plotly's ValueError for name of where"""
    if value is None:
        return {}
    if "=" in node and isinstance(value, (str, int, float)):
        value = {node["="]: value}  # (plotly's TitleValidator: a string or a number is the title's text)
    if isinstance(value, _LayoutView) and value._node is node:
        return copy.deepcopy(value._props())
    if not isinstance(value, dict):
        _v.Compound(name, where, node["/"].rsplit(".", 1)[-1]).raise_invalid_val(value)
    holder = {}
    obj = _Lazy(holder, None)
    own = [k for k in node if k not in ("*", "/", "=")]
    for k in sorted(own):
        if k in value and value[k] is not None:
            _layout_set(node, obj, [k], value[k])
    for k, v in value.items():
        if k in own:
            continue
        names, _ = _layout_path(node, k)
        _layout_set(node, obj, names, v)
    return holder


_MISSING = object()


class _LayoutBatch:
    """One update_layout, as plotly's Figure.batch_update runs it (plotly.py 7.1.0, MIT): each property set is
    compared with the layout as it was before the call and recorded as an edit at its path (a later edit of a path
    replacing an earlier one in its place), and the edits are applied when the call ends, even when a value is
    refused (what was set before it stays set).  So a None removes only a value the layout had before the call,
    and a value equal to the one there changes nothing (500.0 leaves 500)."""

    def __init__(self, fig):
        self.fig, self.edits = fig, {}

    def committed(self, path):
        d = self.fig._lay
        for n in path:
            if not isinstance(d, dict) or n not in d:
                return _MISSING
            d = d[n]
        return d

    def update(self, node, path, update, overwrite):
        """plotly's BaseFigure._perform_update of the compound at path: every key's path checked first, then each
        key in turn: a dict for a compound merged into it (unless overwrite), anything else set"""
        if update is None:
            return
        for key in update:
            _layout_path(node, key)
        for key in update:
            val = update[key]
            names, child = _layout_path(node, key)
            if not overwrite and isinstance(child, dict) and isinstance(val, dict):
                self.update(child, path + tuple(names), val, False)
            else:
                self.set(node, path, names, val)

    def set(self, node, path, names, value):
        for n in names[:-1]:
            node = node[n]
        name, child = names[-1], node[names[-1]]
        full = path + tuple(names)
        cur = self.committed(full)
        if not isinstance(child, dict):
            if value is None:
                if cur is not _MISSING:
                    self.edits[full] = None
                return
            v = child.validate_coerce(value)
            if cur is _MISSING or not _vals_equal(cur, v):
                self.edits[full] = v
            return
        made = _layout_make(child, value, _child_where(node), name)
        # (the compound replaced: a view of the old one keeps what it had, as plotly's orphaned object)
        self.fig._detach(full, None if cur is _MISSING else cur)
        if not _vals_equal(None if cur is _MISSING else cur, made):
            self.edits[full] = made

    def apply(self):
        """plotly's _perform_plotly_relayout of the edits, in order: each path's compounds made as needed, then its
        value set, or removed for None"""
        for path, val in self.edits.items():
            d = self.fig._lay
            for n in path[:-1]:
                if not isinstance(d.get(n), dict):
                    d[n] = {}
                d = d[n]
            if val is None:
                d.pop(path[-1], None)
            else:
                d[path[-1]] = val
        self.edits = {}


def _layout_json(props):
    """a layout's properties as plotly's JSON writes them (_json_value): a copy"""
    if isinstance(props, dict):
        return {k: _layout_json(v) for k, v in props.items()}
    return _json_value(props)


class _LayoutView:
    """A read of the figure's layout as plotly's (fig.layout.scene.camera.eye.x): a compound's properties by name,
    None for a value not set.  Like plotly's objects it is the figure's own: the same view each time, reading the
    layout when asked (so a view kept from before an update reads what it set), until update_layout replaces its
    compound, which leaves it with what it had (plotly's orphaned object)."""

    def __init__(self, fig, node, names=(), frozen=None):
        object.__setattr__(self, "_fig", fig)
        object.__setattr__(self, "_node", node)
        object.__setattr__(self, "_names", tuple(names))
        object.__setattr__(self, "_frozen", frozen)  # ((root, names below it) once detached)

    def _props(self):
        if self._frozen is not None:
            props, names = self._frozen
        else:
            fig = self._fig
            props, names = (fig._lay if fig._lay is not None else fig._px_layout()), self._names
        for n in names:
            props = props.get(n) if isinstance(props, dict) else None
        return props if isinstance(props, dict) else {}

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)  # (before reading _node: copy and pickle ask for __setstate__ on a bare one)
        node = self._node
        if name not in node or name in ("*", "/", "="):
            raise AttributeError(name)
        if isinstance(node[name], dict):
            if self._frozen is not None:
                root, names = self._frozen
                return _LayoutView(self._fig, node[name], frozen=(root, names + (name,)))
            return self._fig._view(node[name], self._names + (name,))
        return self._props().get(name)

    def __getitem__(self, name):
        return self.__getattr__(name)

    def __setattr__(self, name, value):
        """plotly's fig.layout.width = 300: the property set as update_layout sets it (a compound replaced, None
        removing a value); on a view update_layout has replaced (an orphaned object), in what it holds"""
        if name.startswith("_"):
            object.__setattr__(self, name, value)
            return
        names, _ = _layout_path(self._node, name)
        if self._frozen is not None:
            root, below = self._frozen
            holder = root
            for n in below:
                holder = holder.setdefault(n, {})
            _layout_set(self._node, _Lazy(holder, None), names, value)
            return
        fig = self._fig
        if fig._lay is None:
            fig._lay = fig._px_layout()
        batch = _LayoutBatch(fig)
        try:
            batch.set(self._node, self._names, names, value)
        finally:
            batch.apply()

    __setitem__ = __setattr__


class Figure:
    """A plotly figure of 3D lines: .data (its traces), titles for the axes and the legend, update_traces(),
    and show(), which draws it with Plotly.js in the notebook."""

    def __init__(self, data, axis_titles, title=None, legend_title=None):
        self.data = tuple(data)
        self._axis_titles = list(axis_titles)
        self._title = title
        self._legend_title = legend_title
        self._lay = None  # (the layout once update_layout has changed it: plotly express's, then each update made)
        self._views = {}  # (fig.layout's views by path, as plotly keeps one object per compound)
        for t in self.data:
            if t.hovertemplate is None:
                # One field per label, as plotly's: an axis with the color's label takes over its (first) place.
                hover = {} if legend_title is None else {legend_title: t.name}
                for name, key in zip(self._axis_titles, ("x", "y", "z")):
                    hover[name] = "%%{%s}" % key
                t.hovertemplate = "<br>".join("%s=%s" % field for field in hover.items()) + "<extra></extra>"

    def update_layout(self, dict1=None, overwrite=False, **kwargs):
        """plotly's Figure.update_layout: dict1's properties, then the keywords' (scene_camera_eye_x is
        scene.camera.eye.x), each part's paths checked first, then each property set in turn (a dict merged into the
        compound there, unless overwrite; None removes a value); returns the figure. A key may also be a dotted or
        bracketed path (scene.camera.eye.x, scene[camera][eye][x]) or a tuple of names. The layout properties kept
        are the title, width, height, showlegend, margin, the legend's title and position, and the scene's camera
        (its projection too), aspect ratio and axis titles; others are not in Sagebrush's plotly yet."""
        if self._lay is None:
            self._lay = self._px_layout()
        batch = _LayoutBatch(self)
        try:
            batch.update(_LAYOUT, (), dict1, overwrite)
            batch.update(_LAYOUT, (), kwargs, overwrite)
        finally:
            batch.apply()
        return self

    def update_traces(self, patch=None, selector=None, row=None, col=None, secondary_y=None, overwrite=False,
                      **kwargs):
        """plotly's Figure.update_traces: patch's properties, then the keywords' (line_width is line.width), set
        on each trace the selector picks (None every trace; a dict of property values to match, a function of
        the trace, an int the Nth trace, a str its type). Returns the figure.

        Ported from plotly 7.1.0's BaseFigure.update_traces and select_traces (MIT)."""
        for trace in self._select_traces(selector, row, col, secondary_y):
            trace.update(patch, overwrite=overwrite, **kwargs)
        return self

    def _select_traces(self, selector, row, col, secondary_y):
        if not selector and not isinstance(selector, int):
            selector = {}
        traces = list(self.data)
        if row is not None or col is not None or secondary_y is not None:
            # (plotly express's 1x1 grid: its one cell holds the scene, which has no secondary y axis)
            grid = [[("scene",)]]
            cells = ([r[col - 1] for r in grid] if row is None and col is not None else
                     grid[row - 1] if col is None and row is not None else
                     [grid[row - 1][col - 1]] if row is not None else [c for r in grid for c in r])
            refs = []
            for c in cells:
                if secondary_y is not True:
                    refs.append(c[0])
                if secondary_y is not False and len(c) > 1:
                    refs.append(c[1])
            traces = [t for t in traces if "scene" in refs]
        if isinstance(selector, int):
            return [traces[selector]]
        return [t for t in traces if _selector_matches(t, selector)]

    @property
    def layout(self):
        return self._view(_LAYOUT, ())

    def __copy__(self):
        """plotly's: a figure copied whole (its __reduce__ makes a new one from to_dict), so copy.copy(fig) is as
        independent as copy.deepcopy(fig): its layout and traces are its own"""
        return copy.deepcopy(self)

    def _view(self, node, names):
        """the figure's view of its layout's compound at names (one each, as plotly's objects)"""
        v = self._views.get(names)
        if v is None:
            v = self._views[names] = _LayoutView(self, node, names)
        return v

    def _detach(self, names, old):
        """the views of the compound at names and inside it, left with what it had (old, as it was before the
        update) as update_layout replaces it"""
        snap = copy.deepcopy(old) if isinstance(old, dict) else {}
        for p in [p for p in self._views if p[:len(names)] == names]:
            v = self._views.pop(p)
            object.__setattr__(v, "_frozen", (snap, p[len(names):]))

    def _figure(self):
        """The documented Plotly.js data/layout contract; no plotting package is shipped in Python."""
        import math
        def coords(values):
            if hasattr(values, "tolist"):
                values = values.tolist()
            return [_json_value(v) for v in values]
        data = []
        for t in self.data:
            encoded = []
            for i, values in enumerate((t.x, t.y, t.z)):
                if values is None:
                    encoded.append(None)
                    continue
                # In-place edits to the facade's public lists count too. repr
                # distinguishes signed zero and integer/float substitutions.
                if t._json_coords[i] is not None and repr(values) != t._json_snapshot[i]:
                    t._json_coords[i] = None
                encoded.append(t._json_coords[i] if t._json_coords[i] is not None else None if values is None else
                               _json_column(values) if hasattr(values, "dtype") else coords(values))
            trace = dict(type=t.type)
            # (an unset coordinate, trace.x = None, is left out, as plotly's to_dict)
            trace.update((key, v) for key, v in zip(("x", "y", "z"), encoded) if v is not None)
            trace.update(scene="scene",
                         line={k: _json_value(v) for k, v in t.line.to_plotly_json().items()},
                         marker={k: _json_value(v) for k, v in t.marker.to_plotly_json().items()})
            for key in ("mode", "name", "showlegend", "legendgroup", "hovertemplate", "opacity", "visible",
                        "connectgaps", "uid"):
                if getattr(t, key, None) is not None:
                    trace[key] = _json_value(getattr(t, key))
            data.append(trace)
        # (plotly express's layout, or the one update_layout made, so the notebook's Plotly.js draws with it: the
        # camera, the size, an untitled figure's top margin (#16301); a Decimal or a non-finite number as plotly's
        # JSON writes it)
        layout = _layout_json(self._lay if self._lay is not None else self._px_layout())
        return dict(data=data, layout=layout, config=dict(responsive=True))

    def _px_layout(self):
        """plotly express's layout for this figure (without the template): the scene's axis titles, the legend's,
        the title or else room at the top"""
        scene = {"domain": {"x": [0.0, 1.0], "y": [0.0, 1.0]}}
        scene.update((key, dict(title=dict(text=text))) for key, text in
                     zip(("xaxis", "yaxis", "zaxis"), self._axis_titles))
        layout = {"scene": scene}
        legend = {} if self._legend_title is None else dict(title=dict(text=self._legend_title))
        legend["tracegroupgap"] = 0
        layout["legend"] = legend
        if self._title:  # (an empty title is none, as plotly express's: the top margin then)
            layout["title"] = dict(text=self._title)
        else:
            layout["margin"] = {"t": 60}  # (plotly express's room at the top for an untitled figure)
        return layout

    def to_dict(self):
        """The figure as plotly's dict: {"data": [...], "layout": {...}}, each trace's properties in plotly's order
        (by name, its "type" last), the layout with plotly express's defaults and plotly's default template, as
        plotly 7.1.0's Figure.to_dict() gives for this figure; a copy, so changing it doesn't change the figure."""
        import copy
        from plotly._template_plotly import PLOTLY
        f = self._figure()
        data = []
        for t, trace in zip(f["data"], self.data):
            data.append({k: t[k] for k in sorted(t) if k != "type" and k not in _LATE})
            data[-1]["type"] = t["type"]
            data[-1].update((k, t[k]) for k in trace._order if k in t)
        layout = {"template": copy.deepcopy(PLOTLY)}
        layout.update(self._lay if self._lay is not None else self._px_layout())
        return copy.deepcopy({"data": data, "layout": layout})

    def to_plotly_json(self):
        """As to_dict(), plotly's name for it."""
        return self.to_dict()

    def to_json(self, *args, **kwargs):
        """plotly.io.to_json of this figure."""
        from plotly.io import to_json
        return to_json(self, *args, **kwargs)

    def write_json(self, *args, **kwargs):
        """plotly.io.write_json of this figure."""
        from plotly.io import write_json
        return write_json(self, *args, **kwargs)

    def show(self, renderer=None, **kwargs):
        """Display the figure through the notebook's Plotly JSON renderer (whichever renderer is named; one plotly
        doesn't name is plotly's ValueError)."""
        import builtins
        from plotly.io import _check_renderer
        _check_renderer(renderer)
        display = getattr(builtins, "__pyjs_display__", None)
        if display is not None:
            if display(self) is False:
                self._scene().show()
            return
        from _graphics import host_display
        if not host_display(self):
            self._scene().show()

    def _scene(self):
        """The existing SVG fallback for a host that cannot display Plotly JSON."""
        import math
        from sage_plot3d import Graphics3d, Lines, Points3, Text3, _rgb
        def color(*choices):
            # (the first the SVG parses: a CSS rgb(...) or hsl(...) falls back to the trace's own color)
            for c in choices:
                try:
                    rgb = _rgb(c, None)
                except ValueError:
                    continue
                if rgb is not None:
                    return rgb
            return None
        # (each axis typed and converted as the notebook's Plotly.js does, so the points sit where it draws them)
        axes, ticks = [], {}
        for k, key in enumerate(("x", "y", "z")):
            cols = [_plotted(getattr(t, key)) for t in self.data]
            to_c, labels = _axis_conversion(cols, [t.visible for t in self.data])
            axes.append([[to_c(v) for v in c] for c in cols])
            if labels is not None:
                ticks[k] = labels
        prims, every = [], []
        for i, t in enumerate(self.data):
            if (t.visible is not None and t.visible is not True) or any(v is None for v in (t.x, t.y, t.z)):
                continue  # (hidden, or missing a coordinate: Plotly.js draws nothing for it)
            own = _qualitative.Plotly[i % len(_qualitative.Plotly)]
            pts = [p if all(v is not None and math.isfinite(v) for v in p) else None
                   for p in zip(axes[0][i], axes[1][i], axes[2][i])]
            flags = (t.mode or "lines").split("+")
            if "lines" in flags:
                prims.append(Lines(pts, color=color(t.line.color, own),
                                   thickness=_WIDTH if t.line.width is None else t.line.width,
                                   legend_label=t.name or None))
            if "markers" in flags:
                prims.append(Points3([p for p in pts if p is not None],
                                     color=color(t.marker.color, t.line.color or own),
                                     size=8 if t.marker.size is None else t.marker.size))
            every.extend(p for p in pts if p is not None)
        if not every:
            return Graphics3d(prims, axes_labels=self._axis_titles, title=self._title)
        for k, labels in list(ticks.items()):
            # (a category axis labels its categories, a date axis its dates, as Plotly's axis ticks)
            ticks[k] = labels(min(p[k] for p in every), max(p[k] for p in every))
        lo = [min(p[k] for p in every) for k in range(3)]
        hi = [max(p[k] for p in every) for k in range(3)]
        span = [(b - a) or 1.0 for a, b in zip(lo, hi)]
        # (a trace hidden, visible=False, left out of the legend, showlegend=False, or missing a coordinate has no label,
        # as Plotly's legend)
        named = [t for t in self.data if t.name and t.visible is not False and t.showlegend is not False
                 and all(v is not None for v in (t.x, t.y, t.z))]
        if len(self.data) > 1 and named:
            for i, t in enumerate(named):
                prims.append(Text3(t.name, (lo[0], hi[1], hi[2] - i * 0.08 * span[2]),
                                   color=color(t.line.color, _qualitative.Plotly[0])))
        m = max(span)
        return Graphics3d(prims, axes_labels=self._axis_titles, title=self._title,
                          aspect_ratio=[m / span[0], m / span[1], m / span[2]], _tick_labels=ticks)

    def _repr_mimebundle_(self, include=None, exclude=None):
        import json
        figure = self._figure()
        text = json.dumps(figure, allow_nan=False)
        if len(text) > _JSON_LIMIT:
            # Over the notebook's Plotly JSON limit, integer arrays take the smallest code their
            # values fit (the same values, fewer bytes) rather than the input's wider dtype.
            text = json.dumps(_narrowed(figure), allow_nan=False)
        out = {"application/vnd.plotly.v1+json": text, "text/plain": repr(self)}
        return {k: v for k, v in out.items()
                if (include is None or k in include) and (exclude is None or k not in exclude)}

    def __repr__(self):
        return "Figure(%d trace%s: %s)" % (len(self.data), "" if len(self.data) == 1 else "s",
                                          ", ".join(repr(t) for t in self.data))


def _json_value(v):
    """A property's value as plotly's JSON writes it: a NumPy scalar or a Decimal as the number, a non-finite
    number as null."""
    import math
    if hasattr(v, "item") and hasattr(v, "dtype") and not getattr(v, "shape", ()):
        v = v.item()
    elif hasattr(v, "dtype"):
        return _json_column(v)  # (a number per point: a typed array, as plotly's JSON)
    if type(v).__name__ == "Decimal":
        v = float(v)
    if isinstance(v, float) and not math.isfinite(v):
        return None
    return v


def _unchanged(trace, key, value):
    """whether trace's property key already has value by plotly's rule (None for unset)"""
    try:
        current = trace[key]
    except (ValueError, NotImplementedError):
        return False
    if isinstance(current, _Props):
        # (a whole line or marker: the same properties set, None as no properties; arrays compared as plotly's)
        if value is None or (isinstance(value, dict) and all(isinstance(k, str) for k in value)):
            try:
                value = type(current)(value)
            except Exception:
                return False
        try:
            return isinstance(value, type(current)) and bool(_vals_equal(value._set, current._set))
        except Exception:
            return False
    try:
        return bool(_vals_equal(current, value))
    except Exception:
        return False  # (a value == can't compare: the set validates it and raises plotly's error)


def _vals_equal(v1, v2):
    """plotly's BasePlotlyType._vals_equal (plotly.py 7.1.0, MIT): arrays by numpy's array_equal, lists and tuples
    (either) and dicts item by item, anything else by ==, so 8 and 8.0, 1 and True, 8 and np.int8(8) are equal"""
    np = sys.modules.get("numpy")
    if np is not None and (isinstance(v1, np.ndarray) or isinstance(v2, np.ndarray)):
        return np.array_equal(v1, v2)
    if isinstance(v1, (list, tuple)):
        return isinstance(v2, (list, tuple)) and len(v1) == len(v2) and all(_vals_equal(a, b) for a, b in zip(v1, v2))
    if isinstance(v1, dict):
        return isinstance(v2, dict) and set(v1) == set(v2) and all(_vals_equal(v1[k], v2[k]) for k in v1)
    return v1 == v2


def _selector_matches(trace, selector):
    """plotly's BaseFigure._selector_matches, for a scatter3d trace."""
    if isinstance(selector, str):
        selector = dict(type=selector)
    if isinstance(selector, (dict, _Trace)):
        keys = list(selector) if isinstance(selector, dict) else \
            [k for k in _TREE if selector[k] not in (None, {})]
        for k in keys:
            if k not in trace:
                return False
            mine, theirs = trace[k], selector[k]
            mine = mine.to_plotly_json() if isinstance(mine, _Props) else mine
            theirs = theirs.to_plotly_json() if isinstance(theirs, _Props) else theirs
            if mine != theirs:
                return False
        return True
    if callable(selector):
        return selector(trace)
    raise TypeError("selector must be dict or a function accepting a graph object returning a boolean.")


def _values(v):
    """a column or an array as a list of plain numbers (None for a missing value); a column holding a string is
    categorical, as plotly's: its values are kept as they are (a missing or NaN one None)"""
    if hasattr(v, "tolist"):
        v = v.tolist()
    category = any(isinstance(a, str) for a in v)
    out = []
    for a in v:
        if a is None or (category and isinstance(a, str)):
            out.append(a)
            continue
        if category and isinstance(a, int):
            out.append(a)  # (an int among the categories keeps its own value, however large, as plotly's)
            continue
        f = float(a)
        if category:
            # (a number among the categories keeps its own value; a NaN or an infinity is missing, as in the JSON)
            out.append(a if f - f == 0 else None)
        else:
            out.append(f if f == f else None)
    return out


_JSON_LIMIT = 8_000_000  # characters: web/plotly/figure.mjs refuses a longer figure


def _narrowed(v):
    """v with each integer typed array re-encoded in the smallest code its values fit"""
    import base64
    import struct
    if isinstance(v, list):
        return [_narrowed(a) for a in v]
    if not isinstance(v, dict):
        return v
    fmt = {"i1": "b", "i2": "h", "i4": "i", "u1": "B", "u2": "H", "u4": "I"}.get(v.get("dtype"))
    if fmt is not None and set(v) == {"dtype", "bdata"}:
        raw = base64.b64decode(v["bdata"])
        return _json_column(list(struct.unpack("<%d%s" % (len(raw) // struct.calcsize(fmt), fmt), raw)), "")
    return {k: _narrowed(a) for k, a in v.items()}


# Plotly.js's axis types and data-to-position conversions, for the SVG fallback: ported from Plotly.js 3.1.0 (MIT,
# the bundle in web/vendor/plotly): its axis autotype (date, category or linear from the first trace with values),
# cleanNumber, fast-isnumeric, dateTime2ms and the category axis's map, applied to the values the figure's JSON holds.

# (ECMAScript's Number(string): its white space, decimal, Infinity and 0x/0o/0b literals; no underscores, no nan)
_JS_SPACE = "\t\n\v\f\r \xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a" \
            "\u2028\u2029\u202f\u205f\u3000\ufeff"
# (JavaScript's regular-expression \s: Python's also matches \x1c-\x1f and \x85)
_JS_S = "\\t\\n\\v\\f\\r \\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff"


def _js_number(text):
    import re
    text = text.strip(_JS_SPACE)
    if not text:
        return 0.0
    if re.fullmatch(r"[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?", text):
        return float(text)
    if re.fullmatch(r"[+-]?Infinity", text):
        return float(text.replace("Infinity", "inf"))
    m = re.fullmatch(r"0(?:([xX][0-9a-fA-F]+)|([oO][0-7]+)|([bB][01]+))", text)
    if m:
        try:
            return float(int(text[2:], 16 if m.group(1) else 8 if m.group(2) else 2))
        except OverflowError:
            return float("inf")  # (Number("0x" + "f" * 257) is Infinity)
    return float("nan")


def _finite_number(v):
    """v as a float when it is a finite number (a bool is not one), else None"""
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return None
    try:
        f = float(v)
    except OverflowError:
        return None
    return f if f - f == 0 else None


def _js_isnumeric(v):
    """fast-isnumeric: a finite number, or a string Number() reads as one (a blank string is not)"""
    if isinstance(v, str):
        if not v.strip(_JS_SPACE):
            return False
        f = _js_number(v)
        return f - f == 0
    return _finite_number(v) is not None


def _js_clean_number(v):
    """Plotly.js's cleanNumber: a string's quotes, %, $, #, commas and spaces dropped, then the number, or None"""
    import re
    if isinstance(v, str):
        v = re.sub(r"^['\"%%,$#%s]+|[, ]|['\"%%,$#%s]+$" % (_JS_S, _JS_S), "", v)
        return _js_number(v) if _js_isnumeric(v) else None
    return _finite_number(v)


def _js_string(v):
    """JavaScript's String(v) of a JSON value: a category's name"""
    if isinstance(v, str):
        return v
    if v is None:
        return "null"
    if isinstance(v, (list, tuple)):
        return ",".join("" if e is None else _js_string(e) for e in v)
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        try:
            f = float(v)
        except OverflowError:
            return "Infinity" if v > 0 else "-Infinity"
        if f != f:
            return "NaN"
        if f in (float("inf"), float("-inf")):
            return "Infinity" if f > 0 else "-Infinity"
        if f == 0:
            return "0"
        # (Number::toString: the shortest digits, in positional form for exponents -7 < e < 21)
        mantissa, exp = ("%r" % abs(f)).lower().partition("e")[::2]
        whole, _, frac = mantissa.partition(".")
        digits = (whole + frac).lstrip("0")
        point = len(whole.lstrip("0")) if whole.strip("0") else -(len(frac) - len(frac.lstrip("0")))
        point += int(exp or 0)
        digits = digits.rstrip("0")
        if len(digits) <= point <= 21:
            out = digits + "0" * (point - len(digits))
        elif 0 < point <= 21:
            out = digits[:point] + "." + digits[point:]
        elif -6 < point <= 0:
            out = "0." + "0" * -point + digits
        else:
            out = digits[0] + ("." + digits[1:] if len(digits) > 1 else "") + "e" + ("+" if point > 0 else "-") \
                + str(abs(point - 1))
        return ("-" if f < 0 else "") + out
    return str(v)


def _days_from_civil(y, m, d):
    """days since 1970-01-01 of a proleptic Gregorian date (H. Hinnant's days_from_civil)"""
    y -= m <= 2
    era = y // 400  # (Python's // floors: Hinnant's C writes (y >= 0 ? y : y - 399) / 400)
    yoe = y - era * 400
    doy = (153 * (m + (-3 if m > 2 else 9)) + 2) // 5 + d - 1
    return era * 146097 + yoe * 365 + yoe // 4 - yoe // 100 + doy - 719468


def _civil_from_days(z):
    z += 719468
    era = z // 146097
    doe = z - era * 146097
    yoe = (doe - doe // 1460 + doe // 36524 - doe // 146096) // 365
    doy = doe - (365 * yoe + yoe // 4 - yoe // 100)
    mp = (5 * doy + 2) // 153
    d, m = doy - (153 * mp + 2) // 5 + 1, mp + (3 if mp < 10 else -9)
    return yoe + era * 400 + (m <= 2), m, d


def _js_date_ms(v):
    """Plotly.js's dateTime2ms (no world calendar): a string or number read as a date, in ms since 1970, or None"""
    import re
    import datetime
    if isinstance(v, bool) or not isinstance(v, (str, int, float)):
        return None
    m = re.search(r"^[%s]*(-?[0-9]{4}|[0-9]{2})(-([0-9]?[0-9])(-([0-9]?[0-9])([ Tt]([01]?[0-9]|2[0-3])(:([0-5][0-9])"
                  r"(:([0-5][0-9](\.[0-9]+)?))?(Z|z|[+\-][0-9]{2}(:?[0-9]{2})?)?)?)?)?)?[%s]*$" % (_JS_S, _JS_S),
                  _js_string(v), re.M)
    if not m:
        return None
    year, month, day = m.group(1), int(m.group(3) or 1), int(m.group(5) or 1)
    if len(year) == 2:
        base = datetime.date.today().year - 70
        year = (int(year) + 2000 - base) % 100 + base
    else:
        year = int(year)
    if not 1 <= month <= 12 or not 1 <= day <= (_days_from_civil(year + (month == 12), month % 12 + 1, 1)
                                                - _days_from_civil(year, month, 1)):
        return None
    return (_days_from_civil(year, month, day) * 86400000.0 + int(m.group(7) or 0) * 3600000.0
            + int(m.group(9) or 0) * 60000.0 + float(m.group(11) or 0) * 1000.0)


def _js_autotype(values):
    """Plotly.js's autotype of an axis from its first trace's values: 'date', 'category' or 'linear'"""
    n = len(values)
    step, seen, sample, s = max(1, (n - 1) / 1000), set(), [], 0
    while s < n:
        v = values[int(s + 0.5)]
        s += step
        if _js_string(v) not in seen:
            seen.add(_js_string(v))
            sample.append(v)
    if sum(_js_date_ms(v) is not None for v in sample) > 2 * sum(_js_isnumeric(v) for v in sample):
        return "date"
    numbers = sum(not isinstance(v, bool) and _js_clean_number(v) is not None for v in sample)
    if sum(isinstance(v, (bool, str)) and _js_clean_number(v) is None for v in sample) > 2 * numbers:
        return "category"
    return "linear"


def _plotted(values):
    """a trace's coordinates as its figure JSON holds them (None when unset; a non-finite number null)"""
    if values is None:
        return []
    return [_json_value(v) for v in (values.tolist() if hasattr(values, "tolist") else values)]


def _axis_conversion(cols, visible):
    """(a value's position, a function of the drawn range giving the axis's tick labels or None) for an axis whose
    traces hold cols, as Plotly.js types it from the first trace that has values on it (not one with
    visible=False) and places a category in the order the drawn traces (visible=True) first give it"""
    kind = next((_js_autotype(c) for c, vis in zip(cols, visible) if vis is not False and c), "linear")
    if kind == "category":
        order, names = {}, []
        for c, vis in zip(cols, visible):
            if vis is None or vis is True:
                for v in c:
                    if v is not None and _js_string(v) not in order:
                        order[_js_string(v)] = float(len(order))
                        names.append(_js_string(v))
        def labels(lo, hi):
            shown = names[int(lo):int(hi) + 1]
            every = max(1, -(-len(shown) // 12))
            return [(float(int(lo) + i), name) for i, name in enumerate(shown) if i % every == 0]
        return (lambda v: None if v is None else order.get(_js_string(v))), labels
    if kind == "date":
        def position(v):
            ms = _js_date_ms(v)
            return ms if ms is not None else _js_number(v) if _js_isnumeric(v) and isinstance(v, str) else \
                _finite_number(v)
        def labels(lo, hi):
            from _graphics import nice_ticks
            day = 86400000.0
            scale = day if hi - lo >= 2 * day else 1000.0
            out = []
            for t in nice_ticks(lo / scale, hi / scale, 4)[0]:
                ms = t * scale
                us = round(ms * 1000)  # (in whole microseconds, so a millisecond tick keeps its digits)
                y, mo, d = _civil_from_days(us // 86400000000)
                text = "%04d-%02d-%02d" % (y, mo, d)
                if scale != day:
                    rest = us % 86400000000
                    text += " %02d:%02d:%02d" % (rest // 3600000000, rest % 3600000000 // 60000000,
                                                 rest % 60000000 // 1000000)
                    if rest % 1000000:
                        # (a tick within a second shows its fraction, as Plotly's 10:00:00.001)
                        text += "." + ("%06d" % (rest % 1000000)).rstrip("0")
                out.append((ms, text))
            return out
        return position, labels
    # (a linear axis: a number keeps its own value, as the SVG before; a string is read by cleanNumber)
    return (lambda v: int(v) if isinstance(v, bool) else (v if _finite_number(v) is not None else None)
            if not isinstance(v, str) else _js_clean_number(v)), None


_TYPED_INT = {"int8": "i1", "int16": "i2", "int32": "i4", "uint8": "u1", "uint16": "u2", "uint32": "u4"}


def _list_dtype(values):
    """The dtype plotly express's DataFrame gives a list of numbers, as pandas: float64 when any is a float or missing
    (None, then NaN), so every group split from it keeps f8; none for integers only (narrowed by range, group by
    group) or with an integer past 64 bits (an object column, its values exact)."""
    nums = [v for v in values if v is not None]
    if not nums or not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in nums):
        return ""
    if not any(isinstance(v, float) for v in nums) and len(nums) == len(values):
        return ""  # (integers only: narrowed by range, group by group)
    ints = [v for v in nums if isinstance(v, int)]
    if ints and not (all(-2 ** 63 <= v < 2 ** 63 for v in ints) or all(0 <= v < 2 ** 64 for v in ints)):
        # (integers that fit neither int64 nor uint64 together, -1 with 2**63 + 1 say: pandas keeps an object column,
        # each value exact, a plain list)
        return "object"
    return "float64"  # (a missing value is NaN in it)


def _json_column(values, dtype=None):
    """Plotly's public typed-array JSON representation, observed through to_dict().

    Keep the existing facade's float-list trace attributes unchanged. Capture
    input types before that conversion, so integer/float dtype metadata survives
    the renderer migration. Unsupported binary dtypes use ordinary JSON arrays.
    """
    import base64
    import math
    import struct
    if type(values).__name__ == "ndarray" and (values.ndim > 1 or str(values.dtype) in ("float32", "float64")):
        return _json_ndarray(values)
    dtype = str(dtype if dtype is not None else getattr(values, "dtype", ""))
    values = values.tolist() if hasattr(values, "tolist") else list(values)
    if dtype == "object":
        return [_json_value(v) for v in values]  # (an object column: its values as they are, a plain array)
    if dtype == "float64" and values and all(v is None or (isinstance(v, (int, float)) and not isinstance(v, bool))
                                             for v in values):
        # (a float64 column made from a list, as pandas makes it: a missing value NaN, kept with any infinity in the
        # typed array, as plotly writes a float64 array)
        floats = [float("nan") if v is None else float(v) for v in values]
        return dict(dtype="f8", bdata=base64.b64encode(struct.pack("<%dd" % len(floats), *floats)).decode("ascii"))
    # JSON has no NaN or infinity literals. Missing values remain explicit gaps,
    # including a column that mixes None with a non-finite floating-point value.
    values = [None if isinstance(v, float) and not math.isfinite(v) else v for v in values]
    if any(type(v).__name__ == "Decimal" for v in values):
        # (a Decimal is written as its number, as plotly's JSON encoder: a plain array)
        return [_json_value(v) for v in values]
    if not values or any(v is None or isinstance(v, bool) for v in values):
        return values
    if dtype in ("float32", "float64") and all(isinstance(v, (int, float)) for v in values):
        code = "f4" if dtype == "float32" else "f8"
    elif dtype in _TYPED_INT and all(isinstance(v, int) for v in values):
        # Plotly keeps an integer array's own width when plotly.js has a typed
        # array for it; only int64/uint64 and plain lists are narrowed by range.
        code = _TYPED_INT[dtype]
    elif all(isinstance(v, int) for v in values):
        # int64 (and plain lists) are narrowed to the smallest code the values fit;
        # uint64 to the smallest unsigned one.
        lo, hi = min(values), max(values)
        codes = (("u1", 0, 255), ("u2", 0, 65535), ("u4", 0, 4294967295)) if dtype == "uint64" else (
            ("i1", -128, 127), ("i2", -32768, 32767), ("i4", -2147483648, 2147483647), ("u4", 0, 4294967295))
        code = next((c for c, low, high in codes if low <= lo and hi <= high), None)
        if code is None:
            return values
    elif all(isinstance(v, (int, float)) for v in values):
        code = "f8"
    else:
        return values
    fmt = {"f4": "f", "f8": "d", "i1": "b", "i2": "h", "i4": "i", "u1": "B", "u2": "H", "u4": "I"}[code]
    return dict(dtype=code, bdata=base64.b64encode(struct.pack("<" + fmt * len(values), *values)).decode("ascii"))


def _json_ndarray(a):
    """An N-d (or float) ndarray as plotly's JSON writes it: a typed array of its values in C order (NaN and
    infinities as they are) with an N-d one's shape ("2, 2"), int64 narrowed to i1/i2/i4 and uint64 to u1/u2/u4; nested lists for
    any other dtype, an int64 or uint64 array that doesn't fit 32 bits, or an empty array."""
    import base64
    import struct
    values = a.reshape(-1).tolist()
    kind, dtype = a.dtype.kind, str(a.dtype)
    code = None
    if values and dtype in ("float32", "float64"):
        code = "f4" if dtype == "float32" else "f8"
    elif values and dtype in _TYPED_INT:
        code = _TYPED_INT[dtype]
    elif values and dtype in ("int64", "uint64"):
        lo, hi = min(values), max(values)
        ranges = (("i1", -128, 127), ("i2", -32768, 32767), ("i4", -2147483648, 2147483647)) if kind == "i" else \
            (("u1", 0, 255), ("u2", 0, 65535), ("u4", 0, 4294967295))
        code = next((c for c, low, high in ranges if low <= lo and hi <= high), None)
    if code is None:
        return a.tolist()
    fmt = {"f4": "f", "f8": "d", "i1": "b", "i2": "h", "i4": "i", "u1": "B", "u2": "H", "u4": "I"}[code]
    out = dict(dtype=code, bdata=base64.b64encode(struct.pack("<" + fmt * len(values), *values)).decode("ascii"))
    if a.ndim > 1:
        out["shape"] = ", ".join(str(n) for n in a.shape)
    return out


def _column(data, key, what):
    if data is None:
        raise ValueError("Value of '%s' is not the name of a column in 'data_frame'. Expected one of [] but received: %s"
                         % (what, key))
    try:
        return data[key]
    except (KeyError, IndexError, TypeError):
        cols = list(data.columns) if hasattr(data, "columns") else list(data)
        raise ValueError("Value of '%s' is not the name of a column in 'data_frame'. Expected one of %s but received: %s"
                         % (what, cols, key))


def _same_column(data_frame, name, keys):
    """Whether data_frame has a column name holding exactly keys (a Series taken from it)."""
    try:
        column = data_frame[name]
    except (KeyError, IndexError, TypeError):
        return False
    column = column.tolist() if hasattr(column, "tolist") else list(column)
    return column == keys


def line_3d(data_frame=None, x=None, y=None, z=None, color=None, labels=None, title=None,
            color_discrete_sequence=None, line_group=None, **kwargs):
    """plotly.express.line_3d: one 3D line through the points (x, y, z), or one per value of the color column,
    each in the next color of plotly's palette. x, y and z are arrays, or names of columns of data_frame (a
    dict of columns or a DataFrame). labels renames the axes: by x/y/z, or by column name. Returns a Figure;
    its show() displays Plotly figure JSON in the notebook.

    Arguments of plotly's line_3d that change how the lines look or behave on hover (text, hover_name,
    markers, symbol, line_dash, the axis ranges and log scales, width, height, template, ...) are accepted and
    change nothing; line_group and facets (facet_row, facet_col, facet_col_wrap) raise
    NotImplementedError."""
    if line_group is not None:
        raise NotImplementedError("line_3d(line_group=...) is not in Sagebrush's plotly")
    # (facets would draw one panel per value: refused by name, never a single panel drawn instead)
    for name in ("facet_row", "facet_col", "facet_col_wrap", "facet_row_spacing", "facet_col_spacing"):
        if kwargs.get(name) is not None:
            raise NotImplementedError("line_3d(%s=...): facets are not in Sagebrush's plotly" % name)
    labels = dict(labels or {})
    names, cols, originals, fields = [], [], [], []
    for key, v in (("x", x), ("y", y), ("z", z)):
        if v is None:
            raise ValueError("line_3d needs x, y and z (%s is missing)" % key)
        fields.append(v if isinstance(v, str) else key)
        if isinstance(v, str):
            names.append(labels.get(v, v))
            original = _column(data_frame, v, key)
            original = original if hasattr(original, "tolist") else list(original)
            dtype = str(getattr(original, "dtype", ""))
            # Series integer keys are labels; groups below contain positions.
            # tolist also converts NumPy scalars to JSON-serializable Python values.
            values = original.tolist() if hasattr(original, "tolist") else original
            originals.append((values, dtype or _list_dtype(values)))
            cols.append(_values(values))
        else:
            names.append(labels.get(key, key))
            v = v if hasattr(v, "tolist") else list(v)
            dtype = str(getattr(v, "dtype", ""))
            values = v.tolist() if hasattr(v, "tolist") else v
            originals.append((values, dtype or _list_dtype(values)))
            cols.append(_values(values))
    n = len(cols[0])
    for k, (key, before) in enumerate((("y", "['x']"), ("z", "['x', 'y']")), 1):
        if len(cols[k]) != n:
            raise ValueError("All arguments should have the same length. The length of argument `%s` is %d, whereas "
                             "the length of previously-processed arguments %s is %d" % (key, len(cols[k]), before, n))
    palette = list(color_discrete_sequence or _qualitative.Plotly)
    if color_discrete_sequence is None:
        # The default public Plotly template spells its first color this way.
        palette[0] = "#636efa"
    if color is None:
        traces = [_Trace(cols[0], cols[1], cols[2], "", palette[0], [_json_column(v, dtype) for v, dtype in originals])]
        legend_title = None
    else:
        keys = _column(data_frame, color, "color") if isinstance(color, str) else color
        keys = keys.tolist() if hasattr(keys, "tolist") else list(keys)
        if len(keys) != n:
            raise ValueError("All arguments should have the same length. The length of argument `color` is %d, "
                             "whereas the length of previously-processed arguments ['x', 'y', 'z'] is %d" % (len(keys), n))
        order = []
        for k in keys:
            if k not in order:
                order.append(k)
        traces = []
        for i, k in enumerate(order):
            idx = [j for j in range(n) if keys[j] == k]
            traces.append(_Trace([cols[0][j] for j in idx], [cols[1][j] for j in idx], [cols[2][j] for j in idx],
                                 str(k), palette[i % len(palette)],
                                 [_json_column([v[j] for j in idx], dtype) for v, dtype in originals]))
        # An array (not a column name) is named by its own name (a Series'), else by its argument, "color"; labels
        # renames it by that name.
        name = color if isinstance(color, str) else getattr(color, "name", None)
        name = name if isinstance(name, str) else "color"
        if not isinstance(color, str) and name in fields and not _same_column(data_frame, name, keys):
            # (a Series named as another argument's field, and not that column itself: named by its argument)
            name = "color"
        legend_title = labels.get(name, name)
        if not traces:
            legend_title = None  # (no values, no legend: plotly's empty figure has no legend title)
        elif not isinstance(legend_title, str):
            raise TypeError("line_3d(labels=...): the label of %r must be a str, not %s"
                            % (name, type(legend_title).__name__))
    return Figure(traces, names, title, legend_title)


try:
    from _not_yet import missing as _missing
except ImportError:  # (this file under CPython, loaded by path: the plain AttributeError)
    def _missing(msg, name, mod):
        return AttributeError(msg)


def __getattr__(name):
    # (the module's own __getattr__, as before: plotly's message, a public name saying it is not in Sagebrush yet)
    # (a str: its own characters, as CPython's message: str.__str__, not a subclass's __str__; type(), not
    # isinstance, so a name's __class__ is never read; anything else, only by calling this directly: its repr, as before)
    if issubclass(type(name), str):
        msg = "module 'plotly.express' has no attribute '%s'" % (str.__str__(name),)
    else:
        msg = "module 'plotly.express' has no attribute %r" % (name,)
    raise _missing(msg, name, __name__)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
