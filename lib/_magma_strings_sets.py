"""List and set conversions, digit sequences and Lucas numbers in Magma mode."""

import _magma as m


def _gap(name):
    raise m._Refusal("%s for these arguments is not supported yet." % name, "'%s'" % name)


def _digits(name, convert, *args):
    try:
        return convert(*args)
    except m.MagmaError as exc:
        # Preserve the shared resource checks. Error cases for the long
        # names need their own evidence before a catch can consume them.
        if m._refuses(exc):
            raise
        _gap(name)


def IntegerToSequence(n, b=10, s=None):
    return _digits("IntegerToSequence", m.Intseq, n, b, s)


def SequenceToInteger(s, b=10):
    return _digits("SequenceToInteger", m.Seqint, s, b)


def Lucas(n):
    if not m._int(n) or n < 0:
        _gap("Lucas")
    return int(m._sa.lucas_number2(n, 1, -1))


def _as_list(name, t):
    if type(t) is not m.MTuple:
        _gap(name)
    return m.MList(m._put(x) for x in t)


def TupleToList(t):
    return _as_list("TupleToList", t)


def Tuplist(t):
    return _as_list("Tuplist", t)


def Isetset(s):
    if type(s) is not m.MSet or s.kind != "indexed":
        _gap("Isetset")
    return m.Set(s)


AREAS = ["sequences and sets", "integers"]
PARAMS = {}
TAKES = {name: {str: {0}, bool: {0}} for name in m._PIECES[__name__].split()}
TAKES["IntegerToSequence"] = {str: {0, 1, 2}, bool: {0, 1, 2}}
TAKES["SequenceToInteger"] = {str: {0, 1}, bool: {0, 1}}

HELP = {
    "IntegerToSequence": (
        "Digits of a nonnegative integer, least significant first. The base defaults to 10. A third argument sets a minimum length.",
        "> IntegerToSequence(43, 6, 4);\n[ 1, 1, 1, 0 ]",
        "One plus six plus thirty-six is 43. The fourth digit pads the sequence."),
    "SequenceToInteger": (
        "Read a sequence of digits, least significant first, in base 10 or a supplied base.",
        "> SequenceToInteger([2, 0, 3], 5);\n77",
        "Two plus three times the square of five is 77."),
    "Lucas": (
        "Lucas number of nonnegative index n, starting with 2 and 1 at indices 0 and 1.",
        "> Lucas(8);\n47",
        "Successive sums after 2 and 1 are 3, 4, 7, 11, 18, 29 and 47."),
    "TupleToList": (
        "Copy a tuple into a list, preserving its entry order.",
        "> TupleToList(<5,8>)[2];\n8",
        "The second entry stays in the second position."),
    "Tuplist": (
        "Convert a tuple to a list as in TupleToList.",
        "> #Tuplist(<1,4,9>);\n3",
        "The three tuple entries give three list entries."),
    "Isetset": (
        "Convert an indexed set to an ordinary set with the same elements.",
        "> Isetset({@ 7, 4 @}) eq {4, 7};\ntrue",
        "The two sets have the same members."),
}
