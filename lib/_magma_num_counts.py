"""Exact counting functions for Magma mode."""

from fractions import Fraction

import _magma as m
import sage_all as sa


def _unsupported(name, form):
    raise m._Refusal(f"{name} {form} is not supported yet", "'%s'" % name)


def _integer(name, args, i=0):
    x = args[i]
    if not m._int(x):
        if (isinstance(x, (Fraction, bool, str, float)) or
                (name == "NumberOfPartitions" and isinstance(x, m.MReal)) or
                (name == "Bell" and m._is_ff(x)) or
                (name == "Partitions" and i == 0 and isinstance(x, m.MSeq))):
            raise m._bad_types(name, args)
        _unsupported(name, "with a noninteger argument")
    return int(x)


def _nonnegative(name, args, i=0):
    n = _integer(name, args, i)
    if n < 0:
        raise m._arg_error(name, f"Use a nonnegative integer for argument {i + 1}", m._Fault)
    return n


def Partitions(n, k=None):
    args = (n,) if k is None else (n, k)
    n = _integer("Partitions", args)
    if n < 0:
        raise m._arg_error("Partitions", "Use a nonnegative integer for the sum", m._Fault)
    if k is not None:
        k = _integer("Partitions", args, 1)
        if k < 0:
            _unsupported("Partitions", "with a negative number of parts")
    rows = sa.Partitions(n, length=k)
    return m.MSeq(m._collect(m.MSeq(p, m._ZZ) for p in rows))


def NumberOfPartitions(n):
    n = _integer("NumberOfPartitions", (n,))
    if n < 0:
        raise m._arg_error("NumberOfPartitions", "Use a nonnegative integer for the sum", m._Fault)
    return sa.number_of_partitions(n)


def _bernoulli(name, n):
    n = _integer(name, (n,))
    if n < 0:
        if name == "Bernoulli" and (n == -1 or n % 2 == 0):
            _unsupported(name, "at this negative index")
        return m._qelt(0)
    return m._qelt(sa.bernoulli(n))


def Bernoulli(n):
    return _bernoulli("Bernoulli", n)


def BernoulliNumber(n):
    return _bernoulli("BernoulliNumber", n)


def Multinomial(n, parts):
    args = (n, parts)
    n = _nonnegative("Multinomial", args)
    if not isinstance(parts, (m.MSeq, m.MRange)):
        _unsupported("Multinomial", "without a sequence of counts")
    total = size = 0
    for k in parts:
        if isinstance(k, Fraction):
            raise m._bad_types("Multinomial", args)
        if not m._int(k):
            _unsupported("Multinomial", "with noninteger counts")
        if k < 0:
            raise m._arg_error("Multinomial", "Use nonnegative counts", m._Fault)
        total += int(k)
        size += 1
    if not size:
        raise m._arg_error("Multinomial", "Supply a nonempty sequence of counts", m._Fault)
    if total < n:
        raise m._arg_error("Multinomial", "The counts fall short of the total n", m._Fault)
    if total > n:
        raise m._arg_error("Multinomial", "The counts exceed the total n", m._Fault)
    if size == 1 or n == 0:
        _unsupported("Multinomial", "with a single count or a zero total")
    return sa.multinomial(parts)


def StirlingFirst(n, k=None):
    if k is None:
        raise m._bad_types("StirlingFirst", (n,))
    args = (n, k)
    n = _nonnegative("StirlingFirst", args)
    k = _nonnegative("StirlingFirst", args, 1)
    unsigned = sa.stirling_number1(n, k)
    return -unsigned if (n - k) % 2 else unsigned


def StirlingSecond(n, k):
    args = (n, k)
    n = _nonnegative("StirlingSecond", args)
    k = _nonnegative("StirlingSecond", args, 1)
    return sa.stirling_number2(n, k)


def EulerianNumber(n, k=None):
    if k is None:
        raise m._bad_types("EulerianNumber", (n,))
    args = (n, k)
    n = _nonnegative("EulerianNumber", args)
    k = _integer("EulerianNumber", args, 1)
    if n == 0:
        return int(k == 0)
    if k < 0 or k >= n:
        return 0
    # Reversing a permutation exchanges descents and ascents. Evaluate
    # only the nearer coefficient of the polynomial in _special._eulerian
    # (DLMF 26.14.6), keeping integers throughout instead of its float row.
    k = min(k, n - 1 - k)
    if k == 0:
        return 1
    from _sage_combinat import _admit_numbers
    _admit_numbers(4, n * ((k + 1).bit_length() + 1), "EulerianNumber")
    total, choose = 0, 1
    for j in range(k + 1):
        term = choose * (k + 1 - j) ** n
        total += -term if j % 2 else term
        choose = choose * (n + 1 - j) // (j + 1)
    return total


def Catalan(n):
    return sa.catalan_number(_nonnegative("Catalan", (n,)))


def Bell(n):
    return sa.bell_number(_nonnegative("Bell", (n,)))


def HarmonicNumber(n):
    n = _integer("HarmonicNumber", (n,))
    if n <= 0:
        raise m._arg_error("HarmonicNumber", "Use a positive index", m._Fault)
    # Each bit of k stands for a block of consecutive reciprocals.
    # Combine equal-sized blocks so denominators grow in a balanced tree.
    blocks = []
    for k in range(1, n + 1):
        term = Fraction(1, k)
        while k % 2 == 0:
            term += blocks.pop()
            k //= 2
        blocks.append(term)
    return m._qelt(sum(blocks, Fraction(0)))


AREAS = ["integers"]
PARAMS = {}
HELP = {
    "Partitions": ("The partitions of n in descending lexicographic order. Supply k for exactly k parts.",
                   "> Partitions(3);\n[\n    [ 3 ],\n    [ 2, 1 ],\n    [ 1, 1, 1 ]\n]",
                   "Group the sums of three by their largest part."),
    "NumberOfPartitions": ("The number of integer partitions of a nonnegative n.",
                           "> NumberOfPartitions(5);\n7", "The largest parts 5 through 1 give 1, 1, 2, 2 and 1 choices."),
    "Bernoulli": ("The Bernoulli number of index n, with B(1) = -1/2.",
                  "> Bernoulli(2);\n1/6", "Twice the quadratic coefficient of x/(exp(x)-1)."),
    "BernoulliNumber": ("The Bernoulli number of index n, with B(1) = -1/2.",
                        "> BernoulliNumber(4);\n-1/30", "The fourth coefficient of x/(exp(x)-1) times 24."),
    "Multinomial": ("The number of arrangements of n objects with the given multiplicities.",
                    "> Multinomial(6,[2,4]);\n15", "Choose two of the six positions."),
    "StirlingFirst": ("The coefficient of x^k in the falling factorial of x of length n. Both arguments are required.",
                      "> StirlingFirst(4,2);\n11", "Expand x(x-1)(x-2)(x-3)."),
    "StirlingSecond": ("The number of partitions of a set of size n into k nonempty blocks.",
                       "> StirlingSecond(6,2);\n31", "Pair the 62 nonempty proper subsets with their complements."),
    "EulerianNumber": ("The number of permutations of n letters with exactly k descents. Both arguments are required.",
                       "> EulerianNumber(3,1);\n4", "Of six permutations, only the increasing and decreasing ones lack exactly one descent."),
    "Catalan": ("The Catalan number of nonnegative index n.",
                "> Catalan(5);\n42", "Divide the central binomial coefficient 252 by 6."),
    "Bell": ("The number of partitions of a set of size n, including the empty set.",
             "> Bell(4);\n15", "The four possible block counts give 1, 7, 6 and 1 partitions."),
    "HarmonicNumber": ("The sum of the reciprocals of the integers from 1 through n.",
                       "> HarmonicNumber(4);\n25/12", "The four numerators over 12 are 12, 6, 4 and 3."),
}
TAKES = {}
