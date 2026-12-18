# A colorbar's label as Matplotlib sets it: label= always applied ("" unless given; None, "", False, 0 too), an explicit
# cax's earlier label replaced; set_label's label required; loc checked along the long axis (bottom/center/top, or
# left/center/right for a horizontal colorbar) before the label changes. test/mpl-colorbar-label-args.test.ts compares
# the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
def case(label, f):
    plt.close("all")
    try:
        out = f()
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out))
for v in (None, "", False, 0, "new"):
    def given(v=v):
        fig, ax = plt.subplots()
        cax = fig.add_axes([.2, .2, .2, .2])
        cax.set_ylabel("old")
        return fig.colorbar(ax.imshow([[0, 1]]), cax=cax, label=v).ax.get_ylabel()
    case("cax label=%r" % (v,), given)
    case("label=%r" % (v,), lambda v=v: plt.colorbar(plt.imshow([[0, 1]]), label=v).ax.get_ylabel())
def no_kw():
    fig, ax = plt.subplots()
    cax = fig.add_axes([.2, .2, .2, .2])
    cax.set_ylabel("old")
    return fig.colorbar(ax.imshow([[0, 1]]), cax=cax).ax.get_ylabel()
case("cax, no label=", no_kw)
def kept(call):
    def f():
        cb = plt.colorbar(plt.imshow([[0, 1]]), label="old")
        try:
            call(cb)
        except Exception as e:
            return [type(e).__name__, cb.ax.get_ylabel()]
        return ["ok", cb.ax.get_ylabel()]
    return f
case("set_label()", kept(lambda cb: cb.set_label()))
case("set_label(None, loc='bogus')", kept(lambda cb: cb.set_label(None, loc="bogus")))
case("set_label('v', loc='left') on a vertical bar", kept(lambda cb: cb.set_label("v", loc="left")))
case("set_label('v', loc='top')", kept(lambda cb: cb.set_label("v", loc="top")))
def message(orientation, loc):
    def f():
        cb = plt.colorbar(plt.imshow([[0, 1]]), orientation=orientation)
        cb.set_label("v", loc=loc)
        return [cb.ax.get_ylabel(), cb.ax.get_xlabel()]
    return f
for loc in ("left", "center", "right", "top"):
    case("horizontal loc=%s" % loc, message("horizontal", loc))
case("vertical loc=bogus", message("vertical", "bogus"))
case("labelpad positional", kept(lambda cb: cb.set_label("v", 10)))
case("labelpad keyword", kept(lambda cb: cb.set_label("v", labelpad=10)))
