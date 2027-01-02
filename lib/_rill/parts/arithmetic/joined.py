"""arithmetic: the signatures of its functions, and the functions as Rill calls them (operators.py, which has the operators
too; vector_ops.py computes them, written from public documentation: rill-tests/basis/arithmetic/)."""
from ...adapt import DOTS, Closure, Function, Primitive
from ...operators import absolute, exclusive, quantifier, under
from . import vector_ops

FUNCTIONS = {
    "xor": exclusive, "any": quantifier("any"), "all": quantifier("all"),
    "isTRUE": vector_ops.is_exactly("isTRUE", True), "isFALSE": vector_ops.is_exactly("isFALSE", False),
    "abs": absolute, "sign": under(vector_ops.r_sign, lambda values: "double", "Math", "sign"),
}
JOINED = {
    "xor": Function(Closure("x", "y", required=("x", "y")), order=True),
    "any": Function(Closure(DOTS, "na.rm")), "all": Function(Closure(DOTS, "na.rm")),
    "isTRUE": Function(Closure("x", required=("x",))), "isFALSE": Function(Closure("x", required=("x",))),
    "abs": Function(Primitive("x")), "sign": Function(Primitive("x")),
}


def load(name):
    return FUNCTIONS[name]
