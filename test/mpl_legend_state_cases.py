# matplotlib's legends as matplotlib's (the Codex audit B90, items 13, 24 and 25): a legend() call refused (a bad loc
# or bbox_to_anchor) leaving the legend there was; the Legend legend() returns and get_legend() gives (its texts and
# title as Text objects, set_title, set_visible, remove, legend_handles), plt.legend() too; a polygon fill() made or a
# patch as a handle.  test/mpl-oracle.json records what CPython with matplotlib prints (test/mpl_oracle_gen.py),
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
