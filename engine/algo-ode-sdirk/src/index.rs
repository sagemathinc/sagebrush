//! Singular M: its null spaces, the test for index 1 and the distance from the algebraic equations
//! (SPEC.md, "Singular M").

/// Entries of W^T J V below this part of |W|^T |J| |V|, and pivots below it, count as 0.
const NOTHING: f64 = 1e-6;

/// Pivots of M, its rows divided by their largest entries, up to this size count as rounding.
pub(crate) fn singular(n: usize) -> f64 {
    100.0 * n as f64 * f64::EPSILON
}

pub(crate) enum Verdict {
    /// the change of y that solves the algebraic equations to first order
    One(Vec<f64>),
    Higher,
}

/// Elimination with complete pivoting on an m by m matrix whose rows were divided by their largest entries.
/// Returns the rank, the row and the column order; `a` holds L and U in place, in that order. None: `cancel` said stop.
fn eliminate(a: &mut [f64], m: usize, least: f64, cancel: &mut dyn FnMut() -> bool) -> Option<(usize, Vec<usize>, Vec<usize>)> {
    let mut rows: Vec<usize> = (0..m).collect();
    let mut cols: Vec<usize> = (0..m).collect();
    for k in 0..m {
        if cancel() {
            return None;
        }
        let (mut big, mut at) = (0.0, (k, k));
        for i in k..m {
            for j in k..m {
                let x = a[i * m + j].abs();
                if x > big {
                    (big, at) = (x, (i, j));
                }
            }
        }
        if big <= least {
            return Some((k, rows, cols));
        }
        for j in 0..m {
            a.swap(k * m + j, at.0 * m + j);
        }
        for i in 0..m {
            a.swap(i * m + k, i * m + at.1);
        }
        rows.swap(k, at.0);
        cols.swap(k, at.1);
        for i in k + 1..m {
            let q = a[i * m + k] / a[k * m + k];
            a[i * m + k] = q;
            if q != 0.0 {
                for j in k + 1..m {
                    a[i * m + j] -= q * a[k * m + j];
                }
            }
        }
    }
    Some((m, rows, cols))
}

/// M y' = f with M singular: T = W^T J V, the columns of V and W a basis of the null spaces of M and M^T.
/// Index 1 if and only if T is regular; then -V T^-1 W^T f is the correction of y. None: `cancel` said stop.
pub(crate) fn judge(mass: &[f64], jac: &[f64], f: &[f64], cancel: &mut dyn FnMut() -> bool) -> Option<Verdict> {
    let n = f.len();
    let mut a = mass.to_vec();
    let mut scale = vec![1.0; n];
    for (row, s) in a.chunks_exact_mut(n).zip(&mut scale) {
        let big = row.iter().fold(0.0f64, |m, x| m.max(x.abs()));
        if big > 0.0 {
            *s = big;
            row.iter_mut().for_each(|x| *x /= big);
        }
    }
    let (r, rows, cols) = eliminate(&mut a, n, singular(n), cancel)?;
    let d = n - r;
    // columns of V, rows of W^T, each of length n
    let mut v = vec![0.0; d * n];
    let mut w = vec![0.0; d * n];
    for k in 0..d {
        if cancel() {
            return None;
        }
        // U11 x = -U12 e_k
        let mut x: Vec<f64> = (0..r).map(|i| -a[i * n + r + k]).collect();
        for i in (0..r).rev() {
            let s: f64 = (i + 1..r).map(|j| a[i * n + j] * x[j]).sum();
            x[i] = (x[i] - s) / a[i * n + i];
        }
        x.iter().enumerate().for_each(|(i, x)| v[k * n + cols[i]] = *x);
        v[k * n + cols[r + k]] = 1.0;
        // L11^T x = -L21^T e_k
        let mut x: Vec<f64> = (0..r).map(|j| -a[(r + k) * n + j]).collect();
        for j in (0..r).rev() {
            let s: f64 = (j + 1..r).map(|i| a[i * n + j] * x[i]).sum();
            x[j] -= s;
        }
        x.iter().enumerate().for_each(|(i, x)| w[k * n + rows[i]] = *x / scale[rows[i]]);
        w[k * n + rows[r + k]] = 1.0 / scale[rows[r + k]];
    }
    // T, entries that are only rounding set to 0
    let mut t = vec![0.0; d * d];
    for k in 0..d {
        if cancel() {
            return None;
        }
        let mut line = vec![0.0; n];
        let mut size = vec![0.0; n];
        for (i, w) in w[k * n..(k + 1) * n].iter().enumerate().filter(|x| *x.1 != 0.0) {
            for (j, x) in jac[i * n..(i + 1) * n].iter().enumerate() {
                line[j] += w * x;
                size[j] += (w * x).abs();
            }
        }
        for l in 0..d {
            let v = &v[l * n..(l + 1) * n];
            let x: f64 = line.iter().zip(v).map(|(a, b)| a * b).sum();
            let s: f64 = size.iter().zip(v).map(|(a, b)| a * b.abs()).sum();
            t[k * d + l] = if x.abs() <= NOTHING * s { 0.0 } else { x };
        }
    }
    // T x = -W^T f, rows and columns divided by their largest entries
    let mut b: Vec<f64> = w.chunks_exact(n).map(|w| -w.iter().zip(f).map(|(a, b)| a * b).sum::<f64>()).collect();
    let mut wide = vec![0.0f64; d];
    for (row, b) in t.chunks_exact_mut(d).zip(&mut b) {
        let big = row.iter().fold(0.0f64, |m, x| m.max(x.abs()));
        if !(big > 0.0 && big.is_finite()) {
            return Some(Verdict::Higher);
        }
        *b /= big;
        for (x, m) in row.iter_mut().zip(&mut wide) {
            *x /= big;
            *m = m.max(x.abs());
        }
    }
    if wide.contains(&0.0) {
        return Some(Verdict::Higher);
    }
    t.chunks_exact_mut(d).for_each(|row| row.iter_mut().zip(&wide).for_each(|(x, m)| *x /= m));
    let (rank, rows, cols) = eliminate(&mut t, d, NOTHING, cancel)?;
    if rank < d {
        return Some(Verdict::Higher);
    }
    let mut x: Vec<f64> = rows.iter().map(|i| b[*i]).collect();
    for i in 0..d {
        let s: f64 = (0..i).map(|j| t[i * d + j] * x[j]).sum();
        x[i] -= s;
    }
    for i in (0..d).rev() {
        let s: f64 = (i + 1..d).map(|j| t[i * d + j] * x[j]).sum();
        x[i] = (x[i] - s) / t[i * d + i];
    }
    let mut out = vec![0.0; n];
    for (i, x) in x.iter().enumerate() {
        let c = cols[i];
        out.iter_mut().zip(&v[c * n..(c + 1) * n]).for_each(|(o, v)| *o += v * x / wide[c]);
    }
    Some(Verdict::One(out))
}
