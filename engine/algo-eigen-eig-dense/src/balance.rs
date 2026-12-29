//! Balancing (Parlett and Reinsch 1969), with the semantics of LAPACK 3.12's dgebal: permutations that
//! isolate eigenvalues, then power-of-2 row/column scalings that bring row and column 2-norms within a factor
//! 0.95 of each other. `gebak` undoes it on eigenvectors.

use crate::blas::{nrm2, SAFMIN, ULP};
use crate::types::{cancelled, check_square, exponent, finite_out, ldexp, BalanceJob, Balanced, Cancel, EigError};

const SCLFAC: f64 = 2.0;
const FACTOR: f64 = 0.95;

/// dgebal 3.12's permutation search (JOB = 'P' or 'B') on any entry type, with the same order of
/// interchanges, in O(n^2): dgebal rescans a whole row (column) for every candidate, which is O(n^3) when
/// the isolated eigenvalues come one per pass (63 s at n = 4096 for a triangular matrix in round 1);
/// here each row (column) keeps the count of its off-diagonal nonzeros inside the active block, updated
/// in O(n) per interchange. Returns (k, l), the half-open active block, with scale[i] = the interchange
/// index for i outside it; (0, 0) when the row search isolates everything (dgebal's ILO = IHI = 1).
pub(crate) fn permute<T: Copy>(a: &mut [T], n: usize, nz: impl Fn(T) -> bool, scale: &mut [f64], cancel: Cancel) -> Result<(usize, usize), EigError> {
    let at = |i: usize, j: usize| i + j * n;
    let swap = |a: &mut [T], i: usize, j: usize, rows: usize, c0: usize| {
        if i != j {
            for r in 0..rows {
                a.swap(at(r, i), at(r, j));
            }
            for c in c0..n {
                a.swap(at(i, c), at(j, c));
            }
        }
    };
    let mut k = 0usize;
    let mut l = n;
    // rows isolating an eigenvalue go to the bottom. cnt[i] = #{j < l, j != i : a[i, j] != 0}
    let mut cnt = vec![0usize; n];
    for j in 0..n {
        if j % 512 == 511 && cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        for i in 0..n {
            if i != j && nz(a[at(i, j)]) {
                cnt[i] += 1;
            }
        }
    }
    let mut noconv = true;
    while noconv {
        noconv = false;
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let mut i = l;
        while i > 0 {
            i -= 1;
            if cnt[i] == 0 {
                scale[l - 1] = i as f64;
                // the symmetric interchange i <-> l-1 permutes the columns of every other row inside 0..l,
                // so only the counts of rows i and l-1 trade places
                swap(a, i, l - 1, l, k);
                cnt.swap(i, l - 1);
                noconv = true;
                if l == 1 {
                    return Ok((0, 0));
                }
                l -= 1;
                // column l leaves the active columns
                for r in 0..l {
                    if nz(a[at(r, l)]) {
                        cnt[r] -= 1;
                    }
                }
            }
        }
    }
    // columns isolating an eigenvalue go to the left. cntc[j] = #{k <= i < l, i != j : a[i, j] != 0}
    let mut cntc = vec![0usize; n];
    for j in k..l {
        cntc[j] = (k..l).filter(|&i| i != j && nz(a[at(i, j)])).count();
    }
    noconv = true;
    while noconv {
        noconv = false;
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let mut j = k;
        while j < l {
            if cntc[j] == 0 {
                scale[k] = j as f64;
                swap(a, j, k, l, k);
                cntc.swap(j, k);
                noconv = true;
                // row k leaves the active rows
                for c in k + 1..l {
                    if nz(a[at(k, c)]) {
                        cntc[c] -= 1;
                    }
                }
                k += 1;
            }
            j += 1;
        }
    }
    Ok((k, l))
}

/// Balances the n x n column-major `a` in place: on return a = D^-1 P^T A P D. See [`Balanced`].
/// Errors: `TooLarge`, `BadLength`, `NonFinite`, `Cancelled`.
pub fn gebal(a: &mut [f64], n: usize, job: BalanceJob, cancel: Cancel) -> Result<Balanced, EigError> {
    check_square(n, a.len())?;
    if a[..n * n].iter().any(|x| !x.is_finite()) {
        return Err(EigError::NonFinite);
    }
    let mut scale = vec![1.0; n];
    if n == 0 {
        return Ok(Balanced { ilo: 0, ihi: 0, scale });
    }
    if job == BalanceJob::None {
        return Ok(Balanced { ilo: 0, ihi: n, scale });
    }
    let at = |i: usize, j: usize| i + j * n;
    // k..l (half-open) is the active block
    let (mut k, mut l) = (0usize, n);
    if job != BalanceJob::Scale {
        (k, l) = permute(&mut a[..n * n], n, |x: f64| x != 0.0, &mut scale, cancel)?;
        if l == 0 {
            // everything is isolated (dgebal's ILO = IHI = 1): in our half-open convention the active
            // block is empty, ilo == ihi == 0, and scale[0] = 0 is the (trivial) interchange of row 0
            // with itself, as for every isolated position
            return Ok(Balanced { ilo: 0, ihi: 0, scale });
        }
    }
    for s in scale[k..l].iter_mut() {
        *s = 1.0;
    }
    if job == BalanceJob::Permute {
        return Ok(Balanced { ilo: k, ihi: l, scale });
    }
    let sfmin1 = SAFMIN / ULP;
    let sfmax1 = 1.0 / sfmin1;
    let sfmin2 = sfmin1 * SCLFAC;
    let sfmax2 = 1.0 / sfmin2;
    let mut noconv = true;
    // each pass either changes some scale by a factor >= 2 (bounded by sfmin1..sfmax1) or stops; a
    // generous cap keeps the loop finite whatever the arithmetic does
    let mut passes = 0;
    let mut row = vec![0.0; l - k];
    while noconv && passes < 4096 {
        passes += 1;
        noconv = false;
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        for i in k..l {
            let c = nrm2(&a[at(k, i)..at(l, i)]);
            for (t, jj) in row.iter_mut().zip(k..l) {
                *t = a[at(i, jj)];
            }
            let r = nrm2(&row);
            let mut ca = (0..l).fold(0.0f64, |m, rr| m.max(a[at(rr, i)].abs()));
            let mut ra = (k..n).fold(0.0f64, |m, cc| m.max(a[at(i, cc)].abs()));
            if c == 0.0 || r == 0.0 {
                continue;
            }
            let (mut c, mut r) = (c, r);
            let mut g = r / SCLFAC;
            let mut f: f64 = 1.0;
            let s = c + r;
            while c < g && f.max(c).max(ca) < sfmax2 && r.min(g).min(ra) > sfmin2 {
                f *= SCLFAC;
                c *= SCLFAC;
                ca *= SCLFAC;
                r /= SCLFAC;
                g /= SCLFAC;
                ra /= SCLFAC;
            }
            g = c / SCLFAC;
            while g >= r && r.max(ra) < sfmax2 && f.min(c).min(g).min(ca) > sfmin2 {
                f /= SCLFAC;
                c /= SCLFAC;
                g /= SCLFAC;
                ca /= SCLFAC;
                r *= SCLFAC;
                ra *= SCLFAC;
            }
            if c + r >= FACTOR * s {
                continue;
            }
            if f < 1.0 && scale[i] < 1.0 && f * scale[i] <= sfmin1 {
                continue;
            }
            if f > 1.0 && scale[i] > 1.0 && scale[i] >= sfmax1 / f {
                continue;
            }
            let g = 1.0 / f;
            scale[i] *= f;
            noconv = true;
            for cc in k..n {
                a[at(i, cc)] *= g;
            }
            for rr in 0..l {
                a[at(rr, i)] *= f;
            }
        }
    }
    Ok(Balanced { ilo: k, ihi: l, scale })
}

/// Back-transforms the m columns of v (n x m, ld n) from eigenvectors of the balanced matrix to those of A
/// (dgebak): right vectors get D then P; left vectors get D^-1 then P.
pub(crate) fn gebak(b: &Balanced, left: bool, v: &mut [f64], n: usize, m: usize) {
    if n == 0 || m == 0 || b.scale.len() < n || v.len() < n * m {
        return;
    }
    for i in b.ilo..b.ihi.min(n) {
        let s = if left { 1.0 / b.scale[i] } else { b.scale[i] };
        for j in 0..m {
            v[i + j * n] *= s;
        }
    }
    let mut swap_rows = |i: usize| {
        let k = b.scale[i];
        if k >= 0.0 && (k as usize) < n {
            let k = k as usize;
            if k != i {
                for j in 0..m {
                    v.swap(i + j * n, k + j * n);
                }
            }
        }
    };
    // dgebak order: i = ilo-1 down to 0, then i = ihi .. n-1
    for i in (0..b.ilo.min(n)).rev() {
        swap_rows(i);
    }
    for i in b.ihi..n {
        swap_rows(i);
    }
}

/// dgebak for eigenvectors, with a power-of-2 rescaling of each column group (one column, or the two
/// columns of a complex pair, given as (start, count)). The balancing factors d_i can span 2^±2000 and the
/// vectors come from the triangular solves with entries up to 2^970, so dgebak's plain row scaling can
/// overflow or underflow although the normalized eigenvector is representable. Here each entry is
/// multiplied by 2^(e_i - m) in one step, where 2^e_i is the factor of row i and m the largest
/// exponent(v_ij) + e_i in the group: the group's largest entry lands in [1, 2), and only entries more than
/// 2^1022 below it can lose bits. The direction of every vector is that of dgebak's result.
pub(crate) fn gebak_vectors(b: &Balanced, left: bool, v: &mut [f64], n: usize, groups: &[(usize, usize)]) {
    if n == 0 || b.scale.len() < n || v.len() < n * n {
        return;
    }
    let ex: Vec<i32> = (0..n)
        .map(|i| {
            if i >= b.ilo && i < b.ihi && b.scale[i] > 0.0 && b.scale[i].is_finite() {
                let e = exponent(b.scale[i]);
                if left {
                    -e
                } else {
                    e
                }
            } else {
                0
            }
        })
        .collect();
    for &(j0, cnt) in groups {
        let cols = j0..(j0 + cnt).min(n);
        let mut m = i32::MIN;
        for j in cols.clone() {
            for i in 0..n {
                let x = v[i + j * n];
                if x != 0.0 && x.is_finite() {
                    m = m.max(exponent(x) + ex[i]);
                }
            }
        }
        if m == i32::MIN {
            continue;
        }
        for j in cols {
            for i in 0..n {
                let x = &mut v[i + j * n];
                *x = ldexp(*x, ex[i] - m);
            }
        }
    }
    let mut unit = b.clone();
    unit.scale.iter_mut().enumerate().for_each(|(i, s)| {
        if i >= b.ilo && i < b.ihi {
            *s = 1.0
        }
    });
    gebak(&unit, left, v, n, n);
}

/// MATLAB `[T, B] = balance(A)`: T = P D (one nonzero, a power of 2, per row and column) and B = T^-1 A T.
pub fn balance_matlab(a: &[f64], n: usize, cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>), EigError> {
    let nn = check_square(n, a.len())?;
    let mut bm = a[..nn].to_vec();
    let bal = gebal(&mut bm, n, BalanceJob::Both, cancel)?;
    let mut t = vec![0.0; nn];
    for i in 0..n {
        t[i + i * n] = 1.0;
    }
    gebak(&bal, false, &mut t, n, n);
    finite_out(&t)?;
    finite_out(&bm)?;
    Ok((t, bm))
}
