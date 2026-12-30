# test_mat_deepcopy_public: deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `hash(deepcopy(A))` for an immutable `A` over `GF(4)`, whose copy is mutable | TypeError | `hash ok`: matrices over finite fields have a hash here also while they can change |
