# Provenance

Written for this pack on 2026-12-26 by Claude (Anthropic). No code was taken or adapted from anywhere, and no program's source was read for it.

Formulas: NIST Digital Library of Mathematical Functions, https://dlmf.nist.gov (the numbers were looked up there on 2026-12-26):
3.10(iii) Steed's algorithm; 4.6.4; 5.7.3; 5.11.1; 8.7.1; 8.8.5, 8.8.6; 8.9.2; 8.12.3, 8.12.4, 8.12.7, 8.12.9; 8.17.8; 8.17.22.
Our own rearrangements, each derived in a comment or by the few lines it takes: the even parts of the fractions 8.9.2 and 8.17.22 (the
latter with 1 - x as a number of its own), both tails for a <= 1, the logarithm of a quotient of gamma functions, Newton's method on
ln(tail) in ln x (concave, as ln X has a log-concave density for each of these laws).

Test values: tests/values.py and tests/table.py, with mpmath 1.3.0 (BSD licence), used as a program.
The values zeta(k) - 1 were computed with it too.
check/ integrates the densities and shares no code with src/.
