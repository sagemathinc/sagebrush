# Provenance of sagebrush-ec-local

The code was written from the known statement of Tate's algorithm and from our own derivation of each shift, after
reading this repository's own version for Z at p (lib/_sage_ec_local.py), and before any text was opened. Then two texts were opened to check it and to give SPEC.md its places: Cremona's book, section 3.2
(the online edition), for the conditions and the Tamagawa numbers, and the Dokchitsers' paper (arXiv:1209.1414) for
what identifies a type over any perfect residue field. The book says that its presentation follows its author's program,
which is copyleft: that program was never opened, and nothing of the presentation's arrangement was taken.
No source of Sage, PARI, Magma or any other program was opened. Remembered of such programs, in outline only: the
public names of Sage's local data, and that a uniformizer with valuation at most 0 elsewhere keeps a model integral.
Test data: made here with fixed seeds, or computed by the repository's own Tate's algorithm over Q.
