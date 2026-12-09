# A scatter's per-point alpha given as a buffer (array.array, memoryview) read back through get_facecolors and
# get_edgecolors (the alpha column) around drawings: a view the caller releases, an array resized, edits between
# drawings (given colors take the first drawing's, mapped ones each drawing's), an alpha out of [0, 1] at the drawing,
# and a float32 buffer handed to a colormap as float32. test/mpl-scatter-buffer-alpha.test.ts checks the output.
import array
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.colors import ListedColormap


def alphas(s):
    return [round(float(r[3]), 6) for r in s.get_facecolors()], [round(float(r[3]), 6) for r in s.get_edgecolors()]


def kw(mapped):
    return dict(c=[0, 1], cmap="gray") if mapped else dict(color="red")


fig, ax = plt.subplots()
for mapped in (False, True):
    b = array.array("d", [0.25, 0.75])
    mv = memoryview(b)
    s = ax.scatter([1, 2], [3, 4], alpha=mv, **kw(mapped))
    mv.release()
    b[0] = 0.5
    fig.canvas.draw()
    print("released view", mapped, alphas(s))
for mapped in (False, True):
    b = array.array("d", [0.25, 0.75])
    s = ax.scatter([1, 2], [3, 4], alpha=b, **kw(mapped))
    try:
        b.append(0.25)
    except BufferError:
        pass
    fig.canvas.draw()
    print("resized", mapped, alphas(s))
for mapped in (False, True):
    for name, wrap in (("array", lambda a: a), ("memoryview", memoryview)):
        b = array.array("d", [0.25, 0.75])
        s = ax.scatter([1, 2], [3, 4], alpha=wrap(b), **kw(mapped))
        fig.canvas.draw()
        b[0] = 0.5
        before = alphas(s)
        fig.canvas.draw()
        print("edit between drawings", name, mapped, before, alphas(s))
for v in (-0.25, 1.25):
    f, a = plt.subplots()
    b = array.array("d", [0.25, 0.75])
    s = a.scatter([1, 2], [3, 4], color="red", alpha=b)
    b[0] = v
    try:
        f.canvas.draw()
        err = None
    except ValueError:
        err = "ValueError"
    print("out of range", v, err, alphas(s))
    plt.close(f)


class F32Lime(ListedColormap):
    def __call__(self, X, alpha=None, bytes=False):
        out = np.array(super().__call__(X, alpha=alpha, bytes=bytes), dtype=float)
        if isinstance(alpha, np.ndarray) and alpha.dtype == np.float32:
            out[0, :3] = (0.0, 1.0, 0.0)
        return out


f, a = plt.subplots()
for name, wrap in (("array", lambda x: x), ("memoryview", memoryview)):
    b = array.array("f", [0.25, 0.75])
    s = a.scatter([1, 2], [3, 4], c=[0, 1], cmap=F32Lime(["red", "white"]), alpha=wrap(b))
    b[0] = 0.5
    f.canvas.draw()
    print("float32", name, [round(float(v), 6) for v in s.get_facecolors()[0]])

# a hidden scatter isn't drawn, so its buffer isn't read until it is shown and drawn
f, a = plt.subplots()
b = array.array("d", [0.25, 0.75])
s = a.scatter([1, 2], [3, 4], color="red", alpha=memoryview(b))
s.set_visible(False)
b[0] = 0.5
f.canvas.draw()
hidden = alphas(s)
b[0] = 0.625
s.set_visible(True)
f.canvas.draw()
print("hidden then shown", hidden, alphas(s))
# edges given on a mapped scatter take the buffer at each drawing, as its faces
b = array.array("d", [0.25, 0.75])
s = a.scatter([1, 2], [3, 4], c=[0, 1], cmap="gray", edgecolors="blue", alpha=b)
f.canvas.draw()
b[0] = 0.5
f.canvas.draw()
print("mapped edges given", alphas(s))
