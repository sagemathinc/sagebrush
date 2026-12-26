# test_relation_directions: ours, not Sage 10.10's output

The expected answers are the rules of an ordered field, checked at sample points; Sage 10.10 answers every row differently.

- Rows that print a relation: a negative factor or divisor, and a subtraction from a common value, turn the inequality round. `(x<3)*(-2)` is -2*x > -6; Sage: -2*x < -6, false at x = 0 where x < 3 is true.
- Rows that print a ValueError: the direction isn't determined by what is known. Sage prints a relation that can be false where the operand is true: `(x<3)*y` is x*y < 3*y there, false at x = 0, y = -1; `(x<3)^2` is x^2 < 9, false at x = -5; `(x!=2)*0` is 0 != 0; `(x!=2)^2` is x^2 != 4, false at x = -2.
- `(x<1)+RR(2)^60`: both sides are the exact whole numbers. Sage rounds both to the same decimal, so that its relation is false at x = 0.
- The last row, an interval ending at 1 + 2^-52 against that number plus 2^-100: True before and after squaring. Sage: TypeError.
