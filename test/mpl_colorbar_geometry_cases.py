# Colorbar geometry as Matplotlib keeps it: a parent or colorbar Axes moved with set_position, a subplot row beside a
# colorbar's parent, subplots_adjust with use_gridspec=False and default, a short bar's ticks, panchor=False after an
# anchored bar, extendfrac. test/mpl-colorbar-right.test.ts compares the output with Matplotlib 3.11.1's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt, numpy as np
def box(fig, a):
    if hasattr(fig, "_svg"):
        return None
    fig.canvas.draw(); b = a.get_window_extent(); H = fig.get_figheight() * 100
    return [round(float(v), 2) for v in (b.x0, H - b.y1, b.width, b.height)]
def run(label, f):
    plt.close("all")
    try: print(label, f())
    except Exception as e: print(label, type(e).__name__, e)
def c1a():
    fig, ax = plt.subplots(figsize=(4, 3)); cb = fig.colorbar(ax.imshow([[0,1,2],[3,4,5]], aspect="auto")); ax.set_position([.2,.2,.5,.5])
    fig.canvas.draw(); return [round(float(v),4) for v in ax.get_position().bounds], [round(float(v),4) for v in cb.ax.get_position().bounds]
def c1b():
    fig, ax = plt.subplots(figsize=(4, 3)); cb = fig.colorbar(ax.imshow([[0,1,2],[3,4,5]])); cb.ax.set_position([.7,.2,.0225,.6])
    fig.canvas.draw(); return [round(float(v),4) for v in ax.get_position().bounds], [round(float(v),4) for v in cb.ax.get_position().bounds]
def c2():
    fig, (a, b) = plt.subplots(1, 2); fig.colorbar(a.imshow([[0,1,2],[3,4,5]], aspect="auto")); b.imshow([[0,1,2],[3,4,5]], aspect="auto")
    fig.canvas.draw(); return [[round(float(v),4) for v in x.get_position().bounds] for x in (a, b)]
def c3(ug):
    def f():
        fig, ax = plt.subplots(figsize=(4, 3)); cb = fig.colorbar(ax.imshow([[0,1,2],[3,4,5]]), **({} if ug is None else {"use_gridspec": ug}))
        fig.subplots_adjust(left=.2, right=.8, bottom=.2, top=.8); fig.canvas.draw()
        return [round(float(v),4) for v in ax.get_position().bounds], [round(float(v),4) for v in cb.ax.get_position().bounds]
    return f
def c4():
    fig, ax = plt.subplots(figsize=(4, 3)); cb = fig.colorbar(ax.imshow([[0,100],[100,0]]), aspect=3, fraction=.05); fig.canvas.draw()
    return [float(t) for t in cb.ax.get_yticks()]
def c5():
    fig, ax = plt.subplots(figsize=(4, 3)); im = ax.imshow(np.arange(8).reshape(8, 1)); fig.colorbar(im); fig.colorbar(im, panchor=False); fig.canvas.draw()
    return [round(float(v),4) for v in ax.get_position().bounds]
def c6():
    fig, ax = plt.subplots(figsize=(4, 3)); cb = fig.colorbar(ax.imshow([[0,1,2],[3,4,5]]), extend="both", extendfrac=(.2,.4)); fig.canvas.draw()
    return [round(float(v),4) for v in cb.ax.get_position().bounds]
run("1a parent set_position", c1a); run("1b cax set_position", c1b); run("2 row", c2)
run("3 default", c3(None)); run("3 gridspec False", c3(False)); run("3 gridspec True", c3(True)); run("4 short", c4); run("5 panchor False", c5); run("6 extendfrac", c6)
