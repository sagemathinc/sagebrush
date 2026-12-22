# tick_params(bottom=False / left=False): no tick marks drawn (test/mpl-axis-limits.test.ts). Prints the number of tick
# marks of each kind in the panel's tick path ("M.. ..v4" an x one, "h-4" a y one; minor "v2.3", "h-2.3").
import io
import re
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def marks(pie, calls, kind):
    fig, ax = plt.subplots()
    ax.pie([1, 2]) if pie else ax.plot([0, 1])
    for c in calls:
        c(ax)
    buf = io.StringIO()
    fig.savefig(buf, format="svg")
    plt.close(fig)
    return sum(len(re.findall(r"[0-9.]" + kind + r"(?![0-9.])", d)) for d in re.findall(r'<path d="([^"]*)" stroke=', buf.getvalue()))


xt = lambda ax: ax.set_xticks([0], ["custom"])
print("pie x", marks(True, [xt, lambda ax: ax.tick_params(axis="x", bottom=False, labelbottom=False)], "v4"))
print("pie x shown", marks(True, [xt], "v4"))
print("plot x", marks(False, [lambda ax: ax.tick_params(axis="x", bottom=False)], "v4"))
print("plot y", marks(False, [lambda ax: ax.tick_params(axis="y", left=False)], "h-4"))
print("plot y minor", marks(False, [lambda ax: ax.set_yticks([0.1], minor=True),
                                     lambda ax: ax.tick_params(axis="y", which="minor", left=False)], "h-2.3"))
# tick_params(reset=True) draws the marks bottom=False hid again, major or minor (which=)
print("plot x reset", marks(False, [lambda ax: ax.set_xticks([0.25]), lambda ax: ax.tick_params(axis="x", bottom=False),
                                    lambda ax: ax.tick_params(axis="x", reset=True)], "v4"))
print("plot x minor reset", marks(False, [lambda ax: ax.set_xticks([0.25], minor=True),
                                          lambda ax: ax.tick_params(axis="x", which="minor", bottom=False),
                                          lambda ax: ax.tick_params(axis="x", which="minor", reset=True)], "v2.3"))


# A pie's tick drawn as nothing (no mark, no label) leaves the pie as it was; tight_layout gives a minor tick turned
# off no room; a minor y label on a pie stays on the canvas (Matplotlib 3.11.1: the same pie, y0 0.05, the label whole)
def svg(fig):
    buf = io.StringIO()
    with matplotlib.rc_context({"svg.fonttype": "none", "svg.hashsalt": "pie"}):
        fig.savefig(buf, format="svg")
    plt.close(fig)
    return buf.getvalue()


def pie_paths(hidden):
    fig, ax = plt.subplots(figsize=(4, 3))
    ax.pie([1, 2])
    if hidden:
        ax.set_xticks([0], ["customX"])
        ax.tick_params(axis="x", bottom=False, labelbottom=False)
    ax.set_xlim(-1, 1)
    return [d for d in re.findall(r' d="([^"]*)"', svg(fig)) if d]


print("pie hidden tick", pie_paths(False) == pie_paths(True))
with matplotlib.rc_context({"xtick.minor.size": 60}):
    fig, ax = plt.subplots(figsize=(4, 3))
    ax.pie([1, 2])
    ax.set_xticks([0.25], minor=True)
    ax.tick_params(axis="x", which="minor", bottom=False, labelbottom=False)
    fig.tight_layout()
    print("tight_layout minor off", round(ax.get_position(original=True).y0, 4))
    plt.close(fig)
fig, ax = plt.subplots(figsize=(3, 6))
ax.pie([1, 2])
ax.set_yticks([0.25], ["minorY"], minor=True)
# (the label right-aligned at x: its left end, at about 0.6 of the 10 pt (13.9 px) size a character, on the canvas)
x = float(re.search(r'<text x="([^"]*)"[^>]*>minorY<', svg(fig)).group(1))
print("pie minor y label on the canvas", x - 6 * 0.6 * 13.9 >= 0)
