# test_series_beside_symbolic_series: recorded deviations from Sage 10.10

14 of the 176 lines, all of them `x==x` for power series: the generator `x` of a power series ring over an exact field, or `ZZ`, beside that of the power series ring in `x` over `SR`. Sagebrush says `True`, Sage `False`.

The constants of the two rings are equal in Sage (`1==1` is `True`), and so are the generators of the two Laurent series rings, whose lines are recorded here too. The generators have the same name and stand for the same variable, the rule of `design/sage-deviations.md`, "Series over fraction fields beside other rings".

The other lines are Sage's output (an error is recorded by its type).
