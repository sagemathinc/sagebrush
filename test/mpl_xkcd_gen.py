"""Generate lib/matplotlib/_xkcd.py: the xkcd color survey's names and colors
(data only, no code: matplotlib.colors.XKCD_COLORS, from https://xkcd.com/color/rgb/,
CC0), from an installed matplotlib, as one text (a single constant: small when
compiled, read when the first xkcd: color is).

    python3 test/mpl_xkcd_gen.py > lib/matplotlib/_xkcd.py
"""
import re
import matplotlib
from matplotlib.colors import XKCD_COLORS

items = []
for k, v in XKCD_COLORS.items():  # (in matplotlib's order)
    assert k.startswith("xkcd:") and k == k.lower() and not re.search(r'[;="\\]', k), k
    assert re.fullmatch(r"#[0-9a-f]{6}", v), (k, v)
    items.append("%s=%s" % (k[5:], v[1:]))
out = [
    '"""The xkcd color survey\'s 949 colors (https://xkcd.com/color/rgb/, CC0), as',
    "matplotlib %s's matplotlib.colors.XKCD_COLORS gives them, in its order; data" % matplotlib.__version__,
    "only.  Generated, do not edit:",
    "",
    "    python3 test/mpl_xkcd_gen.py > lib/matplotlib/_xkcd.py   (with matplotlib %s installed)" % matplotlib.__version__,
    "",
    'COLORS is "name=rrggbb;..." without the "xkcd:" and the "#"."""',
    "",
    'VERSION = "%s"' % matplotlib.__version__,
    'COLORS = "%s"' % ";".join(items),
]
assert len(items) == 949, len(items)
print("\n".join(out))
