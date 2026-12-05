"""numba.core.errors: numba's warning and error classes that programs name,
most often to filter numba's warnings (warnings.simplefilter("ignore",
category=NumbaDeprecationWarning)), with numba 0.68.1's bases.  Sagebrush's
numba compiles nothing, so it raises none of the typing or lowering errors;
of the warnings it gives only numba's deprecation of jit(nopython=False)."""

__all__ = [
    "DeprecationError",
    "LoweringError",
    "NumbaDeprecationWarning",
    "NumbaError",
    "NumbaExperimentalFeatureWarning",
    "NumbaInvalidConfigWarning",
    "NumbaNotImplementedError",
    "NumbaParallelSafetyWarning",
    "NumbaPendingDeprecationWarning",
    "NumbaPerformanceWarning",
    "NumbaTypeError",
    "NumbaTypeSafetyWarning",
    "NumbaValueError",
    "NumbaWarning",
    "TypingError",
    "UnsupportedError",
]


class NumbaWarning(Warning):
    """The base of numba's warnings."""


class NumbaPerformanceWarning(NumbaWarning):
    """A warning that code may run slower than expected."""


class NumbaDeprecationWarning(NumbaWarning, DeprecationWarning):
    """A warning that a feature of numba is deprecated."""


class NumbaPendingDeprecationWarning(NumbaWarning, PendingDeprecationWarning):
    """A warning that a feature of numba will be deprecated."""


class NumbaParallelSafetyWarning(NumbaWarning):
    """A warning that a parallel loop may not be safe."""


class NumbaTypeSafetyWarning(NumbaWarning):
    """A warning that a conversion may lose information."""


class NumbaExperimentalFeatureWarning(NumbaWarning):
    """A warning that a feature is experimental."""


class NumbaInvalidConfigWarning(NumbaWarning):
    """A warning that a configuration value is invalid."""


class NumbaError(Exception):
    """The base of numba's errors."""


class TypingError(NumbaError):
    """An error in numba's type inference."""


class LoweringError(NumbaError):
    """An error in numba's code generation."""


class UnsupportedError(NumbaError):
    """A construct numba does not support."""


class DeprecationError(NumbaError):
    """A removed feature of numba was used (an error, not a warning)."""


class NumbaValueError(TypingError):
    """numba's ValueError at typing time."""


class NumbaTypeError(TypingError):
    """numba's TypeError at typing time."""


class NumbaNotImplementedError(TypingError):
    """numba's NotImplementedError at typing time."""
