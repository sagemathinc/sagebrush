# Differences from CASES.md

No recorded median result that I could check by value differs: 54 of 54, from 19 of the 21 blocks. Values are checked, not the printed layout.

Not fully checked:

- **Case 9** (`tapply(mtcars$hp, mtcars$gear, median)`): not run. The data of mtcars aren't in my two files.
- **Case 20**: only modelled. The program doesn't show what `l` carries. Two TRUE values with extents give 1, with class table and without a class; if `l` carries another class or attribute, my function refuses it.
- **Case 5**: value and warning agree. The type of the NA (character here) can't be seen in the print; see QUESTIONS.md 1 and the proposal "Type of the NA for strings".
- **Cases 10, 11, 12**: only the median results are checked (for 11 and 12 per group), not mean, `%/%`, aggregate or str.

Our own choice, not recorded:

- **The sign of a zero in the middle, odd n.** 0 and -0 are equal, so either is the median by definition. We always give 0 without a minus sign. R may give the other one; that is visible only through something like `1/median(x)`.

Inputs refused for lack of a basis, none of them in CASES.md: see PROPOSALS.md.
