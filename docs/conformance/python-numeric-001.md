# Mathematical builtin fixtures: python-numeric-001

This batch contains 250 distinct expressions with stable IDs:

- 56 modular-power cases, including negative exponents/moduli and noninvertible or zero moduli;
- 48 signed `divmod` cases immediately beside exact multiples, with integers through about 4,096 bits;
- 48 positive and negative decimal halfway rounding cases, with even/odd quotients and up to 1,200 decimal places;
- 48 integer-square-root cases immediately beside large squares and the next-square boundary;
- 50 gcd/lcm cases covering signs, zero operands and the empty argument list.

`test/conformance/python-numeric-001/cases.json` stores the expressions. `oracle.json` stores results recorded by executing `record.py` under **CPython 3.14.10**. Recording asserts both the implementation and exact patch version. Outcomes contain either a value's `repr` or the exception class and message. Expected values are not computed by the test harness and must never be copied from Sagebrush.

To record a replacement oracle, use an interpreter reporting exactly CPython 3.14.10:

```sh
python3.14 test/conformance/python-numeric-001/record.py test/conformance/python-numeric-001/cases.json --oracle > oracle-new.json
```

Review the new output and refresh the hashes and recording metadata in `provenance.json` before replacing fixtures. The checked-in hashes bind the case list, recorder and raw oracle output. Integer-only numerical results avoid floating-point library variation.

After a normal build, run the committed harness:

```sh
pnpm run build
node --test dist/test/conformance-python-numeric-001.test.js
```

CI replays the recorded results without requiring CPython. Each current discrepancy is an explicit `KNOWN` entry with its observed outcome in `known.json`. The harness treats an unchanged discrepancy as TODO, fails on an unexpected changed result, and fails on XPASS so that fixes remove their obsolete entries. New failures are never automatically exempted at test time.
