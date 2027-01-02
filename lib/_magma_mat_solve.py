"""Kernels, images and linear systems, in Magma mode: bases of kernels and of row and column spaces, solutions, inverses.

The intrinsics are named in lib/_magma.py's _PIECES, and each is loaded at its first call.  They get matrices
over finite fields too, and refuse in words what they don't take."""

from _magma_matrix import NullspaceMatrix

# name: (summary, example, how the example's answer is known: a recorded output, or a check by the definition)
HELP = {
    "NullspaceMatrix": ("A matrix whose rows form a basis of the solutions of v * A = 0.", """\
> NullspaceMatrix(Matrix(Rationals(),2,3,[1,2,3,2,4,6]));
[ 2 -1]""", "the output of Magma 2.18-5 for this input"),
}

# the areas of the help index that the names belong to
AREAS = ["matrices"]

# the named parameters that a function takes: {"Name": {"Parameter": whether a value is of its type}}
PARAMS = {}

# the names that take a string or a boolean, and the places of these arguments: {"Name": {str: {0}, bool: {1}}}; anywhere
# else one is refused before the function is called
TAKES = {}
