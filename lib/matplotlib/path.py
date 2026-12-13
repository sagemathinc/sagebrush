"""matplotlib.path for sagebrush: Path, the vertices and codes an arrow's or
a table cell's get_path() returns, as matplotlib's.

    import matplotlib.pyplot as plt
    fig, ax = plt.subplots()
    p = ax.arrow(0, 0, 1, 0, width=0.1).get_path()
    print(p.vertices.shape, p.codes.tolist())   # (8, 2) [1, 2, 2, 2, 2, 2, 2, 79]
"""


class Path:
    """vertices, an N x 2 float array, and codes, N uint8 (or None: one line
    through them all), as matplotlib's."""

    STOP, MOVETO, LINETO, CURVE3, CURVE4, CLOSEPOLY = 0, 1, 2, 3, 4, 79

    def __init__(self, vertices, codes=None):
        import numpy as np
        self.vertices = np.array(vertices, dtype=float)
        self.codes = None if codes is None else np.array(codes, dtype=np.uint8)

    def __len__(self):
        return len(self.vertices)

    def __repr__(self):
        return "Path(%r, %r)" % (self.vertices, self.codes)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
