//! Is C + SHIFT I positive definite, C = S P S with unit diagonal? Cholesky's method on each connected component of P,
//! with the rows stored from their first entry on (envelope) in a breadth-first order.

/// A tenth more than the 1e-10 of SPEC.md, for the rounding of both programs.
const SHIFT: f64 = 1.1e-10;
/// Components that need more multiplications than this are not tested.
const WORK: f64 = 2e10;

pub enum Test {
    Convex,
    /// Not tested: too much work.
    Skipped,
    /// A pivot that is not positive, or an entry of C above 1.
    Refused(f64),
}

/// `rows[i]`: all entries (j, P_ij), both triangles, no j twice.
pub fn test(rows: &[Vec<(usize, f64)>]) -> Test {
    let n = rows.len();
    let diag: Vec<f64> = (0..n).map(|i| rows[i].iter().filter(|t| t.0 == i).map(|t| t.1).sum()).collect();
    let root: Vec<f64> = diag.iter().map(|d| d.sqrt()).collect();
    for (i, r) in rows.iter().enumerate() {
        for &(j, v) in r {
            if v == 0.0 {
                continue;
            }
            if !(diag[i] > 0.0 && diag[j] > 0.0) {
                return Test::Refused(-1.0);
            }
            let c = v / root[i] / root[j];
            if i != j && !(c.abs() <= 1.0 + SHIFT) {
                return Test::Refused(1.0 - c.abs());
            }
        }
    }
    let mut at = vec![usize::MAX; n];
    let mut skipped = false;
    for start in 0..n {
        if at[start] != usize::MAX || rows[start].iter().all(|t| t.0 == start) {
            continue;
        }
        // twice: the last one of the first sweep is a better start
        let far = sweep(rows, start, &mut at).last().copied().unwrap_or(start);
        let order = sweep(rows, far, &mut at);
        let first: Vec<usize> = order.iter().map(|&i| rows[i].iter().map(|t| at[t.0]).min().unwrap_or(0).min(at[i])).collect();
        let work: f64 = first.iter().enumerate().map(|(k, &f)| ((k - f) as f64).powi(2)).sum();
        if work > WORK {
            skipped = true;
            continue;
        }
        let mut l: Vec<Vec<f64>> = Vec::with_capacity(order.len());
        for (k, &i) in order.iter().enumerate() {
            let f = first[k];
            let mut r = vec![0.0; k - f + 1];
            for &(j, v) in &rows[i] {
                if at[j] <= k {
                    r[at[j] - f] = v / root[i] / root[j];
                }
            }
            r[k - f] = 1.0 + SHIFT;
            for j in f..k {
                let (g, lj) = (first[j], &l[j]);
                let from = f.max(g);
                let s: f64 = r[from - f..j - f].iter().zip(&lj[from - g..j - g]).map(|(a, b)| a * b).sum();
                r[j - f] = (r[j - f] - s) / lj[j - g];
            }
            let p = r[k - f] - r[..k - f].iter().map(|v| v * v).sum::<f64>();
            if !(p > 0.0) {
                return Test::Refused(p);
            }
            r[k - f] = p.sqrt();
            l.push(r);
        }
    }
    if skipped {
        Test::Skipped
    } else {
        Test::Convex
    }
}

/// The component of `start`, breadth first, and in `at` the place of each member.
fn sweep(rows: &[Vec<(usize, f64)>], start: usize, at: &mut [usize]) -> Vec<usize> {
    // the places of an earlier sweep of the same component are forgotten first
    if at[start] != usize::MAX {
        let mut old = vec![start];
        at[start] = usize::MAX;
        while let Some(i) = old.pop() {
            for t in &rows[i] {
                if at[t.0] != usize::MAX {
                    at[t.0] = usize::MAX;
                    old.push(t.0);
                }
            }
        }
    }
    let mut order = vec![start];
    at[start] = 0;
    let mut k = 0;
    while k < order.len() {
        let mut new: Vec<usize> = rows[order[k]].iter().map(|t| t.0).filter(|&j| at[j] == usize::MAX).collect();
        new.sort_unstable_by_key(|&j| rows[j].len());
        for j in new {
            at[j] = order.len();
            order.push(j);
        }
        k += 1;
    }
    order
}
