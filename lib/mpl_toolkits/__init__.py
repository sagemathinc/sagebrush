"""mpl_toolkits: Matplotlib's add-on toolkits; mplot3d (3-D Axes) in Sagebrush."""


try:
    __import__("_not_yet").install(__name__, "mplot3d")
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
