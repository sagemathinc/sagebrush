# test_ideal_forms: where our answer differs from Sage 10.10

- The generators of a radical are always the whole reduced Groebner basis for degrevlex; Sage leaves some out here (test_radical, D1). The ideals are equal.
  - `radical generators` -> `[v^2 - u, u*v - 1, u^2 - v]`; Sage: `[v^2 - u, u*v - 1]`
  - `middle generator` -> `[u^2 - v, v^4 - v, u*v^3 - u]`; Sage: `[u^2 - v, u*v^3 - u]`
