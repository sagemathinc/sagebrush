# tight_layout and subplots_adjust cases (test/tight-layout.test.ts): each leaves `out`, every Axes' position and
# ticks after the layout, in the same form here and in matplotlib 3.11 (test/tight_layout_oracle_gen.py writes
# test/tight-layout-oracle.json from them).
PRELUDE = """
import numpy as np
import matplotlib
import matplotlib.pyplot as plt
def layout(fig):
    out = []
    for ax in fig.axes:
        b = ax.get_position()
        # (a log axis's ticks aren't read: Sagebrush's get_xticks refuses them)
        ticks = lambda a: [float(v) for v in getattr(ax, "get_%sticks" % a)()] if getattr(ax, "get_%sscale" % a)() == "linear" else None
        out.append({"pos": [float(b.x0), float(b.y0), float(b.x1), float(b.y1)], "xticks": ticks("x"), "yticks": ticks("y")})
    plt.close(fig)
    return out
"""

CASES = [
    ("grid2x2_labels", """
fig, axs = plt.subplots(2, 2)
for ax in axs.flat:
    ax.plot([0, 1, 2], [0, 10, 5])
    ax.set_xlabel("time (s)")
    ax.set_ylabel("speed")
    ax.set_title("A title")
fig.tight_layout()
out = layout(fig)
"""),
    ("single_wide_ylabels", """
fig, ax = plt.subplots()
ax.plot([0, 50, 100], [-12000, 3500, 25000])
ax.set_title("Revenue")
ax.set_ylabel("dollars")
plt.tight_layout()
out = layout(fig)
"""),
    ("col3_negatives", """
fig, axs = plt.subplots(3, 1, figsize=(5, 8))
for k, ax in enumerate(axs):
    ax.plot([0, 1, 2, 3], [-5 - k, -2, -7, -4])
axs[0].set_title("top")
fig.tight_layout()
out = layout(fig)
"""),
    ("shared_2x3", """
fig, axs = plt.subplots(2, 3, sharex=True, sharey=True)
for k, ax in enumerate(axs.flat):
    ax.scatter([0, 1, 2, 3], [k, k + 1, 0, 2])
fig.tight_layout()
out = layout(fig)
"""),
    ("rotation_suptitle", """
fig, axs = plt.subplots(2, 2)
for ax in axs.flat:
    ax.plot([0, 1000, 2000], [0, 1, 0.5])
axs[1, 0].tick_params(axis="x", labelrotation=45)
fig.suptitle("Four plots")
fig.tight_layout()
out = layout(fig)
"""),
    ("pads", """
fig, axs = plt.subplots(2, 2)
for ax in axs.flat:
    ax.plot([0, 1], [0, 1])
fig.tight_layout(pad=0.4, w_pad=2.0, h_pad=3.0)
out = layout(fig)
"""),
    ("rect", """
fig, axs = plt.subplots(1, 2)
for ax in axs:
    ax.plot([0, 1], [3, 4])
    ax.set_xlabel("x")
fig.tight_layout(rect=(0, 0.1, 1, 0.9))
out = layout(fig)
"""),
    ("empty_ticklabels", """
fig, axs = plt.subplots(2, 2)
for ax in axs.flat:
    ax.plot([0, 1], [0, 1])
for ax in axs[0]:
    ax.set_xticklabels([])
axs[0, 0].set_xlabel("x")
fig.tight_layout()
out = layout(fig)
"""),
    ("axis_off", """
fig, axs = plt.subplots(2, 2)
for ax in axs.flat:
    ax.plot([0, 1], [0, 1])
axs[0, 1].axis("off")
fig.tight_layout()
out = layout(fig)
"""),
    ("categories", """
fig, axs = plt.subplots(1, 3, figsize=(9, 3))
for ax in axs:
    ax.bar(["apple", "banana", "cherry"], [1, 2, 3])
fig.tight_layout()
out = layout(fig)
"""),
    ("big_fonts", """
fig, axs = plt.subplots(2, 1)
for ax in axs:
    ax.plot([0, 1, 2], [0, 100, 50])
    ax.set_title("Large title", fontsize=14.4)
    ax.set_ylabel("value", fontsize=12)
    ax.tick_params(labelsize=8.33)
fig.tight_layout()
out = layout(fig)
"""),
    ("subplots_adjust", """
fig, axs = plt.subplots(2, 2)
for ax in axs.flat:
    ax.plot([0, 1, 2], [0, 10, 5])
fig.subplots_adjust(left=0.2, right=0.95, wspace=0.5, hspace=0.6)
out = layout(fig)
"""),
    ("subplots_adjust_pyplot", """
fig = plt.figure()
for k in range(3):
    plt.subplot(3, 1, k + 1)
    plt.plot([0, 1, 2], [k, 5, 2])
plt.subplots_adjust(hspace=0)
out = layout(fig)
"""),
    ("two_grids", """
fig = plt.figure()
ax1 = fig.add_subplot(2, 2, 1)
ax2 = fig.add_subplot(2, 2, 2)
ax3 = fig.add_subplot(2, 1, 2)
for ax in (ax1, ax2, ax3):
    ax.plot([0, 1], [0, 1])
    ax.set_title("t")
fig.tight_layout()
out = layout(fig)
"""),
    ("inset_axes_warns", """
fig, axs = plt.subplots(1, 2)
for ax in axs:
    ax.plot([0, 1], [0, 1])
    ax.set_ylabel("y")
fig.add_axes([0.6, 0.6, 0.2, 0.2])
fig.tight_layout()
out = layout(fig)
"""),
    ("tall_tiny", """
fig, axs = plt.subplots(6, 1, figsize=(3, 2))
for ax in axs:
    ax.plot([0, 1], [0, 1])
    ax.set_title("title")
fig.tight_layout()
out = layout(fig)
"""),
    ("log_axis", """
fig, axs = plt.subplots(1, 2)
axs[0].plot([1, 10, 100, 1000], [1, 2, 3, 4])
axs[0].set_xscale("log")
axs[1].plot([0, 1], [1e-3, 1e3])
axs[1].set_yscale("log")
fig.tight_layout()
out = layout(fig)
"""),
    ("multiline_ticklabels", """
fig, axs = plt.subplots(1, 2)
for ax, rot in zip(axs, (0, 30)):
    ax.set_yticks([0, 1], labels=["a\\nb", "c\\nd"], rotation=rot)
    ax.set_xticks([0, 1], labels=["e\\nf\\ng", "h"], rotation=rot)
    ax.set_ylim(0, 1)
    ax.set_xlim(0, 1)
fig.tight_layout()
out = layout(fig)
"""),
    ("escaped_dollar_ticklabels", """
fig, axs = plt.subplots(1, 2)
axs[0].set_yticks([0, 1], labels=[r"\\$100", r"\\$\\$\\$5"])
axs[1].set_yticks([0, 1], labels=[r"\\$1 and \\$2", "plain"])
fig.tight_layout()
out = layout(fig)
"""),
    # (each axis's own font sizes: an x label's or the x tick labels' size moves only the bottom margin)
    ("xlabel_fontsize", """
fig, ax = plt.subplots()
ax.set_xlabel("x", fontsize=12)
ax.set_ylabel("y")
fig.tight_layout()
out = layout(fig)
"""),
    ("xtick_labelsize", """
fig, ax = plt.subplots()
ax.tick_params(axis="x", labelsize=12)
fig.tight_layout()
out = layout(fig)
"""),
    # (a figure title's own size, and a title's pad=)
    ("suptitle_fontsize", """
fig, ax = plt.subplots()
fig.suptitle("Main title", fontsize=17.28)
fig.tight_layout()
out = layout(fig)
"""),
    ("title_pad", """
fig, ax = plt.subplots()
ax.set_title("Title", pad=18)
fig.tight_layout()
out = layout(fig)
"""),
    # (a twin (twinx) in its host's grid cell: its y axis on the right, its tick labels and label right of the box)
    ("twinx_right_axis", """
fig, ax = plt.subplots()
ax.plot([1, 2, 3], [1, 4, 9])
ax.set_xlabel("time (s)")
ax.set_ylabel("speed")
ax2 = ax.twinx()
ax2.plot([1, 2, 3], [-12000, 3500, 25000])
ax2.set_ylabel("dollars")
fig.tight_layout()
out = layout(fig)
"""),
    ("twinx_grid", """
fig, axs = plt.subplots(2, 2)
for ax in axs.flat:
    ax.plot([0, 1, 2], [0, 10, 5])
t = axs[0, 0].twinx()
t.plot([0, 2], [0, 12345])
t.set_ylabel("big")
axs[1, 1].twinx().plot([0, 1], [5, 6])
fig.tight_layout()
out = layout(fig)
"""),
    # (a twin's hidden right tick labels take no room; its label's pad does)
    ("twinx_labelright_off", """
fig, ax = plt.subplots()
t = ax.twinx()
t.set_yticks([0, 1], ["a very long label", "another long label"])
t.tick_params(axis="y", labelright=False)
fig.tight_layout()
out = layout(fig)
"""),
    ("twinx_labelpad", """
fig, ax = plt.subplots()
t = ax.twinx()
t.set_yticks([10])
t.set_ylabel("twin label", labelpad=15)
fig.tight_layout()
out = layout(fig)
"""),
    # (turned y tick labels, a twin's on the right too: each turned box's width is their room)
    ("twinx_rotated_yticklabels", """
fig, ax = plt.subplots()
ax.set_yticks([0, 1], ["left label", "b"], rotation=60)
t = ax.twinx()
t.set_yticks([0, 1], ["a long right label", "c"])
t.tick_params(axis="y", labelrotation=-35)
t.set_ylabel("twin")
fig.tight_layout()
out = layout(fig)
"""),
    # (labelrotation nan (and inf, nan mod 360): the labels left out, as matplotlib's layout leaves them; 1e20 turned
    # 280, as matplotlib's reports it)
    ("nonfinite_rotated_yticklabels", """
fig, axs = plt.subplots(1, 3)
for ax, rot in zip(axs, [float("nan"), float("inf"), 1e20]):
    ax.set_yticks([0, 1], ["a wide label", "b"])
    ax.tick_params(axis="y", labelrotation=rot)
    ax.set_ylabel("y")
fig.tight_layout()
out = layout(fig)
"""),
    ("nonfinite_rotated_xticklabels", """
fig, axs = plt.subplots(2, 1)
for ax, rot in zip(axs, [float("nan"), 0]):
    ax.set_xticks([0, 1], ["a wide label", "b"])
    ax.tick_params(axis="x", labelrotation=rot)
    ax.set_xlabel("x label")
fig.tight_layout()
out = layout(fig)
"""),
    # (an axis's offset text ('1e8', '+1e3') counted in its Axes' box (#3696): a y one above the axes, at the left
    # (a twin's at the right), an x one under its tick labels at the right; none with the tick labels hidden, fixed
    # labels or a log axis)
    ("offset_texts", """
fig, axs = plt.subplots(2, 2)
axs[0, 0].set_ylim(1e8, 2e8)
axs[0, 0].set_title("big")
axs[0, 1].plot([1000.1, 1000.2], [100000.1, 100000.5])
axs[1, 0].set_xlim(-2e-7, -1e-7)
axs[1, 0].set_xlabel("x label")
axs[1, 1].set_xlim(1e8, 2e8)
axs[1, 1].set_yscale("log")
axs[1, 1].set_ylim(1e8, 1e10)
fig.tight_layout()
out = layout(fig)
"""),
    ("offset_text_single", """
fig, ax = plt.subplots()
ax.set_ylim(1e8, 2e8)
fig.tight_layout()
out = layout(fig)
"""),
    ("offset_text_twin_hidden", """
fig, axs = plt.subplots(1, 2)
axs[0].set_ylim(1, 2)
axs[0].twinx().set_ylim(3e9, 5e9)
axs[1].set_ylim(1e8, 2e8)
axs[1].set_xlim(1e8, 2e8)
axs[1].tick_params(labelleft=False, labelbottom=False)
fig.tight_layout()
out = layout(fig)
"""),
]
