"""Datastores: arrayDatastore, tabularTextDatastore, imageDatastore, fileDatastore, datastore, combine, transform, the functions
that read and divide them, and mapreducer (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

Rules: MathWorks' pages of these functions and of read, readall, preview, partition, subset, shuffle, isPartitionable,
isSubsettable, isShuffleable and writeall.  A datastore is a handle: every variable that holds it sees the same position.  What
combine and transform are given is copied, unread: their pages' examples pair a datastore with a transformation of itself, and
transform one that was read before.  Where a page is silent or two pages disagree, the call is refused; the choices made here
are marked "not confirmed"."""

import os
import re

import numpy as np

import _matlab as _m
from _matlab import COLON, Cell, Char, Str, StrArr, Struct, ValueObj, _err
from _matlab_fn import bi, bs, overload

# (files_readtable, which finds a text file's format and reads it, is imported where a text file is read, and so not by a datastore
# of an array: importing it registers its functions)


def reader():
    import sys
    m = sys.modules.get("_matlab_fn.files_readtable")
    if m is None:
        from _matlab_fn import files_readtable as m, overloads
        # (its own preview is now in the place of the one that knows datastores)
        overloads()
    return m

# ------------------------------------------------------------------ values


def cellstr(xs, shape=None):
    return Cell([Char(x) for x in xs], shape or (1, len(xs)))


def text_of(v, what):
    if not _m._istext(v) or _m._text(v) is None:
        raise _err("%s must be a character vector or a string." % what)
    return _m._text(v)


def list_of(v, what):
    """one text, a string array or a cell array of character vectors, as Python strings"""
    if _m._istext(v):
        return [text_of(v, what)]
    if type(v) is StrArr and None not in v.a:
        return list(v.a)
    if type(v) is Cell:
        return [text_of(x, "Each cell of " + what) for x in v.a]
    raise _err("%s must be text, a string array or a cell array of character vectors." % what)


def one(v):
    """a real number's value, or None"""
    if not _m._isnumlike(v) or _m._istext(v) or _m._numel(v) != 1 or _m._arr(v).dtype.kind == "c":
        return None
    return float(_m._scalar(v))


def truth(v, what):
    x = one(v)
    if x not in (0.0, 1.0):
        raise _err("%s must be true or false." % what)
    return x == 1.0


def whole(v, what, least=1):
    x = one(v)
    if x is None or not least <= x < np.inf or x != np.floor(x):
        raise _err("%s must be a %s integer." % (what, "positive" if least else "nonnegative"))
    return int(x)


def choice(v, what, known):
    s = text_of(v, what).lower()
    if s not in known:
        raise _err("%s must be %s." % (what, " or ".join("'%s'" % k for k in known)))
    return s


def numbers(xs):
    """a column of doubles"""
    return _m._box(np.array([xs], dtype=float))


def struct(**fields):
    return Struct([fields], (1, 1), list(fields))


def strings(xs):
    return StrArr(list(xs), (1, len(xs)))


def call(f, args, nargout=1):
    """the outputs, as a list, of a person's function"""
    r = _m.paren(f, [_m.cp(a) for a in args], nargout)
    r = list(r) if type(r) is list else [r]
    if len(r) < nargout or r[0] is _m.NOVAL:
        raise _err("The function %s must return %s." % (_m.func2str_text(f), "a value" if nargout == 1 else "%d values" % nargout))
    return r


def function(v, what):
    if not _m._iscallable(v):
        raise _err("%s must be a function handle." % what)
    return v


def pairs(name, args, known, refused=()):
    """name-value arguments as {known name: value}, the names in any case; refused: names the page has and this file lacks"""
    if len(args) % 2:
        raise _err("%s: name-value arguments come in pairs." % name)
    low, no = {k.lower(): k for k in known}, {k.lower() for k in refused}
    out = {}
    for k, v in zip(args[::2], args[1::2]):
        k = text_of(k, "%s: an argument's name" % name)
        if k.lower() in no:
            raise _err("%s: the argument '%s' is not supported in Sagebrush yet." % (name, k))
        if k.lower() not in low:
            raise _err("%s: there is no argument '%s'." % (name, k))
        out[low[k.lower()]] = v
    return out


def places(k):
    """places counted from 0 as a row of MATLAB's subscripts"""
    return _m._box(np.array(k, dtype=float).reshape((-1, 1)) + 1.0)


def slices(a, dim, k):
    """the places k (from 0) of the array a along dimension dim"""
    args = [COLON] * max(len(_m._dims(a)), dim, 2)
    args[dim - 1] = places(k)
    return _m.index(a, args)


def share(count, n, i):
    """the places of part i of n of count things in order: the first parts have one more where n doesn't divide count
    (partition's page)"""
    q, r = divmod(count, n)
    lo = (i - 1) * q + min(i - 1, r)
    return list(range(lo, lo + q + (1 if i <= r else 0)))

# ------------------------------------------------------------------ files

# (the image formats that imread's list of file formats has, by extension; imformats' own list isn't on its page)
IMAGES = (".bmp", ".cur", ".gif", ".hdf", ".ico", ".j2c", ".j2k", ".jp2", ".jpeg", ".jpf", ".jpg", ".jpx", ".pbm", ".pcx", ".pgm", ".png", ".pnm",
          ".ppm", ".ras", ".tif", ".tiff", ".xwd")
TEXTS = (".txt", ".csv", ".dat", ".dlm", ".asc", ".text", "")
SHEETS = (".xls", ".xlsx", ".xlsm", ".xltx", ".xltm")


def extension(path):
    """fileparts' extension, in lower case: what follows the last dot, also at the name's start"""
    f = os.path.basename(path)
    return f[f.rindex("."):].lower() if "." in f else ""


def full(path):
    return os.path.normpath(os.path.join(os.getcwd(), path))


def listed(folder, deep):
    """the files of a folder by name, then those of its subfolders (the order: not confirmed)"""
    names = sorted(os.listdir(folder))
    out = [os.path.join(folder, f) for f in names if os.path.isfile(os.path.join(folder, f))]
    if deep:
        for f in names:
            p = os.path.join(folder, f)
            if os.path.isdir(p) and not os.path.islink(p):
                out += listed(p, deep)
    return out


def located(name, location, exts, supported, deep=False):
    """(the files, the folders) of a location: files, folders and names with *.  exts: FileExtensions or None; supported:
    the extensions a folder's files are chosen by without it (None: all)"""
    import glob
    known = supported if exts is None else exts
    files, folders = [], []

    def inside(d, text):
        found = [f for f in listed(d, deep) if known is None or extension(f) in known]
        files.extend(found)
        folders.append(text if os.path.isabs(text) else full(text) + (os.sep if text.endswith(os.sep) else ""))

    def single(p):
        if known is not None and extension(p) not in known:
            raise _err("%s: the extension of '%s' isn't %s." % (name, p, "in FileExtensions" if exts is not None else
                       "one that the datastore supports: name it with FileExtensions"))
        files.append(full(p))
        folders.append(os.path.dirname(full(p)))
    given = list_of(location, "%s: the location" % name)
    if not given:
        raise _err("%s: the location names no files." % name)
    for t in given:
        if re.match(r"[A-Za-z][A-Za-z0-9+.-]+://", t):
            raise _err("%s: reading from an internet address is not supported in Sagebrush: download the files first." % name)
        if "*" in t:
            found = sorted(glob.glob(glob.escape(t).replace("[*]", "*")))
            if not found:
                raise _err("Unable to find file or directory '%s'." % t)
            for p in found:
                inside(p, p) if os.path.isdir(p) else single(p)
        elif t and os.path.isdir(t):
            inside(t, t)
        else:
            p = _m._data_file(t) if t else None
            if p is None:
                raise _err("Unable to find file or directory '%s'." % t)
            single(p)
    if not files:
        raise _err("%s: the folder has no files%s." % (name, "" if known is None else " with the extensions " + ", ".join(x or "''" for x in known)))
    return [full(f) for f in files], list(dict.fromkeys(folders))


def chosen_extensions(v):
    out = [text_of(v, "FileExtensions")] if _m._istext(v) else list_of(v, "FileExtensions")
    for x in out:
        if x and not x.startswith("."):
            raise _err("FileExtensions: an extension begins with a dot, as in \".csv\", or is \"\" for files without one.")
    return tuple(x.lower() for x in out)

# ------------------------------------------------------------------ display


def few(xs, end):
    """at most three of a list, as a datastore's display shows them, and how many more there are"""
    return end.join("'%s'" % x for x in xs[:3]), " ... and %d more" % (len(xs) - 3) if len(xs) > 3 else ""


def block(xs, indent):
    """files or folders, one to a line in braces"""
    pad = " " * indent
    text, more = few(xs, ";\n" + pad)
    return "{\n" + pad + text + ("\n" + pad + more if more else "") + "\n" + pad + "}"


def row(xs):
    return "{%s%s}" % few(xs, ", ")


def quoted(xs):
    return "[%s]" % "    ".join('"%s"' % x for x in xs)

# ------------------------------------------------------------------ the classes


class Datastore(ValueObj):
    """what every datastore has.  A class gives fresh() (another one with the same settings, unread), hasdata(), read() (the
    data and a function that makes its info), reset(), and all() for readall where it isn't the reads one below the other;
    count() and pick(places) if it has a subset function"""
    shape = (1, 1)
    short = ""
    can_subset = can_partition = True
    settable = ()

    def __new__(cls, *args):
        with_preview()
        return object.__new__(cls)

    methods = ("read", "readall", "hasdata", "reset", "preview", "partition", "numpartitions", "subset", "shuffle", "combine", "transform",
               "isPartitionable", "isShuffleable", "isSubsettable", "writeall")

    @property
    def mclass(self):
        return "matlab.io.datastore." + self.short

    @property
    def a(self):
        raise _err("This operation on a datastore is not supported in Sagebrush.")

    def copy(self):
        return self

    def brief(self, in_cell):
        return ("1×1 %s" if in_cell else "[1×1 %s]") % self.mclass

    def equal(self, other, nan_equal):
        if self is other or not isinstance(other, Datastore):
            return self is other
        raise _err("isequal of two datastores is not supported in Sagebrush.")

    def paren(self, args):
        if all(a is COLON or one(a) == 1.0 for a in args):
            return self
        raise _err("A datastore is one object: read its data with read or readall.", "MATLAB:badsubscript")

    def join(self, vals, dim):
        raise _err("Datastores can't be joined into an array: use combine.")

    def operator(self, name, a, b):
        raise _err("Operators on datastores are not supported.")

    unknown = ()  # properties that the page has and this file lacks

    def getprop(self, name):
        if name in self.unknown:
            raise _err("The property '%s' of a %s is not supported in Sagebrush yet." % (name, self.short))
        if name not in self.props:
            raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, self.mclass), "MATLAB:noSuchMethodOrField")
        return self.value(name)

    def setprop(self, name, v):
        if name not in self.props:
            self.getprop(name)
        if name not in self.settable:
            raise _err("The property '%s' of a %s can't be set%s." % (name, self.short, " in Sagebrush" if name not in self.fixed else ""))
        self.assign(name, v)
        return self
    fixed = ("Folders", "SupportedOutputFormats", "DefaultOutputFormat")

    def blocks(self):
        raise _err("Display of a %s is not supported in Sagebrush yet: end the statement with a semicolon." % self.short)

    def preview(self):
        """the first read, of a copy"""
        ds = self.fresh()
        if not ds.hasdata():
            raise _err("preview of a datastore without data is not supported in Sagebrush.")
        return ds.read()[0]

    def preview_is_read(self):
        """whether preview gives what the first read does"""
        return True

    def reads(self):
        """the data of every read, from the start"""
        ds, out = self.fresh(), []
        while ds.hasdata():
            out.append(ds.read()[0])
        ds.ended()
        return out

    def ended(self):
        pass

    def all(self):
        out = self.reads()
        if not out:
            raise _err("readall of a %s without data is not supported in Sagebrush." % self.short)
        return _m.vcat(out)

    def lone(self):
        """whether combine puts a read of this one, that is no cell array and no table, into a cell"""
        return False

    def wrap(self, x):
        """the data of one read as combine joins it: a table or a cell array"""
        return Cell([x], (1, 1)) if self.lone() and type(x) is not Cell and _m.class_(x) != "table" else joinable(x)

    def boxed(self):
        """all the data as combine's readall joins it: the reads one below the other, each as read has it"""
        if self.lone():
            out = [self.wrap(x) for x in self.reads()]
            return _m.vcat(out) if out else Cell([], (0, 1))
        return joinable(self.all())

    def done(self):
        return _err("There is no more data to read: ask hasdata before read, or begin again with reset.")


def joinable(x):
    if type(x) is Cell or _m.class_(x) == "table":
        return x
    raise _err("combine: whether data of class %s is joined or put into cells isn't documented: let the datastores return tables or cell arrays "
               "(OutputType=\"cell\", or braces around a transformation's result)." % _m.class_(x))


class Arrays(Datastore):
    short = "ArrayDatastore"
    props = settable = ("ReadSize", "IterationDimension", "OutputType")

    def __init__(self, a, size=1, dim=1, kind="cell"):
        self.data, self.size, self.dim, self.kind, self.at = a, size, dim, kind, 0

    def fresh(self):
        return Arrays(self.data, self.size, self.dim, self.kind)

    def value(self, name):
        return {"ReadSize": float(self.size), "IterationDimension": float(self.dim), "OutputType": Str(self.kind)}[name]

    def assign(self, name, v):
        if name == "ReadSize":
            self.size = whole(v, name)
            return
        dim = whole(v, name) if name == "IterationDimension" else self.dim
        kind = choice(v, name, ("cell", "same")) if name == "OutputType" else self.kind
        self.agree(dim, kind)
        self.dim, self.kind, self.at = dim, kind, 0

    @staticmethod
    def agree(dim, kind):
        if kind == "same" and dim != 1:
            raise _err("OutputType \"same\" needs an IterationDimension of 1.")

    def blocks(self):
        return ["  ArrayDatastore with properties:"], ["              ReadSize: %d\n    IterationDimension: %d\n            OutputType: \"%s\"" % (self.size, self.dim, self.kind)], True

    def count(self):
        d = _m._dims(self.data)
        return d[self.dim - 1] if self.dim <= len(d) else 1

    def pick(self, k):
        return Arrays(slices(self.data, self.dim, k), self.size, self.dim, self.kind)

    def part(self, lo, hi):
        if self.kind == "same":
            return slices(self.data, 1, range(lo, hi))
        a = self.data
        if type(a) is np.ndarray and a.dtype == np.float64 and a.ndim == 2 and self.dim == 1:
            # (the rows of a real matrix, which is stored by columns: without a general subscript for each)
            rows = [float(x) for x in a[0, lo:hi]] if a.shape[0] == 1 else [a[:, i:i + 1].copy() for i in range(lo, hi)]
            return Cell(rows, (hi - lo, 1))
        return Cell([slices(a, self.dim, [i]) for i in range(lo, hi)], (hi - lo, 1))

    def hasdata(self):
        return self.at < self.count()

    def reset(self):
        self.at = 0

    def read(self):
        lo, hi = self.at, min(self.at + self.size, self.count())
        self.at = hi

        def info():
            raise _err("read: the second output for an ArrayDatastore isn't documented, so it is not supported in Sagebrush.")
        return self.part(lo, hi), info

    def all(self):
        return self.part(0, self.count())

    def preview_is_read(self):
        return min(self.size, self.count()) == min(8, self.count())

    def preview(self):
        # (the page previews a table of one row for each read by its first eight rows; it has no example with cells)
        n = self.count()
        if self.kind == "cell" and not self.preview_is_read():
            raise _err("preview: how many cells it gives isn't documented: use OutputType=\"same\", or read and then reset.")
        return self.part(0, min(8, n))


def read_image(nargout, f):
    """what an ImageDatastore reads with, unless it has a ReadFcn"""
    read = _m._B.get("imread")
    if read is None:
        raise _err("Reading image files is not supported in Sagebrush yet: give the datastore a ReadFcn of your own.")
    r = read.call(1, [Char(f) if type(f) is str else f])
    return r[0] if type(r) is list else r


class Files(Datastore):
    """a datastore of files, each read as one: images, and files with a person's function"""
    settable = ("Files",)

    def value(self, name):
        if name == "Files":
            return cellstr(self.files, (len(self.files), 1))
        if name == "Folders":
            return cellstr(self.folders, (len(self.folders), 1))
        if name == "AlternateFileSystemRoots":
            return Cell([], (0, 0))
        return self.own(name)

    def assign(self, name, v):
        if name == "Files":
            # (whatever can refuse the new files does so before anything changes)
            files, folders = located(self.short, v, None, None)
            self.replaced()
            self.files, self.folders = files, folders
            self.reset()
        else:
            self.put(name, v)

    def replaced(self):
        pass

    def count(self):
        return len(self.files)

    def hasdata(self):
        return self.at < len(self.files)

    def reset(self):
        self.at = 0


class Images(Files):
    short = "ImageDatastore"
    props = ("Files", "Folders", "AlternateFileSystemRoots", "ReadSize", "Labels", "SupportedOutputFormats", "DefaultOutputFormat", "ReadFcn")
    settable = ("Files", "ReadSize", "Labels", "ReadFcn")
    methods = Datastore.methods + ("readimage",)
    formats = ("png", "jpg", "jpeg", "tif", "tiff")

    def __init__(self, files, folders, size=1, labels=None, fcn=None, by_folder=False):
        # (labels: a value with one for each file, or None; by_folder: the folders' names, which MATLAB has as categories)
        self.files, self.folders, self.size, self.labels, self.fcn, self.by_folder, self.at = files, folders, size, labels, fcn, by_folder, 0

    def fresh(self):
        return Images(self.files, self.folders, self.size, self.labels, self.fcn, self.by_folder)

    def pick(self, k):
        ds = self.fresh()
        ds.files = [self.files[i] for i in k]
        if self.labels is not None:
            ds.labels = self.chosen_labels(k)
        return ds

    def chosen_labels(self, k):
        return _m.index(self.labels, [places(k)])

    def own(self, name):
        if name == "ReadSize":
            return float(self.size)
        if name == "Labels":
            if self.by_folder:
                raise _err("Labels: the folders' names are categories, and categorical arrays are not supported in Sagebrush yet: set Labels to "
                           "text, for example from fileparts of the Files.")
            return Cell([], (0, 0)) if self.labels is None else self.labels
        if name == "ReadFcn":
            return self.fcn if self.fcn is not None else _m.Builtin(read_image, "readDatastoreImage")
        return Str("png") if name == "DefaultOutputFormat" else strings(self.formats)

    def put(self, name, v):
        if name == "ReadSize":
            self.size = whole(v, name)
        elif name == "ReadFcn":
            self.fcn = function(v, name)
        else:
            self.label(v)

    def label(self, v):
        n = _m._numel(v)
        if n == 0:
            self.labels, self.by_folder = None, False
            return
        if type(v) is Char or not (type(v) in (Str, StrArr) or type(v) is Cell and all(type(x) is Char for x in v.a) or _m._isnumlike(v)):
            raise _err("Labels must be numbers, logical values, a string array or a cell array of character vectors.")
        if n != len(self.files) or sorted(_m._dims(v))[:-1] != [1] * (len(_m._dims(v)) - 1):
            raise _err("Labels must be a vector with one label for each of the %d files." % len(self.files))
        self.labels, self.by_folder = _m.cp(v), False

    def replaced(self):
        if self.labels is not None or self.by_folder:
            raise _err("Changing the Files of a datastore with Labels is not supported in Sagebrush: make a new one.")

    def image(self, f):
        if self.fcn is not None:
            return call(self.fcn, [Char(f)])[0]
        return read_image(1, f)

    def info(self, k):
        """of the files k: one file's values, or for a ReadSize above 1 a cell array and vectors"""
        if self.by_folder or type(self.labels) is Cell:
            raise _err("read: the second output for a datastore with these Labels is not supported in Sagebrush yet: use a string array.")
        sizes = [float(os.path.getsize(self.files[i])) for i in k]
        label = Cell([], (0, 0)) if self.labels is None else self.chosen_labels(k)
        if self.size == 1:
            return struct(Filename=Char(self.files[k[0]]), FileSize=sizes[0], Label=label)
        return struct(Filename=cellstr([self.files[i] for i in k], (len(k), 1)), FileSize=numbers(sizes), Label=label)

    def read(self):
        k = list(range(self.at, min(self.at + self.size, len(self.files))))
        data = [self.image(self.files[i]) for i in k]
        self.at += len(k)
        return data[0] if self.size == 1 else Cell(data, (len(k), 1)), lambda: self.info(k)

    def all(self):
        return Cell([self.image(f) for f in self.files], (len(self.files), 1))

    def preview(self):
        if not self.files:
            return Datastore.preview(self)
        return self.image(self.files[0])

    def preview_is_read(self):
        return self.size == 1

    def lone(self):
        return True

    def blocks(self):
        if self.labels is not None or self.by_folder:
            raise _err("Display of an ImageDatastore with Labels is not supported in Sagebrush yet: end the statement with a semicolon.")
        shown = "@readDatastoreImage" if self.fcn is None else _m.func2str_text(self.fcn)
        rows = [("Files", block(self.files, 30)), ("Folders", block(self.folders, 30)), ("AlternateFileSystemRoots", "{}"), ("ReadSize", "%d" % self.size),
                ("Labels", "{}"), ("SupportedOutputFormats", quoted(self.formats)), ("DefaultOutputFormat", '"png"'), ("ReadFcn", shown)]
        return ["  ImageDatastore with properties:"], ["\n".join("%s: %s" % (k.rjust(28), v) for k, v in rows)], True


class Custom(Files):
    short = "FileDatastore"
    unknown = ("SupportedOutputFormats", "DefaultOutputFormat", "CreateLocalCopy")
    props = ("Files", "Folders", "AlternateFileSystemRoots", "ReadFcn", "UniformRead", "ReadMode", "BlockSize", "PreviewFcn")
    settable = ("Files", "ReadFcn", "PreviewFcn")
    fixed = Files.fixed + ("UniformRead",)

    def __init__(self, files, folders, fcn, uniform=False, look=None):
        self.files, self.folders, self.fcn, self.uniform, self.look, self.at = files, folders, fcn, uniform, look, 0

    def fresh(self):
        return Custom(self.files, self.folders, self.fcn, self.uniform, self.look)

    def pick(self, k):
        ds = self.fresh()
        ds.files = [self.files[i] for i in k]
        return ds

    def own(self, name):
        return {"ReadFcn": self.fcn, "UniformRead": self.uniform, "ReadMode": Char("file"), "BlockSize": float("inf"),
                "PreviewFcn": self.look if self.look is not None else self.fcn}[name]

    def put(self, name, v):
        if name == "ReadFcn":
            self.fcn = function(v, name)
        else:
            self.look = function(v, name)

    def read(self):
        f = self.files[self.at]
        data = call(self.fcn, [Char(f)])[0]
        self.at += 1
        return data, lambda: struct(Filename=Char(f), FileSize=float(os.path.getsize(f)))

    def all(self):
        if self.uniform:
            return Datastore.all(self)
        return Cell(self.reads(), (len(self.files), 1))

    def preview(self):
        if self.look is None or not self.files:
            return Datastore.preview(self)
        return call(self.look, [Char(self.files[0])])[0]

    def preview_is_read(self):
        return self.look is None

    def lone(self):
        return not self.uniform


class Texts(Files):
    """tables from delimited text files.  opts: what the person gave, for readtable's detection, which runs when the format is
    first needed: the pages set TreatAsMissing after the datastore is made"""
    short = "TabularTextDatastore"
    can_subset = False
    given = ("FileEncoding", "ReadVariableNames", "VariableNamingRule", "PreserveVariableNames", "NumHeaderLines", "Delimiter", "RowDelimiter",
             "TreatAsMissing", "CommentStyle", "Whitespace", "MultipleDelimitersAsOne", "TextType", "DatetimeType", "DurationType")
    settable = ("Files", "FileEncoding", "ReadVariableNames", "VariableNamingRule", "VariableNames", "NumHeaderLines", "Delimiter", "RowDelimiter",
                "TreatAsMissing", "MissingValue", "CommentStyle", "Whitespace", "MultipleDelimitersAsOne", "SelectedVariableNames", "ReadSize", "TextType")
    props = settable + ("Folders", "AlternateFileSystemRoots", "TextscanFormats", "SelectedFormats", "ExponentCharacters", "OutputType", "RowTimes",
                        "SupportedOutputFormats", "DefaultOutputFormat")
    formats = ("txt", "csv", "xlsx", "xls", "parquet", "parq")

    def __init__(self, files, folders, opts):
        self.files, self.folders, self.opts = files, folders, opts
        self.size, self.missing, self.names, self.chosen = 20000, float("nan"), None, None
        self.o = self.header = self.held = self.first = None
        # (the lines of text that the detection found before the table: how many, and the number of the last)
        self.titles = self.skipped = 0
        self.reset()

    def fresh(self):
        ds = Texts(self.files, self.folders, self.opts)
        ds.size, ds.missing, ds.names, ds.chosen, ds.o, ds.header, ds.held = self.size, self.missing, self.names, self.chosen, self.o, self.header, self.held
        ds.first, ds.titles, ds.skipped = self.first, self.titles, self.skipped
        return ds

    def reset(self):
        self.at, self.row = 0, 0

    # -------------------------------------------------------------- the format

    def options(self):
        """readtable's import options for every file, from the first one"""
        if self.o is not None:
            return self.o
        g, opts = self.opts, {}
        for k, to in (("FileEncoding", "Encoding"), ("ReadVariableNames",) * 2, ("VariableNamingRule",) * 2, ("PreserveVariableNames",) * 2, ("NumHeaderLines",) * 2,
                      ("Delimiter",) * 2, ("TreatAsMissing",) * 2, ("CommentStyle",) * 2, ("Whitespace",) * 2, ("TextType",) * 2, ("DatetimeType",) * 2,
                      ("DurationType",) * 2):
            if k in g:
                opts[to] = g[k]
        ending = self.ending()
        if ending != "\\r\\n":
            opts["LineEnding"] = Char(ending)
        joined = "MultipleDelimitersAsOne" in g and truth(g["MultipleDelimitersAsOne"], "MultipleDelimitersAsOne")
        # (each delimiter ends a field, also at a line's start and end: the page of Delimiter)
        opts.update(ConsecutiveDelimitersRule=Char("join" if joined else "split"), LeadingDelimitersRule=Char("keep"), TrailingDelimitersRule=Char("keep"),
                    ExtraColumnsRule=Char("error"), ImportErrorRule=Char("error"))
        name = "tabularTextDatastore"
        o = reader().detect(name, self.files[0], opts)
        for v in o.vars:
            if v.type not in ("double", "char", "string", "datetime", "duration"):
                raise _err("%s: variable '%s' has hexadecimal or binary numbers, whose class in a datastore isn't documented." % (name, v.name))
            if v.type != "double":
                # (TreatAsMissing is for numeric fields only: its page)
                v.p.pop("TreatAsMissing", None)
        for k in ("ExtraColumnsRule", "ImportErrorRule"):
            o.p[k] = "error"
        # (the table's first line, by its place among the lines that are neither empty nor a comment: that is how the other
        # files have it, whose lines can have other numbers)
        lines, top = self.entries(self.files[0], o), o.p["VariableNamesLine"]
        at = [i for i, _ in lines].index(top or o.p["DataLines"][0][0])
        self.header = self.cells(lines[at], o) if top else None
        self.titles, self.skipped = at, lines[at - 1][0] if at else 0
        self.o, self.first = o, self.files[0]
        if self.names is not None and len(self.names) != len(o.vars):
            n, self.names, self.o = len(self.names), None, None
            raise _err("VariableNames has %d names, and the files have %d variables." % (n, len(o.vars)))
        return o

    def ending(self):
        return text_of(self.opts["RowDelimiter"], "RowDelimiter").replace("\r", "\\r").replace("\n", "\\n") if "RowDelimiter" in self.opts else "\\r\\n"

    def entries(self, path, o):
        """(number, line) of a file's lines after the header lines given that are neither empty nor a comment"""
        lines = reader().table_lines(path, reader().codec(Char(o.p["Encoding"])), o.p["LineEnding"])
        skip = whole(self.opts["NumHeaderLines"], "NumHeaderLines", 0) if "NumHeaderLines" in self.opts else 0
        blank = o.blank()
        return [(i, s) for i, s in reader().uncommented(lines, o.p["CommentStyle"], " \t\b") if i > skip and s.strip(blank)]

    def cells(self, line, o):
        return [reader().plain(x, o.blank()) for x in reader().split_line(line[1], o, line[0])]

    def placed(self, path, lines, o):
        """o with the places of the names and the data in a file other than the first, whose lines are these"""
        name, k = "tabularTextDatastore", self.titles
        for i, s in lines[:k]:
            f = self.cells((i, s), o)
            if len(f) != 1 or reader().kind_of(f[0]) != "s":
                raise _err("%s: the first file has %d line%s of text before its table, and line %d of '%s' could be data: say how many lines to "
                           "skip with NumHeaderLines." % (name, k, "" if k == 1 else "s", i, path))
        if self.header is not None:
            if len(lines) <= k or self.cells(lines[k], o) != self.header:
                raise _err("%s: %s of '%s' doesn't have the variables' names of the first file, so it isn't clear whether it is data: "
                           "use files with the same names, or ReadVariableNames=false." % (name, "line %d" % lines[k][0] if len(lines) > k else "the end", path))
            o.p["VariableNamesLine"] = lines[k][0]
            k += 1
        # (a file that ends here has no rows)
        o.p["DataLines"] = [(lines[k][0] if len(lines) > k else np.inf, np.inf)]

    def all_names(self):
        o = self.options()
        return list(self.names) if self.names is not None else [v.name for v in o.vars]

    def places(self):
        return self.chosen if self.chosen is not None else list(range(len(self.options().vars)))

    # -------------------------------------------------------------- reading

    def table(self, i):
        """all rows of the chosen variables of file i; the last one read is kept"""
        o, path, k = self.options(), self.files[i], self.places()
        stamp = os.stat(path)
        key = (path, stamp.st_mtime_ns, stamp.st_size, tuple(k), repr(self.missing), tuple(self.names or ()))
        if self.held is not None and self.held[0] == key:
            return self.held[1]
        name = "tabularTextDatastore"
        o = o.copy()
        lines = self.entries(path, o) if path != self.first or o.p["CommentStyle"] else []
        if path != self.first:
            self.placed(path, lines, o)
        if o.p["CommentStyle"]:
            for j, s in lines:
                if any(x.strip(" \t\b").startswith(o.p["CommentStyle"][0]) for x in reader().split_line(s, o, j)):
                    raise _err("%s: line %d of '%s' has a comment after data: that is not supported in Sagebrush yet." % (name, j, path))
        for v in o.vars:
            if v.type == "double" and self.missing == self.missing:
                v.p["FillValue"] = self.missing
        o.chosen = sorted(set(k))
        t = reader().read(name, path, o)
        names = self.all_names()
        t.names = [names[j] for j in o.chosen]
        if o.chosen != k:
            t = t.select(None, [o.chosen.index(j) for j in k])
        self.held = (key, t)
        return t

    def hasdata(self):
        # (files without rows are passed over)
        while self.at < len(self.files):
            if self.row < self.table(self.at).n:
                return True
            self.at, self.row = self.at + 1, 0
        return False

    def rows(self, t, lo, hi):
        return t.select(None if lo == 0 and hi == t.n else np.arange(lo, hi), list(range(len(t.vars)))).copy()

    def read(self):
        t = self.table(self.at)
        # (a read stays within one file: its info names one)
        lo, hi = self.row, t.n if self.size == "file" else min(t.n, self.row + self.size)
        t = self.rows(t, lo, hi)
        self.row = hi

        def info():
            raise _err("read: the second output for a TabularTextDatastore is not supported in Sagebrush: which characters NumCharactersRead and "
                       "Offset count isn't documented.")
        return t, info

    def all(self):
        ds = self.fresh()
        return _m.vcat([ds.table(i).copy() for i in range(len(self.files))])

    def preview(self):
        t = self.fresh().table(0)
        if not t.n and len(self.files) > 1:
            raise _err("preview: the first file has no data.")
        return self.rows(t, 0, min(8, t.n))

    def preview_is_read(self):
        n = self.table(0).n
        return n > 0 and min(8, n) == (n if self.size == "file" else min(n, self.size))

    # -------------------------------------------------------------- properties

    def textscan(self, k):
        """textscan's formats of the variables k"""
        out = []
        for j in k:
            v = self.options().vars[j]
            if v.type in ("datetime", "duration"):
                raise _err("The format of the variable '%s', of type %s, is not supported in Sagebrush yet." % (v.name, v.type))
            out.append("%f" if v.type == "double" else "%q")
        return out

    def own(self, name):
        g = self.opts
        if name in ("VariableNames", "SelectedVariableNames"):
            n = self.all_names()
            return cellstr(n if name == "VariableNames" else [n[j] for j in self.places()])
        if name in ("TextscanFormats", "SelectedFormats"):
            return cellstr(self.textscan(range(len(self.options().vars)) if name == "TextscanFormats" else self.places()))
        if name == "ReadSize":
            return Char("file") if self.size == "file" else float(self.size)
        if name == "MissingValue":
            return self.missing
        if name == "RowTimes":
            return np.zeros((0, 0))
        if name == "SupportedOutputFormats":
            return strings(self.formats)
        if name == "DefaultOutputFormat":
            return Str("txt")
        if name == "NumHeaderLines":
            self.options()
            return float(self.skipped if name not in g else whole(g[name], name, 0))
        if name == "ReadVariableNames":
            return bool(self.options().p["VariableNamesLine"])
        if name == "MultipleDelimitersAsOne":
            return name in g and truth(g[name], name)
        if name == "Delimiter":
            d = self.options().p["Delimiter"]
            return Char(d[0]) if len(d) == 1 else cellstr(d)
        if name in ("TreatAsMissing", "CommentStyle"):
            s = list_of(g[name], name) if name in g else [""]
            return Char(s[0]) if len(s) == 1 else cellstr(s)
        if name == "VariableNamingRule":
            return Char(self.rule())
        return Char({"FileEncoding": "UTF-8", "RowDelimiter": self.ending(), "Whitespace": " \\b\\t", "TextType": "char",
                     "ExponentCharacters": "eEdD", "OutputType": "table"}[name] if name not in g or name == "RowDelimiter" else text_of(g[name], name))

    def replaced(self):
        self.anew()

    def anew(self):
        """the format is found again (the pages: "reevaluates"); what was chosen by hand can't be kept or dropped without a rule"""
        if self.names is not None or self.chosen is not None:
            raise _err("Set this property before VariableNames and SelectedVariableNames: whether they keep their values isn't documented.")
        self.o = self.header = self.held = None
        self.reset()

    def put(self, name, v):
        if name == "ReadSize":
            size = choice(v, name, ("file",)) if _m._istext(v) else whole(v, name)
            if (size == "file") != (self.size == "file"):
                self.reset()
            self.size = size
        elif name == "MissingValue":
            if one(v) is None:
                raise _err("MissingValue must be one real number.")
            self.missing = one(v)
        elif name == "VariableNames":
            names = list_of(v, name)
            if len(set(names)) != len(names) or "" in names:
                raise _err("VariableNames must be different names.")
            if self.rule() == "modify" and not all(re.fullmatch(r"[A-Za-z]\w*", x, re.A) for x in names):
                raise _err("VariableNames: names that aren't MATLAB identifiers need VariableNamingRule=\"preserve\".")
            if len(names) != len(self.options().vars):
                raise _err("VariableNames has %d names, and the files have %d variables." % (len(names), len(self.o.vars)))
            self.names = names
        elif name == "SelectedVariableNames":
            have, out = self.all_names(), []
            for s in list_of(v, name):
                if s not in have:
                    raise _err("SelectedVariableNames: the files have no variable '%s'." % s)
                out.append(have.index(s))
            if not out or len(set(out)) != len(out):
                raise _err("SelectedVariableNames must be one or more different names.")
            self.chosen = out
        else:
            self.anew()
            self.opts = dict(self.opts, **{name: _m.cp(v)})

    def rule(self):
        """(where both are given, VariableNamingRule counts, as when the names are read)"""
        if "VariableNamingRule" in self.opts:
            return text_of(self.opts["VariableNamingRule"], "VariableNamingRule").lower()
        return "preserve" if "PreserveVariableNames" in self.opts and truth(self.opts["PreserveVariableNames"], "PreserveVariableNames") else "modify"

    def blocks(self):
        def text(k):
            v = self.value(k)
            if type(v) is Cell:
                raise _err("Display of a TabularTextDatastore with several texts in %s is not supported in Sagebrush yet: end the statement with a "
                           "semicolon." % k)
            return "'%s'" % _m._text(v)
        if self.size == "file":
            raise _err("Display of a TabularTextDatastore with ReadSize 'file' is not supported in Sagebrush yet: end the statement with a semicolon.")

        def flag(k):
            return "true" if self.value(k) else "false"
        names, k = self.all_names(), self.places()
        parts = [("", [("Files", block(self.files, 29)), ("Folders", block(self.folders, 29)), ("FileEncoding", text("FileEncoding")),
                       ("AlternateFileSystemRoots", "{}"), ("VariableNamingRule", "'%s'" % self.rule()), ("ReadVariableNames", flag("ReadVariableNames")),
                       ("VariableNames", row(names)), ("DatetimeLocale", "en_US")]),
                 ("  Text Format Properties:", [("NumHeaderLines", "%d" % self.value("NumHeaderLines")), ("Delimiter", text("Delimiter")),
                                                ("RowDelimiter", text("RowDelimiter")), ("TreatAsMissing", text("TreatAsMissing")),
                                                ("MissingValue", _m._num2str_g(self.missing))]),
                 ("  Advanced Text Format Properties:", [("TextscanFormats", row(self.textscan(range(len(names))))), ("TextType", text("TextType")),
                                                         ("ExponentCharacters", "'eEdD'"), ("CommentStyle", text("CommentStyle")),
                                                         ("Whitespace", text("Whitespace")), ("MultipleDelimitersAsOne", flag("MultipleDelimitersAsOne"))]),
                 ("  Properties that control the table returned by preview, read, readall:",
                  [("SelectedVariableNames", row([names[j] for j in k])), ("SelectedFormats", row(self.textscan(k))), ("ReadSize", "%d rows" % self.size),
                   ("OutputType", "'table'"), ("RowTimes", "[]")]),
                 ("  Write-specific Properties:", [("SupportedOutputFormats", quoted(self.formats)), ("DefaultOutputFormat", '"txt"')])]
        out = []
        for head, rows in parts:
            out.append("\n".join(([head] if head else []) + ["%s: %s" % (k.rjust(27), v) for k, v in rows]))
        return ["  TabularTextDatastore with properties:"], ["\n\n".join(out)], True


class Joined(Datastore):
    """what combine and transform make: under, copies of the datastores they were given"""
    props = ("UnderlyingDatastores",)
    unknown = ("SupportedOutputFormats", "DefaultOutputFormat")

    def value(self, name):
        return Cell(list(self.under), (1, len(self.under)))

    @property
    def can_subset(self):
        return all(d.can_subset for d in self.under)

    # (isPartitionable's page: combined ones when all below have a subset function, transformed ones when all are partitionable)
    can_partition = can_subset

    def with_under(self, under):
        raise NotImplementedError

    def fresh(self):
        return self.with_under([d.fresh() for d in self.under])

    def reset(self):
        for d in self.under:
            d.reset()

    def hasdata(self):
        return all([d.hasdata() for d in self.under])

    def count(self):
        n = {d.count() for d in self.under}
        if len(n) != 1:
            raise _err("The underlying datastores have different numbers of files or rows: dividing them is not supported in Sagebrush.")
        return n.pop()

    def pick(self, k):
        self.count()
        return self.with_under([d.pick(k) for d in self.under])

    def ended(self):
        """after the last read: whether the data below ended together"""
        if any([d.hasdata() for d in self.under]):
            raise _err("readall: the underlying datastores end after different numbers of reads.")


class Combined(Joined):
    short = "CombinedDatastore"

    def __init__(self, under):
        self.under = under

    def with_under(self, under):
        return Combined(under)

    def read(self):
        got = [d.read() for d in self.under]
        info = [g[1] for g in got]
        return _m.hcat([d.wrap(g[0]) for d, g in zip(self.under, got)]), lambda: Cell([f() for f in info], (1, len(info)))

    def all(self):
        parts = [d.boxed() for d in self.under]
        if len({_m._dims(p)[0] for p in parts}) != 1:
            raise _err("readall: the underlying datastores have different numbers of rows: %s." % ", ".join("%d" % _m._dims(p)[0] for p in parts))
        return _m.hcat(parts)

    def preview(self):
        return _m.hcat([d.wrap(d.preview()) for d in self.under])

    def preview_is_read(self):
        return all(d.preview_is_read() for d in self.under)


def celled(d):
    """every read of a datastore of files, in a cell unless it is a cell array"""
    out = [x if type(x) is Cell else Cell([x], (1, 1)) for x in d.reads()]
    return _m.vcat(out) if out else Cell([], (0, 1))


class Sequence(Joined):
    short = "SequentialDatastore"

    def __init__(self, under):
        self.under = under

    def with_under(self, under):
        return Sequence(under)

    def now(self):
        return next((d for d in self.under if d.hasdata()), None)

    def hasdata(self):
        return self.now() is not None

    def read(self):
        return self.now().read()

    def all(self):
        # (the readalls of the datastores one below the other: a cell for each file's data)
        return _m.vcat([celled(d) if d.lone() else d.all() for d in self.under])

    def preview(self):
        d = self.fresh().now()
        return Datastore.preview(self) if d is None else d.preview()

    def preview_is_read(self):
        d = self.fresh().now()
        return d is None or d.preview_is_read()

    def lone(self):
        return any(d.lone() for d in self.under)

    def count(self):
        raise _err("Dividing or shuffling a SequentialDatastore is not supported in Sagebrush yet: divide the datastores it is made of.")


class Transformed(Joined):
    short = "TransformedDatastore"
    props = ("UnderlyingDatastores", "Transforms", "IncludeInfo")

    def __init__(self, under, fcn, include):
        self.under, self.fcn, self.include = under, fcn, include

    @property
    def can_partition(self):
        return all(d.can_partition for d in self.under)

    def with_under(self, under):
        return Transformed(under, self.fcn, self.include)

    def value(self, name):
        if any(type(d) is Transformed for d in self.under):
            raise _err("The properties of a transformation of a transformed datastore are not supported in Sagebrush: which of the two holds what "
                       "isn't documented.")
        if name == "UnderlyingDatastores":
            return Joined.value(self, name)
        return Cell([self.fcn], (1, 1)) if name == "Transforms" else self.include

    def read(self):
        got = [d.read() for d in self.under]
        data = [g[0] for g in got]
        if self.include:
            r = call(self.fcn, data + [g[1]() for g in got], 2)
            return r[0], lambda: r[1]

        def info():
            if len(got) > 1:
                raise _err("read: the second output for a transformation of several datastores isn't documented, but with IncludeInfo.")
            return got[0][1]()
        return call(self.fcn, data)[0], info

    def preview(self):
        if not self.preview_is_read():
            raise _err("preview: how much data the transformation gets isn't documented for these datastores: use read and then reset.")
        return Datastore.preview(self)

    def preview_is_read(self):
        return all(d.preview_is_read() for d in self.under)

    def lone(self):
        return all(d.lone() for d in self.under)

# ------------------------------------------------------------------ making them


NOT_YET = ("AlternateFileSystemRoots",)
PLACES = ("FileExtensions", "IncludeSubfolders")


def files_of(name, location, opts, supported):
    exts = chosen_extensions(opts.pop("FileExtensions")) if "FileExtensions" in opts else None
    deep = "IncludeSubfolders" in opts and truth(opts.pop("IncludeSubfolders"), "IncludeSubfolders")
    return located(name, location, exts, supported, deep)


@bs("arrayDatastore", sparse=True)
def arraydatastore_(a, *args):
    """arrayDatastore(A, Name=Value): a datastore of an array in memory, read by rows or along IterationDimension"""
    name = "arrayDatastore"
    opts = pairs(name, args, Arrays.props)
    if type(a) is _m.Sparse or isinstance(a, Datastore) or _m._iscallable(a) or isinstance(a, _m.HandleObj):
        raise _err("arrayDatastore of a value of class %s is not supported in Sagebrush." % ("sparse" if type(a) is _m.Sparse else _m.class_(a)))
    size = whole(opts["ReadSize"], "ReadSize") if "ReadSize" in opts else 1
    dim = whole(opts["IterationDimension"], "IterationDimension") if "IterationDimension" in opts else 1
    kind = choice(opts["OutputType"], "OutputType", ("cell", "same")) if "OutputType" in opts else "cell"
    Arrays.agree(dim, kind)
    return Arrays(_m.cp(a), size, dim, kind)


@bs("tabularTextDatastore")
def tabulartextdatastore_(location, *args):
    """tabularTextDatastore(location, Name=Value): a datastore of delimited text files, read as tables"""
    name = "tabularTextDatastore"
    own = ("SelectedVariableNames", "ReadSize", "MissingValue", "VariableNames")
    opts = pairs(name, args, PLACES + Texts.given + own + ("OutputType", "DatetimeLocale"),
                 NOT_YET + ("RowTimes", "TextscanFormats", "SelectedFormats", "ExponentCharacters"))
    kind = choice(opts.pop("OutputType"), "OutputType", ("auto", "table", "timetable")) if "OutputType" in opts else "auto"
    if kind == "timetable":
        raise _err("%s: timetables are not supported in Sagebrush yet." % name)
    if "DatetimeLocale" in opts and text_of(opts.pop("DatetimeLocale"), "DatetimeLocale") != "en_US":
        raise _err("%s: only the DatetimeLocale en_US is supported in Sagebrush." % name)
    files, folders = files_of(name, location, opts, TEXTS)
    ds = Texts(files, folders, {k: _m.cp(v) for k, v in opts.items() if k not in own})
    for k in ("ReadSize", "MissingValue", "VariableNames", "SelectedVariableNames"):
        if k in opts:
            ds.put(k, opts[k])
    return ds


@bs("imageDatastore")
def imagedatastore_(location, *args):
    """imageDatastore(location, Name=Value): a datastore of image files, with labels"""
    name = "imageDatastore"
    opts = pairs(name, args, PLACES + ("LabelSource", "ReadSize", "Labels", "ReadFcn"), NOT_YET)
    files, folders = files_of(name, location, opts, IMAGES)
    ds = Images(files, folders)
    source = choice(opts["LabelSource"], "LabelSource", ("none", "foldernames")) if "LabelSource" in opts else "none"
    if source == "foldernames" and "Labels" in opts:
        raise _err("%s: give LabelSource or Labels, not both." % name)
    for k in ("ReadSize", "Labels", "ReadFcn"):
        if k in opts:
            ds.put(k, opts[k])
    ds.by_folder = source == "foldernames"
    return ds


@bs("fileDatastore")
def filedatastore_(location, *args):
    """fileDatastore(location, ReadFcn=@f, Name=Value): a datastore of files that a function of one's own reads"""
    name = "fileDatastore"
    opts = pairs(name, args, PLACES + ("ReadFcn", "UniformRead", "PreviewFcn", "ReadMode"), NOT_YET + ("BlockSize", "CreateLocalCopy"))
    if "ReadFcn" not in opts:
        raise _err("fileDatastore: give the function that reads a file, ReadFcn=@f.")
    if "ReadMode" in opts and choice(opts["ReadMode"], "ReadMode", ("file", "partialfile", "bytes")) != "file":
        raise _err("fileDatastore: reading files in parts (ReadMode) is not supported in Sagebrush yet.")
    files, folders = files_of(name, location, opts, None)
    return Custom(files, folders, function(opts["ReadFcn"], "ReadFcn"), "UniformRead" in opts and truth(opts["UniformRead"], "UniformRead"),
                  function(opts["PreviewFcn"], "PreviewFcn") if "PreviewFcn" in opts else None)


@bs("spreadsheetDatastore")
def spreadsheetdatastore_(location, *args):
    """spreadsheetDatastore(location): refused, as Sagebrush doesn't read spreadsheet files yet"""
    raise _err("spreadsheetDatastore: spreadsheet files are not supported in Sagebrush yet: save them as .csv files and use tabularTextDatastore.")


@bs("datastore")
def datastore_(location, *args):
    """datastore(location, Name=Value): the datastore for the files' extensions, or of the Type given"""
    name = "datastore"
    if len(args) % 2:
        raise _err("%s: name-value arguments come in pairs." % name)
    make = {"tabulartext": tabulartextdatastore_, "image": imagedatastore_, "file": filedatastore_, "spreadsheet": spreadsheetdatastore_}
    kind, rest, places = None, [], {}
    for k, v in zip(args[::2], args[1::2]):
        s = text_of(k, "%s: an argument's name" % name).lower()
        if s == "type":
            kind = text_of(v, "Type").lower()
            continue
        if s == "includesubfolders":
            places["IncludeSubfolders"] = v
        elif s == "fileextensions":
            places["FileExtensions"] = v
        rest += [k, v]
    if kind is None:
        if "FileExtensions" in places:
            raise _err("datastore: with FileExtensions, give the Type too.")
        found = files_of(name, location, places, None)[0]
        kinds = {"image" if e in IMAGES else "tabulartext" if e in TEXTS else "spreadsheet" if e in SHEETS else e for e in map(extension, found)}
        if len(kinds) > 1:
            raise _err("datastore: the location has files of several kinds: say with Type which are meant.")
        kind = kinds.pop()
        if kind not in make:
            raise _err("datastore: files with the extension '%s' are not supported in Sagebrush: give a Type, or use fileDatastore with a function "
                       "that reads them." % kind)
    if kind not in make:
        raise _err("datastore: the Type '%s' is not supported in Sagebrush." % kind)
    return make[kind](location, *rest)


@bs("combine")
def combine_(*args):
    """combine(ds1, ds2, ..., ReadOrder=order): the datastores read side by side, or one after the other ("sequential")"""
    stores = []
    for a in args:
        if not isinstance(a, Datastore):
            break
        stores.append(a)
    opts = pairs("combine", args[len(stores):], ("ReadOrder",)) if stores else {}
    if len(stores) < 2:
        raise _err("combine: give two or more datastores that Sagebrush has made (a datastore class of one's own isn't supported).")
    order = choice(opts["ReadOrder"], "ReadOrder", ("associated", "sequential")) if opts else "associated"
    return (Combined if order == "associated" else Sequence)([d.fresh() for d in stores])


@bs("transform")
def transform_(*args):
    """transform(ds1, ..., dsN, @fcn, IncludeInfo=tf): a datastore of what fcn makes of each read"""
    first = next((i for i, a in enumerate(args) if _m._istext(a)), len(args))
    opts = pairs("transform", args[first:], ("IncludeInfo",))
    main = args[:first]
    fcns = [i for i, a in enumerate(main) if _m._iscallable(a)]
    stores = [a for a in main if isinstance(a, Datastore)]
    if len(fcns) != 1 or fcns[0] not in (0, len(main) - 1) or not stores or len(stores) + 1 != len(main):
        raise _err("transform: give one or more datastores that Sagebrush has made, and one function handle before or after them.")
    return Transformed([d.fresh() for d in stores], main[fcns[0]], "IncludeInfo" in opts and truth(opts["IncludeInfo"], "IncludeInfo"))

# ------------------------------------------------------------------ reading


def need(name, ds, kinds=Datastore, what="a datastore"):
    if not isinstance(ds, kinds):
        raise _err("%s: the first input must be %s; a value of class %s is not supported in Sagebrush." % (name, what, _m.class_(ds)),
                   "MATLAB:UndefinedFunction")
    return ds


@bi("read")
def read_(nargout, ds):
    """[data, info] = read(ds): the next part of a datastore's data"""
    need("read", ds)
    if not ds.hasdata():
        raise ds.done()
    data, info = ds.read()
    return [data, info()] if nargout > 1 else data


@bs("readall")
def readall_(ds, *args):
    """readall(ds): all the data of a datastore, whatever was read before; its position stays"""
    need("readall", ds)
    opts = pairs("readall", args, ("UseParallel",))
    if opts:
        v = opts["UseParallel"]
        if choice(v, "UseParallel", ("off", "auto", "on")) == "on" if _m._istext(v) else truth(v, "UseParallel"):
            raise _err("readall: reading in parallel is not supported in Sagebrush.")
    return ds.all()


@bs("hasdata")
def hasdata_(ds):
    """hasdata(ds): whether read has more data to give"""
    return need("hasdata", ds).hasdata()


def reset_(ds):
    """reset(ds): the datastore as if nothing had been read"""
    need("reset", ds).reset()


@bi("readimage")
def readimage_(nargout, ds, i):
    """[img, info] = readimage(imds, i): image i of an ImageDatastore; its position stays"""
    need("readimage", ds, Images, "an ImageDatastore")
    k = whole(i, "readimage: the image's number")
    if k > len(ds.files):
        raise _err("readimage: the datastore has %d files." % len(ds.files))
    img = ds.image(ds.files[k - 1])
    if nargout < 2:
        return img
    alone = ds.fresh()
    alone.size = 1
    return [img, alone.info([k - 1])]


def preview_ds(nargout, ds, *args):
    """preview(ds): the first data of a datastore; its position stays"""
    if args:
        raise _err("preview: a datastore takes no further input.")
    return ds.preview()


def with_preview():
    """gives preview, which files_readtable defines, its version for datastores: before the first one is used"""
    if not PREVIEWED:
        PREVIEWED.append(True)
        for c in (Arrays, Images, Custom, Texts, Combined, Sequence, Transformed):
            overload(c, "preview")(preview_ds)


PREVIEWED = []

# ------------------------------------------------------------------ dividing


@bs("isSubsettable")
def issubsettable_(ds):
    """isSubsettable(ds): whether subset works"""
    return need("isSubsettable", ds).can_subset


@bs("isShuffleable")
def isshuffleable_(ds):
    """isShuffleable(ds): whether shuffle works"""
    return need("isShuffleable", ds).can_subset


@bs("isPartitionable")
def ispartitionable_(ds):
    """isPartitionable(ds): whether partition works"""
    return need("isPartitionable", ds).can_partition


@bs("subset")
def subset_(ds, indices):
    """subset(ds, indices): a datastore of the files or rows with these numbers, or where a logical vector is true"""
    if not need("subset", ds).can_subset:
        raise _err("subset: a %s of these files has no subset function." % ds.short)
    n = ds.count()
    if not _m._isnumlike(indices) or _m._istext(indices) or sum(d != 1 for d in _m._dims(indices)) > 1:
        raise _err("subset: the indices must be a vector of numbers or of logical values.")
    a = _m._arr(indices).reshape(-1)
    if a.dtype.kind == "b":
        if len(a) != n:
            raise _err("subset: the logical vector must have %d elements, one for each file or row." % n)
        return ds.pick(np.nonzero(a)[0].tolist())
    if a.dtype.kind == "c" or not np.all((a >= 1) & (a <= n) & (a == np.floor(a))):
        raise _err("subset: the indices must be whole numbers from 1 to %d." % n)
    k = [int(x) - 1 for x in a]
    if len(set(k)) != len(k):
        raise _err("subset: the indices must be different.")
    return ds.pick(k)


@bs("shuffle")
def shuffle_(ds):
    """shuffle(ds): a datastore of the same data in a random order, drawn as randperm does"""
    if not need("shuffle", ds).can_subset:
        raise _err("shuffle: a %s of these files can't be shuffled." % ds.short)
    n = ds.count()
    return ds.pick([int(x) - 1 for x in _m._farr(_m._B["randperm"].call(1, [float(n)])).reshape(-1)])


def part_of_texts(ds, k):
    out = ds.fresh()
    # (the format stays that of the first file of all)
    out.options()
    out.files = [ds.files[i] for i in k]
    return out


def divided(ds, k, n):
    """the part of ds with the files or rows k, for partition into n parts"""
    if type(ds) is Transformed:
        return ds.with_under([divided(d, share(d.count(), *n), n) for d in ds.under])
    if type(ds) is Texts:
        if n[0] > len(ds.files):
            raise _err("partition: cutting a text file into parts is not supported in Sagebrush: use at most as many parts as files (%d)." % len(ds.files))
        return part_of_texts(ds, k)
    return ds.pick(k)


@bs("partition")
def partition_(ds, n, index):
    """partition(ds, n, index), partition(ds, "Files", index or name): one part of the datastore's data"""
    if not need("partition", ds).can_partition:
        raise _err("partition: this %s can't be partitioned." % ds.short)
    if _m._istext(n):
        choice(n, "partition: the second input", ("files",))
        if not isinstance(ds, Files):
            raise _err("partition: a %s has no Files." % ds.short)
        if _m._istext(index):
            f = _m._text(index)
            if ds.files.count(f) != 1:
                raise _err("partition: the datastore's Files %s '%s'." % ("have no" if f not in ds.files else "have more than one", f))
            k = ds.files.index(f)
        else:
            k = whole(index, "partition: the file's number") - 1
            if k >= len(ds.files):
                raise _err("partition: the datastore has %d files." % len(ds.files))
        return part_of_texts(ds, [k]) if type(ds) is Texts else ds.pick([k])
    n, i = whole(n, "partition: the number of parts"), whole(index, "partition: the part's number")
    if i > n:
        raise _err("partition: the part's number must be at most the number of parts, %d." % n)
    return divided(ds, share(ds.count(), n, i), (n, i))


@bs("numpartitions")
def numpartitions_(ds, *args):
    """numpartitions(ds): the default number of parts, known only for one small file"""
    if not need("numpartitions", ds).can_partition:
        raise _err("numpartitions: this %s can't be partitioned." % ds.short)
    if args:
        raise _err("numpartitions: parallel pools are not supported in Sagebrush.")
    if isinstance(ds, Files) and len(ds.files) == 1 and os.path.getsize(ds.files[0]) <= 1 << 20:
        return 1.0
    raise _err("numpartitions: the default number of parts of this datastore isn't documented: choose a number for partition yourself.")

# ------------------------------------------------------------------ writing


@bs("writeall")
def writeall_(ds, location, *args):
    """writeall(ds, folder, FolderLayout="flatten", Name=Value): a text file for each file of a TabularTextDatastore"""
    name = "writeall"
    need(name, ds)
    opts = pairs(name, args, ("OutputFormat", "FolderLayout", "FilenamePrefix", "FilenameSuffix", "UseParallel", "WriteVariableNames", "Delimiter"),
                 ("WriteFcn", "Quality", "QuoteStrings", "Encoding", "BitsPerSample", "BitRate"))
    if type(ds) is not Texts:
        raise _err("writeall: writing the data of a %s is not supported in Sagebrush yet: only a TabularTextDatastore's is." % ds.short)
    folder = text_of(location, "writeall: the folder")
    if re.match(r"[A-Za-z][A-Za-z0-9+.-]+://", folder):
        raise _err("writeall: writing to an internet address is not supported in Sagebrush.")
    if "UseParallel" in opts:
        v = opts["UseParallel"]
        if choice(v, "UseParallel", ("off", "auto", "on")) == "on" if _m._istext(v) else truth(v, "UseParallel"):
            raise _err("writeall: writing in parallel is not supported in Sagebrush.")
    layout = choice(opts["FolderLayout"], "FolderLayout", ("duplicate", "flatten")) if "FolderLayout" in opts else "duplicate"
    if layout != "flatten":
        raise _err("writeall: which folders the layout 'duplicate' makes isn't documented exactly: give FolderLayout=\"flatten\", which is supported in Sagebrush.")
    kind = text_of(opts["OutputFormat"], "OutputFormat").lower() if "OutputFormat" in opts else "txt"
    if kind not in ("txt", "csv", "dat", "asc"):
        raise _err("writeall: the output format '%s' is not supported in Sagebrush: txt, csv, dat and asc are." % kind)
    ends = [text_of(opts[k], k) if k in opts else "" for k in ("FilenamePrefix", "FilenameSuffix")]
    if any(os.sep in x for x in ends):
        raise _err("writeall: FilenamePrefix and FilenameSuffix can't have a folder.")
    out = []
    for f in ds.files:
        base = os.path.basename(f)
        out.append(os.path.join(folder, ends[0] + (base[:base.rindex(".")] if "." in base else base) + ends[1] + "." + kind))
    if len(set(out)) != len(out):
        raise _err("writeall: two files of the datastore have the same name, and FolderLayout \"flatten\" puts them into one folder.")
    if any(os.path.exists(p) and os.path.samefile(p, f) for p in out for f in ds.files):
        raise _err("writeall: a file of the datastore would be written over: choose another folder.")
    more = [Char("FileType"), Char("text")]
    for k in ("WriteVariableNames", "Delimiter"):
        if k in opts:
            more += [Char(k), opts[k]]
    from _matlab_fn.files_writetable import writable
    writable(name)
    src = ds.fresh()
    for i, p in enumerate(out):
        t = src.table(i)
        os.makedirs(folder, exist_ok=True)
        _m._B["writetable"].call(0, [t, Char(p)] + more)

# ------------------------------------------------------------------ mapreducer


class MapReducer(ValueObj):
    """the execution environment of mapreduce and tall arrays: here always this session"""
    shape = (1, 1)
    mclass = "MapReducer"  # (its page calls it a MapReducer object; the full name of its class: not confirmed)
    made = []  # the visible ones, the last one the global environment

    def __init__(self, visible):
        self.visible = visible

    @property
    def a(self):
        raise _err("This operation on a MapReducer object is not supported in Sagebrush.")

    def copy(self):
        return self

    def brief(self, in_cell):
        return "1×1 MapReducer" if in_cell else "[1×1 MapReducer]"

    def equal(self, other, nan_equal):
        return self is other

    def join(self, vals, dim):
        raise _err("MapReducer objects can't be joined into an array.")

    def operator(self, name, a, b):
        raise _err("Operators on MapReducer objects are not supported.")

    def getprop(self, name):
        if name != "ObjectVisibility":
            raise _err("The property '%s' of a MapReducer object is not known to Sagebrush." % name)
        return Char("On" if self.visible else "Off")

    def setprop(self, name, v):
        raise _err("Setting a property of a MapReducer object is not supported in Sagebrush: use mapreducer's ObjectVisibility argument.")

    def blocks(self):
        raise _err("Display of a MapReducer object is not supported in Sagebrush: end the statement with a semicolon.")


@bi("mapreducer")
def mapreducer_(nargout, *args):
    """mr = mapreducer(0 or mr, ObjectVisibility=v): this session as the environment of mapreduce and tall arrays"""
    args = list(args)
    mr = None
    if args and not _m._istext(args[0]):
        x = args.pop(0)
        if type(x) is MapReducer:
            mr = x
        elif one(x) != 0.0:
            raise _err("mapreducer: only this session, mapreducer(0), is supported in Sagebrush: there are no parallel pools or clusters.")
    opts = pairs("mapreducer", args, ("ObjectVisibility",))
    visible = choice(opts["ObjectVisibility"], "ObjectVisibility", ("on", "off")) == "on" if opts else True
    if mr is None:
        mr = MapReducer(visible)
    elif opts:
        raise _err("mapreducer: ObjectVisibility with a MapReducer object that exists is not supported in Sagebrush.")
    if mr.visible:
        MapReducer.made[:] = [x for x in MapReducer.made if x is not mr] + [mr]
    return mr if nargout else _m.NOVAL


@bs("gcmr")
def gcmr_(*args):
    """mr = gcmr, gcmr("nocreate"): the current environment of mapreduce, made if there is none"""
    if len(args) > 1:
        raise _err("gcmr: too many inputs.")
    if args:
        choice(args[0], "gcmr: the input", ("nocreate",))
    if not MapReducer.made:
        if args:
            return np.zeros((0, 0))
        MapReducer.made.append(MapReducer(True))
    return MapReducer.made[-1]


@overload(MapReducer, "delete")
def _delete(nargout, *args):
    MapReducer.made[:] = [x for x in MapReducer.made if not any(x is a for a in args)]
    return _m.NOVAL
