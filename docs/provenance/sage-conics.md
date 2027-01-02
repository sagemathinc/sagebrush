# Plane conics in Sage mode: where the code and its texts come from

Files: `lib/_sage_conic.py` (and its copy in `engine/py/python/sagebrush/_sagelib/`), `test/sage-conic.test.ts`.

## Mathematics
- Over Q: J. E. Cremona and D. Rusin, "Efficient solution of rational conics", Math. Comp. 72 (2003), 1417-1441, from the authors'
  copy. The module's head and comments name the places used.
- Own choices, derived in comments where they are used: random lines through a point over finite fields of odd order; the line
  through the nucleus in characteristic 2; the inverse of a parametrization by an inverse 3 by 3 matrix; the counting of points on
  a pair of lines.
- The source code of Sage, PARI, Magma or any other system was not opened.

## Names, arguments and printed forms
They follow the public reference manual of Sage 10.10 (the pages on projective plane conics). Its prose and printed examples were
read; none of its links to source code was followed. The module's author
had therefore seen the manual's examples and some of its error messages, so others wrote the messages and chose the
examples used here; none of the manual's is used.

## Error messages
- "The ten refusal messages were written by a second AI agent from a plain list of conditions, without opening Sage's manual or source; from its training it half remembered the outline of Sage's messages for three of them (no rational point; no symmetric matrix in characteristic 2; not smooth, so no parametrization) and worded those three differently on purpose, while it recognized none of the other seven." (that agent's own statement)
- The message for a map to a conic given by two polynomials was written by a third AI agent from the condition alone.

## Examples and test data
Made for this module. The second AI agent picked them by a seeded random choice and found the expected values a second way
(exact fractions, searches over all small triples, local conditions checked prime by prime) without running the module. Two tests
work without fixed values: a search within Holzer's bound over Q, and all points over fields of 2, 3, 4, 5 and 9 elements.
