# test_series_named_fractions: recorded deviations from Sage 10.10

26 of the 412 lines. The other lines are Sage's output.

In each of the 26, a series in `X` over QQ, `QQ['Y']` or `Frac(QQ['Y'])` stands beside a polynomial or fraction in `X`, or in `X` and `Y`, that has the same value, and Sage finds no common parent, so that it says `False`. Sagebrush compares the two in the common ring by the names of the variables (design/sage-deviations.md, "Series over fraction fields beside other rings") and says `True`:

- `X` of `QQ['Y'][['X']]` `==` `X` of `Frac(QQ['X,Y'])`: Sage `False`, Sagebrush `True`. (For `X` of `QQ[['X']]` beside the same fraction Sage says `True` too.)

Both rings go injectively into the Laurent series in `X` over $\mathbb{Q}(Y)$, and the two elements have the same image there; with $O(X^4)$ they agree up to that precision, which is what `==` means for series in Sage. No line is `False` here where Sage says `True`.
