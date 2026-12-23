# test_audit_b: recorded deviations from Sage 10.10
Each row of test_audit_b.sage differs from Sage 10.10 on purpose (Sage's output first, probed on Dec 22 with the conda-forge build).
- R/I and R/J with I = J given by other generators: Sage gives False. They are the same ring: ours gives True (and equal hashes).
- A binary variable with upper bound 1/2: Sage's GLPK raises MIPSolverException ("incorrect bounds"). The only feasible value in {0, 1} is 0, so the maximum is 0.0.
- Counts such as `Compositions(500,max_part=3).cardinality()`: Sage lists every element, so it gave no answer in 200 s. Ours counts by generating functions, checked here against independent recurrences and symmetries, and in test_family_parents against the lists.
