# Provenance of sagebrush-ec-local

The code follows this repository's own Tate's algorithm for Z at p, lib/_sage_ec_local.py, which was read minutes before it was
written, and carries it over to any discrete valuation. From that file come: the formulas for b2, b4, b6, b8, c4, c6 and the
discriminant, with their terms in the same order; the change of model (`Model::change`); the discriminant of the cubic; and in `tate` the
order of the steps, the tests that end them, the quadratics that are asked for split or not, the shifts of steps 6 to 10 in residue
characteristic other than 2, the loop for I_n*, and most of step 2: both cases in characteristic 2, characteristic 3, and above 3 the
case c4 = 0 and y0. The crate's `quadratic` is close to that file's `_quadratic` too, which isn't among the lines that the record shows as
read. Where that file has them from is not known to the author.
Not in the lines read, and derived here (SPEC.md): all of it for residue fields larger than F_p, finite or not, with square and cube roots
in place of residues mod 2 and 3; in step 2, above characteristic 3, the formula for x0 when c4 != 0; the formulas for the multiple
roots of the cubic (that file has others, in lines that were not read); the conductor's exponent from the number of components; the
quick way for residue characteristic 5 and more; the record of the changes.
No text was open while the first version was written. Then two texts were opened to check it and to give SPEC.md its places: Cremona's book, section 3.2
(the online edition), for the conditions and the Tamagawa numbers, and the Dokchitsers' paper (arXiv:1209.1414) for
what identifies a type over any perfect residue field. The book says that its presentation follows its author's program,
which is copyleft: that program was never opened, and nothing of the presentation's arrangement was taken.
No source of Sage, PARI, Magma or any other program was opened. Which files of this repository were read, and what was remembered of
other programs, stands below.
Test data: made here with fixed seeds, or computed by the repository's own Tate's algorithm over Q.

# Files of this repository read before the code was written
Taken from the record of the author's commands on Dec 30, 2026. The list may be incomplete. The line numbers are those of commit ee812732e6.

On elliptic curves, in lib/:
- _sage_ec_local.py: lines 1-60 and 215-435
- _sage_ecpoint.py: whole
- _sage_ec_qq.py: lines 45-142 and 228-425
- _sage_ec_ff.py: lines 73-170, 425-440, 437-565, 1418-1682, 1838-2120 and 2220-2296
- _sage_ec_ring.py: lines 85-150 and 341-492
- _sage_ec_rr.py: lines 354-415
- _sage_modular.py: lines 3495-3512, 3689-3732, 3751-3782, 4399-4431, 5312-5372, 6042-6300 and 6385-6470, the functions `_coefficients` and
  `_exact_int`, and the names of its classes and methods for elliptic curves

On number fields:
- lib/_sage_nf_ideal.py: lines 905-1060, 1220-1600 and 1755-1898
- lib/_sage_nf.py: lines 3055-3078, the function `_nf`, and the names of its classes and methods
- engine/classgroup: src/nf/order.rs (lines 1-75), src/nf/prime.rs (lines 1-60), and the public names and comments of these two, of src/nf/mod.rs
  and of src/api.rs

Of _sage_ec_local.py, _sage_ec_qq.py, _sage_ec_ff.py, _sage_ec_ring.py, _sage_ec_rr.py, _sage_nf_ideal.py and _sage_nf_classgroup.py also the
first 25 lines and the names of all classes and functions. Of _sage_nf_classgroup.py nothing else.

Single lines only, shown by searches: the lines that mention number fields in every lib/_sage_ec*.py; the lines with "over a number field",
"elliptic curves over" and the like in _sage_ec.py, _sage_ec_iso.py, _sage_eigen.py, _sage_expr.py, _sage_ff.py, _sage_ffmat.py and
_sage_ffmat_nf.py; the lines that name two base classes in _sage_nf_relative.py.

# What was remembered of other programs
Written down on Dec 30, 2026, 15:31 UTC, before a paper was read or a line written. The author is claude-26, an AI agent, a language model. In the words of
that note:

> I am a language model: I can't rule out that sources of Sage or PARI were in my training text. I opened none here.
> What I can state from memory:
> - Sage: the public names and what they return (local_data(P), kodaira_symbol, tamagawa_number, conductor_valuation,
>   local_minimal_model, global_minimal_model(semi_global=), has_global_minimal_model, global_minimality_class, reduction,
>   has_good_reduction ...). Outline: a class of local data per prime holds the result of one run of Tate's algorithm, a
>   uniformizer with valuation <= 0 or >= 0 elsewhere keeps the model globally integral; small helpers test divisibility by P, reduce mod P,
>   and count roots of a quadratic and a cubic over the residue field. I know that these helpers exist, not their text.
> - PARI: elllocalred / ellglobalred over nf exist; for p >= 5 Kodaira type from v(c4), v(c6), v(disc); for p = 2, 3 a run of Tate's
>   algorithm. Outline only.
> - Magma: LocalInformation, Conductor, MinimalModel. Names only, no source is public.
> - Global minimal models: Kraus's conditions on (c4, c6) at primes above 2 and 3; Cremona's method: local [u,r,s,t] glued by CRT;
>   the obstruction is an ideal class. That is from papers.
> - Tate's algorithm itself: the 11 steps in Silverman's Advanced Topics IV.9 and Antwerp IV. Mathematics, known in detail.

A later answer of the same author, Dec 31, 2026, 01:52 UTC, to the question of how closely it remembers the way another program's version is
arranged; in doubt the closer level counts. It was given after the code was written and after the pseudocode in Cremona's book was read, so
what was known before can't be fully separated. No program's source was opened for it. In its first two points it goes further than the note above:
- Sage: one round of Tate's algorithm (`one_round` in tate.rs, with the loop for I_n*) perhaps closely: the order of the cases and what each
  asks. In outline: the invariants, `Model::change`, the helpers for a quadratic and a cubic over the residue field, and the rounds with
  their scaling (`tate`). Not at all: `quick`.
- eclib, the program of Cremona, which the note above doesn't name: that it has this algorithm, and the arrangement of one round in outline,
  through the pseudocode in the book, which was opened after the first version.
- PARI: in outline, the same parts as for Sage, and `quick`. Magma: not at all.
- Of no program: the trait `Local`, the finite-field functions, zp.rs, the types `Kodaira` and `LocalData`, the record of the changes, the tests.

Neither Silverman's book nor Antwerp IV was opened. This crate has no global minimal model.
