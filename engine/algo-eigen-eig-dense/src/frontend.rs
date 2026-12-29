//! Front-end conventions (SPEC.md §3): orderings that differ from the core's Schur or ascending order.

/// R `eigen()` on nonsymmetric input: eigenvalues "sorted in decreasing order, according to Mod(values)"
/// (R documentation). Returns the permutation (stable: ties, including a conjugate pair, keep their Schur
/// order). NaN moduli (impossible for finite input) sort last.
pub fn order_decreasing_modulus(wr: &[f64], wi: &[f64]) -> Vec<usize> {
    let n = wr.len().min(wi.len());
    // key |w| = h 2^e with h in [1, 2): hypot itself overflows to Inf above f64::MAX (1.3e308(1+i) and
    // 1.5e308(1+i) would tie). Order: infinite, finite nonzero by (e, h), zero, NaN.
    let key = |i: usize| -> (u8, i32, f64) {
        let (a, b) = (wr[i], wi[i]);
        if a.is_nan() || b.is_nan() {
            return (0, 0, 0.0);
        }
        let m = a.abs().max(b.abs());
        if m == 0.0 {
            return (1, i32::MIN, 0.0);
        }
        if m.is_infinite() {
            return (3, 0, 0.0);
        }
        let e = crate::types::exponent(m);
        let mut h = crate::types::ldexp(a, -e).hypot(crate::types::ldexp(b, -e));
        let mut e = e;
        if h >= 2.0 {
            h /= 2.0;
            e += 1;
        }
        (2, e, h)
    };
    let keys: Vec<(u8, i32, f64)> = (0..n).map(key).collect();
    let mut p: Vec<usize> = (0..n).collect();
    // stable sort, descending (infinite first, NaN last)
    p.sort_by(|&i, &j| {
        let (ka, kb) = (keys[i], keys[j]);
        kb.0.cmp(&ka.0).then(kb.1.cmp(&ka.1)).then(kb.2.total_cmp(&ka.2))
    });
    p
}

/// The columns of the n-row column-major `v` taken in the order `perm` (out-of-range indices are skipped).
pub fn permute_columns<T: Copy>(v: &[T], rows: usize, perm: &[usize]) -> Vec<T> {
    let mut out = Vec::with_capacity(rows.saturating_mul(perm.len()).min(v.len()));
    for &j in perm {
        let (s, e) = (j.saturating_mul(rows), j.saturating_mul(rows).saturating_add(rows));
        if e <= v.len() {
            out.extend_from_slice(&v[s..e]);
        }
    }
    out
}

/// R `eigen(symmetric = TRUE)`: values in decreasing order, vectors alike, from the ascending order of `eigh`.
pub fn descending<T: Copy>(w: &[f64], v: Option<&[T]>, rows: usize) -> (Vec<f64>, Option<Vec<T>>) {
    let perm: Vec<usize> = (0..w.len()).rev().collect();
    let wd: Vec<f64> = perm.iter().map(|&i| w[i]).collect();
    (wd, v.map(|v| permute_columns(v, rows, &perm)))
}
