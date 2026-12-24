"""Font sizes of each axis's own, and the three titles: the tick locations
the tick labels' sizes leave, the sizes and strings drawn (in the SVG:
matplotlib's with svg.fonttype 'none'), and tight_layout's titles.  Run with
CPython and matplotlib (test/mpl_oracle_gen.py records the output in
test/mpl-oracle.json) and with Sagebrush (test/mpl-text-sizes.test.ts)."""
import io
import re

import matplotlib.pyplot as plt

plt.rcParams["svg.fonttype"] = "none"
PT = 1 if hasattr(plt, "get_current_fig_manager") else 100 / 72


def drawn(fig, wanted):
    """{text: (size in points, colored red)} of the strings wanted, as the figure's SVG draws them"""
    b = io.StringIO()
    fig.savefig(b, format="svg")
    out, stack = {}, []
    for tag, attrs, text in re.findall(r"<(/?g|text)\b([^>]*)>([^<]*)", b.getvalue()):
        if tag == "/g":
            stack.pop()
            continue
        m = re.search(r"font(?:-size)?[:=] ?\"?([0-9.]+)", attrs)
        size = float(m.group(1)) if m else next((s for s, _ in reversed(stack) if s), None)
        red = "ff0000" in attrs or ' fill="red"' in attrs or "rgb(255" in attrs
        if tag == "g":
            stack.append((size, red))
        if tag == "text" and text in wanted:
            out[text] = (round(size / PT, 2), red or any(r for _, r in stack))
    return [(w, out.get(w)) for w in wanted]


def ticks(ax):
    return [round(float(v), 6) for v in ax.get_xticks()], [round(float(v), 6) for v in ax.get_yticks()]


for name, f in (("both", lambda ax: ax.tick_params(labelsize=20)), ("x", lambda ax: ax.tick_params(axis="x", labelsize=20)),
                ("y", lambda ax: ax.tick_params(axis="y", labelsize=30)), ("x then y", lambda ax: (ax.tick_params(axis="x", labelsize=24), ax.tick_params(axis="y", labelsize="small")))):
    fig, ax = plt.subplots(figsize=(4, 3))
    ax.plot([0, 9], [0, 7])
    f(ax)
    print("tick labels", name, ticks(ax))
for key in ("xtick.labelsize", "ytick.labelsize"):
    plt.rcParams[key] = 26
    fig, ax = plt.subplots(figsize=(4, 3))
    print("rcParams", key, ticks(ax))
    plt.rcParams[key] = "medium"

fig, ax = plt.subplots()
ax.plot([0, 1000], [0, 7])
ax.set_xlabel("the x", fontsize=8)
ax.set_ylabel("the y", fontsize=24, color="red")
ax.tick_params(axis="x", labelsize=7)
ax.set_title("middle")
ax.set_title("left one", loc="left", fontsize=9, color="red")
ax.set_title("right one", loc="right", fontdict={"fontsize": 15})
print(drawn(fig, ["the x", "the y", "middle", "left one", "right one", "1000", "7"]))
ax.set_title("")
ax.set_title("hidden", loc="right", visible=False)
print(drawn(fig, ["middle", "left one", "right one", "hidden"]))
ax.set_xlabel("again")
print(drawn(fig, ["again"]))
ax.cla()
ax.set_ylabel("after")
print(drawn(fig, ["after", "left one"]))
fig, ax = plt.subplots()
ax.set_title("only left", loc="left")
fig.tight_layout()
print([round(float(v), 2) for v in ax.get_position().bounds])

# text() and annotate(): their properties
plt.rcdefaults()
plt.rcParams["svg.fonttype"] = "none"
fig, ax = plt.subplots()
print([round(ax.text(0, 0, "t", **kw).get_fontsize(), 9) for kw in ({}, {"fontsize": "small"}, {"size": "x-large"}, {"fontsize": 7.5}, {"fontdict": {"size": 9}})])
print(ax.text(0, 0, "t", {"size": 9, "color": "red"}).get_fontsize(), ax.text(0, 0, "r", rotation="vertical").get_rotation(), ax.text(1, 2, None).get_text() == "",
      ax.text(1.5, 2.5, "p").get_position())
ax.text(.1, .1, "shown", alpha=0.5), ax.text(.1, .1, "unseen", visible=False), ax.annotate("unseen too", (.2, .2), visible=False)
ax.annotate("noted", (.2, .2), fontsize="large", color="red", arrowprops=None)
ax.text(.5, .5, "$x^2$ plain", parse_math=False)
print(drawn(fig, ["shown", "unseen", "unseen too", "noted", "$x^2$ plain"]))
t = ax.annotate("a", (.5, .5), xytext=(3, 4), textcoords="offset points")
print(tuple(round(float(v), 9) for v in t.get_position()))
t.set_position((10, 20))
print(tuple(round(float(v), 9) for v in t.get_position()))
t = ax.text(.3, .3, "later")
t.set_fontsize(18), t.set_color("red"), t.set_rotation(30), t.set_alpha(0.25)
print(drawn(fig, ["later"]), t.get_rotation(), t.get_alpha(), t.get_visible())
plt.rcParams["font.size"] = 24
print(ax.text(0, 0, "big").get_fontsize(), ax.annotate("big", (0, 0)).get_fontsize(), round(ax.text(0, 0, "s", fontsize="small").get_fontsize(), 6))
fig, ax = plt.subplots()
ax.text(.2, .2, "bold one", fontweight="bold", style="italic", family="monospace")
b = io.StringIO()
fig.savefig(b, format="svg")
print([bool(re.search(p, b.getvalue())) for p in ("bold|700", "italic", "mono")])
