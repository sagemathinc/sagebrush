"""Grey morphology of masks. An opening or a closing keeps its first step as bytes, also for a boolean image."""
import numpy as np
from scipy import ndimage as nd


def show(name, f):
    try:
        r = f()
        print(name, r.dtype, " / ".join(" ".join(f"{x:g}" for x in row) for row in np.atleast_2d(r).astype(float).tolist()))
    except Exception as e:
        print(name, type(e).__name__)


grey = (nd.grey_erosion, nd.grey_dilation, nd.grey_opening, nd.grey_closing, nd.white_tophat, nd.black_tophat,
        nd.morphological_gradient)
hole = np.zeros((7, 9), bool)
hole[2:5, 2:7] = True
hole[3, 4] = False
corner = hole.copy()
corner[0, 0] = True
cross = nd.generate_binary_structure(2, 1)
kinds = {
    "flat": dict(structure=np.ones((3, 3))),
    "cross": dict(structure=cross),
    "zeros": dict(structure=np.zeros((3, 3))),
    "uneven": dict(structure=[[1, 5], [0, 2]]),
    "below": dict(structure=-np.ones((3, 3))),
    "fractions": dict(structure=[[.5, 1.5, 0]]),
    "both": dict(structure=2 * cross, footprint=cross),
    "footprint": dict(footprint=cross),
    "size": dict(size=(3, 3)),
}
for name, image in (("hole", hole), ("corner", corner)):
    for kind, options in kinds.items():
        if name == "corner" and kind not in ("flat", "uneven"):
            continue
        for f in grey:
            show(f"{f.__name__} {name} {kind}", lambda: f(image, **options))
            show(f"{f.__name__} {name} {kind} to float", lambda: f(image, output=float, **options))
            show(f"{f.__name__} {name} {kind} of uint8", lambda: f(image.astype(np.uint8), **options))
            show(f"{f.__name__} {name} {kind} of float", lambda: f(image.astype(float), **options))

row = np.array([1, 0, 1, 1, 0, 0, 1], bool)
for mode in ("reflect", "nearest", "mirror", "wrap", "constant"):
    for origin in (-1, 0, 1):
        for f in grey[:-1]:
            show(f"{f.__name__} {mode} {origin}", lambda: f(row, structure=[1, 0, 2], mode=mode, cval=1, origin=origin))
for output in (bool, np.uint8, np.int16, np.float32):
    for f in grey[:-1]:
        out = np.zeros((7, 9), output)
        f(hole, structure=np.ones((3, 3)), output=out)
        show(f"{f.__name__} into {output.__name__}", lambda: out)
show("closing of a list", lambda: nd.grey_closing([True, False, True], structure=[1, 1, 1]))
show("closing along one axis", lambda: nd.grey_closing(hole, structure=[1, 1, 1], axes=1))
