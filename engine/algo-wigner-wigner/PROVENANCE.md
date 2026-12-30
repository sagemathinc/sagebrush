# Provenance

This is the list of what everybody who worked on this pack opened.

## Read
- NIST Digital Library of Mathematical Functions, chapter 34 (the formulas of the web pages, dlmf.nist.gov/34.2 to 34.7): 34.2.4 to 34.2.6 (3j), 34.3.5 (m = 0), 34.3.9 to 34.3.17 (symmetries, recurrences, orthogonality), 34.3.22 (Gaunt), 34.4.1 to 34.4.3 (6j), 34.5 (identities of the 6j symbol), 34.6.1 and 34.6.2 (9j), 34.7.1 and 34.7.2.
- H. T. Johansson, C. Forssen, *Fast and accurate evaluation of Wigner 3j, 6j, and 9j symbols using prime factorization and multiword integer arithmetic*, SIAM J. Sci. Comput. 38 (2016) A376-A384, as arXiv:1504.08329: sections I to III (factorials as vectors of prime exponents, common factors, the example of their Table II, the accuracy plots of Fig. 1). Their program was not opened.
- J. H. Luscombe, M. Luban, *Simplified recursive algorithm for Wigner 3j and 6j symbols*, Phys. Rev. E 57 (1998) 7274-7277 (the PDF of the Calhoun repository): all of it. Table I gives the recurrences, end points, normalisations and signs. Their two-term recurrence for ratios isn't used.
- T. Yamada, *Three-term Machin-type formulae*, arXiv:1811.09273v5: the introduction, formulas (1) (Machin) and (6) (Gauss, 1863) for pi/4.
- G. Arioli, H. Koch, *Validated numerical solutions for some semilinear elliptic equations on the disk*, arXiv:1712.08030v1, section 5: Regge's symbol as a 3 x 3 square, (5.1), its 72 symmetries and their sign; it cites T. Regge, *Symmetry properties of Clebsch-Gordan's coefficients*, Nuovo Cimento 10 (1958) 544-545, which we didn't open. Its formula (5.2) is DLMF 34.2.4 in other letters; the Ada packages it names were not opened.
- `algo show nu.sf-wigner`, the entry itself.
- The reviews of this pack.
- The documentation (docstrings only, printed with `__doc__`) of the functions of `sympy.physics.wigner` in SymPy 1.14.0 (BSD 3-Clause, NOTICE.md): the example values in tests/fixed.rs and test/packs/wigner_wigner.py, and the conventions in MERGE.md.

## Opened, nothing taken
- K. Schulten, R. G. Gordon, *Exact recursive evaluation of 3j- and 6j-coefficients for quantum-mechanical coupling of angular momenta*, J. Math. Phys. 16 (1975) 1961-1970 (a scanned copy): downloaded, pages 4 to 7 opened. What we use of it stands in Luscombe and Luban.
- Two web searches for these two papers; their result pages showed abstracts and named arXiv:2605.06634 (libwignernj) and G. Xu, JQSRT 254 (2020) 107210, which were not opened.

## Not read
G. Racah, Phys. Rev. 62 (1942) 438, and Varshalovich, Moskalev, Khersonskii (1988), both named in the entry: not available to us, DLMF in their place. No source code of WIGXJPF, fastwigxj, GSL, SymPy, Sage or any other program for these symbols was opened.

## dd.rs
Copied unchanged from the project's shared file dd.rs (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18). Its statement:

> `dd.rs` is written from the papers: error-free transformations
> from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi
> 10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5); addition,
> multiplication and division from Joldes, Muller, Popescu, "Tight and
> rigorous error bounds for basic building blocks of double-word arithmetic",
> 2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as
> proved there and in Muller, Rideau, "Formalization of double-word arithmetic,
> and comments on [that paper]", 2022, doi 10.1145/3484514;
> square root from Lefevre, Louvet, Muller, Picot, Rideau, "Accurate
> calculation of Euclidean norms using double-word arithmetic", 2023, doi
> 10.1145/3568672 (Algorithm 8).
> Added by us, with derivations: scaling near the ends of the range, the
> division and square root without a fused multiply-add, and an integer square
> root for builds without `std`. No library source was read. Joldes, Muller and
> Popescu note that the QD library also has the algorithms numbered 4, 6 and 10
> in their paper.

We didn't read these papers ourselves. dd.rs is MIT OR Apache-2.0 like this pack.

## Where each part comes from
| part | origin |
|---|---|
| lib.rs, sums over binomials | DLMF 34.2.4 and 34.4.2, rewritten by us (SPEC.md, 3.1, 3.2) |
| lib.rs, 9j | DLMF 34.6.2; keeping the rational factors as prime exponents is Johansson and Forssen's idea |
| exact.rs, prime exponents | Johansson and Forssen; Legendre's formula for the exponent in n! follows from counting multiples |
| exact.rs, rounding | ours |
| exact.rs, pi | Machin's formula (Yamada, (1)); its proof is the identity (5+i)^4 = 2(1+i)(239+i) |
| nat.rs | schoolbook arithmetic from the definitions; exact division by the inverse modulo 2^64: Newton's step x(2 - dx), no source read |
| family.rs | the recurrence, normalisation and sign of DLMF 34.3.15 and Luscombe and Luban; solving from both ends is Schulten and Gordon's method as described there; the place and the way of joining, the scaling and the decision about zeros (sums modulo two primes) are ours; the example values of tests/family.rs beside sign changes and at zeros were found by searches in the reviews |
| check/, 3j | the definition: eigenvectors of (J1+J2)^2; the integer form and the proof of the sign are ours (SPEC.md, 5) |
| check/, 6j and families | Luscombe and Luban, Table I, with the integer form of the same kind |
| check/, pi | Gauss's formula (Yamada, (6)) |
| tests/fixed.rs | tools/fixed.py: SymPy's values and our own program for the sums of DLMF 34.2.4, 34.4.2, 34.6.2 and 34.3.22 in Python's integers, which must agree; the lines called published stand in SymPy's documentation |
| tests, 72 symmetries of the 3j symbol | Regge's square (arXiv:1712.08030, section 5); DLMF 34.3.11 is one of them |
| tests, Gaunt | spherical harmonics by Rodrigues' formula with the sign (-1)^m |
| tests, random numbers | the standard library's hash of a counter; one test in exact.rs uses a linear congruential generator |
| tools/mutants.py, tools/wasmbits | the frame is that of the pack nu.quad-golub-welsch |

Documents of other packs that were read: SPEC.md, RESULTS.md, PROVENANCE.md, tools and examples of nu.quad-golub-welsch, and section 9 of the SPEC.md of nu.sf-lambertw.

## Black boxes
SymPy (`sympy.physics.wigner`), Sage's functions of the same names and mpmath 1.3.0, run on the VM by tools/compare.py, with warnings printed without source lines and of exceptions only the type and the message. No source line was shown.
