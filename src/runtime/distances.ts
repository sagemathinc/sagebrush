// The builtin `_distances`, for scipy.spatial.distance: the distances between rows, which need no kernel.  They are in what a
// page starts with, so that pdist and cdist work without a connection and in a downloaded board.
import * as O from "./ops";
import { T, builtin, raise } from "./object";
import { newBuiltinModule } from "./modules";
import { NDArray, empty, toDtype } from "./numpy";

function matrix(a: any): NDArray {
  if (!(a instanceof NDArray) || a.dt.name !== "float64" || a.shape.length !== 2 || !a.isC()) raise(T.TypeError, "the points must be a C-contiguous float64 array of rows");
  return a;
}
const numbers = (a: NDArray) => a.data.subarray(a.offset, a.offset + a.size) as Float64Array;

/** The Euclidean distances (root) or their squares between the rows of a, condensed, or from each row of a to each of b:
 * SciPy's sum, in coordinate order. */
function distances(a: any, b: any, root: any): any {
  const p = matrix(a), q = b === null ? null : matrix(b), d = p.shape[1], n = p.shape[0], m = q === null ? n : q.shape[0];
  if (q !== null && q.shape[1] !== d) raise(T.ValueError, "both arrays must have the same number of columns");
  const x = numbers(p), y = q === null ? x : numbers(q), r = !!O.truth(root);
  const out = empty(q === null ? [(n * (n - 1)) / 2] : [n, m], toDtype("float64")), to = out.data as Float64Array;
  for (let i = 0, k = 0, work = 0; i < n; i++)
    for (let j = q === null ? i + 1 : 0; j < m; j++) {
      let s = 0;
      for (let u = i * d, v = j * d, end = u + d; u < end; u++, v++) {
        const e = x[u] - y[v];
        s += e * e;
      }
      to[k++] = r ? Math.sqrt(s) : s;
      if ((work += d + 4) > 1 << 20) {
        O.pollInterrupt();
        work = 0;
      }
    }
  return out;
}

newBuiltinModule("_distances", (m) => {
  m.between = builtin(distances, "between");
});
