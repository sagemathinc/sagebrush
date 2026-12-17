# test_pcimc_quickwins3: recorded deviations from Sage 10.9

Checked against real Sage 10.9 on VM2 on Nov 2 2026: the oracle run of this file plus two statements (input 62553096, output e4249a40; frozen in /scratch/sage2-notes/qw3/oracle2). S37-S47 (daybreak3's B1/B2: zero-row and size-mismatched ZZ matrices with GF(q) vectors, a GF(q) vector times a rational) come from two more VM2 runs, frozen in /scratch/sage2-notes/qw3/oracle3 and oracle4. 41 of the 45 lines of test_pcimc_quickwins3.out are Sage's output. The 4 below are ours:

- S04, S05 and S26: a Python `int` (`int(3)`) to the power of an element of Z/nZ. Sage raises `TypeError: Argument 'self' has incorrect type (expected sage.rings.finite_rings.integer_mod.IntegerMod_int, got int)`. Sagebrush's Sage-mode integers are Python ints, so `int(3)` and `3` are the same object here: both give Sage's Integer result (`3^GF(2)(1)` is 3, S01), and S26 is `[2, 3]`.

- S10, `Mod(3, 7)^Mod(2, 5)`: Sage gives 2, taking the exponent at its lift 2. Sagebrush raises `TypeError: exponent in Integers(5) is not a well-defined integer; use an integer exponent, e.g. a^ZZ(e) or a^e.lift()`. When the base is itself in Z/nZ or a finite field, an exponent from Z/nZ or a finite field has no well-defined integer value: powers of a unit repeat with its multiplicative order, not with n (in GF(5), 2^3 = 3 but 2^8 = 1). So a lifted answer can mislead, and the power is refused. An integer, rational or real base keeps Sage's lift (S01-S09, S11, S26-S29), the textbook idiom of products over a GF(2) kernel vector.

Not tested: the oracle's S12 (`x^GF(5)(3)`: `x` was undefined in the oracle's script) and S30 (`vector(ZZ, GF(3)^2([1, 2]))`: Sage's preparser reads `GF(3)^2(...)` as a call on an integer).
