# A write through scatter's get_offsets and get_sizes reaches the figure (#4048): drawn as the same scatter made with
# the written values (SVG and PNG), points left out of a mapped scatter staying out, the data limits those of the
# points as made, and a marker whose size isn't a finite area of 0 or more not painted
import io
import re
import matplotlib.pyplot as plt


def svg(fig):
    b = io.StringIO()
    fig.savefig(b, format="svg")
    return re.sub(r"sbclip\d+", "C", b.getvalue())


def png(fig):
    b = io.BytesIO()
    fig.savefig(b, format="png")
    return b.getvalue()


def fixed():
    fig, ax = plt.subplots()
    ax.set_xlim(0, 10)
    ax.set_ylim(0, 10)
    return fig, ax


nan = float("nan")
f1, a1 = fixed()
p = a1.scatter([1, 2], [3, 4], s=[7, 8])
p.get_offsets()[0, 0] = 9
p.get_sizes()[0] = 9
f2, a2 = fixed()
a2.scatter([9, 2], [3, 4], s=[9, 8])
f3, a3 = fixed()
a3.scatter([1, 2], [3, 4], s=[7, 8])
print("drawn as written", svg(f1) == svg(f2), png(f1) == png(f2), svg(f1) == svg(f3))
for s in ([16, 25, 36], 16):
    f1, a1 = fixed()
    p = a1.scatter([1, 2, 3], [3, 4, 5], s=s, c=[0, nan, 1], cmap="cool")
    p.get_offsets()[0, 0] = 7
    f2, a2 = fixed()
    a2.scatter([7, 2, 3], [3, 4, 5], s=s, c=[0, nan, 1], cmap="cool")
    print("masked offset", s, svg(f1) == svg(f2), png(f1) == png(f2))
f1, a1 = fixed()
p = a1.scatter([1, 2, 3], [3, 4, 5], s=[16, 25, 36], c=[0, nan, 1], cmap="cool")
p.get_sizes()[0] = 100
f2, a2 = fixed()
a2.scatter([1, 2, 3], [3, 4, 5], s=[100, 25, 36], c=[0, nan, 1], cmap="cool")
print("masked size", svg(f1) == svg(f2))
fig, ax = plt.subplots()
p = ax.scatter([1, 2], [3, 4])
p.get_offsets()[0, 0] = 9
svg(fig)
print("xlim", tuple(float(v) for v in ax.get_xlim()))
for m, v, s in (("s", -1, [16, 25]), ("s", float("inf"), [16.0, 25.0]), (".", nan, [16.0, 25.0]), ("o", nan, 16.0)):
    f1, a1 = fixed()
    p = a1.scatter([1, 2], [3, 4], s=s, marker=m)
    p.get_offsets()[0, 0] = 7
    p.get_sizes()[0] = v
    t = svg(f1)
    f2, a2 = fixed()
    a2.scatter([nan, 2] if isinstance(s, list) else [nan, nan], [3, 4], s=s, marker=m)
    print("size", m, v, svg(f2) == t, bool(re.search(r'="-?(nan|inf)', t)))
# set_offsets with the values already written: every row drawn again; with plotnonfinite, a point at a non-finite
# position kept, drawn once its offset is written
f1, a1 = fixed()
p = a1.scatter([1, nan, 3], [3, 4, 5], s=16, c=[0, 0, 0], cmap="cool", plotnonfinite=True)
p.get_offsets()[1, :] = [7, 4]
svg(f1)
p.set_offsets([[1, 3], [7, 4], [3, 5]])
f2, a2 = fixed()
a2.scatter([1, 7, 3], [3, 4, 5], s=16, c=[0, 0, 0], cmap="cool", plotnonfinite=True)
print("set_offsets same values", svg(f1) == svg(f2), png(f1) == png(f2))
f1, a1 = fixed()
p = a1.scatter([1, nan, 3], [3, 4, 5], s=16, c=[0, .5, 1], cmap="cool", plotnonfinite=True)
p.get_offsets()[1, :] = [7, 4]
f2, a2 = fixed()
a2.scatter([1, 7, 3], [3, 4, 5], s=16, c=[0, .5, 1], cmap="cool", plotnonfinite=True)
print("plotnonfinite written", svg(f1) == svg(f2), png(f1) == png(f2))
