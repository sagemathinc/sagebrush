# test_matrix_ring_meet: recorded deviations from Sage 10.10

Every line of the .out file is Sage 10.10's output. The rows below differ, so they are not in it.

`x = polygen(QQ)`, `N = NumberField(x^2+5,'a')`, `c` a generator of a tower.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `matrix([[x,1]]).base_ring()` and other matrices of polynomials | the polynomial ring | `Symbolic Ring` stands for it: the ring isn't recorded, though the entries are in it |
| `matrix(GF(4,'u'),[[1]]).augment(matrix(GF(2),[[1]]))` | `TypeError` | `[1 1]` over GF(4), as Sage's `stack` |
| `matrix(SR,[[polygen(QQ),1]])*vector(RR,[1,-1])` | `(1.00000000000000*x - 1.00000000000000)` | `TypeError` |
| `vector(QQ['x'],[x,2*x])/matrix(QQ,[[1,2],[2,4]])` | `(x, 0)` | `TypeError` |
| `vector(GF(5)['t'],[t,1])/matrix(ZZ,[[1,2],[3,4]])` | `(3*t + 4, t + 2)` | `TypeError` |
| `matrix(SR,[[Zp(5)(2)]])` | `[2 + O(5^20)]` | `NotImplementedError` |
