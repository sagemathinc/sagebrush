# test_relation_arith: recorded deviations from Sage 10.10

Every other line of test_relation_arith.out is Sage 10.10's output.

- `(x != 3) + (x != 1)`. Sage: 2*x != 4. Ours: ValueError. At x = 2 both operands are true and 4 != 4 is false: two differences can cancel.
- `(x != 3)^2`. Sage: x^2 != 9. Ours: ValueError. At x = -3 the operand is true and 9 != 9 is false. A positive odd power is kept.
- `(x < 3) - (y > 1)`. Sage: TypeError. Ours: ValueError. Refused in both; ours says that the direction isn't determined.
