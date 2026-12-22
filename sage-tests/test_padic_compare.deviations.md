# test_padic_compare: recorded deviations from Sage 10.10

Every line of test_padic_compare.out is Sage 10.10's output. One case is left out of the file because Sagebrush answers it differently.

**An Integer on the left at unequal precisions (blocked on M1b).** At the same valuation and different absolute precisions, Sage answers by operand order: the left operand is the greater. With `a = Zp(5, 6)(2, absprec=2)`, Sage gives `(False, False, True, True)` for `(ZZ(26) < a, ZZ(26) <= a, ZZ(26) > a, ZZ(26) >= a)`, and Sagebrush gives `(True, True, False, False)`.

Python sends `ZZ(26) < a` and `a > 26` to the same method, `a.__gt__(26)`, and in Sagebrush's own runtime (the browser and the CLI) Sage's Integer is Python's `int` itself. So only one of the two forms can follow Sage, and Sagebrush follows the p-adic-left form, `a > 26`. A Rational on the left follows Sage: Rational asks the p-adic with the rational first, and the file tests it. Under CPython (`sagebrush.sage`), Integer is already a class of its own and asks the same way, so there the case follows Sage, and `engine/py/test_audit.py` tests it. In Sagebrush's own runtime it becomes fixable with M1b's distinct Integer type, with the same hook. `test/padic-scalar-left-m1b.test.ts` pins the current answer and fails once Integer is no longer `int`.
