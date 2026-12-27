# test_symbolic_to_polynomial: where Sagebrush differs from Sage 10.10

Four lines, where both refuse and only the type of the error differs: `I*x` and `I + 0*x` over Q(sqrt(5)) (Sage:
`ValueError`), and `abs(x)` over Q(sqrt(5)) and Q(i) (Sage: `NotImplementedError`). Sagebrush raises `TypeError`, as for
every other expression that is no element of the ring.
