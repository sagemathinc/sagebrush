"""decomp: its names (parts/decomp/joined.py has their signatures)."""
from .. import add

def load():
    from ..decomp import joined
    return joined

add("decomp", load, "qr qr.coef qr.fitted qr.resid qr.qy qr.qty qr.Q qr.R qr.X is.qr as.qr qr.solve solve.qr svd La.svd "
    "chol backsolve forwardsolve norm rcond kappa")
