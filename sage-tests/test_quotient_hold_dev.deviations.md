# test_quotient_hold_dev: recorded deviations from Sage 10.10
Each row of test_quotient_hold_dev.sage differs from Sage 10.10, or tests something only Sagebrush has (Sage's output first, probed on Dec 23 with the conda-forge build). With Q = QQ[x,y]/(x^2), a, b its generators, and u, v, w those of QQ[x,y,z]:
- `a + w`: Sage gives z + xbar in Q[z]. Polynomial rings over a quotient ring are not available here: a TypeError.
- `a + u` prints 2*xbar in both; Sage's parent is Q[z], ours is Q, as before this change.
- `b/v`: Sage raises a TypeError, for its Q[z] is no integral domain. v is b in Q, and b/b = 1 in Sage too: 1.
- Comparing an ideal of QQ[x,y] with one of Q: Sage raises an AttributeError from inside. The rings differ, so == is False and an inclusion is a TypeError.
- An ideal of Q times one of another quotient of QQ[x,y], or plus None: Sage converts the generators (None to 0), so the result depends on which ideal is on the left. A TypeError here.
- `from sage.sat.boolean_polynomials import *` binds `solve`, and importing it by name works, as in Sage; `from sage.sat import *` does not bind it. Sagebrush has no SAT solver: calling it is a NotImplementedError.
- The 0-arrows of the KR crystals of type E6 with r = 2 are not available: a NotImplementedError; Sage has them.
- The last rows shrink the memory figure: counts then go through the lists, with the same results, and a product of ideals with too many generators is refused.
- Elements made in those crystals: Sage takes any object (a letter, the number 5) without a check. One that is in no component is a ValueError here, and `K([])` is the element of B(0), and a list of factors the element with these factors, not a list around the list.
