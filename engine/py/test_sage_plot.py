"""matrix_plot in native Python: the same colors with matplotlib installed and without it.

The cells are compared with what the installed matplotlib gives for the same colormap and norm; without
matplotlib (its import is blocked, so it doesn't matter whether it is installed) a list of colors, a norm by
name and the colorbar still work, and what needs matplotlib is refused in words.

    python engine/py/test_sage_plot.py

rewritten from public sources: matplotlib's documentation of colormaps, norms and colorbars.
"""
import base64
import importlib.util
import math
import os
import subprocess
import sys
import zlib

LISTS = (["red", "blue"], ["red", (0, 1, 0), "#0000ff"], [(1, 0, 0, 0.5), (0, 0, 1, 0.25)], ["#123456"])


def load():
    try:
        import sagebrush.sage  # the native wheel: it puts the library on the path  # noqa: F401
    except ImportError:
        # (a source tree whose extension isn't built: plotting itself doesn't need it)
        here = os.path.dirname(os.path.abspath(__file__))
        sys.path.insert(0, os.path.join(here, "python", "sagebrush", "_sagelib"))
    import sage_plot
    import sage_plot_fields
    return sage_plot, sage_plot_fields


def cells(g):
    """The bytes of a matrix_plot's PNG."""
    png = base64.b64decode(g[0]._inner.href.split(",")[1])
    w, h = int.from_bytes(png[16:20], "big"), int.from_bytes(png[20:24], "big")
    i, data = 8, b""
    while i < len(png):
        n, t = int.from_bytes(png[i:i + 4], "big"), png[i + 4:i + 8]
        if t == b"IDAT":
            data += png[i + 8:i + 8 + n]
        i += 12 + n
    raw = zlib.decompress(data)
    return [tuple(raw[r * (4 * w + 1) + 1 + 4 * c:r * (4 * w + 1) + 5 + 4 * c]) for r in range(h) for c in range(w)]


def labels(g):
    return [s for _, s in g._panels()[0][1][0].marks]


def refused(kind, f, *words):
    try:
        f()
    except kind as e:
        assert all(w in str(e) for w in words), str(e)
    else:
        raise AssertionError("not refused: %s" % (words,))


def without():
    sys.modules["matplotlib"] = None  # (every import of it fails)
    sage_plot, fields = load()
    plot = fields.matrix_plot
    red, blue = (255, 0, 0, 255), (0, 0, 255, 255)
    assert cells(plot([[0, 1]], cmap=["red", "blue"])) == [red, blue]
    g = plot([[1, 10, 100]], cmap=["red", "lime", "blue"], norm="log", colorbar=True)
    assert cells(g) == [red, (0, 255, 0, 255), blue]
    assert g._svg().count("<image") == 2
    assert labels(plot([[0, 1]], cmap=["red", "blue"], colorbar=True, colorbar_format="{x:.1f}"))[0] == "0.0"
    assert cells(plot([[0, 1]])) == [(255, 255, 255, 255), (0, 0, 0, 255)]
    # (None is matplotlib's default map, viridis, as in Sage)
    assert cells(plot([[0, 1]], cmap=None)) == [(68, 1, 84, 255), (253, 231, 36, 255)]
    assert cells(plot([[0, None, 1, float("nan")]], cmap=["red", "blue"])) == [red, (0, 0, 0, 0), blue, (0, 0, 0, 0)]
    refused(ImportError, lambda: fields.colormaps["viridis"], "matplotlib")
    refused(NotImplementedError, lambda: plot([[0, 1]], norm="symlog")._svg(), "symlog")
    print("matrix_plot without matplotlib: passed")


def with_matplotlib():
    sage_plot, fields = load()
    plot = fields.matrix_plot
    import matplotlib
    import matplotlib.colors as mc
    import matplotlib.ticker
    from matplotlib.cm import ScalarMappable
    import numpy as np
    nan, inf = math.nan, math.inf
    extremes = mc.ListedColormap(["red", "green", "blue"])
    extremes.set_under("yellow")
    extremes.set_over("cyan")
    extremes.set_bad("magenta")
    maps = [mc.ListedColormap(c) for c in LISTS] + [extremes, mc.LinearSegmentedColormap.from_list("two", ["white", "navy"])]
    maps += [matplotlib.colormaps[name] for name in ("Greys", "viridis", "tab10", "twilight")]
    norms = [lambda: None, mc.Normalize, lambda: mc.Normalize(0, 3), lambda: mc.Normalize(1, 2, clip=True), mc.LogNorm,
             lambda: mc.LogNorm(1, 4), lambda: mc.TwoSlopeNorm(2), lambda: mc.CenteredNorm(1), lambda: mc.PowerNorm(0.5),
             lambda: mc.SymLogNorm(1.0), lambda: mc.AsinhNorm(), lambda: mc.BoundaryNorm([0, 1, 2, 4], 3),
             lambda: mc.BoundaryNorm([0, 1, 4], 256, extend="both"), mc.NoNorm]
    count = 0
    for data in ([[0.5, 1.0, 2.0, 3.0, 9.0]], [[nan, 1.0, 2.0], [4.0, 3.0, 1.5]], [[2.0, 2.0]]):
        for norm in norms:
            for cmap in maps:
                ours = norm()
                if isinstance(ours, mc.NoNorm):
                    # (places in the map: whole numbers name its colors)
                    if data[0][0] != 2.0:
                        continue
                want = ScalarMappable(norm(), cmap).to_rgba(np.ma.masked_invalid(np.array(data)), bytes=True)
                want = [tuple(int(b) for b in p) for row in want for p in row]
                got = cells(plot(data, cmap=cmap, norm=ours))
                # (a hundredth of a color's share may round the other way)
                assert all(abs(a - b) <= 1 for p, q in zip(got, want) for a, b in zip(p, q)), (data, ours, cmap.name, got, want)
                count += 1
        for colors in LISTS:
            if any(len(c) == 4 for c in colors if not isinstance(c, str)):
                # (Sage's rule for its lists of colors)
                refused(ValueError, lambda: cells(plot(data, cmap=colors)), "must have 3 entries")
                continue
            want = ScalarMappable(None, mc.ListedColormap(colors)).to_rgba(np.ma.masked_invalid(np.array(data)), bytes=True)
            assert cells(plot(data, cmap=colors)) == [tuple(int(b) for b in p) for row in want for p in row]
            count += 1
    for norm in (lambda: mc.BoundaryNorm([0, 1, 2, 4], 3), mc.LogNorm, lambda: mc.TwoSlopeNorm(2), lambda: mc.PowerNorm(0.5)):
        g = plot([[0.5, 1, 2, 3]], cmap=extremes, norm=norm(), colorbar=True)
        assert g._svg().count('style="image-rendering:pixelated"') >= 2
    for norm in (mc.SymLogNorm(1.0), mc.AsinhNorm()):
        refused(NotImplementedError, lambda: plot([[0.5, 1, 2, 3]], norm=norm, colorbar=True)._svg(), "colorbar")
    form = matplotlib.ticker.FuncFormatter(lambda v, i: "v%g" % v)
    assert labels(plot([[0, 1]], colorbar=True, colorbar_format=form))[-1] == "v1"
    masked = np.ma.masked_array([[1.0, 2.0, 3.0]], [[0, 1, 0]])
    assert cells(plot(masked, cmap=extremes)) == [(255, 0, 0, 255), (255, 0, 255, 255), (0, 0, 255, 255)]
    refused(ValueError, lambda: fields._matrix_rgba([[0, 1]], extremes, 2, 1), "minvalue")
    print("matrix_plot with matplotlib %s: %d pictures compared" % (matplotlib.__version__, count))


def main():
    if len(sys.argv) > 1:
        return {"without": without, "with": with_matplotlib}[sys.argv[1]]()
    ways = ["without"]
    if importlib.util.find_spec("matplotlib") is not None:
        ways.append("with")
    else:
        print("matplotlib isn't installed: the comparison with it is SKIPPED")
    for way in ways:
        subprocess.run([sys.executable, os.path.abspath(__file__), way], check=True)
    return None


if __name__ == "__main__":
    main()
