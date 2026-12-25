# Tick labels set without their ticks, on Axes whose box follows the data's aspect: the box reads the limits, whose panel
# reads the tick space, which reads the box.  Compared with Matplotlib 3.11.1 (test/mpl-labels-aspect.test.ts).
import io
import warnings
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

warnings.simplefilter("ignore")  # (labels on ticks that aren't fixed)
IMG = [[1, 2], [3, 4], [5, 6]]


def row(name, build, **kw):
    f = plt.figure(figsize=(6, 4))
    a = f.add_subplot(111, **kw)
    more = build(f, a) or ()
    f.savefig(io.BytesIO(), format="png")
    for x in (a, *more):
        p = x.get_position()
        print(name, [round(float(v), 4) + 0.0 for v in (p.x0, p.y0, p.x1, p.y1, *x.get_xlim(), *x.get_ylim())],
              [t.get_text() for t in x.get_xticklabels() if t.get_text().isalpha()])
    plt.close(f)


row("an image without its x labels", lambda f, a: (a.imshow(IMG), a.set_xticklabels([])) and None)
row("...without both", lambda f, a: (a.imshow(IMG), a.set_xticklabels([]), a.set_yticklabels([])) and None)
row("...with labels by position", lambda f, a: (a.imshow(IMG), a.set_xticklabels(["", "a", "b"])) and None)
row("equal, then the labels", lambda f, a: (a.plot([1, 2], [3, 5]), a.set_aspect("equal"), a.set_xticklabels(["a", "b"])) and None)
row("the labels, then a number", lambda f, a: (a.set_yticklabels(["a", "b"]), a.set_aspect(2), a.plot([1, 2], [3, 5])) and None)
row("both as keywords", lambda f, a: a.plot([1, 2], [3, 5]) and None, aspect=2, xticklabels=["a", "b"])
row("a log axis", lambda f, a: (a.set_xscale("log"), a.plot([1, 1000], [0, 1]), a.set_xticklabels(["p", "q", "r", "s", "t"]), a.set_aspect("equal")) and None)


def twin(f, a):
    a.imshow(IMG)
    b = a.twinx()
    b.plot([0, 1], [3, 5])
    b.set_xticklabels([])
    a.set_yticklabels([])
    return (b,)


row("a twin", twin)


def shared(f, a):
    a.imshow(IMG)
    a.set_position([0.1, 0.1, 0.35, 0.8])
    b = f.add_axes([0.55, 0.1, 0.35, 0.8], sharex=a, sharey=a)
    b.imshow(IMG)
    b.set_yticklabels([])
    return (b,)


row("a shared image", shared)


f, g = plt.subplots(2, 2, figsize=(6, 4))
for x in g.flat:
    x.imshow(IMG)
    x.set_xticklabels([])
    x.set_yticklabels([])
f.subplots_adjust(wspace=0.05, hspace=0.05)
f.savefig(io.BytesIO(), format="png")
print("a grid of images", [[round(float(v), 4) for v in x.get_position().bounds] for x in g.flat])
