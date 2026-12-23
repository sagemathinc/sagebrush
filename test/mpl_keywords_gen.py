"""Writes test/mpl-keywords.json: every keyword that matplotlib 3.11.1's and seaborn 0.13.2's functions take, for the
functions Sagebrush's lib/matplotlib and lib/seaborn define as well, read from the installed packages:

    python -I test/mpl_keywords_gen.py       (matplotlib 3.11.1 and seaborn 0.13.2 installed)

The functions the file has already are kept as they are: only those new in lib are asked (an hour or two of one core for
all of them; delete the file to ask them all again).

A function's named parameters and their defaults are its signature's.  What it takes by **kwargs isn't in the
signature, so it is asked: each candidate name (every artist's properties and their aliases, every parameter name of
every function here) is passed to a real call, and taken unless the function's own "unexpected keyword" error comes
back.
"""
import contextlib
import importlib.util
import inspect
import io
import json
import multiprocessing
import os
import re
import sys
import warnings

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import seaborn as sns
from matplotlib import (animation, artist, axes, cm, collections, colorbar, colors, container, figure, gridspec, image,
                        legend, lines, patches, path, style, table, text, transforms)
from mpl_toolkits.mplot3d import art3d, axes3d

assert matplotlib.__version__ == "3.11.1" and sns.__version__ == "0.13.2", (matplotlib.__version__, sns.__version__)
BOGUS = "zz_bogus"
warnings.simplefilter("ignore")

X, Y = [1.0, 2.0, 3.0], [2.0, 1.0, 3.0]
Z = np.array([[0.0, 1.0, 2.0], [1.0, 2.0, 3.0], [2.0, 3.0, 5.0]])
GX, GY = np.meshgrid(X, Y)
FRAME = pd.DataFrame({"a": [1.0, 2.0, 3.0, 4.0], "b": [2.0, 1.0, 4.0, 3.0], "g": ["u", "v", "u", "v"]})


def ax2():
    return plt.figure().add_subplot()


def ax3():
    return plt.figure().add_subplot(projection="3d")


def bar_():
    f = plt.figure()
    a = f.add_subplot()
    return f.colorbar(a.imshow(Z), ax=a)


# The functions that take **kwargs, each with a plain call to which a keyword is added.
CALLS = {
    "Axes.plot": lambda **k: ax2().plot(X, Y, **k),
    "Axes.quiver": lambda **k: ax2().quiver(X, Y, X, Y, **k),
    "Axes.scatter": lambda **k: ax2().scatter(X, Y, **k),
    "Axes.bar": lambda **k: ax2().bar(X, Y, **k),
    "Axes.barh": lambda **k: ax2().barh(X, Y, **k),
    "Axes.hist": lambda **k: ax2().hist(X, **k),
    "Axes.fill_between": lambda **k: ax2().fill_between(X, Y, **k),
    "Axes.fill": lambda **k: ax2().fill(X, Y, **k),
    "Axes.arrow": lambda **k: ax2().arrow(0, 0, 1, 1, **k),
    "Axes.table": lambda **k: ax2().table(cellText=[["1"]], **k),
    "Axes.errorbar": lambda **k: ax2().errorbar(X, Y, yerr=1, **k),
    "Axes.step": lambda **k: ax2().step(X, Y, **k),
    "Axes.stem": lambda **k: ax2().stem(X, Y, **k),
    "Axes.axhline": lambda **k: ax2().axhline(1, **k),
    "Axes.axvline": lambda **k: ax2().axvline(1, **k),
    "Axes.axhspan": lambda **k: ax2().axhspan(0, 1, **k),
    "Axes.axvspan": lambda **k: ax2().axvspan(0, 1, **k),
    "Axes.axline": lambda **k: ax2().axline((0, 0), (1, 1), **k),
    "Axes.hlines": lambda **k: ax2().hlines(X, 0, 1, **k),
    "Axes.vlines": lambda **k: ax2().vlines(X, 0, 1, **k),
    "Axes.text": lambda **k: ax2().text(0, 0, "t", **k),
    "Axes.annotate": lambda **k: ax2().annotate("t", (0, 0), **k),
    "Axes.pie": lambda **k: ax2().pie(X, **k),
    "Axes.imshow": lambda **k: ax2().imshow(Z, **k),
    "Axes.set_title": lambda **k: ax2().set_title("t", **k),
    "Axes.set_xlabel": lambda **k: ax2().set_xlabel("t", **k),
    "Axes.set_ylabel": lambda **k: ax2().set_ylabel("t", **k),
    "Axes.tick_params": lambda **k: ax2().tick_params(**k),
    "Axes.contourf": lambda **k: ax2().contourf(Z, **k),
    "Axes.set_xlim": lambda **k: ax2().set_xlim(0, 1, **k),
    "Axes.set_ylim": lambda **k: ax2().set_ylim(0, 1, **k),
    "Axes.set_xscale": lambda **k: ax2().set_xscale("log", **k),
    "Axes.set_yscale": lambda **k: ax2().set_yscale("log", **k),
    "Axes.semilogx": lambda **k: ax2().semilogx(X, Y, **k),
    "Axes.semilogy": lambda **k: ax2().semilogy(X, Y, **k),
    "Axes.loglog": lambda **k: ax2().loglog(X, Y, **k),
    "Axes.set_xticks": lambda **k: ax2().set_xticks([1], ["a"], **k),
    "Axes.set_yticks": lambda **k: ax2().set_yticks([1], ["a"], **k),
    "Axes.set_xticklabels": lambda **k: _ticked("x").set_xticklabels(["a"], **k),
    "Axes.set_yticklabels": lambda **k: _ticked("y").set_yticklabels(["a"], **k),
    "Axes.grid": lambda **k: ax2().grid(True, **k),
    "Axes.legend": lambda **k: _legend(ax2(), **k),
    "Axes.twinx": lambda **k: ax2().twinx(**k),
    "Axes.set_aspect": lambda **k: ax2().set_aspect("equal", **k),
    "Axes.axis": lambda **k: ax2().axis(**k),
    "Axes.set": lambda **k: ax2().set(**k),
    "Axes3D.plot": lambda **k: ax3().plot(X, Y, X, **k),
    "Axes3D.scatter": lambda **k: ax3().scatter(X, Y, X, **k),
    "Axes3D.text": lambda **k: ax3().text(0, 0, 0, "t", **k),
    "Axes3D.set": lambda **k: ax3().set(**k),
    "Axes3D.set_title": lambda **k: ax3().set_title("t", **k),
    "Axes3D.set_xlabel": lambda **k: ax3().set_xlabel("t", **k),
    "Axes3D.set_ylabel": lambda **k: ax3().set_ylabel("t", **k),
    "Axes3D.set_zlabel": lambda **k: ax3().set_zlabel("t", **k),
    "Axes3D.set_xticks": lambda **k: ax3().set_xticks([1], ["a"], **k),
    "Axes3D.set_yticks": lambda **k: ax3().set_yticks([1], ["a"], **k),
    "Axes3D.set_zticks": lambda **k: ax3().set_zticks([1], ["a"], **k),
    "Axes3D.set_xticklabels": lambda **k: _ticked("x", ax3()).set_xticklabels(["a"], **k),
    "Axes3D.set_yticklabels": lambda **k: _ticked("y", ax3()).set_yticklabels(["a"], **k),
    "Axes3D.set_zticklabels": lambda **k: _ticked("z", ax3()).set_zticklabels(["a"], **k),
    "Axes3D.grid": lambda **k: ax3().grid(True, **k),
    "Axes3D.tick_params": lambda **k: ax3().tick_params(**k),
    "Axes3D.plot_surface": lambda **k: ax3().plot_surface(GX, GY, Z, **k),
    "Axes3D.plot_wireframe": lambda **k: ax3().plot_wireframe(GX, GY, Z, **k),
    "Axes3D.set_zscale": lambda **k: ax3().set_zscale("linear", **k),
    "Axes3D.set_xlim": lambda **k: ax3().set_xlim(0, 1, **k),
    "Axes3D.set_ylim": lambda **k: ax3().set_ylim(0, 1, **k),
    "Axes3D.set_zlim": lambda **k: ax3().set_zlim(0, 1, **k),
    "Axes3D.legend": lambda **k: _legend(ax3(), **k),
    "Figure.add_axes": lambda **k: plt.figure().add_axes((0, 0, 1, 1), **k),
    "Figure.add_gridspec": lambda **k: plt.figure().add_gridspec(1, 1, **k),
    "Figure.colorbar": lambda **k: _colorbar(**k),
    "Figure.add_subplot": lambda **k: plt.figure().add_subplot(1, 1, 1, **k),
    "Figure.legend": lambda **k: _legend(ax2(), True, **k),
    "Figure.suptitle": lambda **k: plt.figure().suptitle("t", **k),
    "Figure.supxlabel": lambda **k: plt.figure().supxlabel("t", **k),
    "Figure.supylabel": lambda **k: plt.figure().supylabel("t", **k),
    "Figure.text": lambda **k: plt.figure().text(0, 0, "t", **k),
    "Figure.savefig": lambda **k: plt.figure().savefig(io.BytesIO(), **k),
    "Figure.tight_layout": lambda **k: plt.figure().tight_layout(**k),
    "Figure.subplots": lambda **k: plt.figure().subplots(**k),
    "Figure": lambda **k: figure.Figure(**k),
    "pyplot.figure": lambda **k: plt.figure(**k),
    "pyplot.subplots": lambda **k: plt.subplots(**k),
    "pyplot.subplot": lambda **k: (plt.figure(), plt.subplot(1, 1, 1, **k))[1],
    "pyplot.axes": lambda **k: (plt.figure(), plt.axes(**k))[1],
    "pyplot.savefig": lambda **k: (plt.figure(), plt.savefig(io.BytesIO(), **k))[1],
    "pyplot.imsave": lambda **k: plt.imsave(io.BytesIO(), Z, **k),
    "pyplot.xticks": lambda **k: (ax2(), plt.xticks([1], ["a"], **k))[1],
    "pyplot.yticks": lambda **k: (ax2(), plt.yticks([1], ["a"], **k))[1],
    "pyplot.xlim": lambda **k: (ax2(), plt.xlim(0, 1, **k))[1],
    "pyplot.ylim": lambda **k: (ax2(), plt.ylim(0, 1, **k))[1],
    "pyplot.colorbar": lambda **k: (plt.figure(), plt.imshow(Z), plt.colorbar(**k))[2],
    "pyplot.hist": lambda **k: (ax2(), plt.hist(X, **k))[1],
    "pyplot.errorbar": lambda **k: (ax2(), plt.errorbar(X, Y, yerr=1, **k))[1],
    "pyplot.contourf": lambda **k: (ax2(), plt.contourf(Z, **k))[1],
    "Axes3D.errorbar": lambda **k: ax3().errorbar(X, Y, X, zerr=1, **k),
    "table.table": lambda **k: table.table(ax2(), cellText=[["1"]], **k),
    "pyplot.suptitle": lambda **k: (plt.figure(), plt.suptitle("t", **k))[1],
    "pyplot.figlegend": lambda **k: (_legend(ax2()), plt.figlegend(**k))[1],
    "pyplot.tight_layout": lambda **k: (plt.figure(), plt.tight_layout(**k))[1],
    "pyplot.show": lambda **k: plt.show(**k),
    "Colorbar.set_label": lambda **k: bar_().set_label("t", **k),
    "Colorbar.set_ticks": lambda **k: bar_().set_ticks([1], labels=["a"], **k),
    "Colorbar.set_ticklabels": lambda **k: _bar_ticked().set_ticklabels(["a"], **k),
    "Line2D": lambda **k: lines.Line2D(X, Y, **k),
    "Line2D.set": lambda **k: lines.Line2D(X, Y).set(**k),
    "Text": lambda **k: text.Text(0, 0, "t", **k),
    "Text.set": lambda **k: text.Text(0, 0, "t").set(**k),
    "Patch": lambda **k: patches.Patch(**k),
    "Patch.set": lambda **k: patches.Rectangle((0, 0), 1, 1).set(**k),
    "Rectangle": lambda **k: patches.Rectangle((0, 0), 1, 1, **k),
    "Ellipse": lambda **k: patches.Ellipse((0, 0), 1, 1, **k),
    "Circle": lambda **k: patches.Circle((0, 0), 1, **k),
    "Polygon": lambda **k: patches.Polygon([(0, 0), (1, 1), (1, 0)], **k),
    "Shadow": lambda **k: patches.Shadow(patches.Circle((0, 0)), 1, 1, **k),
    "Wedge": lambda **k: patches.Wedge((0, 0), 1, 0, 90, **k),
    "FancyArrow": lambda **k: patches.FancyArrow(0, 0, 1, 1, **k),
    "FancyArrowPatch": lambda **k: patches.FancyArrowPatch((0, 0), (1, 1), **k),
    "LineCollection": lambda **k: collections.LineCollection([[(0, 0), (1, 1)]], **k),
    "LineCollection.set": lambda **k: collections.LineCollection([[(0, 0), (1, 1)]]).set(**k),
    "PathCollection": lambda **k: collections.PathCollection([path.Path([(0, 0), (1, 1)])], sizes=[1], **k),
    "Line3DCollection": lambda **k: art3d.Line3DCollection([[(0, 0, 0), (1, 1, 1)]], **k),
    "Poly3DCollection": lambda **k: art3d.Poly3DCollection([[(0, 0, 0), (1, 1, 1), (1, 0, 0)]], **k),
    "Table": lambda **k: table.Table(ax2(), **k),
    "Table.set": lambda **k: table.Table(ax2()).set(**k),
    "Table.add_cell": lambda **k: table.Table(ax2()).add_cell(0, 0, 1, 1, **k),
    "Cell": lambda **k: table.Cell((0, 0), 1, 1, **k),
    "Cell.set_text_props": lambda **k: table.Cell((0, 0), 1, 1).set_text_props(**k),
    "GridSpec.update": lambda **k: gridspec.GridSpec(1, 1).update(**k),
    "Grid.subplots": lambda **k: plt.figure().add_gridspec(1, 1).subplots(**k),
    "SubplotSpec.subgridspec": lambda **k: plt.figure().add_gridspec(1, 1)[0].subgridspec(1, 1, **k),
    "FuncAnimation": lambda **k: animation.FuncAnimation(plt.figure(), lambda i: [], frames=1, **k),
    "ArtistAnimation": lambda **k: animation.ArtistAnimation(plt.figure(), [[]], **k),
    "seaborn.set": lambda **k: sns.set(**k),
    "seaborn.histplot": lambda **k: (plt.figure(), sns.histplot(FRAME, x="a", **k))[1],
    "seaborn.kdeplot": lambda **k: (plt.figure(), sns.kdeplot(FRAME, x="a", **k))[1],
    "seaborn.displot": lambda **k: sns.displot(FRAME, x="a", **k),
    "seaborn.boxplot": lambda **k: (plt.figure(), sns.boxplot(FRAME, x="g", y="a", **k))[1],
    "seaborn.violinplot": lambda **k: (plt.figure(), sns.violinplot(FRAME, x="g", y="a", **k))[1],
    "seaborn.stripplot": lambda **k: (plt.figure(), sns.stripplot(FRAME, x="g", y="a", **k))[1],
    "seaborn.swarmplot": lambda **k: (plt.figure(), sns.swarmplot(FRAME, x="g", y="a", **k))[1],
    "seaborn.barplot": lambda **k: (plt.figure(), sns.barplot(FRAME, x="g", y="a", **k))[1],
    "seaborn.lineplot": lambda **k: (plt.figure(), sns.lineplot(FRAME, x="a", y="b", **k))[1],
    "seaborn.scatterplot": lambda **k: (plt.figure(), sns.scatterplot(FRAME, x="a", y="b", **k))[1],
    "seaborn.heatmap": lambda **k: (plt.figure(), sns.heatmap(Z, **k))[1],
    "seaborn.jointplot": lambda **k: sns.jointplot(FRAME, x="a", y="b", **k),
    "FacetGrid.set": lambda **k: _facets().set(**k),
    "FacetGrid.set_axis_labels": lambda **k: _facets().set_axis_labels("a", "b", **k),
    "FacetGrid.set_titles": lambda **k: sns.displot(FRAME, x="a", col="g").set_titles("t", **k),
    "FacetGrid.savefig": lambda **k: _facets().savefig(io.BytesIO(), **k),
    "JointGrid.set_axis_labels": lambda **k: sns.jointplot(FRAME, x="a", y="b").set_axis_labels("a", "b", **k),
    "JointGrid.savefig": lambda **k: sns.jointplot(FRAME, x="a", y="b").savefig(io.BytesIO(), **k),
    "PairGrid.set": lambda **k: sns.pairplot(FRAME, diag_kind="hist").set(**k),
    "PairGrid.savefig": lambda **k: sns.pairplot(FRAME, diag_kind="hist").savefig(io.BytesIO(), **k),
}


def _facets():
    return sns.displot(FRAME, x="a")


def _ticked(a, ax=None):
    ax = ax or ax2()
    getattr(ax, "set_%sticks" % a)([1])
    return ax


def _bar_ticked():
    b = bar_()
    b.set_ticks([1])
    return b


def _legend(ax, fig=False, **k):
    ax.plot(X, Y, label="l")
    return (ax.figure if fig else ax).legend(**k)


def _colorbar(**k):
    a = ax2()
    return a.figure.colorbar(a.imshow(Z), ax=a, **k)


CLASSES = {"Axes": axes.Axes, "Axes3D": axes3d.Axes3D, "Figure": figure.Figure, "Colorbar": colorbar.Colorbar,
           "FacetGrid": sns.FacetGrid, "JointGrid": sns.JointGrid, "PairGrid": sns.PairGrid}
for m in (animation, collections, colors, container, gridspec, image, legend, lines, patches, path, table, text,
          transforms, cm, art3d):
    for n, c in vars(m).items():
        if inspect.isclass(c) and not n.startswith("_") and c.__module__.split(".")[0] in ("matplotlib", "mpl_toolkits"):
            CLASSES.setdefault(n, c)
CLASSES["Grid"] = gridspec.GridSpecBase  # (the base class of the two grids: _Grid here)

UNEXPECTED = re.compile(r"unexpected keyword argument|has no property|multiple values for|is not recognized; valid keywords")


def plain(v):
    """v as JSON keeps it, or None with False when it can't"""
    if isinstance(v, (np.generic,)):
        v = v.item()
    if v is None or isinstance(v, (bool, int, float, str)):
        return v, not (isinstance(v, float) and (v != v or v in (float("inf"), float("-inf"))))
    if isinstance(v, (tuple, list)):
        got = [plain(x) for x in v]
        return [g[0] for g in got], all(g[1] for g in got)
    return None, False


def params(f):
    out = {}
    star = False
    for p in inspect.signature(f).parameters.values():
        if p.name in ("self", "cls") or p.kind is p.VAR_POSITIONAL:
            continue
        if p.kind is p.VAR_KEYWORD:
            star = True
            continue
        if p.default is p.empty:
            out[p.name] = {}
        else:
            v, ok = plain(p.default)
            out[p.name] = {"default": v} if ok else {}
    return out, star


def artists(r):
    if isinstance(r, artist.Artist):
        yield r
    elif isinstance(r, (tuple, list, container.Container)) or type(r).__name__ == "PieContainer":
        try:
            for x in r:
                yield from artists(x)
        except TypeError:
            pass


def attempt(call, **k):
    """(accepted, the error): accepted unless the call refuses the keyword's name"""
    try:
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            r = call(**k)
        return True, None, r
    except Exception as e:
        return not UNEXPECTED.search(str(e)), e, None
    finally:
        plt.close("all")
        matplotlib.rcdefaults()


def probe(job):
    """the entry of one function of CALLS, completed with the keywords its **kwargs takes"""
    key, names, entry, doc = job
    call = CALLS[key]
    ok, e, plain_result = attempt(call)
    assert e is None, (key, repr(e))
    found = list(artists(plain_result))
    any_name, e, _ = attempt(call, **{BOGUS: Odd()})
    if any_name:
        entry["any"] = True
    else:
        entry["unknown"] = [type(e).__name__, str(e).replace(BOGUS, "%s")]
    extra = {}
    for n in names:
        if n in entry["named"]:
            continue
        if any_name:  # (a call that takes any name: only its documented ones are listed)
            if not re.search(r"(?m)^\s*\**`*%s`*\b.*:" % re.escape(n), doc):
                continue
        # (an odd object, not None: errorbar leaves out keywords of value None unread)
        elif not attempt(call, **{n: Odd()})[0]:
            continue
        spec = {}
        for a in found:
            g = getattr(a, "get_" + n, None)
            if g is None:
                continue
            try:
                v, good = plain(g())
            except Exception:
                break
            if good:
                spec["default"] = v
            break
        extra[n] = spec
    entry["extra"] = extra
    print(key, len(extra), entry.get("unknown") or entry.get("bogus"), file=sys.stderr, flush=True)
    return key, entry


class Odd:
    """a value no keyword takes"""


def squeezed(entry):
    """an entry as the file keeps it"""
    return {"names": " ".join(sorted(set(entry["named"]) | set(entry.get("extra") or ()))), **({"any": True} if entry.get("any") else {})}


def main():
    entries = {}
    for cname, cls in CLASSES.items():
        for name in dir(cls):
            f = inspect.getattr_static(cls, name)
            f = f.__func__ if isinstance(f, (staticmethod, classmethod)) else f
            if name.startswith("_") and name != "__init__" or not inspect.isfunction(f):
                continue
            entries[cname if name == "__init__" else cname + "." + name] = f
    for mod, m in (("pyplot", plt), ("seaborn", sns), ("matplotlib", matplotlib), ("style", style),
                   ("table", table), ("image", image)):
        for name, f in vars(m).items():
            if inspect.isfunction(f) and not name.startswith("_"):
                entries[mod + "." + name] = f
    out = {}
    names = set()
    for key, f in entries.items():
        p, star = params(f)
        out[key] = {"named": p, "star": star}
        if not star:
            out[key]["unknown"] = ["TypeError", f.__qualname__ + "() got an unexpected keyword argument '%s'"]
        names.update(p)
    for cls in CLASSES.values():
        if issubclass(cls, artist.Artist):
            i = artist.ArtistInspector(cls)
            names.update(i.get_setters())
            for v in i.aliasd.values():
                names.update(v)
    names.update(("basex", "basey", "subsx", "nonposx", "hold", "axisbg", "fraction", "shrink", "aspect", "pad", "anchor",
                  "panchor", "base", "subs", "nonpositive", "linthresh", "linscale", "polar", "projection", "min", "max",
                  "option", "tight", "elev", "azim", "roll", "left", "right", "top", "bottom", "metadata", "pil_kwargs",
                  "bbox_inches", "pad_inches", "quality", "dpi", "orientation", "papertype", "format", "transparent"))
    # (and the parameters of every function of the packages' modules, private ones too: a keyword handed on down, as
    # tick_params' to axis.Tick and show's block to its backend, is a parameter there)
    for name, m in list(sys.modules.items()):
        if name.split(".")[0] in ("matplotlib", "mpl_toolkits", "seaborn") and "test" not in name:
            for v in list(vars(m).values()):
                for f in [v] + (list(vars(v).values()) if inspect.isclass(v) else []):
                    if inspect.isfunction(f) and (f.__module__ or "").split(".")[0] in ("matplotlib", "mpl_toolkits", "seaborn"):
                        names.update(f.__code__.co_varnames[:f.__code__.co_argcount + f.__code__.co_kwonlyargcount])
    names.update("grid_" + n for n in artist.ArtistInspector(lines.Line2D).get_setters())
    names.update(("block", "gridOn", "tick1On", "tick2On", "label1On", "label2On", "showfliers"))
    names = sorted(n for n in names if n.isidentifier() and not n.startswith("_") and n not in ("self", "cls"))
    print(len(names), "names", file=sys.stderr)
    # (only the functions Sagebrush has too: test/mpl_unread_keywords.py finds them)
    here = os.path.join(os.path.dirname(os.path.abspath(__file__)), "mpl_unread_keywords.py")
    spec = importlib.util.spec_from_file_location("mpl_unread_keywords", here)
    check = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(check)
    ours = {key for key, _, _ in check.publics(check.Program(), out)}
    out = {key: entry for key, entry in out.items() if key in ours}
    where = os.path.join(os.path.dirname(here), "mpl-keywords.json")
    done = {}
    if os.path.exists(where):
        with open(where) as f:
            done = {k: v for k, v in json.load(f)["functions"].items() if k in out}
    with multiprocessing.get_context("fork").Pool(4) as pool:
        jobs = [(key, names, out[key], entries[key].__doc__ or "") for key in CALLS if key in out and key not in done]
        for key, entry in pool.imap(probe, jobs, chunksize=1):
            out[key] = entry
    for key, entry in out.items():
        if key not in done:
            done[key] = squeezed(entry)
    rows = ["%s: %s" % (json.dumps(k), json.dumps(done[k], sort_keys=True)) for k in sorted(done)]
    with open(where, "w") as f:
        f.write('{"matplotlib": %s, "seaborn": %s, "functions": {\n%s\n}}\n'
                % (json.dumps(matplotlib.__version__), json.dumps(sns.__version__), ",\n".join(rows)))


main()
