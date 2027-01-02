"""Integer matrices, and rational forms over a field, in Magma mode: saturation, invariant factors, cofactors, similarity.

The intrinsics are named in lib/_magma.py's _PIECES, and each is loaded at its first call.  They get matrices
over finite fields too, and refuse in words what they don't take."""

# name: (summary, example, how the example's answer is known: a recorded output, or a check by the definition)
HELP = {
}

# the areas of the help index that the names belong to
AREAS = ["matrices"]

# the named parameters that a function takes: {"Name": {"Parameter": whether a value is of its type}}
PARAMS = {}

# the names that take a string or a boolean, and the places of these arguments: {"Name": {str: {0}, bool: {1}}}; anywhere
# else one is refused before the function is called
TAKES = {}
