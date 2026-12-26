# test_factorial_floats_better: recorded deviations from Sage 10.10
Each value differs from Sage 10.10 on purpose: ours is the double nearest to the true value, by mpmath with 400 bits. (Sage's output first, run on Dec 26 with the conda-forge build.)
- `RDF(0.37)`: 0.8893135074291022; the value is 0.88931350742910170229..., so 0.8893135074291018.
- `RDF(2.57)`: 3.593037077418807; the value is 3.5930370774188038500..., so 3.593037077418804.
- `RDF(3.25)`: 8.28508514183523; the value is 8.2850851418352201659..., so 8.28508514183522.
- `RDF(-170.5)`: 5.6482208842246275e-306; the value is 5.6482208842233254717...e-306, so 5.6482208842233253e-306.
- `RDF(-172.10869394075823)`: 0.0; the value is 4.3213917115145403055...e-309, a double below the normal ones.
- `RDF(-172.5)` and `CDF(-172.5)`: 0.0; the value is 1.9316265431711996004...e-310, a double below the normal ones.
- `55/7.0`: 29732.7032492280; the value is 29732.703249227920928..., so 29732.7032492279. Sage rounds x + 1 first.
- `CDF(171)`: an error (PariError, overflow); the value is past the doubles, so +infinity, as `RDF(171)` in both.
- `RDF(15.43)` is the same in both.
