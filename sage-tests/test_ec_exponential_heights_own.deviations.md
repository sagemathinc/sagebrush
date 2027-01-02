# `elliptic_exponential` and `height_pairing_matrix`, checked in other ways

The rows of `test_ec_exponential_heights_own.out` aren't recorded from Sage. Each compares an answer with the same number found another way:

- the logarithm of $E.elliptic\_exponential(z)$, as the integral $\int_x^\infty dX/\sqrt{4X^3 + b_2X^2 + 2b_4X + b_6}$ by mpmath, is $z$, and $-z$ gives the other point with the same $x$;
- a height is $\log\max(|r|, s)/4^k$ for $x(2^kP) = r/s$, up to a bounded amount divided by $4^k$;
- the pairing is bilinear, and 0 for a point of finite order;
- its determinant is `regulator_of_points`, computed by another function.
