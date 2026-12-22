# test_nf_reldisc: deviations from Sage

The rows in test_nf_reldisc.out are Sage's. Two printed ideals are left out because Sagebrush prints a different generator of the same ideal, as elsewhere in the number field tests. The file checks that the ideals are equal.

| Input | Sage | Sagebrush |
|---|---|---|
| `NumberField([x^2+23, x^3-x-1],'u,v').relative_discriminant()` | `Fractional ideal (-3*v^2 + v + 1)` | `Fractional ideal (2*v^2 + v + 2)` |
| `NumberField([x^2-3, x^4-2],'u,v').relative_discriminant().factor()` | `... * (Fractional ideal (v^3 + v - 1))` | `... * (Fractional ideal (v^2 - v - 1))` |
