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
