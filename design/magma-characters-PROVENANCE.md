# Ordinary characters of permutation groups

The public Magma Handbook sections [710](https://magma.maths.usyd.edu.au/magma/handbook/text/710)
and [1136](https://magma.maths.usyd.edu.au/magma/handbook/text/1136) supplied the
interface signatures and meanings on 31 December 2026. No example, table or
wording was taken. No external program source was used.

All character calculations use Sagebrush's `sage_permgroup.SymmetricGroup`
and `_sage_characters.ClassFunction`. Sagebrush's Magma mode already lists
conjugacy classes. Cycle types identify the corresponding columns exactly.

Table layout and row order are Sagebrush's own. Rows are in increasing degree,
with the trivial character first and ties in descending partition order.
Use degrees and values to distinguish rows across implementations.

For a group other than Sym(n) the characters are those of Sage mode's
`lib/_sage_characters.py` (its own sources are named there). Alt(n)'s classes
come from the cycle types (Dummit and Foote, Abstract Algebra, 4.3; James and
Kerber, The Representation Theory of the Symmetric Group, 1.2), and their
number from Gauss's identity (Andrews, The Theory of Partitions, 2.10).
Rows of equal degree are in the library's order. Where ConjugacyClasses only
counts a group's classes, the columns go by the order of their elements, then
by length. The tests
compare with all elements of small groups.

A recorded run of Magma 2.18-5 on inputs of our own (January 2027) settled these:
Alt(n)'s classes for n from 4 to 9 come in the order, and with the
representatives, that the rule here gives; CharacterTable gives a SeqEnum and
InnerProduct a FldRatElt; a character prints in round brackets; characters add;
Stabilizer takes an indexed set as its set, and gives the group itself for the
empty set; and that these are errors: an index out of range, an element outside
the group, a power with a negative exponent, characters of two groups,
Stabilizer of what isn't a set of points. The words of these errors
are our own, but for the index of a sequence, which the table is, and for
Stabilizer of a point outside the group's, which keeps its older sentence.
Nothing of the layout of Magma's table is followed.

Not recorded: that Stabilizer also gives the group itself for a set with
points that no element moves (the same group either way), the order of the
rows, and differences, negatives and integer multiples of characters, which
are those of class functions, value by value.
