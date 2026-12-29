//! The factorization. Inside, there is one case only: the lower triangle of a matrix C, eliminated from the first row
//! on. The other triangle and the other order are maps on indices applied while C is loaded ([`load`]).
//!
//! A step forms the columns it needs from the matrix as it was at the start of the panel and the panel's own
//! L and W = L D (left-looking, as LAPACK's xLASYF), so the pivot search is the same code whether or not there is a panel;
//! the matrix behind the panel is updated by one matrix product.

use crate::scalar::{all_finite, exponent, ldexp, ldexp_t, part, sub_cols, Ctx, Left, Norm, Scalar, Size, TINY};
use crate::types::{zeros, LdlError, Mat, Options, Order, Pivoting, Symmetry, Triangle};

/// (1 + sqrt(17)) / 8
pub const ALPHA: f64 = 0.6403882032022076;
/// a rook pivot found in a panel whose two copies of the off-diagonal entry differ by more than this is not taken
const ROOK_SLACK: f64 = 1.001;
/// the width of a panel chosen automatically, and the order from which on the rest is one panel
const PANEL: usize = 64;
const SMALL: usize = 112;
/// about how many products the matrix product makes between two cancel checks (some 20 ms in WebAssembly)
pub(crate) const PIECE: usize = 1 << 26;

/// One elimination step: k, the interchanges k <-> p (2x2 only) and k + size - 1 <-> q, and the first column of L whose
/// rows were interchanged with it.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Step {
    pub k: usize,
    pub two: bool,
    pub p: usize,
    pub q: usize,
    pub lo: usize,
}

/// C(perm, perm) = L D L^H (L^T), all scaled by 2^-exp.
pub(crate) struct Core<T> {
    /// unit lower triangular, complete with its ones and zeros
    pub l: Mat<T>,
    pub d: Vec<T>,
    /// e[k] = D(k+1, k) if a 2x2 block starts at k, else 0
    pub e: Vec<T>,
    pub steps: Vec<Step>,
    pub perm: Vec<usize>,
    pub zero: Option<usize>,
}

#[inline(always)]
pub(crate) fn cj<T: Scalar>(herm: bool, x: T) -> T {
    if herm {
        x.conj()
    } else {
        x
    }
}

/// The matrix C, scaled.
pub(crate) struct Loaded<T> {
    /// 2^-exp C, the lower triangle; the rest is zero
    pub c: Mat<T>,
    pub exp: i64,
    /// the exponent of the largest |re| or |im| in `c` (0 for a zero matrix)
    pub top: i64,
    /// no entry was rounded by the scaling
    pub exact: bool,
}
/// A matrix with a nonzero entry below 2^LOW is scaled up until its largest entry is in [2^HIGH, 2^(HIGH + 1)), if that isn't above it
/// already: products of its entries stay further from underflow, and the scaling is exact. Nothing is scaled down unless
/// elimination overflows (see `ldl`), as small entries can be lost by it.
const LOW: i64 = -300;
pub(crate) const HIGH: i64 = 960;

/// The lower triangle of the matrix C the options describe, times 2^-exp; `exp` None chooses.
pub(crate) fn load<T: Scalar>(a: &Mat<T>, o: &Options, exp: Option<i64>, cx: &Ctx) -> Result<Loaded<T>, LdlError> {
    let n = a.rows();
    if a.cols() != n {
        return Err(LdlError::NotSquare);
    }
    let herm = o.symmetry == Symmetry::Hermitian;
    let mut c = Mat::zeros(n, n)?;
    let (src, dst) = (a.data(), c.data_mut());
    let (mut big, mut low) = (0.0f64, f64::INFINITY);
    let mut finite = true;
    let mut imag: Option<usize> = None;
    const B: usize = 32;
    for j0 in (0..n).step_by(B) {
        cx.check()?;
        for i0 in (j0..n).step_by(B) {
            for j in j0..(j0 + B).min(n) {
                for i in i0.max(j)..(i0 + B).min(n) {
                    let (r, s) = if o.order == Order::Backward { (n - 1 - i, n - 1 - j) } else { (i, j) };
                    let stored = if o.triangle == Triangle::Lower { r >= s } else { r <= s };
                    let mut x = if stored { src[r + s * n] } else { cj(herm, src[s + r * n]) };
                    finite &= x.re().is_finite() && x.im().is_finite();
                    if i == j && herm && x.im() != 0.0 {
                        imag = Some(imag.map_or(r, |q: usize| q.min(r)));
                        x = T::from_re(x.re());
                    }
                    for v in [x.re().abs(), x.im().abs()] {
                        big = big.max(v);
                        low = if v < low && v != 0.0 { v } else { low };
                    }
                    dst[i + j * n] = x;
                }
            }
        }
    }
    if !finite {
        return Err(LdlError::NotFinite);
    }
    if let (Some(index), false) = (imag, o.ignore_imaginary_diagonal) {
        return Err(LdlError::ComplexDiagonal { index });
    }
    let top = if big == 0.0 { 0 } else { exponent(big) as i64 };
    let e = match exp {
        Some(e) => e,
        None if big != 0.0 && (exponent(low) as i64) < LOW && top < HIGH => top - HIGH,
        None => 0,
    };
    let mut exact = true;
    if e != 0 {
        for c in dst.chunks_mut(1 << 16) {
            cx.check()?;
            for x in c.iter_mut().filter(|x| **x != T::default()) {
                let y = ldexp_t(*x, -e);
                exact &= ldexp_t(y, e) == *x;
                *x = y;
            }
        }
    }
    Ok(Loaded { c, exp: e, top: if big == 0.0 { 0 } else { top - e }, exact })
}

/// 2^-s times the 1-norm of the symmetric matrix whose lower triangle is given.
pub(crate) fn norm1<T: Scalar>(c: &Mat<T>, s: i64, cx: &Ctx) -> Result<f64, LdlError> {
    let size = |x: T| if s == 0 { x.mag(Norm::Two) } else { ldexp_t(x, -s).mag(Norm::Two) };
    let n = c.rows();
    let mut sum: Vec<f64> = zeros(n)?;
    for j in 0..n {
        if j % 64 == 0 {
            cx.check()?;
        }
        let col = &c.data()[j * n..(j + 1) * n];
        let mut t = size(col[j]);
        for i in j + 1..n {
            let v = size(col[i]);
            t += v;
            sum[i] += v;
        }
        sum[j] += t;
    }
    Ok(sum.iter().fold(0.0, |a: f64, &b| a.max(b)))
}

/// Interchanges rows and columns i < j of the symmetric matrix in the lower triangle, columns from lo on.
fn sym_swap<T: Scalar>(a: &mut [T], n: usize, lo: usize, i: usize, j: usize, herm: bool) {
    if i == j {
        return;
    }
    let (i, j) = (i.min(j), i.max(j));
    for c in lo..i {
        a.swap(i + c * n, j + c * n);
    }
    a.swap(i + i * n, j + j * n);
    for t in i + 1..j {
        let (x, y) = (a[t + i * n], a[j + t * n]);
        a[t + i * n] = cj(herm, y);
        a[j + t * n] = cj(herm, x);
    }
    a[j + i * n] = cj(herm, a[j + i * n]);
    let (left, right) = a.split_at_mut(j * n);
    left[i * n + j + 1..(i + 1) * n].swap_with_slice(&mut right[j + 1..n]);
}

enum Pick {
    Zero,
    One(usize),
    Two(usize, usize),
    Reject,
}

struct Work<'c, 'a, T> {
    n: usize,
    a: Vec<T>,
    w: Vec<T>,
    v1: Vec<T>,
    v2: Vec<T>,
    row: Vec<T>,
    herm: bool,
    last: bool,
    norm: Norm,
    rook: bool,
    cx: &'c mut Ctx<'a>,
}

impl<T: Scalar> Work<'_, '_, T> {
    /// v2[k..] = column r of the current Schur complement; the panel started at k0. An overflow so far, in this column or in what it
    /// was made from, shows here as a NaN or an infinity, and is an error: the searches would pass over a NaN.
    fn form(&mut self, k0: usize, k: usize, r: usize) -> Result<(), LdlError> {
        let n = self.n;
        for j in k..r {
            self.v2[j] = cj(self.herm, self.a[r + j * n]);
        }
        self.v2[r..n].copy_from_slice(&self.a[r + r * n..(r + 1) * n]);
        for c in k0..k {
            self.row[c - k0] = cj(self.herm, self.w[r + (c - k0) * n]);
        }
        sub_cols(&mut self.v2[k..n], &self.a, n, k + k0 * n, &self.row[..k - k0]);
        if self.herm {
            self.v2[r] = T::from_re(self.v2[r].re());
        }
        if all_finite(&self.v2[k..n]) {
            Ok(())
        } else {
            Err(LdlError::Overflow)
        }
    }

    /// (index, size) of the largest entry of v2[k..] other than v2[r]
    fn off_max(&self, k: usize, r: usize) -> Result<(usize, Size), LdlError> {
        let (i, x) = T::argmax(&self.v2[k..r], self.norm, self.last);
        let (j, y) = T::argmax(&self.v2[r + 1..self.n], self.norm, self.last);
        // (a size can overflow where the parts of a number don't)
        if !x.is_finite() || !y.is_finite() || !self.v2[r].size(self.norm).is_finite() {
            return Err(LdlError::Overflow);
        }
        Ok(if y.over(1.0, x) { (r + 1 + j, y) } else { (k + i, x) })
    }

    /// Chooses the pivot. The pivot's columns are left in v1 (and v2 for the second of a 2x2 pivot).
    fn pick(&mut self, k0: usize, k: usize) -> Result<Pick, LdlError> {
        let norm = self.norm;
        self.form(k0, k, k)?;
        let akk = self.v2[k].size(norm);
        let (i, mut colmax) = T::argmax(&self.v2[k + 1..self.n], norm, self.last);
        let mut imax = k + 1 + i;
        std::mem::swap(&mut self.v1, &mut self.v2);
        if !akk.is_finite() || !colmax.is_finite() {
            return Err(LdlError::Overflow);
        }
        if akk.is_zero() && colmax.is_zero() {
            return Ok(Pick::Zero);
        }
        if akk.at_least(ALPHA, colmax) {
            return Ok(Pick::One(k));
        }
        self.form(k0, k, imax)?;
        let (mut jmax, mut rowmax) = self.off_max(k, imax)?;
        if !self.rook {
            // |a_kk| gamma_r >= alpha gamma_1^2, in quotients so that nothing underflows
            if !akk.is_zero() && !rowmax.is_zero() && akk.ratio(colmax) >= ALPHA * colmax.ratio(rowmax) {
                return Ok(Pick::One(k));
            }
            if self.v2[imax].size(norm).at_least(ALPHA, rowmax) {
                std::mem::swap(&mut self.v1, &mut self.v2);
                return Ok(Pick::One(imax));
            }
            return Ok(Pick::Two(k, imax));
        }
        let mut p = k;
        loop {
            if self.v2[imax].size(norm).at_least(ALPHA, rowmax) {
                std::mem::swap(&mut self.v1, &mut self.v2);
                return Ok(Pick::One(imax));
            }
            if jmax == p || !rowmax.over(1.0, colmax) {
                return Ok(if k == k0 || !rowmax.over(ROOK_SLACK, colmax) { Pick::Two(p, imax) } else { Pick::Reject });
            }
            // (rowmax > colmax: strictly larger each time round, so this ends)
            p = imax;
            colmax = rowmax;
            imax = jmax;
            std::mem::swap(&mut self.v1, &mut self.v2);
            self.cx.check()?;
            self.form(k0, k, imax)?;
            (jmax, rowmax) = self.off_max(k, imax)?;
        }
    }

    fn interchange(&mut self, k0: usize, k: usize, i: usize, j: usize) {
        if i == j {
            return;
        }
        let n = self.n;
        sym_swap(&mut self.a, n, k, i, j, self.herm);
        for c in k0..k {
            self.a.swap(i + c * n, j + c * n);
            self.w.swap(i + (c - k0) * n, j + (c - k0) * n);
        }
        self.v1.swap(i, j);
        self.v2.swap(i, j);
    }

    /// The matrix behind columns k0..k1 (rows and columns k1..n, lower triangle) minus L W^H.
    fn trailing(&mut self, k0: usize, k1: usize) -> Result<(), LdlError> {
        let (n, kb) = (self.n, k1 - k0);
        let m = n - k1;
        if m == 0 || kb == 0 {
            return Ok(());
        }
        let (done, rest) = self.a.split_at_mut(k1 * n);
        if kb <= 2 || m <= 16 {
            for j in 0..m {
                for c in 0..kb {
                    self.row[c] = cj(self.herm, self.w[k1 + j + c * n]);
                }
                sub_cols(&mut rest[k1 + j + j * n..(j + 1) * n], done, n, k1 + j + k0 * n, &self.row[..kb]);
                if j % 64 == 0 {
                    self.cx.check()?;
                }
            }
            return Ok(());
        }
        let left = T::left(&done[k1 + k0 * n..], n, m, kb)?;
        let mut b: Vec<T> = zeros(m * kb)?;
        for c in 0..kb {
            for (j, x) in self.w[k1 + c * n..(c + 1) * n].iter().enumerate() {
                b[c + j * kb] = cj(self.herm, *x);
            }
        }
        lower_update(self.cx, &left, &b, kb, 0, m, &mut rest[k1..], n)
    }
}

/// Rows and columns j0..j1 of the lower triangle of C minus A B, by halves; the strict upper triangle within the
/// diagonal blocks is overwritten.
#[allow(clippy::too_many_arguments)]
fn lower_update<T: Scalar>(cx: &mut Ctx, a: &Left, b: &[T], k: usize, j0: usize, j1: usize, c: &mut [T], ldc: usize) -> Result<(), LdlError> {
    let w = j1 - j0;
    if w <= 48 {
        return T::update(cx, a, j0, w, k, &b[j0 * k..j1 * k], w, &mut c[j0 + j0 * ldc..], ldc);
    }
    let mid = j0 + (w / 2).div_ceil(48) * 48;
    let mid = if mid >= j1 { j0 + w / 2 } else { mid };
    lower_update(cx, a, b, k, j0, mid, c, ldc)?;
    cx.check()?;
    // (in strips of whole tiles, so that the check is reached in between: the same numbers as in one piece)
    let strip = (PIECE / ((j1 - mid) * k)).div_ceil(48) * 48;
    for j in (j0..mid).step_by(strip) {
        cx.check()?;
        let w = strip.min(mid - j);
        T::update(cx, a, mid, j1 - mid, k, &b[j * k..(j + w) * k], w, &mut c[mid + j * ldc..], ldc)?;
    }
    lower_update(cx, a, b, k, mid, j1, c, ldc)
}

/// D's entry p, on the grid of the doubles after scaling back by 2^exp: each part rounded away from zero, or toward it. Done before L is
/// computed from D (see `grid` in [`factor`]), it is a change of A by less than one unit of 2^-1074 in each part of that entry. Off-diagonal
/// entries and 1x1 pivots go away from zero and the diagonal of a 2x2 block toward it, so no pivot becomes 0 and 2x2 blocks stay indefinite.
fn on_grid<T: Scalar>(p: T, exp: i64, away: bool) -> T {
    let f = |x: f64| {
        let r = ldexp(x.abs(), exp);
        let y = ldexp(r, -exp);
        let r = if away && y < x.abs() { r.next_up() } else if !away && y > x.abs() { r.next_down() } else { return y.copysign(x) };
        ldexp(r, -exp).copysign(x)
    };
    T::from_parts(f(p.re()), f(p.im()))
}

fn finite<T: Scalar>(x: T) -> bool {
    x.re().is_finite() && x.im().is_finite()
}

/// `grid`: None for a factorization of `c` itself, which is what everything computed from it needs. Some(exp), `c` being A 2^-exp: for factors
/// that are returned at A's size. Every entry of D is then a double after scaling back, and L is computed from that D; the
/// product is A changed by less than a unit of 2^-1074 at D's entries. A solve with it can be far off if A is that small.
pub(crate) fn factor<T: Scalar>(c: Mat<T>, o: &Options, grid: Option<i64>, cx: &mut Ctx) -> Result<Core<T>, LdlError> {
    let n = c.rows();
    let herm = o.symmetry == Symmetry::Hermitian;
    let rook = o.pivoting == Pivoting::Rook;
    let width = match o.block {
        0 => PANEL,
        b => b.min(256),
    };
    let cols = if o.block == 0 { SMALL } else { width }.min(n) + 1;
    let mut wk = Work {
        n,
        a: c.into_data(),
        w: zeros(n.checked_mul(cols).ok_or(LdlError::TooLarge)?)?,
        v1: zeros(n)?,
        v2: zeros(n)?,
        row: zeros(cols)?,
        herm,
        last: o.order == Order::Backward,
        norm: if rook { Norm::Two } else { Norm::One },
        rook,
        cx,
    };
    let mut d: Vec<T> = zeros(n)?;
    let mut e: Vec<T> = zeros(n)?;
    let mut steps: Vec<Step> = Vec::new();
    steps.try_reserve_exact(n).map_err(|_| LdlError::TooLarge)?;
    let mut zero = None;
    let mut k0 = 0; // the panel's first column
    let mut k = 0;
    let mut single = false; // the next step makes a panel of its own
    while k < n {
        wk.cx.check()?;
        let pick = wk.pick(k0, k)?;
        let size = if let Pick::Two(..) = pick { 2 } else { 1 };
        match pick {
            Pick::Reject => {
                // the two copies of an entry disagree: bring the matrix up to date and take this step on it
                wk.trailing(k0, k)?;
                k0 = k;
                single = true;
                continue;
            }
            Pick::Zero | Pick::One(_) => {
                let q = if let Pick::One(q) = pick { q } else { k };
                wk.interchange(k0, k, k, q);
                let mut p = wk.v1[k];
                if !finite(p) {
                    return Err(LdlError::Overflow);
                }
                if let Some(exp) = grid {
                    p = on_grid(p, exp, true);
                }
                d[k] = p;
                let (lk, wc) = (&mut wk.a[k * n + k + 1..(k + 1) * n], &mut wk.w[(k - k0) * n + k + 1..(k - k0 + 1) * n]);
                let v = &wk.v1[k + 1..n];
                if p == T::default() {
                    // (the rules choose a zero only if the rest of its column is zero too)
                    zero = zero.or(Some(k));
                    lk.fill(T::default());
                    wc.fill(T::default());
                } else {
                    wc.copy_from_slice(v);
                    for (l, x) in lk.iter_mut().zip(v) {
                        *l = x.div(p);
                    }
                }
                steps.push(Step { k, two: false, p: k, q, lo: k0 });
            }
            Pick::Two(p, q) => {
                wk.interchange(k0, k, k, p);
                let q = if q == k { p } else { q };
                wk.interchange(k0, k, k + 1, q);
                let (mut a, mut c, mut b) = (wk.v1[k], wk.v1[k + 1], wk.v2[k + 1]);
                if !finite(a) || !finite(b) || !finite(c) {
                    return Err(LdlError::Overflow);
                }
                if let Some(exp) = grid {
                    (a, b, c) = (on_grid(a, exp, false), on_grid(b, exp, false), on_grid(c, exp, true));
                }
                (d[k], d[k + 1], e[k]) = (a, b, c);
                let c2 = cj(herm, c);
                let (bc, ac) = (b.div(c), a.div(c2));
                let t = T::ONE.div(ac * bc - T::ONE);
                let (left, right) = wk.a.split_at_mut((k + 1) * n);
                let (l1, l2) = (&mut left[k * n + k + 1..], &mut right[k + 2..n]);
                l1[0] = T::default();
                // With a tiny c, products of the size of c would round on the subnormal grid, an error relative to c that a large
                // L then carries over to the size of the largest entry. So the numbers are scaled up first, exactly.
                let s = if part(c) < TINY {
                    let big = wk.v1[k..n].iter().chain(&wk.v2[k..n]).fold(0.0f64, |m, x| m.max(part(*x)));
                    (HIGH - exponent(big) as i64).min(-exponent(part(c)) as i64)
                } else {
                    0
                };
                let (cs, c2s) = (ldexp_t(c, s), ldexp_t(c2, s));
                for (((x, y), v), w) in l1[1..].iter_mut().zip(l2).zip(&wk.v1[k + 2..n]).zip(&wk.v2[k + 2..n]) {
                    let (v, w) = if s == 0 { (*v, *w) } else { (ldexp_t(*v, s), ldexp_t(*w, s)) };
                    *x = (t * (bc * v - w)).div(c2s);
                    *y = (t * (ac * w - v)).div(cs);
                }
                let j = (k - k0) * n;
                wk.w[j + k + 2..j + n].copy_from_slice(&wk.v1[k + 2..n]);
                wk.w[j + n + k + 2..j + 2 * n].copy_from_slice(&wk.v2[k + 2..n]);
                steps.push(Step { k, two: true, p, q, lo: k0 });
            }
        }
        k += size;
        if single || k == n || (k - k0 >= width && (o.block != 0 || n - k0 > SMALL)) {
            wk.trailing(k0, k)?;
            k0 = k;
            single = false;
        }
    }
    // the interchanges of later panels, on the rows of L; then its ones and zeros
    let mut a = wk.a;
    let mut perm: Vec<usize> = zeros(n)?;
    perm.iter_mut().enumerate().for_each(|(i, p)| *p = i);
    for s in &steps {
        perm.swap(s.k, s.p);
        perm.swap(s.k + s.two as usize, s.q);
    }
    let mut first = 0;
    for (j, col) in a.chunks_exact_mut(n.max(1)).enumerate() {
        while first < steps.len() && steps[first].lo <= j {
            first += 1;
        }
        for s in &steps[first..] {
            col.swap(s.k, s.p);
            col.swap(s.k + s.two as usize, s.q);
        }
        col[..j].fill(T::default());
        col[j] = T::ONE;
        if !col[j..].iter().all(|x| finite(*x)) {
            return Err(LdlError::Overflow);
        }
        if j % 64 == 0 {
            wk.cx.check()?;
        }
    }
    Ok(Core { l: Mat::new(n, n, a)?, d, e, steps, perm, zero })
}

#[cfg(test)]
mod tests {
    use super::*;
    /// The slack itself: one step into a panel of order 3 whose column 1 has 1 for the entry (2, 1) and whose column 2 has 1 + x for it. 1 + x <= 1.001 is
    /// taken as a 2x2 pivot, more is not; at the start of a panel, where both are one stored number, nothing is ever refused.
    #[test]
    fn rook_slack() {
        for (x, k0, taken) in [(0.0005, 0, true), (0.00099, 0, true), (0.00101, 0, false), (0.002, 0, false), (0.05, 0, false), (0.05, 1, true)] {
            let cx = &mut Ctx::new(&|| false);
            let l = if k0 == 0 { x } else { 0.0 };
            // L(1, 0) = x and W(2, 0) = -1: column 2 gets 1 - x (-1), column 1 is left as it is
            let a = vec![1.0, l, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0];
            let (w, v) = (vec![1.0, 0.0, -1.0, 0.0, 0.0, 0.0], vec![0.0; 3]);
            let mut wk = Work { n: 3, a, w, v1: v.clone(), v2: v.clone(), row: v, herm: true, last: false, norm: Norm::Two, rook: true, cx };
            assert_eq!(matches!(wk.pick(k0, 1).unwrap(), Pick::Two(1, 2)), taken, "{x} {k0}");
        }
    }
    /// Schur complements that are pure rounding noise make the two copies of an entry differ inside a panel; the step is
    /// then taken on the updated matrix. Such steps do occur here (they are panels of their own), and L stays bounded.
    #[test]
    fn rejected_rook_pivots() {
        let mut s = 1u64;
        let mut r = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (s >> 11) as f64 / (1u64 << 52) as f64 - 1.0
        };
        let mut own = 0;
        for n in [60, 90, 120] {
            for q in [2, 5, 11] {
                let b: Vec<f64> = (0..n * q).map(|_| r()).collect();
                let mut c = Mat::zeros(n, n).unwrap();
                for j in 0..n {
                    for i in j..n {
                        c.data_mut()[i + j * n] = (0..q).map(|l| b[i + l * n] * b[j + l * n] * if l % 2 == 0 { 1.0 } else { -1.0 }).sum();
                    }
                }
                let o = Options { block: 48, ..Options::default() };
                let f = factor(c, &o, None, &mut Ctx::new(&|| false)).unwrap();
                own += f.steps.windows(2).filter(|w| w[0].lo == w[0].k && w[1].lo == w[1].k).count();
                assert!(f64::argmax(f.l.data(), Norm::Two, false).1.value() < 2.79);
            }
        }
        assert!(own > 0);
    }
}
