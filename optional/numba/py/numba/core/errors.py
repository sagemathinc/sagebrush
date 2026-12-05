"""numba.core.errors: numba 0.68.1's warning and error classes (its
__all__), with numba's bases and constructors, so that a program can name
them, most often to filter numba's warnings (warnings.simplefilter("ignore",
category=NumbaDeprecationWarning)) or to catch its errors.  Sagebrush's numba
compiles nothing, so it raises none of the typing or lowering errors; of the
warnings it gives only numba's deprecation of jit(nopython=False)."""

__all__ = [
    "ByteCodeSupportError", "CompilerError", "ConstantInferenceError", "DeprecationError",
    "ForbiddenConstruct", "ForceLiteralArg", "IRError", "InternalError", "InternalTargetMismatchError",
    "LiteralTypingError", "LoweringError", "NonexistentTargetError", "NotDefinedError",
    "NumbaAssertionError", "NumbaAttributeError", "NumbaDebugInfoWarning", "NumbaDeprecationWarning",
    "NumbaError", "NumbaExperimentalFeatureWarning", "NumbaIRAssumptionWarning", "NumbaIndexError",
    "NumbaInvalidConfigWarning", "NumbaKeyError", "NumbaNotImplementedError", "NumbaParallelSafetyWarning",
    "NumbaPedanticWarning", "NumbaPendingDeprecationWarning", "NumbaPerformanceWarning", "NumbaRuntimeError",
    "NumbaSystemWarning", "NumbaTypeError", "NumbaTypeSafetyWarning", "NumbaValueError", "NumbaWarning",
    "RedefinedError", "RequireLiteralValue", "TypingError", "UnsupportedBytecodeError", "UnsupportedError",
    "UnsupportedParforsError", "UnsupportedRewriteError", "UntypedAttributeError", "VerificationError",
]


class NumbaWarning(Warning):
    """Base category for all Numba compiler warnings."""

    def __init__(self, msg, loc=None, highlighting=True):
        self.msg = msg
        self.loc = loc
        Warning.__init__(self, "%s" % (msg,))


class NumbaPerformanceWarning(NumbaWarning):
    """Warning category for when an operation might not be as fast as expected."""


class NumbaDeprecationWarning(NumbaWarning, DeprecationWarning):
    """Warning category for use of a deprecated feature."""


class NumbaPendingDeprecationWarning(NumbaWarning, PendingDeprecationWarning):
    """Warning category for use of a feature that is pending deprecation."""


class NumbaParallelSafetyWarning(NumbaWarning):
    """Warning category for when an operation in a prange might not have parallel semantics."""


class NumbaTypeSafetyWarning(NumbaWarning):
    """Warning category for unsafe casting operations."""


class NumbaExperimentalFeatureWarning(NumbaWarning):
    """Warning category for using an experimental feature."""


class NumbaInvalidConfigWarning(NumbaWarning):
    """Warning category for using an invalid configuration."""


class NumbaPedanticWarning(NumbaWarning):
    """Warning category for reporting pedantic messages."""


class NumbaIRAssumptionWarning(NumbaPedanticWarning):
    """Warning category for reporting an IR assumption violation."""


class NumbaDebugInfoWarning(NumbaWarning):
    """Warning category for an issue with the emission of debug information."""


class NumbaSystemWarning(NumbaWarning):
    """Warning category for an issue with the system configuration."""


class NumbaError(Exception):
    """The base of numba's errors."""

    def __init__(self, msg, loc=None, highlighting=True):
        self.msg = msg
        self.loc = loc
        Exception.__init__(self, "%s" % (msg,))


class UnsupportedError(NumbaError):
    """Numba does not have an implementation for this functionality."""


class UnsupportedBytecodeError(Exception):
    """Unsupported bytecode is non-recoverable."""

    def __init__(self, msg, loc=None):
        Exception.__init__(self, f"{msg}. Raised from {loc}")


class UnsupportedRewriteError(UnsupportedError):
    """UnsupportedError from rewrite passes."""


class IRError(NumbaError):
    """An error occurred during Numba IR generation."""


class RedefinedError(IRError):
    """An error occurred during interpretation of IR due to variable redefinition."""


class NotDefinedError(IRError):
    """An undefined variable is encountered during interpretation of IR."""

    def __init__(self, name, loc=None):
        self.name = name
        IRError.__init__(self, "The compiler failed to analyze the bytecode. Variable '%s' is not defined." % name,
                         loc=loc)


class VerificationError(IRError):
    """An error occurred during IR verification."""


class DeprecationError(NumbaError):
    """Functionality is deprecated."""


class LoweringError(NumbaError):
    """An error occurred during lowering."""

    def __init__(self, msg, loc=None):
        NumbaError.__init__(self, msg, loc=loc)


class UnsupportedParforsError(NumbaError):
    """An error occurred because parfors is not supported on the platform."""


class ForbiddenConstruct(LoweringError):
    """A forbidden Python construct was encountered (e.g. use of locals())."""


class TypingError(NumbaError):
    """A type inference failure."""


class UntypedAttributeError(TypingError):
    def __init__(self, value, attr, loc=None):
        TypingError.__init__(self, "Unknown attribute '{attr}' of type {type}".format(type=value, attr=attr), loc=loc)


class ByteCodeSupportError(NumbaError):
    """Failure to extract the bytecode of the user's function."""

    def __init__(self, msg, loc=None):
        NumbaError.__init__(self, msg, loc=loc)


class CompilerError(NumbaError):
    """Some high-level error in the compiler."""


class ConstantInferenceError(NumbaError):
    """Failure during constant inference."""

    def __init__(self, value, loc=None):
        NumbaError.__init__(self, value, loc=loc)


class InternalError(NumbaError):
    """For wrapping internal error occurred within the compiler"""

    def __init__(self, exception):
        NumbaError.__init__(self, str(exception))
        self.old_exception = exception


class InternalTargetMismatchError(InternalError):
    """For signalling a target mismatch error occurred internally within the compiler."""

    def __init__(self, kind, target_hw, hw_clazz):
        InternalError.__init__(self, f"{kind.title()} being resolved on a target from which it does not inherit. "
                               f"Local target is {target_hw}, declared target class is {hw_clazz}.")


class NonexistentTargetError(InternalError):
    """For signalling that a target that does not exist was requested."""


class RequireLiteralValue(TypingError):
    """For signalling that a function's typing requires a constant value for some of its arguments."""


class ForceLiteralArg(NumbaError):
    """A Pseudo-exception to signal the dispatcher to type an argument literally"""

    def __init__(self, arg_indices, fold_arguments=None, loc=None):
        NumbaError.__init__(self, "Pseudo-exception to force literal arguments in the dispatcher", loc=loc)
        self.requested_args = frozenset(arg_indices)
        self.fold_arguments = fold_arguments


class LiteralTypingError(TypingError):
    """Failure in typing a Literal type"""


class NumbaValueError(TypingError):
    pass


class NumbaTypeError(TypingError):
    pass


class NumbaAttributeError(TypingError):
    pass


class NumbaAssertionError(TypingError):
    pass


class NumbaNotImplementedError(TypingError):
    pass


class NumbaKeyError(TypingError):
    pass


class NumbaIndexError(TypingError):
    pass


class NumbaRuntimeError(NumbaError):
    pass
