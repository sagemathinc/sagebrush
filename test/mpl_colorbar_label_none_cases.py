# A colorbar's label cleared with set_label(None), as Matplotlib's: empty, on the long axis of a vertical or horizontal
# colorbar; a label given as None, or as a number. test/mpl-colorbar-label-none.test.ts compares the output with
# Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
for orient in ("vertical", "horizontal"):
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow([[0, 1], [2, 3]]), orientation=orient)
    cb.set_label("x")
    cb.set_label(None)
    print(orient, "set_label(None)", repr(cb.ax.get_ylabel()), repr(cb.ax.get_xlabel()))
    plt.close(fig)
fig, ax = plt.subplots()
cb = fig.colorbar(ax.imshow([[0, 1]]), label=None)
print("label=None", repr(cb.ax.get_ylabel()))
cb.set_label(5)
print("set_label(5)", repr(cb.ax.get_ylabel()))
