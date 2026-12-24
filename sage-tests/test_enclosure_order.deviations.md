# test_enclosure_order: deviations from Sage 10.10

74 of the 782 lines differ.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `RIF(1, 2) <= QQbar(2)`, also with 30 bits | `False`: compared in the complex interval field, where `<=` of real parts that are not one number is `<` | `True`, as Sage's own `RIF(1, 2) <= AA(2)`: a real algebraic number is compared by its value |
| the order of a real ball and a real element of `QQbar`, as `RBF(3) > QQbar(2)` | `TypeError`: compared as complex balls | the order of the values, as with an element of `AA` |
| elements of number fields | an element is compared by the field's embedding, by one that Sage chooses if the field has none | `TypeError` for `<`, and unequal: an enclosure and a number field have no common parent here yet |
