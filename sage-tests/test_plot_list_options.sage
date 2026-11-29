# plot() of a list of functions: one legend_label or one RGB(A) color is every function's, a list is one per
# function (B44 F7, F8).  Each row is the primitives' label and color, as Sage 10.10 gives them.  (The color
# option is read under either key: Sage's primitives keep it as rgbcolor, this one as color.  Default colors,
# Sage's rainbow, are not compared.)
def col(o):
    return o["rgbcolor"] if "rgbcolor" in o else o.get("color")

fs = [lambda x: x, lambda x: x*x, lambda x: 1 - x]
for kw in [dict(legend_label='curve'), dict(legend_label=['a', 'b', 'c']), dict(legend_label=('a', 'b', 'c')),
           dict(legend_label='curve', color='red'), dict(legend_label='curve', color=(1, 0, 0), thickness=2),
           dict(color=(1, 0, 0)), dict(color=(1, 0, 0, 1)), dict(color=[1, 0, 0]), dict(color=(0.25, 0.5, 0.75)),
           dict(color=[(1, 0, 0), (0, 1, 0), (0, 0, 1)]), dict(color=['red', 'blue', 'green']), dict(color=('red', 'blue', 'green')),
           dict(color='red'), dict(color=['red', (0, 1, 0), 'blue'])]:
    P = plot(fs, (0, 1), **kw)
    print(sorted(kw.items()), "|", [(p.options().get('legend_label'), col(p.options()) if 'color' in kw else 'default') for p in P])
# (a shorter list of colors: the rest by default, which is not compared)
for kw in [dict(color=['red']), dict(color=[(1, 0, 0)]), dict(legend_label=['a'])]:
    P = plot(fs, (0, 1), **kw)
    # (the functions past a shorter label list get labels from their repr in Sage, with addresses: not compared)
    print(sorted(kw.items()), "|", len(P), (P[0].options().get('legend_label'), col(P[0].options())) if 'color' in kw else P[0].options().get('legend_label'))
