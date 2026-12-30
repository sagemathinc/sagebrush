//! Is P positive semidefinite? If not, a vector v with v'Pv < 0.

use crate::ldl::{size, Fail, Numeric, Symbolic};
use crate::acc::Acc;
use crate::poll::Poll;
use crate::sparse::Csc;

pub enum Verdict {
    Convex,
    Negative { v: Vec<f64>, value: f64 },
    /// A pivot was not positive, but rounding prevents the proof.
    Unproved,
    Cancelled,
    TooLarge(usize),
}

/// The shift, relative to a unit diagonal.
const SHIFT: f64 = 1e-10;
/// Pivots below this are looked at again, this many: a negative eigenvalue above -SHIFT can hide behind the shift.
const LOW: f64 = 1e-6;
const TRIES: usize = 20;

/// Negative curvature below this, relative to the terms of v'Pv, can come from the rounding of the entries of a semidefinite P.
const DUST: f64 = 1e-14;

/// Scales v to largest entry 1 and evaluates v'Pv; `Negative` only if the value is below its rounding error bound and more than dust.
fn prove(p: &Csc, mut v: Vec<f64>) -> Verdict {
    let big = v.iter().fold(0f64, |a, x| a.max(x.abs()));
    if !(big > 0.0 && big.is_finite()) {
        return Verdict::Unproved;
    }
    for x in &mut v {
        *x /= big;
    }
    let mut sum = Acc::default();
    let mut lost = 0.0;
    for j in 0..p.ncols {
        for (i, a) in p.col(j) {
            let mut t = Acc::default();
            t.add_prod(a, v[i]);
            sum.add_pair(if i == j { v[j] } else { 2.0 * v[j] }, t.pair());
            lost += 2.0 * t.drift();
        }
    }
    let (sum, error, size) = (sum.value(), sum.error() + lost, sum.size);
    if sum < 0.0 && sum + error < 0.0 && -sum > DUST * size {
        Verdict::Negative { v, value: sum }
    } else {
        Verdict::Unproved
    }
}

/// What the factorisation in `test` holds, as `ldl::size` says it.
pub fn needs(p: &Csc, cap: usize, stop: &Poll) -> Option<(usize, usize)> {
    let mut at = vec![usize::MAX; p.ncols];
    let mut n = 0;
    for (j, k) in at.iter_mut().enumerate() {
        if p.col(j).any(|e| e.0 == j && e.1 > 0.0) {
            *k = n;
            n += 1;
        }
    }
    let mut entries = Vec::with_capacity(p.rowind.len());
    for j in 0..p.ncols {
        // (a column that is left out here is a proof of its own in `test`)
        entries.extend(p.col(j).filter(|e| at[e.0].max(at[j]) != usize::MAX).map(|e| (at[e.0] as u32, at[j] as u32)));
    }
    size(n, &entries, &vec![false; n], cap, stop)
}

pub fn test(p: &Csc, cap: usize, stop: &Poll) -> Verdict {
    let n = p.ncols;
    if p.rowind.is_empty() {
        return Verdict::Convex;
    }
    let mut diag = vec![0.0; n];
    for (j, d) in diag.iter_mut().enumerate() {
        *d = p.col(j).filter(|e| e.0 == j).map(|e| e.1).sum();
        if *d < 0.0 {
            let mut v = vec![0.0; n];
            v[j] = 1.0;
            return prove(p, v);
        }
    }
    for j in 0..n {
        for (i, a) in p.col(j) {
            if i != j && (diag[i] == 0.0 || diag[j] == 0.0) {
                // [0 a; a d]: with v = (-sign(a) c, 1), v'Pv = d - 2 c |a|
                let (o, k) = if diag[i] == 0.0 { (i, j) } else { (j, i) };
                let c = if diag[k] == 0.0 { 1.0 } else { diag[k] / a.abs() };
                let mut v = vec![0.0; n];
                v[o] = -a.signum() * c;
                v[k] = 1.0;
                return prove(p, v);
            }
        }
    }
    // only the variables that P sees
    let used: Vec<usize> = (0..n).filter(|&j| diag[j] > 0.0).collect();
    let mut at = vec![0usize; n];
    for (k, &j) in used.iter().enumerate() {
        at[j] = k;
    }
    let s: Vec<f64> = diag.iter().map(|&d| if d > 0.0 { 1.0 / d.sqrt() } else { 0.0 }).collect();
    let mut entries = Vec::with_capacity(p.rowind.len());
    let mut values = Vec::with_capacity(p.rowind.len());
    for &j in &used {
        if stop.tick(8 * (p.colptr[j + 1] - p.colptr[j])) {
            return Verdict::Cancelled;
        }
        for (i, a) in p.col(j) {
            entries.push((at[i] as u32, at[j] as u32));
            values.push(if i == j { 1.0 + SHIFT } else { a * s[i] * s[j] });
        }
    }
    let of = |f: Fail| match f {
        Fail::Memory(k) => Verdict::TooLarge(k),
        _ => Verdict::Cancelled,
    };
    let sy = match Symbolic::new(used.len(), &entries, &vec![false; used.len()], cap, stop) {
        Ok(sy) => sy,
        Err(f) => return of(f),
    };
    // S L^-T e_k in the original variables
    let back = |sy: &Symbolic, num: &Numeric, k: usize| {
        let mut v = vec![0.0; n];
        for (&t, &j) in sy.negative_direction(num, k).iter().zip(&used) {
            v[j] = t * s[j];
        }
        v
    };
    let mut num = Numeric { l: Vec::new(), d: Vec::new(), lifted: 0 };
    match sy.factor(&values, &vec![1.0; used.len()], [0.0; 2], true, &mut num, stop) {
        Ok(()) => {
            // a pivot that is positive only because of the shift: perhaps f64 can still prove that P is indefinite
            let mut low: Vec<(f64, usize)> = num.d.iter().enumerate().filter(|t| *t.1 <= LOW).map(|t| (*t.1, t.0)).collect();
            low.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
            for &(_, k) in low.iter().take(TRIES) {
                if stop.tick(2 * sy.nnz_l) {
                    return Verdict::Cancelled;
                }
                if let Verdict::Negative { v, value } = prove(p, back(&sy, &num, k)) {
                    return Verdict::Negative { v, value };
                }
            }
            Verdict::Convex
        }
        Err(Fail::Pivot(k)) => {
            prove(p, back(&sy, &num, k))
        }
        Err(f) => of(f),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Near the end of the range of f64 a product can lose all its digits: a value of that size proves nothing.
    #[test]
    fn a_value_below_the_normal_range() {
        let p = |a: f64| Csc::from_cols(1, std::iter::once(vec![(0, a)]));
        assert!(matches!(prove(&p(-2e-320), vec![1.0]), Verdict::Unproved));
        assert!(matches!(prove(&p(-1e-300), vec![1.0]), Verdict::Negative { .. }));
    }
    /// The lowest pivots here are those of singular blocks, so the retries never reach the block with the eigenvalue -5e-9: the shift must
    /// find it.
    #[test]
    fn the_shift() {
        let (blocks, size) = (25, 10);
        let n = blocks * size + 2;
        let p = |e: f64| {
            Csc::from_cols(n, (0..n).map(|j| {
                let from = (j / size * size).min(n - 2);
                (from..=j).map(|i| (i, if i < j && from == n - 2 { 1.0 + e } else { 1.0 })).collect()
            }))
        };
        let stop = Poll::new(&|| false);
        assert!(matches!(test(&p(0.0), 1 << 20, &stop), Verdict::Convex));
        assert!(matches!(test(&p(5e-9), 1 << 20, &stop), Verdict::Negative { .. }));
    }
}
