"""Built-in data frames, captured by dput() in R 4.5.3 (C.UTF-8), and the other datasets (rill-data: _rill/data/).

The payload is imported on the first supported dataset lookup. Each entry
keeps the row names, the recorded attribute order and typed column vectors.
A signed row count is R's compact row-name form: negative means automatic.

The sets in _rill/data/ are value trees recorded by scripts/rill-datasets.py: (type, values, attributes), the
attributes in R's order and automatic row names as ("auto", n); stored() builds a fresh value from one, and data()
copies sets into the global environment as R's data() does.  Each set's source is in DATASETS.md.
"""

from . import factors, mem
from .eval import PLAIN, NotSupported, RError, force_arg
from .lists import names_of
from .values import GLOBAL_ENV, NULL, Lang, REnv, RList, RVector, Sym

# data()'s names that load several objects: {name: (object, ...)} (R 4.5.3 as a black box: ls() of
# a new environment after data(list = name, envir = it), for the names data(package = "datasets") gives in parentheses)
FILES = {"BJsales": ("BJsales", "BJsales.lead"), "beavers": ("beaver1", "beaver2"), "euro": ("euro", "euro.cross"),
         "UKLungDeaths": ("fdeaths", "ldeaths", "mdeaths"), "freeny": ("freeny", "freeny.x", "freeny.y"),
         "penguins": ("penguins", "penguins_raw"), "stackloss": ("stack.loss", "stack.x", "stackloss"),
         "state": ("state.abb", "state.area", "state.center", "state.division", "state.name", "state.region",
                   "state.x77"),
         "sunspot.month": ("sunspot.m2014", "sunspot.month")}


def _count(node, counts):
    """The elements of each type a value tree builds (its reservation)."""
    if node[0] == "auto":
        counts["integer"] = counts.get("integer", 0) + node[1]
        return
    t, vals, attrs = node
    counts[t] = counts.get(t, 0) + len(vals)
    if t == "list":
        for v in vals:
            _count(v, counts)
    for _, a in attrs:
        _count(a, counts)


def _build(node):
    if node[0] == "auto":
        from .frames import _auto_rows
        return _auto_rows(node[1])
    t, vals, attrs = node
    built = {name: _build(a) for name, a in attrs} or None
    if t == "list":
        return RList([_build(v) for v in vals], built)
    if t == "double":
        return RVector(t, [None if v is None else float(v) for v in vals], built)
    return RVector(t, list(vals), built)


def stored(name):
    """A fresh copy of the recorded set `name`, or None when it isn't one of rill-data's."""
    from .data_index import SETS
    if name not in SETS:
        return None
    from . import data
    tree = data.tree(name)
    counts = {}
    _count(tree, counts)
    with mem.reserve(0, "list", *[(n, t) for t, n in counts.items()]):
        return _build(tree)


def make_dataset(name, make_df, auto_rows):
    """Build fresh vectors using the data frame constructors from #2516."""
    rows, row_names_first, columns = _DATA[name]
    row_type = "integer" if isinstance(rows, int) else "character"
    nrow = abs(rows) if row_type == "integer" else len(rows)
    sizes = [(len(values), kind) for _, kind, values, _ in columns]
    sizes.extend((len(levels), "character") for _, _, _, levels in columns if levels is not None)
    with mem.reserve(len(columns), "list", (nrow, row_type), (len(columns), "character"), *sizes):
        if row_type == "character":
            row_names = RVector(row_type, list(rows))
        elif rows < 0:
            row_names = auto_rows(nrow)
        else:
            row_names = RVector(row_type, list(range(1, nrow + 1)))
        names, vectors = [], []
        for column, kind, values, levels in columns:
            names.append(column)
            if levels is None:
                vectors.append(RVector(kind, list(values)))
            else:
                vectors.append(factors.make(list(values), list(levels)))
        frame = make_df(vectors, names, row_names)
        if row_names_first:
            # dput() prints attributes in insertion order.
            frame_class = frame.attrs.pop("class")
            frame.attrs["class"] = frame_class
        return frame


# Generated from the oracle's dput(control = c("keepNA", "keepInteger",
# "niceNames", "showAttributes", "hexNumeric")), retaining full double
# precision. The row names and factor levels are recorded with the values.
_DATA = {
    # ?mtcars (Source), R 4.5.3 datasets: Henderson and Velleman (1981), Biometrics 37, 391–411, Table 1.
    "mtcars": ((
        "Mazda RX4", "Mazda RX4 Wag", "Datsun 710", "Hornet 4 Drive", "Hornet Sportabout",
        "Valiant", "Duster 360", "Merc 240D", "Merc 230", "Merc 280", "Merc 280C", "Merc 450SE",
        "Merc 450SL", "Merc 450SLC", "Cadillac Fleetwood", "Lincoln Continental",
        "Chrysler Imperial", "Fiat 128", "Honda Civic", "Toyota Corolla", "Toyota Corona",
        "Dodge Challenger", "AMC Javelin", "Camaro Z28", "Pontiac Firebird", "Fiat X1-9",
        "Porsche 914-2", "Lotus Europa", "Ford Pantera L", "Ferrari Dino", "Maserati Bora",
        "Volvo 142E",
    ), True, (
        ("mpg", "double", (
            21.0, 21.0, 22.8, 21.4, 18.7, 18.1, 14.3, 24.4, 22.8, 19.2, 17.8, 16.4, 17.3, 15.2,
            10.4, 10.4, 14.7, 32.4, 30.4, 33.9, 21.5, 15.5, 15.2, 13.3, 19.2, 27.3, 26.0, 30.4,
            15.8, 19.7, 15.0, 21.4,
        ), None),
        ("cyl", "double", (
            6.0, 6.0, 4.0, 6.0, 8.0, 6.0, 8.0, 4.0, 4.0, 6.0, 6.0, 8.0, 8.0, 8.0, 8.0, 8.0, 8.0,
            4.0, 4.0, 4.0, 4.0, 8.0, 8.0, 8.0, 8.0, 4.0, 4.0, 4.0, 8.0, 6.0, 8.0, 4.0,
        ), None),
        ("disp", "double", (
            160.0, 160.0, 108.0, 258.0, 360.0, 225.0, 360.0, 146.7, 140.8, 167.6, 167.6, 275.8,
            275.8, 275.8, 472.0, 460.0, 440.0, 78.7, 75.7, 71.1, 120.1, 318.0, 304.0, 350.0, 400.0,
            79.0, 120.3, 95.1, 351.0, 145.0, 301.0, 121.0,
        ), None),
        ("hp", "double", (
            110.0, 110.0, 93.0, 110.0, 175.0, 105.0, 245.0, 62.0, 95.0, 123.0, 123.0, 180.0, 180.0,
            180.0, 205.0, 215.0, 230.0, 66.0, 52.0, 65.0, 97.0, 150.0, 150.0, 245.0, 175.0, 66.0,
            91.0, 113.0, 264.0, 175.0, 335.0, 109.0,
        ), None),
        ("drat", "double", (
            3.9, 3.9, 3.85, 3.08, 3.15, 2.76, 3.21, 3.69, 3.92, 3.92, 3.92, 3.07, 3.07, 3.07, 2.93,
            3.0, 3.23, 4.08, 4.93, 4.22, 3.7, 2.76, 3.15, 3.73, 3.08, 4.08, 4.43, 3.77, 4.22, 3.62,
            3.54, 4.11,
        ), None),
        ("wt", "double", (
            2.62, 2.875, 2.32, 3.215, 3.44, 3.46, 3.57, 3.19, 3.15, 3.44, 3.44, 4.07, 3.73, 3.78,
            5.25, 5.424, 5.345, 2.2, 1.615, 1.835, 2.465, 3.52, 3.435, 3.84, 3.845, 1.935, 2.14,
            1.513, 3.17, 2.77, 3.57, 2.78,
        ), None),
        ("qsec", "double", (
            16.46, 17.02, 18.61, 19.44, 17.02, 20.22, 15.84, 20.0, 22.9, 18.3, 18.9, 17.4, 17.6,
            18.0, 17.98, 17.82, 17.42, 19.47, 18.52, 19.9, 20.01, 16.87, 17.3, 15.41, 17.05, 18.9,
            16.7, 16.9, 14.5, 15.5, 14.6, 18.6,
        ), None),
        ("vs", "double", (
            0.0, 0.0, 1.0, 1.0, 0.0, 1.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
            1.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0,
        ), None),
        ("am", "double", (
            1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
            1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0,
        ), None),
        ("gear", "double", (
            4.0, 4.0, 4.0, 3.0, 3.0, 3.0, 3.0, 4.0, 4.0, 4.0, 4.0, 3.0, 3.0, 3.0, 3.0, 3.0, 3.0,
            4.0, 4.0, 4.0, 3.0, 3.0, 3.0, 3.0, 3.0, 4.0, 5.0, 5.0, 5.0, 5.0, 5.0, 4.0,
        ), None),
        ("carb", "double", (
            4.0, 4.0, 1.0, 1.0, 2.0, 1.0, 4.0, 2.0, 2.0, 4.0, 4.0, 3.0, 3.0, 3.0, 4.0, 4.0, 4.0,
            1.0, 2.0, 1.0, 1.0, 2.0, 2.0, 4.0, 2.0, 1.0, 2.0, 2.0, 4.0, 6.0, 8.0, 2.0,
        ), None),
    )),
    # ?iris (Source), R 4.5.3 datasets: Fisher (1936), Annals of Eugenics 7, 179–188. Data from Anderson
    # (1935), Bulletin of the American Iris Society 59, 2–5.
    "iris": (-150, False, (
        ("Sepal.Length", "double", (
            5.1, 4.9, 4.7, 4.6, 5.0, 5.4, 4.6, 5.0, 4.4, 4.9, 5.4, 4.8, 4.8, 4.3, 5.8, 5.7, 5.4,
            5.1, 5.7, 5.1, 5.4, 5.1, 4.6, 5.1, 4.8, 5.0, 5.0, 5.2, 5.2, 4.7, 4.8, 5.4, 5.2, 5.5,
            4.9, 5.0, 5.5, 4.9, 4.4, 5.1, 5.0, 4.5, 4.4, 5.0, 5.1, 4.8, 5.1, 4.6, 5.3, 5.0, 7.0,
            6.4, 6.9, 5.5, 6.5, 5.7, 6.3, 4.9, 6.6, 5.2, 5.0, 5.9, 6.0, 6.1, 5.6, 6.7, 5.6, 5.8,
            6.2, 5.6, 5.9, 6.1, 6.3, 6.1, 6.4, 6.6, 6.8, 6.7, 6.0, 5.7, 5.5, 5.5, 5.8, 6.0, 5.4,
            6.0, 6.7, 6.3, 5.6, 5.5, 5.5, 6.1, 5.8, 5.0, 5.6, 5.7, 5.7, 6.2, 5.1, 5.7, 6.3, 5.8,
            7.1, 6.3, 6.5, 7.6, 4.9, 7.3, 6.7, 7.2, 6.5, 6.4, 6.8, 5.7, 5.8, 6.4, 6.5, 7.7, 7.7,
            6.0, 6.9, 5.6, 7.7, 6.3, 6.7, 7.2, 6.2, 6.1, 6.4, 7.2, 7.4, 7.9, 6.4, 6.3, 6.1, 7.7,
            6.3, 6.4, 6.0, 6.9, 6.7, 6.9, 5.8, 6.8, 6.7, 6.7, 6.3, 6.5, 6.2, 5.9,
        ), None),
        ("Sepal.Width", "double", (
            3.5, 3.0, 3.2, 3.1, 3.6, 3.9, 3.4, 3.4, 2.9, 3.1, 3.7, 3.4, 3.0, 3.0, 4.0, 4.4, 3.9,
            3.5, 3.8, 3.8, 3.4, 3.7, 3.6, 3.3, 3.4, 3.0, 3.4, 3.5, 3.4, 3.2, 3.1, 3.4, 4.1, 4.2,
            3.1, 3.2, 3.5, 3.6, 3.0, 3.4, 3.5, 2.3, 3.2, 3.5, 3.8, 3.0, 3.8, 3.2, 3.7, 3.3, 3.2,
            3.2, 3.1, 2.3, 2.8, 2.8, 3.3, 2.4, 2.9, 2.7, 2.0, 3.0, 2.2, 2.9, 2.9, 3.1, 3.0, 2.7,
            2.2, 2.5, 3.2, 2.8, 2.5, 2.8, 2.9, 3.0, 2.8, 3.0, 2.9, 2.6, 2.4, 2.4, 2.7, 2.7, 3.0,
            3.4, 3.1, 2.3, 3.0, 2.5, 2.6, 3.0, 2.6, 2.3, 2.7, 3.0, 2.9, 2.9, 2.5, 2.8, 3.3, 2.7,
            3.0, 2.9, 3.0, 3.0, 2.5, 2.9, 2.5, 3.6, 3.2, 2.7, 3.0, 2.5, 2.8, 3.2, 3.0, 3.8, 2.6,
            2.2, 3.2, 2.8, 2.8, 2.7, 3.3, 3.2, 2.8, 3.0, 2.8, 3.0, 2.8, 3.8, 2.8, 2.8, 2.6, 3.0,
            3.4, 3.1, 3.0, 3.1, 3.1, 3.1, 2.7, 3.2, 3.3, 3.0, 2.5, 3.0, 3.4, 3.0,
        ), None),
        ("Petal.Length", "double", (
            1.4, 1.4, 1.3, 1.5, 1.4, 1.7, 1.4, 1.5, 1.4, 1.5, 1.5, 1.6, 1.4, 1.1, 1.2, 1.5, 1.3,
            1.4, 1.7, 1.5, 1.7, 1.5, 1.0, 1.7, 1.9, 1.6, 1.6, 1.5, 1.4, 1.6, 1.6, 1.5, 1.5, 1.4,
            1.5, 1.2, 1.3, 1.4, 1.3, 1.5, 1.3, 1.3, 1.3, 1.6, 1.9, 1.4, 1.6, 1.4, 1.5, 1.4, 4.7,
            4.5, 4.9, 4.0, 4.6, 4.5, 4.7, 3.3, 4.6, 3.9, 3.5, 4.2, 4.0, 4.7, 3.6, 4.4, 4.5, 4.1,
            4.5, 3.9, 4.8, 4.0, 4.9, 4.7, 4.3, 4.4, 4.8, 5.0, 4.5, 3.5, 3.8, 3.7, 3.9, 5.1, 4.5,
            4.5, 4.7, 4.4, 4.1, 4.0, 4.4, 4.6, 4.0, 3.3, 4.2, 4.2, 4.2, 4.3, 3.0, 4.1, 6.0, 5.1,
            5.9, 5.6, 5.8, 6.6, 4.5, 6.3, 5.8, 6.1, 5.1, 5.3, 5.5, 5.0, 5.1, 5.3, 5.5, 6.7, 6.9,
            5.0, 5.7, 4.9, 6.7, 4.9, 5.7, 6.0, 4.8, 4.9, 5.6, 5.8, 6.1, 6.4, 5.6, 5.1, 5.6, 6.1,
            5.6, 5.5, 4.8, 5.4, 5.6, 5.1, 5.1, 5.9, 5.7, 5.2, 5.0, 5.2, 5.4, 5.1,
        ), None),
        ("Petal.Width", "double", (
            0.2, 0.2, 0.2, 0.2, 0.2, 0.4, 0.3, 0.2, 0.2, 0.1, 0.2, 0.2, 0.1, 0.1, 0.2, 0.4, 0.4,
            0.3, 0.3, 0.3, 0.2, 0.4, 0.2, 0.5, 0.2, 0.2, 0.4, 0.2, 0.2, 0.2, 0.2, 0.4, 0.1, 0.2,
            0.2, 0.2, 0.2, 0.1, 0.2, 0.2, 0.3, 0.3, 0.2, 0.6, 0.4, 0.3, 0.2, 0.2, 0.2, 0.2, 1.4,
            1.5, 1.5, 1.3, 1.5, 1.3, 1.6, 1.0, 1.3, 1.4, 1.0, 1.5, 1.0, 1.4, 1.3, 1.4, 1.5, 1.0,
            1.5, 1.1, 1.8, 1.3, 1.5, 1.2, 1.3, 1.4, 1.4, 1.7, 1.5, 1.0, 1.1, 1.0, 1.2, 1.6, 1.5,
            1.6, 1.5, 1.3, 1.3, 1.3, 1.2, 1.4, 1.2, 1.0, 1.3, 1.2, 1.3, 1.3, 1.1, 1.3, 2.5, 1.9,
            2.1, 1.8, 2.2, 2.1, 1.7, 1.8, 1.8, 2.5, 2.0, 1.9, 2.1, 2.0, 2.4, 2.3, 1.8, 2.2, 2.3,
            1.5, 2.3, 2.0, 2.0, 1.8, 2.1, 1.8, 1.8, 1.8, 2.1, 1.6, 1.9, 2.0, 2.2, 1.5, 1.4, 2.3,
            2.4, 1.8, 1.8, 2.1, 2.4, 2.3, 1.9, 2.3, 2.5, 2.3, 1.9, 2.0, 2.3, 1.8,
        ), None),
        ("Species", "integer", (
            1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
            1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2,
            2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
            2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3,
            3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3,
            3, 3, 3, 3, 3,
        ), ("setosa", "versicolor", "virginica")),
    )),
    # ?cars (Source), R 4.5.3 datasets: Ezekiel (1930), Methods of Correlation Analysis.
    "cars": (-50, False, (
        ("speed", "double", (
            4.0, 4.0, 7.0, 7.0, 8.0, 9.0, 10.0, 10.0, 10.0, 11.0, 11.0, 12.0, 12.0, 12.0, 12.0,
            13.0, 13.0, 13.0, 13.0, 14.0, 14.0, 14.0, 14.0, 15.0, 15.0, 15.0, 16.0, 16.0, 17.0,
            17.0, 17.0, 18.0, 18.0, 18.0, 18.0, 19.0, 19.0, 19.0, 20.0, 20.0, 20.0, 20.0, 20.0,
            22.0, 23.0, 24.0, 24.0, 24.0, 24.0, 25.0,
        ), None),
        ("dist", "double", (
            2.0, 10.0, 4.0, 22.0, 16.0, 10.0, 18.0, 26.0, 34.0, 17.0, 28.0, 14.0, 20.0, 24.0, 28.0,
            26.0, 34.0, 34.0, 46.0, 26.0, 36.0, 60.0, 80.0, 20.0, 26.0, 54.0, 32.0, 40.0, 32.0,
            40.0, 50.0, 42.0, 56.0, 76.0, 84.0, 36.0, 46.0, 68.0, 32.0, 48.0, 52.0, 56.0, 64.0,
            66.0, 54.0, 70.0, 92.0, 93.0, 120.0, 85.0,
        ), None),
    )),
    # ?women (Source), R 4.5.3 datasets: The World Almanac and Book of Facts (1975).
    "women": (-15, False, (
        ("height", "double", (
            58.0, 59.0, 60.0, 61.0, 62.0, 63.0, 64.0, 65.0, 66.0, 67.0, 68.0, 69.0, 70.0, 71.0,
            72.0,
        ), None),
        ("weight", "double", (
            115.0, 117.0, 120.0, 123.0, 126.0, 129.0, 132.0, 135.0, 139.0, 142.0, 146.0, 150.0,
            154.0, 159.0, 164.0,
        ), None),
    )),
    # ?faithful (Source), R 4.5.3 datasets: W. Härdle.
    "faithful": (272, True, (
        ("eruptions", "double", (
            3.6, 1.8, 3.333, 2.283, 4.533, 2.883, 4.7, 3.6, 1.95, 4.35, 1.833, 3.917, 4.2, 1.75,
            4.7, 2.167, 1.75, 4.8, 1.6, 4.25, 1.8, 1.75, 3.45, 3.067, 4.533, 3.6, 1.967, 4.083,
            3.85, 4.433, 4.3, 4.467, 3.367, 4.033, 3.833, 2.017, 1.867, 4.833, 1.833, 4.783, 4.35,
            1.883, 4.567, 1.75, 4.533, 3.317, 3.833, 2.1, 4.633, 2.0, 4.8, 4.716, 1.833, 4.833,
            1.733, 4.883, 3.717, 1.667, 4.567, 4.317, 2.233, 4.5, 1.75, 4.8, 1.817, 4.4, 4.167,
            4.7, 2.067, 4.7, 4.033, 1.967, 4.5, 4.0, 1.983, 5.067, 2.017, 4.567, 3.883, 3.6, 4.133,
            4.333, 4.1, 2.633, 4.067, 4.933, 3.95, 4.517, 2.167, 4.0, 2.2, 4.333, 1.867, 4.817,
            1.833, 4.3, 4.667, 3.75, 1.867, 4.9, 2.483, 4.367, 2.1, 4.5, 4.05, 1.867, 4.7, 1.783,
            4.85, 3.683, 4.733, 2.3, 4.9, 4.417, 1.7, 4.633, 2.317, 4.6, 1.817, 4.417, 2.617,
            4.067, 4.25, 1.967, 4.6, 3.767, 1.917, 4.5, 2.267, 4.65, 1.867, 4.167, 2.8, 4.333,
            1.833, 4.383, 1.883, 4.933, 2.033, 3.733, 4.233, 2.233, 4.533, 4.817, 4.333, 1.983,
            4.633, 2.017, 5.1, 1.8, 5.033, 4.0, 2.4, 4.6, 3.567, 4.0, 4.5, 4.083, 1.8, 3.967, 2.2,
            4.15, 2.0, 3.833, 3.5, 4.583, 2.367, 5.0, 1.933, 4.617, 1.917, 2.083, 4.583, 3.333,
            4.167, 4.333, 4.5, 2.417, 4.0, 4.167, 1.883, 4.583, 4.25, 3.767, 2.033, 4.433, 4.083,
            1.833, 4.417, 2.183, 4.8, 1.833, 4.8, 4.1, 3.966, 4.233, 3.5, 4.366, 2.25, 4.667, 2.1,
            4.35, 4.133, 1.867, 4.6, 1.783, 4.367, 3.85, 1.933, 4.5, 2.383, 4.7, 1.867, 3.833,
            3.417, 4.233, 2.4, 4.8, 2.0, 4.15, 1.867, 4.267, 1.75, 4.483, 4.0, 4.117, 4.083, 4.267,
            3.917, 4.55, 4.083, 2.417, 4.183, 2.217, 4.45, 1.883, 1.85, 4.283, 3.95, 2.333, 4.15,
            2.35, 4.933, 2.9, 4.583, 3.833, 2.083, 4.367, 2.133, 4.35, 2.2, 4.45, 3.567, 4.5, 4.15,
            3.817, 3.917, 4.45, 2.0, 4.283, 4.767, 4.533, 1.85, 4.25, 1.983, 2.25, 4.75, 4.117,
            2.15, 4.417, 1.817, 4.467,
        ), None),
        ("waiting", "double", (
            79.0, 54.0, 74.0, 62.0, 85.0, 55.0, 88.0, 85.0, 51.0, 85.0, 54.0, 84.0, 78.0, 47.0,
            83.0, 52.0, 62.0, 84.0, 52.0, 79.0, 51.0, 47.0, 78.0, 69.0, 74.0, 83.0, 55.0, 76.0,
            78.0, 79.0, 73.0, 77.0, 66.0, 80.0, 74.0, 52.0, 48.0, 80.0, 59.0, 90.0, 80.0, 58.0,
            84.0, 58.0, 73.0, 83.0, 64.0, 53.0, 82.0, 59.0, 75.0, 90.0, 54.0, 80.0, 54.0, 83.0,
            71.0, 64.0, 77.0, 81.0, 59.0, 84.0, 48.0, 82.0, 60.0, 92.0, 78.0, 78.0, 65.0, 73.0,
            82.0, 56.0, 79.0, 71.0, 62.0, 76.0, 60.0, 78.0, 76.0, 83.0, 75.0, 82.0, 70.0, 65.0,
            73.0, 88.0, 76.0, 80.0, 48.0, 86.0, 60.0, 90.0, 50.0, 78.0, 63.0, 72.0, 84.0, 75.0,
            51.0, 82.0, 62.0, 88.0, 49.0, 83.0, 81.0, 47.0, 84.0, 52.0, 86.0, 81.0, 75.0, 59.0,
            89.0, 79.0, 59.0, 81.0, 50.0, 85.0, 59.0, 87.0, 53.0, 69.0, 77.0, 56.0, 88.0, 81.0,
            45.0, 82.0, 55.0, 90.0, 45.0, 83.0, 56.0, 89.0, 46.0, 82.0, 51.0, 86.0, 53.0, 79.0,
            81.0, 60.0, 82.0, 77.0, 76.0, 59.0, 80.0, 49.0, 96.0, 53.0, 77.0, 77.0, 65.0, 81.0,
            71.0, 70.0, 81.0, 93.0, 53.0, 89.0, 45.0, 86.0, 58.0, 78.0, 66.0, 76.0, 63.0, 88.0,
            52.0, 93.0, 49.0, 57.0, 77.0, 68.0, 81.0, 81.0, 73.0, 50.0, 85.0, 74.0, 55.0, 77.0,
            83.0, 83.0, 51.0, 78.0, 84.0, 46.0, 83.0, 55.0, 81.0, 57.0, 76.0, 84.0, 77.0, 81.0,
            87.0, 77.0, 51.0, 78.0, 60.0, 82.0, 91.0, 53.0, 78.0, 46.0, 77.0, 84.0, 49.0, 83.0,
            71.0, 80.0, 49.0, 75.0, 64.0, 76.0, 53.0, 94.0, 55.0, 76.0, 50.0, 82.0, 54.0, 75.0,
            78.0, 79.0, 78.0, 78.0, 70.0, 79.0, 70.0, 54.0, 86.0, 50.0, 90.0, 54.0, 54.0, 77.0,
            79.0, 64.0, 75.0, 47.0, 86.0, 63.0, 85.0, 82.0, 57.0, 82.0, 67.0, 74.0, 54.0, 83.0,
            73.0, 73.0, 88.0, 80.0, 71.0, 83.0, 56.0, 79.0, 78.0, 84.0, 58.0, 83.0, 43.0, 60.0,
            75.0, 81.0, 46.0, 90.0, 46.0, 74.0,
        ), None),
    )),
    # ?ToothGrowth (Source), R 4.5.3 datasets: Bliss (1952), The Statistics of Bioassay.
    "ToothGrowth": (-60, False, (
        ("len", "double", (
            4.2, 11.5, 7.3, 5.8, 6.4, 10.0, 11.2, 11.2, 5.2, 7.0, 16.5, 16.5, 15.2, 17.3, 22.5,
            17.3, 13.6, 14.5, 18.8, 15.5, 23.6, 18.5, 33.9, 25.5, 26.4, 32.5, 26.7, 21.5, 23.3,
            29.5, 15.2, 21.5, 17.6, 9.7, 14.5, 10.0, 8.2, 9.4, 16.5, 9.7, 19.7, 23.3, 23.6, 26.4,
            20.0, 25.2, 25.8, 21.2, 14.5, 27.3, 25.5, 26.4, 22.4, 24.5, 24.8, 30.9, 26.4, 27.3,
            29.4, 23.0,
        ), None),
        ("supp", "integer", (
            2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
            2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
            1, 1,
        ), ("OJ", "VC")),
        ("dose", "double", (
            0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0,
            1.0, 1.0, 1.0, 2.0, 2.0, 2.0, 2.0, 2.0, 2.0, 2.0, 2.0, 2.0, 2.0, 0.5, 0.5, 0.5, 0.5,
            0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 2.0,
            2.0, 2.0, 2.0, 2.0, 2.0, 2.0, 2.0, 2.0, 2.0,
        ), None),
    )),
    # ?PlantGrowth (Source), R 4.5.3 datasets: Dobson (1983), An Introduction to Statistical Modelling.
    "PlantGrowth": (-30, False, (
        ("weight", "double", (
            4.17, 5.58, 5.18, 6.11, 4.5, 4.61, 5.17, 4.53, 5.33, 5.14, 4.81, 4.17, 4.41, 3.59,
            5.87, 3.83, 6.03, 4.89, 4.32, 4.69, 6.31, 5.12, 5.54, 5.5, 5.37, 5.29, 4.92, 6.15, 5.8,
            5.26,
        ), None),
        ("group", "integer", (
            1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3,
            3,
        ), ("ctrl", "trt1", "trt2")),
    )),
    # ?airquality (Source), R 4.5.3 datasets: New York State Department of Conservation (ozone) and National
    # Weather Service (meteorological data).
    "airquality": (-153, False, (
        ("Ozone", "integer", (
            41, 36, 12, 18, None, 28, 23, 19, 8, None, 7, 16, 11, 14, 18, 14, 34, 6, 30, 11, 1, 11,
            4, 32, None, None, None, 23, 45, 115, 37, None, None, None, None, None, None, 29, None,
            71, 39, None, None, 23, None, None, 21, 37, 20, 12, 13, None, None, None, None, None,
            None, None, None, None, None, 135, 49, 32, None, 64, 40, 77, 97, 97, 85, None, 10, 27,
            None, 7, 48, 35, 61, 79, 63, 16, None, None, 80, 108, 20, 52, 82, 50, 64, 59, 39, 9,
            16, 78, 35, 66, 122, 89, 110, None, None, 44, 28, 65, None, 22, 59, 23, 31, 44, 21, 9,
            None, 45, 168, 73, None, 76, 118, 84, 85, 96, 78, 73, 91, 47, 32, 20, 23, 21, 24, 44,
            21, 28, 9, 13, 46, 18, 13, 24, 16, 13, 23, 36, 7, 14, 30, None, 14, 18, 20,
        ), None),
        ("Solar.R", "integer", (
            190, 118, 149, 313, None, None, 299, 99, 19, 194, None, 256, 290, 274, 65, 334, 307,
            78, 322, 44, 8, 320, 25, 92, 66, 266, None, 13, 252, 223, 279, 286, 287, 242, 186, 220,
            264, 127, 273, 291, 323, 259, 250, 148, 332, 322, 191, 284, 37, 120, 137, 150, 59, 91,
            250, 135, 127, 47, 98, 31, 138, 269, 248, 236, 101, 175, 314, 276, 267, 272, 175, 139,
            264, 175, 291, 48, 260, 274, 285, 187, 220, 7, 258, 295, 294, 223, 81, 82, 213, 275,
            253, 254, 83, 24, 77, None, None, None, 255, 229, 207, 222, 137, 192, 273, 157, 64, 71,
            51, 115, 244, 190, 259, 36, 255, 212, 238, 215, 153, 203, 225, 237, 188, 167, 197, 183,
            189, 95, 92, 252, 220, 230, 259, 236, 259, 238, 24, 112, 237, 224, 27, 238, 201, 238,
            14, 139, 49, 20, 193, 145, 191, 131, 223,
        ), None),
        ("Wind", "double", (
            7.4, 8.0, 12.6, 11.5, 14.3, 14.9, 8.6, 13.8, 20.1, 8.6, 6.9, 9.7, 9.2, 10.9, 13.2,
            11.5, 12.0, 18.4, 11.5, 9.7, 9.7, 16.6, 9.7, 12.0, 16.6, 14.9, 8.0, 12.0, 14.9, 5.7,
            7.4, 8.6, 9.7, 16.1, 9.2, 8.6, 14.3, 9.7, 6.9, 13.8, 11.5, 10.9, 9.2, 8.0, 13.8, 11.5,
            14.9, 20.7, 9.2, 11.5, 10.3, 6.3, 1.7, 4.6, 6.3, 8.0, 8.0, 10.3, 11.5, 14.9, 8.0, 4.1,
            9.2, 9.2, 10.9, 4.6, 10.9, 5.1, 6.3, 5.7, 7.4, 8.6, 14.3, 14.9, 14.9, 14.3, 6.9, 10.3,
            6.3, 5.1, 11.5, 6.9, 9.7, 11.5, 8.6, 8.0, 8.6, 12.0, 7.4, 7.4, 7.4, 9.2, 6.9, 13.8,
            7.4, 6.9, 7.4, 4.6, 4.0, 10.3, 8.0, 8.6, 11.5, 11.5, 11.5, 9.7, 11.5, 10.3, 6.3, 7.4,
            10.9, 10.3, 15.5, 14.3, 12.6, 9.7, 3.4, 8.0, 5.7, 9.7, 2.3, 6.3, 6.3, 6.9, 5.1, 2.8,
            4.6, 7.4, 15.5, 10.9, 10.3, 10.9, 9.7, 14.9, 15.5, 6.3, 10.9, 11.5, 6.9, 13.8, 10.3,
            10.3, 8.0, 12.6, 9.2, 10.3, 10.3, 16.6, 6.9, 13.2, 14.3, 8.0, 11.5,
        ), None),
        ("Temp", "integer", (
            67, 72, 74, 62, 56, 66, 65, 59, 61, 69, 74, 69, 66, 68, 58, 64, 66, 57, 68, 62, 59, 73,
            61, 61, 57, 58, 57, 67, 81, 79, 76, 78, 74, 67, 84, 85, 79, 82, 87, 90, 87, 93, 92, 82,
            80, 79, 77, 72, 65, 73, 76, 77, 76, 76, 76, 75, 78, 73, 80, 77, 83, 84, 85, 81, 84, 83,
            83, 88, 92, 92, 89, 82, 73, 81, 91, 80, 81, 82, 84, 87, 85, 74, 81, 82, 86, 85, 82, 86,
            88, 86, 83, 81, 81, 81, 82, 86, 85, 87, 89, 90, 90, 92, 86, 86, 82, 80, 79, 77, 79, 76,
            78, 78, 77, 72, 75, 79, 81, 86, 88, 97, 94, 96, 94, 91, 92, 93, 93, 87, 84, 80, 78, 75,
            73, 81, 76, 77, 71, 71, 78, 67, 76, 68, 82, 64, 71, 81, 69, 63, 70, 77, 75, 76, 68,
        ), None),
        ("Month", "integer", (
            5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5,
            5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6,
            6, 6, 6, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7,
            7, 7, 7, 7, 7, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8,
            8, 8, 8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9,
            9, 9, 9, 9, 9, 9, 9, 9,
        ), None),
        ("Day", "integer", (
            1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24,
            25, 26, 27, 28, 29, 30, 31, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
            18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
            12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 1, 2,
            3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25,
            26, 27, 28, 29, 30, 31, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
            19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
        ), None),
    )),
}


def value(name):
    """The value of dataset `name`, or None when Rill doesn't hold it (DATASETS.md lists the deferred ones)."""
    from . import frames
    from .eval import FRAME_DATASETS
    if name in FRAME_DATASETS:
        return make_dataset(name, frames.make_df, frames._auto_rows)
    return stored(name)


def _objects(name):
    """The objects data(name) loads, or None for a name R's datasets package has no file of: a set kept in another's
    file isn't one (data(beaver1) finds nothing, data(beavers) loads it)."""
    from .eval import DATASETS
    if name in FILES:
        return FILES[name]
    return (name,) if name in DATASETS and not any(name in objects for objects in FILES.values()) else None


def _plain_numbers(e):
    """e with its whole numbers as data() writes them, without the L (data-of-a-whole-number)."""
    if isinstance(e, Lang):
        return Lang(_plain_numbers(e.fn), [(n, _plain_numbers(a)) for n, a in e.args], e.attrs)
    if not isinstance(e, RVector) or e.type != "integer":
        return e
    k = e.data[0] if len(e.data) == 1 and not e.attrs else 100000
    if k and not k % 100000:
        # (100000L is 100000, where the double is 1e+05)
        raise NotSupported("data() of a whole number's expression")
    return RVector("logical", [None]) if k is None else RVector("double", [float(k)])


def _written(arg):
    """The name an argument in data()'s `...` stands for: a string's text, a name, any other expression as written."""
    from .base import coerce
    from .deparse import deparse_lines
    from .eval import LazyArg, _Literal, _Promise
    # (through a forwarded `...`'s promise, and do.call()'s values)
    e = arg.expr if isinstance(arg, LazyArg) else arg
    while isinstance(e, _Promise):
        e = e.expr
    if isinstance(e, _Literal):
        e = e.value
    if isinstance(e, Sym):
        return e.name
    if isinstance(e, RVector) and len(e.data) == 1 and not e.attrs:
        text = coerce(e, "character")[0]
        # (data(NA) looks for a set "NA"; a missing string is the error a missing name in list = is, sep-data-na-string)
        return "NA" if text is None and e.type != "character" else text
    if e is NULL:
        return "NULL"
    if not isinstance(e, Lang):
        raise NotSupported("data() of this argument")
    lines = deparse_lines(_plain_numbers(e))
    if len(lines) != 1:
        raise NotSupported("data() of a long expression")
    return lines[0]


def data_(sess, call, args):
    """data(..., list, package, envir): the sets named in `...` ("literal character strings or names", which aren't
    evaluated) and then in list, copied one after the other into the global environment, or envir; their names,
    "whether found or not", invisibly (data's page)."""
    formals = ("list", "package", "lib.loc", "verbose", "envir", "overwrite")
    names = [_written(a) for k, a in args if k not in formals]
    written = {k: a for k, a in args if k in formals}
    given, titles = {}, None
    # (the order R asks for them in, however they are written; verbose comes earlier without a package:
    # rill-tests/datasets/, data-order-of-arguments)
    order = ["list", "package", "lib.loc", "overwrite", "envir", "verbose"]
    for k in order:
        if k == "lib.loc" and given.get("package", NULL) is NULL:
            order[3:] = ["verbose", "overwrite", "envir"]
        if k == order[3] and not names:
            raise NotSupported("the list of all datasets, data() without a name")
        if k not in written:
            continue
        v = given[k] = force_arg(sess, written[k])
        if k == "list":
            if not isinstance(v, RVector) or v.type != "character":
                raise RError("is.character(list) is not TRUE", call)
            # (its names name the result's elements, "" for those in `...`; data-list-names)
            nm = names_of(v)
            if nm is None and len(getattr(v.attrs.get("dim") if v.attrs else None, "data", ())) == 1:
                # (an array of one dimension has names: data-list-array)
                nm = v.attrs["dimnames"].data[0] if "dimnames" in v.attrs else None
                nm = None if nm is NULL else nm
            titles = None if nm is None else [""] * len(names) + list(nm.data)
            names += v.data
    package = given.get("package", NULL)
    if package is not NULL and not (isinstance(package, RVector) and list(package.data) == ["datasets"]):
        raise NotSupported("data() of a package other than datasets")
    if given.get("lib.loc", NULL) is not NULL:
        raise NotSupported("data(lib.loc =)")
    for option, usual in (("verbose", False), ("overwrite", True)):
        v = given.get(option)
        if v is not None and not (isinstance(v, RVector) and v.type == "logical" and list(v.data) == [usual]):
            raise NotSupported("data(%s =) other than %s" % (option, str(usual).upper()))
    into = given.get("envir", GLOBAL_ENV)
    if not isinstance(into, REnv):
        raise NotSupported("data(envir =) other than an environment")
    from .envs import bind
    for name in names:
        if name is None:
            # (the sets before it are loaded: rill-tests/datasets/, data-list-missing-name-after-a-set)
            raise RError("missing value where TRUE/FALSE needed", PLAIN)
        objects = _objects(name)
        if objects is None:
            sess.warn("data set \u2018%s\u2019 not found" % name, call)
            continue
        values = [value(o) for o in objects]
        if None in values:
            raise NotSupported("dataset '%s'" % objects[values.index(None)])
        for o, v in zip(objects, values):
            bind(sess, into.frame, o, v, call)
    sess.visible = False
    return RVector("character", names, None if titles is None else {"names": RVector("character", titles)})


ENTRIES = {"data": data_}
