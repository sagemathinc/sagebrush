# test_nf_tower_four: deviations from Sage

The rows in test_nf_tower_four.out are Sage's.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `abs` of an element in a tower of degree 12, to 53 bits | `0.980944707334525` | `0.980944707334790` | The value is 0.98094470733479040..., so Sage's last digits are rounding error. The fixture prints 30 bits. |
