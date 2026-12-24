# matplotlib's legends as matplotlib's (the Codex audit B90, items 13, 24 and 25): a legend() call refused (a bad loc
# or bbox_to_anchor) leaving the legend there was; the Legend legend() returns and get_legend() gives (its texts and
# title as Text objects, set_title, set_visible, remove, legend_handles), plt.legend() too; a polygon fill() made or a
# patch as a handle; each Legend keeping its own state.  test/mpl-oracle.json records what CPython with matplotlib prints (test/mpl_oracle_gen.py),
# which test/mpl-legend-state.test.ts compares Sagebrush's with.
import warnings
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
warnings.simplefilter("ignore")
def r(label, f):
    try: print(label, f())
    except Exception as e: print(label, type(e).__name__, e)
    plt.close("all")
def texts(leg): return [t.get_text() for t in leg.get_texts()]
def rejected():
    fig, ax = plt.subplots(); ax.plot([0, 1], label="a"); leg = ax.legend(["old"])
    try: ax.legend(["new"], loc="bad")
    except ValueError as e: print("  error:", e)
    return texts(ax.get_legend())
r("rejected loc", rejected)
def rejected2():
    fig, ax = plt.subplots(); ax.plot([0, 1]); ax.legend(["old"], title="T")
    try: ax.legend(["new"], bbox_to_anchor=(1, 2, 3))
    except TypeError as e: print("  error:", e)
    return texts(ax.get_legend()), ax.get_legend().get_title().get_text()
r("rejected anchor", rejected2)
def anchors():
    out = []
    for b in [(1,), (1, 2, 3), (1, 2, 3, 4, 5)]:
        fig, ax = plt.subplots(); ax.plot([0, 1], label="a"); ax.legend(["old"])
        try:
            ax.legend(["new"], bbox_to_anchor=b)
        except TypeError as e:
            out.append((str(e), texts(ax.get_legend())))
        plt.close(fig)
    return out
r("bad anchors", anchors)
def rejected3():
    fig, ax = plt.subplots(); ax.plot([0, 1]); ax.legend(["old"])
    try: ax.legend(["new"], loc=11)
    except ValueError as e: print("  error:", e)
    return texts(ax.get_legend())
r("rejected loc int", rejected3)
def ret():
    fig, ax = plt.subplots(); ax.plot([0, 1], label="a"); ax.plot([1, 0], label="b"); leg = ax.legend(title="T")
    return type(leg).__name__, type(leg).__module__, texts(leg), leg.get_title().get_text(), leg is ax.get_legend(), leg.get_visible(), len(leg.legend_handles)
r("legend object", ret)
def none():
    fig, ax = plt.subplots(); ax.plot([0, 1]); return ax.get_legend()
r("no legend", none)
def remove():
    fig, ax = plt.subplots(); ax.plot([0, 1], label="a"); leg = ax.legend(); leg.remove(); return ax.get_legend()
r("remove", remove)
def settitle():
    fig, ax = plt.subplots(); ax.plot([0, 1], label="a"); leg = ax.legend(); leg.set_title("New"); return leg.get_title().get_text()
r("set_title", settitle)
def vis():
    fig, ax = plt.subplots(); ax.plot([0, 1], label="a"); leg = ax.legend(); leg.set_visible(False); return leg.get_visible()
r("set_visible", vis)
def settext():
    fig, ax = plt.subplots(); ax.plot([0, 1], label="a"); leg = ax.legend(); leg.get_texts()[0].set_text("z"); return texts(leg), texts(ax.get_legend())
r("text set_text", settext)
def poly():
    fig, ax = plt.subplots(); p = ax.fill([0, 1, 1], [0, 0, 1], "r")[0]; leg = ax.legend([p], ["L"])
    return texts(leg), len(leg.legend_handles)
r("polygon handle", poly)
def rect():
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, label="R")); leg = ax.legend()
    return texts(leg), len(leg.legend_handles)
r("patch handle auto", rect)
def rect2():
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1)); leg = ax.legend([p], ["S"])
    return texts(leg)
r("patch handle given", rect2)
def pltleg():
    plt.figure(); plt.plot([0, 1], label="a"); leg = plt.legend(); return type(leg).__name__, texts(leg)
r("plt.legend", pltleg)


# a refused call leaving the legend where it was; a replaced Legend changing only itself; the same Text and handle
# objects each time; remove() of a replaced Legend; cla()
class Bad:
    def __str__(self): raise ValueError("no title")
def refused():
    fig, ax = plt.subplots(); ax.plot([0, 1], label="a"); leg = ax.legend(loc="upper right", bbox_to_anchor=(.25, .25))
    try: ax.legend(title=Bad())
    except ValueError as e: print("  error:", e)
    cur = ax.get_legend()
    return cur is leg, texts(cur), cur.get_title().get_text()
r("refused title keeps legend", refused)
def replaced():
    fig, ax = plt.subplots(); ax.plot([0, 1], label="a")
    old = ax.legend(["old"]); new = ax.legend(["new"], title="New")
    old.get_texts()[0].set_text("edited"); old.set_title("Edited"); old.set_visible(False)
    cur = ax.get_legend()
    return cur is new, texts(cur), cur.get_title().get_text(), cur.get_visible(), texts(old), old.get_title().get_text(), old.get_visible()
r("replaced legend", replaced)
def same():
    fig, ax = plt.subplots(); ax.plot([0, 1], label="a"); leg = ax.legend()
    return leg.get_texts()[0] is leg.get_texts()[0], leg.get_title() is leg.get_title(), leg.legend_handles[0] is leg.legend_handles[0]
r("same objects", same)
def removed_old():
    fig, ax = plt.subplots(); ax.plot([0, 1], label="a"); old = ax.legend(["old"]); new = ax.legend(["new"]); old.remove()
    return ax.get_legend() is new
r("removing a replaced legend", removed_old)
def cla():
    fig, ax = plt.subplots(); ax.plot([0, 1], label="a"); ax.legend(); ax.cla(); return ax.get_legend()
r("cla", cla)


# patch handles as Rectangles (an unattached patch too), a patch's label set after it was added, a title 0
def h1():
    fig, ax = plt.subplots(); ax.add_patch(Rectangle((0, 0), 1, 1, fill=False, label="R")); h = ax.legend().legend_handles[0]
    return type(h).__name__, h.get_fill()
r("patch handle", h1)
def h1b():
    fig, ax = plt.subplots(); p = Rectangle((0, 0), 1, 1); leg = ax.legend([p], ["R"]); return [t.get_text() for t in leg.get_texts()]
r("unattached patch", h1b)
def h3():
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, label="old")); p.set_label("new")
    a = [t.get_text() for t in ax.legend().get_texts()]; b = [t.get_text() for t in ax.legend(handles=[p]).get_texts()]
    return a, b
r("set_label", h3)
def h5():
    fig, ax = plt.subplots(); ax.plot([0, 1], label="a"); leg = ax.legend(); leg.set_title(0); return leg.get_title().get_text()
r("set_title(0)", h5)


# a patch's linewidth reset; a patch handle's face, edge and width; an axhline's handle a Line2D; an unlabeled
# patch given as a handle
def lw_none():
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, edgecolor="red", linewidth=4)); p.set_linewidth(None)
    return p.get_linewidth()
r("set_linewidth(None)", lw_none)
def h_props():
    fig, ax = plt.subplots(); ax.add_patch(Rectangle((0, 0), 1, 1, facecolor="red", edgecolor="blue", linewidth=4, label="R"))
    h = ax.legend().legend_handles[0]; return h.get_facecolor(), h.get_edgecolor(), h.get_linewidth()
r("patch handle properties", h_props)
def h_axline():
    fig, ax = plt.subplots(); ax.axhline(.5, color="red", label="h"); return type(ax.legend().legend_handles[0]).__name__
r("axhline handle", h_axline)
def h_unlabeled():
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1)); return texts(ax.legend(handles=[p]))
r("unlabeled patch handle", h_unlabeled)
def p_colors():
    p = Rectangle((0, 0), 1, 1, fill=False, alpha=.5); q = Rectangle((0, 0), 1, 1, facecolor="red", edgecolor="#00ff0080", alpha=.25)
    return p.get_facecolor(), p.get_edgecolor(), q.get_facecolor(), q.get_edgecolor()
r("patch colors", p_colors)
# a handle's colors as given (an RGBA tuple, an RGB tuple kept exactly); a label cleared on an attached patch
def h_tuple(c):
    def f():
        fig, ax = plt.subplots(); ax.add_patch(Rectangle((0, 0), 1, 1, facecolor=c, edgecolor=c, label="R"))
        h = ax.legend().legend_handles[0]; return h.get_facecolor(), h.get_edgecolor()
    return f
r("handle RGBA tuple", h_tuple((1, 0, 0, .5)))
r("handle RGB tuple", h_tuple((.1, .2, .3)))
def label_cleared():
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, label="old")); p.set_label(None); return texts(ax.legend(handles=[p]))
r("label cleared, explicit handle", label_cleared)
# a handle's colors as they were when set: a list changed later, a 'C0' read under another color cycle
import matplotlib
def h_list():
    c = [1, 0, 0, 1]; fig, ax = plt.subplots(); ax.add_patch(Rectangle((0, 0), 1, 1, facecolor=c, edgecolor=c, label="R")); h = ax.legend().legend_handles[0]
    c[:] = [0, 1, 0, 1]; return h.get_facecolor(), h.get_edgecolor()
r("handle colors after the list changes", h_list)
def h_cycle():
    fig, ax = plt.subplots(); ax.add_patch(Rectangle((0, 0), 1, 1, facecolor="C0", edgecolor="C0", label="R")); h = ax.legend().legend_handles[0]
    with matplotlib.rc_context({"axes.prop_cycle": matplotlib.cycler(color=["red", "blue"])}):
        return h.get_facecolor(), h.get_edgecolor()
r("handle C0 under another cycle", h_cycle)
# a transparent ('none') patch under an alpha: its handle stays transparent; an invalid color refused when given
def h_none():
    fig, ax = plt.subplots(); ax.add_patch(Rectangle((0, 0), 1, 1, facecolor="none", edgecolor="none", alpha=.25, label="R"))
    h = ax.legend().legend_handles[0]; return h.get_facecolor(), h.get_edgecolor()
r("handle of a transparent patch under an alpha", h_none)
r("an invalid face color", lambda: Rectangle((0, 0), 1, 1, facecolor=(1, 0, 0, 2)).get_facecolor())
# a translucent fill_between in a legend; an out-of-range RGBA set under the patch's alpha (the alpha replaces it)
def fb_legend():
    fig, ax = plt.subplots(); ax.fill_between([0, 1], [1, 1], color=(1, 0, 0, .5), label="Area"); return texts(ax.legend())
r("translucent fill_between legend", fb_legend)
def set_under_alpha():
    p = Rectangle((0, 0), 1, 1, alpha=.25); p.set_facecolor((1, 0, 0, 2)); p.set_edgecolor((1, 0, 0, 2)); return p.get_facecolor(), p.get_edgecolor()
r("RGBA past 1 under an alpha", set_under_alpha)
# an attached patch's RGBA past 1 under its alpha (patch and handle); construction refusing it even with an alpha; a
# translucent fill_between's handle color exact
def attached_under_alpha():
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, facecolor="blue", alpha=.25, label="R")); p.set_facecolor((1, 0, 0, 2))
    return p.get_facecolor(), ax.legend().legend_handles[0].get_facecolor()
r("attached RGBA past 1 under an alpha", attached_under_alpha)
def init_past_one():
    Rectangle((0, 0), 1, 1, facecolor=(1, 0, 0, 2), alpha=.25)
    return "constructed"
r("construction with an RGBA past 1 and an alpha", init_past_one)
def fb_exact():
    fig, ax = plt.subplots(); ax.fill_between([0, 1], [1, 1], color=(.1, .2, .3, .123456789), label="Area")
    return tuple(float(v) for v in ax.legend().legend_handles[0].get_facecolor())
r("fill_between handle color", fb_exact)
# a handle's alpha cleared: the colors' own alpha back; an attached patch given a one-row array or a (color, alpha)
# pair past 1 under its alpha
import numpy as np
def handle_alpha_reset():
    fig, ax = plt.subplots(); ax.add_patch(Rectangle((0, 0), 1, 1, facecolor=(1, 0, 0, .5), edgecolor=(1, 0, 0, .5), alpha=.25, label="R"))
    h = ax.legend().legend_handles[0]; h.set_alpha(None); return h.get_facecolor(), h.get_edgecolor()
r("handle alpha cleared", handle_alpha_reset)
def attached_forms():
    out = []
    for c in (np.array([[1, 0, 0, 2]]), ("red", 2)):
        fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, facecolor="blue", alpha=.25, label="R")); p.set_facecolor(c)
        out.append((tuple(float(v) for v in p.get_facecolor()), tuple(float(v) for v in ax.legend().legend_handles[0].get_facecolor())))
        plt.close(fig)
    return out
r("attached array and pair past 1 under an alpha", attached_forms)
# a handle's alpha cleared over colors valid only under it (refused, nothing changed); a color list changed after;
# an (RGB, alpha) pair under the patch's alpha
def reset_refused():
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, alpha=.25, label="R")); p.set_facecolor((1, 0, 0, 2)); p.set_edgecolor((1, 0, 0, 2))
    h = ax.legend().legend_handles[0]
    try:
        h.set_alpha(None)
    except ValueError as e:
        print("  error:", e)
    return h.get_facecolor(), h.get_edgecolor()
r("handle alpha cleared over colors past 1", reset_refused)
def list_changed():
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, alpha=.25, label="R")); c = [1, 0, 0, 2]; p.set_facecolor(c); p.set_edgecolor(c)
    h = ax.legend().legend_handles[0]; c[:2] = [0, 1]; return h.get_facecolor(), h.get_edgecolor()
r("color list changed after, under an alpha", list_changed)
def rgb_pair():
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, facecolor="blue", alpha=.25, label="R")); p.set_facecolor(((1, 0, 0), 2))
    return p.get_facecolor(), ax.legend().legend_handles[0].get_facecolor()
r("RGB pair past 1 under an alpha", rgb_pair)
# a ('none', alpha) pair under the patch's alpha stays transparent; a color list inside a (color, alpha) pair kept as set
from fractions import Fraction
def none_pair():
    fig, ax = plt.subplots(); ax.add_patch(Rectangle((0, 0), 1, 1, facecolor=("none", Fraction(1, 2)), edgecolor=("none", Fraction(1, 2)), alpha=.25, label="R"))
    h = ax.legend().legend_handles[0]; return h.get_facecolor(), h.get_edgecolor()
r("('none', alpha) under an alpha", none_pair)
def pair_list_changed():
    c = [1, 0, 0]; fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, alpha=.25, label="R")); p.set_facecolor((c, 2)); p.set_edgecolor((c, 2))
    h = ax.legend().legend_handles[0]; c[:2] = [0, 1]; return h.get_facecolor(), h.get_edgecolor()
r("pair's color list changed after", pair_list_changed)
