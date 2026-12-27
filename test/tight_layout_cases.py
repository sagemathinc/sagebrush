# tight_layout and subplots_adjust cases (test/tight-layout.test.ts): each leaves `out`, every Axes' position and
# ticks after the layout, in the same form here and in matplotlib 3.11 (test/tight_layout_oracle_gen.py writes
# test/tight-layout-oracle.json from them).
PRELUDE = """
import numpy as np
import matplotlib
import matplotlib.gridspec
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
]

# grids: ratios, a GridSpec's own parameters, cells spanned, grids inside a cell, and what moves them after
GRID_CASES = [
    ("ratio_%s" % n, "\n" + c + "\nout = layout(fig)\n") for n, c in [
    ("height", "fig, axs = plt.subplots(2, 1, height_ratios=[3, 1])\naxs[0].plot([0, 5], [0, 70])"),
    ("width_kw", "fig, axs = plt.subplots(1, 3, gridspec_kw={'width_ratios': [1, 2, 4], 'wspace': 0})\naxs[1].plot([0, 5], [0, 70])"),
    ("both_row", "fig, axs = plt.subplots(2, 2, sharey='row', height_ratios=(1, 4), width_ratios=np.array([2, 1]))\naxs[0, 1].plot([0, 5], [0, 70])"),
    ("own_params", "fig, axs = plt.subplots(2, 2, gridspec_kw=dict(left=0.3, right=0.7, hspace=0.5))\nfig.subplots_adjust(left=0.05, top=0.95, wspace=0.6)"),
    ("adjust", "fig, axs = plt.subplots(2, 2, height_ratios=[1, 2])\naxs[1, 0].plot([0, 5], [0, 70])\nfig.subplots_adjust(left=0.05, hspace=0.05, wspace=0.6)"),
    ("tight", "fig, axs = plt.subplots(2, 2, height_ratios=[1, 2], width_ratios=[3, 1])\nfor k, ax in enumerate(axs.flat):\n    ax.plot([0, 5], [0, 7000 * k + 1])\n    ax.set_title('Title %d' % k)\n    ax.set_xlabel('x')\nfig.tight_layout()"),
    ("tight_own", "fig, axs = plt.subplots(1, 2, gridspec_kw=dict(wspace=0.5))\nfig.tight_layout()"),
    ("tight_zero", "fig, axs = plt.subplots(2, 1, gridspec_kw=dict(hspace=0, height_ratios=[2, 1]))\naxs[0].set_ylabel('y')\nfig.tight_layout()"),
    ("spans_tight", "fig = plt.figure()\ngs = fig.add_gridspec(3, 3)\na = fig.add_subplot(gs[0, :]); b = fig.add_subplot(gs[1:, 0]); c = fig.add_subplot(gs[1:, 1:])\na.set_title('wide'); c.set_xlabel('x'); b.set_ylabel('y')\nfig.tight_layout()"),
    ("spans_adjust", "fig = plt.figure()\ngs = fig.add_gridspec(3, 3, wspace=0.1)\na = fig.add_subplot(gs[0, :]); b = fig.add_subplot(gs[1:, 0]); c = fig.add_subplot(gs[-1, -2])\nfig.subplots_adjust(left=0.2, wspace=0.7, hspace=0.6)"),
    ("nested", "fig = plt.figure()\ngs = fig.add_gridspec(1, 2, width_ratios=[1, 2])\nsub = gs[1].subgridspec(3, 1, hspace=0, height_ratios=[1, 1, 3])\nfig.add_subplot(gs[0])\nfor k in range(3):\n    fig.add_subplot(sub[k]).plot([0, 1], [0, k + 1])\nfig.subplots_adjust(left=0.2, wspace=0.7)"),
    ("nested_tight", "fig = plt.figure()\ngs = fig.add_gridspec(1, 2, width_ratios=[1, 2])\nsub = gs[1].subgridspec(3, 1, hspace=0, height_ratios=[1, 1, 3])\nfig.add_subplot(gs[0])\nfor k in range(3):\n    fig.add_subplot(sub[k]).plot([0, 1], [0, 1000 * k + 1])\nfig.tight_layout()"),
    ("pair_index", "fig = plt.figure()\nfig.add_subplot(2, 2, (1, 2)); fig.add_subplot(2, 2, 3); fig.add_subplot(2, 2, 4)\nplt.subplot(3, 1, (2, 3))\nfig.subplots_adjust(left=0.2, hspace=0.6)"),
    ("pair_tight", "fig = plt.figure()\nfig.add_subplot(2, 2, (1, 2)).set_title('t'); fig.add_subplot(2, 2, 3); fig.add_subplot(2, 2, 4)\nfig.tight_layout()"),
    ("later_index", "fig = plt.figure()\ngs = fig.add_gridspec(2, 2, height_ratios=[3, 1])\nfig.add_subplot(gs[0, 0]); fig.add_subplot(2, 2, 4); plt.subplot(221); plt.subplot(223)"),
    ("update", "fig = plt.figure()\ngs = fig.add_gridspec(2, 2)\na = fig.add_subplot(gs[0, 0]); b = fig.add_subplot(gs[1, :])\nb.set_position([0.4, 0.1, 0.2, 0.2])\ngs.update(left=0.3, hspace=0.9)"),
    ("moved_back", "fig, axs = plt.subplots(2, 1, height_ratios=[2, 1])\naxs[0].set_position([0.4, 0.1, 0.2, 0.2])\nfig.subplots_adjust(right=0.8)"),
    ("moved", "fig, axs = plt.subplots(2, 1, height_ratios=[2, 1])\naxs[0].set_position([0.4, 0.1, 0.2, 0.2])"),
    ("twin", "fig, axs = plt.subplots(1, 2, width_ratios=[2, 1])\nt = axs[0].twinx()\nt.plot([0, 1], [0, 500])\nfig.subplots_adjust(right=0.8, wspace=0.4)"),
    ("image", "fig, axs = plt.subplots(1, 2, width_ratios=[1, 2])\naxs[0].imshow([[1, 2], [3, 4], [5, 6]])\nfig.canvas.draw()"),
    ("colorbar", "fig, axs = plt.subplots(2, 2, width_ratios=[1, 2])\nfig.colorbar(axs[0, 1].imshow([[1, 2], [3, 4]]), ax=axs[0, 1])\nfig.canvas.draw()"),
    ("colorbar_adjust", "fig, axs = plt.subplots(2, 2, width_ratios=[1, 2])\nfig.colorbar(axs[0, 1].scatter([0, 1], [0, 1], c=[0, 1]), ax=axs[0, 1], location='bottom')\nfig.subplots_adjust(left=0.3, hspace=0.5)\nfig.canvas.draw()"),
    ("rc", "with plt.rc_context({'figure.subplot.left': 0.3, 'figure.subplot.wspace': 0.8}):\n    fig = plt.figure()\ngs = matplotlib.gridspec.GridSpec(1, 2)\nfig.add_subplot(gs[0]); fig.add_subplot(gs[1])"),
    ("gs_subplots", "fig = plt.figure()\ngs = fig.add_gridspec(2, 2, hspace=0, height_ratios=[1, 3])\naxs = gs.subplots(sharex='col', sharey='row')\naxs[1, 1].plot([0, 3], [0, 9])\naxs[0, 0].plot([0, 30], [0, 90])"),
    ("threed", "fig, axs = plt.subplots(1, 2, width_ratios=[1, 2], subplot_kw={'projection': '3d'})\nfig.subplots_adjust(left=0)\nfig.canvas.draw()"),
    ("small", "fig, axs = plt.subplots(5, 1, height_ratios=[1, 1, 1, 1, 12], figsize=(3, 4))\nfor ax in axs:\n    ax.plot([0, 1], [0, 100])"),
    ("saved", "fig, axs = plt.subplots(2, 1, height_ratios=[1, 5])\nfor ax in axs:\n    ax.plot([0, 1], [0, 100])\nimport io\nfig.savefig(io.BytesIO())"),
    ("ratios_changed", "fig = plt.figure()\nr = [1, 2]\ng = fig.add_gridspec(1, 2, width_ratios=r)\nfig.add_subplot(g[0])\nr[0] = 2\nfig.add_subplot(g[1])"),
    ("ratios_changed_adjust", "fig = plt.figure()\nr = [1, 2]\ng = fig.add_gridspec(1, 2, width_ratios=r)\nfig.add_subplot(g[0])\nr[0] = 2\nfig.subplots_adjust(left=0.2)"),
    ("param_assigned", "fig = plt.figure()\ng = fig.add_gridspec(1, 2)\na = fig.add_subplot(g[0])\ng.left = 0.3\nfig.add_subplot(g[1])"),
    ("update_failed", "fig = plt.figure()\ng = fig.add_gridspec(1, 2)\na = fig.add_subplot(g[0])\ntry:\n    g.update(left=0.99)\nexcept ValueError as e:\n    print(e)"),
    ("update_bare_figure", "from matplotlib.figure import Figure\nfig = Figure()\ng = fig.add_gridspec(1, 2)\nfig.add_subplot(g[0])\ng.update(left=0.3)"),
    ("update_closed", "fig = plt.figure()\ng = fig.add_gridspec(1, 2)\na = fig.add_subplot(g[0])\nplt.close(fig)\ng.update(left=0.3)"),
    ("box_aspect_drawn", "fig = plt.figure()\ng = fig.add_gridspec(1, 2)\na = fig.add_subplot(g[0])\na.set_box_aspect(5)\nfig.canvas.draw()"),
    ("equal_tight", "fig, axs = plt.subplots(1, 2, width_ratios=[1, 3])\nfor ax in axs:\n    ax.set_aspect('equal')\nfig.tight_layout()"),
    ("images_tight", "fig, axs = plt.subplots(1, 3, width_ratios=[1, 3, 1])\naxs[0].imshow(np.zeros((60, 5)))\naxs[1].imshow(np.zeros((5, 60)))\nfig.tight_layout()"),
    ("own_colorbar_right_update", "fig = plt.figure()\ng = fig.add_gridspec(1, 2)\na = fig.add_subplot(g[0])\nfig.colorbar(a.imshow([[1, 2], [3, 4]]), ax=a, use_gridspec=False, location='right')\ng.update(left=0.35)"),
    ("own_colorbar_bottom_update", "fig = plt.figure()\ng = fig.add_gridspec(1, 2)\na = fig.add_subplot(g[0])\nfig.colorbar(a.imshow([[1, 2], [3, 4]]), ax=a, use_gridspec=False, location='bottom')\ng.update(left=0.35)"),
    ("own_colorbar_right_adjust", "fig = plt.figure()\ng = fig.add_gridspec(1, 2)\na = fig.add_subplot(g[0])\nfig.colorbar(a.imshow([[1, 2], [3, 4]]), ax=a, use_gridspec=False, location='right')\nfig.subplots_adjust(left=0.35)"),
    ("own_colorbar_bottom_adjust", "fig = plt.figure()\ng = fig.add_gridspec(1, 2)\na = fig.add_subplot(g[0])\nfig.colorbar(a.imshow([[1, 2], [3, 4]]), ax=a, use_gridspec=False, location='bottom')\nfig.subplots_adjust(left=0.35)"),
    ("colorbar_param_assigned", "fig = plt.figure()\ng = fig.add_gridspec(1, 2)\na = fig.add_subplot(g[0])\ng.left = 0.3\nfig.colorbar(a.scatter([0, 1], [0, 1], c=[0, 1]), ax=a)"),
    ("colorbars_param_between", "fig = plt.figure()\ng = fig.add_gridspec(1, 2)\na = fig.add_subplot(g[0])\nm = a.scatter([0, 1], [0, 1], c=[0, 1])\nfig.colorbar(m, ax=a)\ng.right = 0.7\nfig.colorbar(m, ax=a, location='bottom')"),
    ("spans_corners", "plt.subplot(2, 2, (2, 3)); plt.subplot(2, 2, (1, 4)); plt.subplot(2, 2, (2, 3))\nplt.subplot(2, 2, (1, 1)); plt.subplot(2, 2, 1)\nfig = plt.gcf()"),
    ("spans_twice_tight", "fig = plt.figure()\nfor i in (1, 2), (1, 2), 3, (3, 3), (3, 4):\n    fig.add_subplot(2, 2, i)\nfig.tight_layout()"),
    ("threed_update", "fig = plt.figure()\ng = fig.add_gridspec(1, 2)\nfig.add_subplot(g[0], projection='3d')\nfig.canvas.draw()\ng.update(left=0.35)"),
    ("threed_adjust", "fig = plt.figure()\nfig.add_subplot(121, projection='3d')\nfig.canvas.draw()\nfig.subplots_adjust(left=0.35)"),
    ("threed_unread", "fig = plt.figure()\nfig.add_subplot(121, projection='3d')"),
    ("twin_moved_tight", "fig = plt.figure()\na = fig.add_subplot(121)\na.set_position([0.1, 0.1, 0.2, 0.2])\na.twinx()\nfig.tight_layout()"),
    ("twin_moved_tight_grid", "fig = plt.figure()\ng = fig.add_gridspec(1, 2)\na = fig.add_subplot(g[0])\na.set_position([0.1, 0.1, 0.2, 0.2])\na.twinx()\nfig.tight_layout()"),
    ("nested_update", "fig = plt.figure()\ng = fig.add_gridspec(1, 2)\nfig.add_subplot(g[1].subgridspec(2, 1)[0])\ng.update(right=0.5)"),
    ("colorbar_drawn_adjust", "fig = plt.figure()\ng = fig.add_gridspec(1, 2)\na = fig.add_subplot(g[0])\nm = a.scatter([0, 1], [0, 1], c=[0, 1])\nfig.colorbar(m, ax=a, location='bottom')\nfig.canvas.draw()\nfig.subplots_adjust(left=0.3)"),
    ("own_colorbar_then_grid", "fig = plt.figure()\ng = fig.add_gridspec(1, 2)\na = fig.add_subplot(g[0])\nm = a.scatter([0, 1], [0, 1], c=[0, 1])\nfig.colorbar(m, ax=a, use_gridspec=False, location='bottom')\nfig.colorbar(m, ax=a)"),
]]
CASES += GRID_CASES
