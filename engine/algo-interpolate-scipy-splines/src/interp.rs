//! Interpolating and least-squares splines on given knots.
//!
//! The choice of knots and the conditions at the ends follow make_interp_spline, _not_a_knot, _augknt and _periodic_knots of
//! SciPy 1.18.1, scipy/interpolate/_bsplines.py (adapted, BSD 3-clause, LICENSE-SCIPY.txt). The periodic system is solved by a
//! cyclic QR factorization, not as there.

use crate::qr::BandQr;
use crate::{cells, finite_input, increasing, zeros, BSpline, Cancel, Error, Meter};
use bspline::{Knots, Outside};

/// The conditions at the ends of an interpolating spline.
#[derive(Clone, Debug, PartialEq)]
pub enum Boundary {
    /// No conditions; the knots are chosen so that none are missing.
    NotAKnot,
    /// The second derivatives at both ends are 0.
    Natural,
    /// The first derivatives at both ends are 0.
    Clamped,
    /// Value and k-1 derivatives agree at the ends.
    Periodic,
    /// Derivatives at the left and at the right end: pairs of an order and the `dim` values.
    Derivatives(Vec<(usize, Vec<f64>)>, Vec<(usize, Vec<f64>)>),
}

fn midpoint(a: f64, b: f64) -> f64 {
    let s = a + b;
    if s.is_finite() {
        s * 0.5
    } else {
        a * 0.5 + b * 0.5
    }
}

fn not_a_knot(x: &[f64], k: usize) -> Vec<f64> {
    let (first, last) = (x[0], x[x.len() - 1]);
    let mut t = vec![first; k + 1];
    if k % 2 == 1 {
        let h = (k + 1) / 2;
        t.extend_from_slice(x.get(h..x.len().saturating_sub(h)).unwrap_or(&[]));
    } else {
        let h = k / 2;
        let mid: Vec<f64> = x.windows(2).map(|p| midpoint(p[0], p[1])).collect();
        t.extend_from_slice(mid.get(h..mid.len().saturating_sub(h)).unwrap_or(&[]));
    }
    t.resize(t.len() + k + 1, last);
    t
}

/// The knots of a periodic spline of degree k through sites x: x itself (odd k) or the midpoints with both ends (even k), and k
/// more on each side, a period away.
pub fn periodic_knots(x: &[f64], k: usize) -> Result<Vec<f64>, Error> {
    if x.len() < 2 {
        return Err(Error::TooFew);
    }
    increasing(x, true)?;
    let n = x.len();
    let mut t = zeros(k.checked_mul(2).and_then(|k| k.checked_add(n)).ok_or(Error::TooLarge)?)?;
    t[k..k + n].copy_from_slice(x);
    if k % 2 == 0 {
        for i in 1..n - 1 {
            t[k + i] = midpoint(x[i - 1], x[i]);
        }
    }
    extend(&mut t, k);
    crate::finite_result(&t)?;
    Ok(t)
}

/// Fills the k knots on each side from the ones a period away.
pub(crate) fn extend(t: &mut [f64], k: usize) {
    let n = t.len() - k - 1;
    let period = t[n] - t[k];
    for j in 1..=k {
        t[n + j] = t[k + j] + period;
        t[k - j] = t[n - j] - period;
    }
}

/// The interpolating spline of degree k through the points (x_i, y_i); y has one row of `dim` numbers per site. Without `t` the
/// knots are chosen from the sites.
pub fn make_interp_spline(x: &[f64], y: &[f64], dim: usize, k: usize, t: Option<&[f64]>, boundary: &Boundary, cancel: Cancel) -> Result<BSpline, Error> {
    if dim == 0 || y.len() != cells(x.len(), dim)? {
        return Err(Error::Length);
    }
    if x.is_empty() {
        return Err(Error::TooFew);
    }
    increasing(x, true)?;
    finite_input(y)?;
    let last = x[x.len() - 1];
    if k == 0 && (t.is_some() || *boundary != Boundary::NotAKnot) {
        return Err(Error::Option);
    }
    if k == 0 {
        if x.len() < 2 {
            return Err(Error::TooFew);
        }
        Meter::new(cancel)?;
        let mut t = x.to_vec();
        t.push(last);
        return BSpline::new(&t, y, 0, dim);
    }
    let zero = vec![0.0; dim];
    let (left, right) = match boundary {
        Boundary::NotAKnot => (vec![], vec![]),
        Boundary::Natural => (vec![(2, zero.clone())], vec![(2, zero)]),
        Boundary::Clamped => (vec![(1, zero.clone())], vec![(1, zero)]),
        Boundary::Periodic if t.is_some() => return Err(Error::Option),
        Boundary::Periodic => return periodic(x, y, dim, k, cancel),
        Boundary::Derivatives(l, r) => (l.clone(), r.clone()),
    };
    for (_, v) in left.iter().chain(&right) {
        if v.len() != dim {
            return Err(Error::Length);
        }
        finite_input(v)?;
    }
    let chosen;
    let t = match t {
        Some(t) => t,
        None if left.is_empty() && right.is_empty() => {
            if x.len() <= k {
                return Err(Error::TooFew);
            }
            chosen = not_a_knot(x, k);
            &chosen
        }
        None => {
            let mut v = vec![x[0]; k];
            v.extend_from_slice(x);
            v.resize(v.len() + k, last);
            chosen = v;
            &chosen
        }
    };
    let knots = Knots::new(t, k)?;
    let n = knots.count();
    if left.len() + x.len() + right.len() != n {
        return Err(Error::Length);
    }
    let orders = |list: &[(usize, Vec<f64>)]| list.iter().map(|p| p.0).collect::<Vec<_>>();
    let mut meter = Meter::new(cancel)?;
    let lu = knots.collocation(x, &orders(&left), &orders(&right), meter.raw())?.factor(meter.raw())?;
    let mut rhs = zeros(cells(n, dim)?)?;
    for j in 0..dim {
        let values = left.iter().map(|p| p.1[j]).chain(y.iter().skip(j).step_by(dim).copied()).chain(right.iter().map(|p| p.1[j]));
        for (r, v) in rhs[j * n..(j + 1) * n].iter_mut().zip(values) {
            *r = v;
        }
    }
    let sites = knots.design(x, 0, Outside::Error, meter.raw())?;
    let ends = |list: &[(usize, Vec<f64>)], v: f64| list.iter().map(|p| knots.basis(v, p.0, true)).collect::<Result<Vec<_>, _>>();
    let (at_first, at_last) = (ends(&left, x[0])?, ends(&right, last)?);
    let mut by_column = lu.solve(&rhs, dim, meter.raw())?;
    // Derivatives of high order make rows of very different size, and several at one end a badly conditioned system: two corrections
    // by the solution for what the equations are missed by.
    for _ in 0..if left.is_empty() && right.is_empty() { 0 } else { 2 } {
        let mut off = zeros(rhs.len())?;
        for ((off, rhs), c) in off.chunks_exact_mut(n).zip(rhs.chunks_exact(n)).zip(by_column.chunks_exact(n)) {
            for (r, (off, v)) in off.iter_mut().zip(rhs).enumerate() {
                let (at, h) = if r < left.len() {
                    (at_first[r].0, &at_first[r].1[..])
                } else if r < left.len() + x.len() {
                    let i = r - left.len();
                    (sites.offset[i], &sites.data[i * (k + 1)..(i + 1) * (k + 1)])
                } else {
                    let i = r - left.len() - x.len();
                    (at_last[i].0, &at_last[i].1[..])
                };
                *off = h.iter().zip(&c[at..]).fold(*v, |s, (h, c)| s - h * c);
            }
            meter.tick(n * (k + 1))?;
        }
        let more = lu.solve(&off, dim, meter.raw())?;
        by_column.iter_mut().zip(more).for_each(|(c, d)| *c += d);
    }
    let mut c = zeros(rhs.len())?;
    for (j, col) in by_column.chunks_exact(n).enumerate() {
        for (i, v) in col.iter().enumerate() {
            c[i * dim + j] = *v;
        }
    }
    let mut test = Fits::new(dim)?;
    for scan in [true, false] {
        let mut row = |at: usize, h: &[f64], want: &[f64]| test.scan(scan, at, h, &c, want, &mut meter);
        for ((at, h), p) in at_first.iter().zip(&left) {
            row(*at, h, &p.1)?;
        }
        for ((h, &at), want) in sites.data.chunks_exact(k + 1).zip(&sites.offset).zip(y.chunks_exact(dim)) {
            row(at, h, want)?;
        }
        for ((at, h), p) in at_last.iter().zip(&right) {
            row(*at, h, &p.1)?;
        }
    }
    test.result()?;
    BSpline::computed(t, c, k, dim)
}

/// Does a computed spline satisfy its equations? Rounding errors decide it if not: large degrees, very uneven sites.
struct Fits {
    /// For each component the largest right-hand side, relative to the sum of the absolute values in its row.
    size: Vec<f64>,
    rows: usize,
    /// The row that is furthest off, and by how much.
    worst: (usize, f64),
}

impl Fits {
    fn new(dim: usize) -> Result<Fits, Error> {
        Ok(Fits { size: zeros(dim)?, rows: 0, worst: (0, 0.0) })
    }

    /// Two passes over all rows are needed, first with `sizes`.
    fn scan(&mut self, sizes: bool, at: usize, h: &[f64], c: &[f64], want: &[f64], meter: &mut Meter) -> Result<(), Error> {
        if sizes {
            meter.tick(h.len() + want.len())?;
            self.size(h, want);
            Ok(())
        } else {
            self.row(at, h, c, want, meter)
        }
    }

    fn size(&mut self, h: &[f64], want: &[f64]) {
        let sum: f64 = h.iter().map(|v| v.abs()).sum();
        for (s, v) in self.size.iter_mut().zip(want) {
            *s = s.max(v.abs() / sum);
        }
    }

    fn row(&mut self, at: usize, h: &[f64], c: &[f64], want: &[f64], meter: &mut Meter) -> Result<(), Error> {
        let (sum, dim) = (h.iter().map(|v| v.abs()).sum::<f64>(), want.len());
        for (j, v) in want.iter().enumerate() {
            meter.tick(h.len())?;
            let s: f64 = h.iter().enumerate().map(|(l, h)| h * c[(at + l) * dim + j]).sum();
            // relative to the data; the smallest numbers have no relative accuracy
            let off = (s - v).abs() / (sum * self.size[j]).max(1e-300);
            if off.is_nan() || off > self.worst.1 {
                self.worst = (self.rows, if off.is_nan() { f64::INFINITY } else { off });
            }
        }
        self.rows += 1;
        Ok(())
    }

    fn result(&self) -> Result<(), Error> {
        if self.worst.1 <= 1e-6 {
            Ok(())
        } else {
            Err(Error::Singular(self.worst.0))
        }
    }
}

fn periodic(x: &[f64], y: &[f64], dim: usize, k: usize, cancel: Cancel) -> Result<BSpline, Error> {
    let t = periodic_knots(x, k)?;
    let m = x.len() - 1;
    // the tolerance of numpy.allclose with atol = 1e-15, as in SciPy
    if y[..dim].iter().zip(&y[m * dim..]).any(|(a, b)| (a - b).abs() > 1e-15 + 1e-5 * b.abs()) {
        return Err(Error::NotPeriodic);
    }
    // room for the first k coefficients once more
    let all = cells(m + k, dim)?;
    let mut meter = Meter::new(cancel)?;
    let d = Knots::new(&t, k)?.design(&x[..m], 0, Outside::Error, meter.raw())?;
    let mut qr = BandQr::new(m, k + 1, true, dim)?;
    for (i, row) in d.data.chunks_exact(k + 1).enumerate() {
        qr.add(d.offset[i], row, &y[i * dim..(i + 1) * dim], 0, &mut meter)?;
    }
    // Rounding hides an exact zero pivot; rows and columns are of size 1 here.
    let bound = 1e-14 * m.max(8) as f64;
    if let Some(r) = (0..m).find(|&r| qr.diagonal(r) <= bound.min(1e-9)) {
        return Err(Error::Singular(r));
    }
    let mut c = qr.solve(&mut meter)?;
    c.try_reserve_exact(all - c.len()).map_err(|_| Error::TooLarge)?;
    for i in 0..k * dim {
        c.push(c[i]);
    }
    let mut test = Fits::new(dim)?;
    for scan in [true, false] {
        for ((h, &at), want) in d.data.chunks_exact(k + 1).zip(&d.offset).zip(y.chunks_exact(dim)) {
            test.scan(scan, at, h, &c, want, &mut meter)?;
        }
    }
    test.result()?;
    BSpline::computed(&t, c, k, dim)
}

/// Is B_j(v) not 0? At the right end of the interval the value is the limit from the left. Decided from the knots alone.
fn positive(t: &[f64], k: usize, n: usize, j: usize, v: f64) -> bool {
    let (a, b) = (t[j], t[j + k + 1]);
    if k == 0 && v == t[n] {
        // see spline::last_step
        return j == n - 1;
    }
    if v < t[n] {
        v < b && (v > a || (v == a && v == t[j + k]))
    } else {
        v > a && (v < b || (v == b && v == t[j + 1]))
    }
}

/// The basis functions that get no datum of their own (Schoenberg and Whitney's condition), when the sites x are given to the
/// functions in order. Equal sites count once. The other functions are linearly independent on the sites and span the same.
pub(crate) fn unsupported(x: &[f64], used: impl Fn(usize) -> bool, knots: &Knots) -> Vec<usize> {
    let (t, k, n) = (knots.knots(), knots.degree(), knots.count());
    let (mut free, mut without) = (0, Vec::new());
    for j in 0..n {
        while free < x.len() && !(used(free) && (positive(t, k, n, j, x[free]) || x[free] >= t[j + k + 1])) {
            free += 1;
        }
        if free == x.len() || !positive(t, k, n, j, x[free]) {
            without.push(j);
            continue;
        }
        let v = x[free];
        while free < x.len() && x[free] == v {
            free += 1;
        }
    }
    without
}

/// The data at the site x[from] as one datum: writes its weighted ordinate to `right`; returns the next site's index, the weight,
/// the sum of squares about the weighted mean, which no function can reduce, and that of the data. The rows of equal sites differ
/// only by their weights. Rotated one by one they leave rounding errors that outweigh data with much smaller weights.
pub(crate) fn join(x: &[f64], y: &[f64], dim: usize, weight: impl Fn(usize) -> f64, from: usize, right: &mut [f64]) -> (usize, f64, f64, f64) {
    let row = |i: usize| &y[i * dim..(i + 1) * dim];
    let mut total = weight(from).abs();
    right.copy_from_slice(row(from));
    let (mut scatter, mut size) = (0.0, right.iter().map(|v| (total * v) * (total * v)).sum::<f64>());
    let mut i = from + 1;
    while i < x.len() && x[i] == x[from] {
        let w = weight(i).abs();
        if w > 0.0 {
            let sum = total.hypot(w);
            let (part, rest) = (w / sum, total / sum);
            for (m, v) in right.iter_mut().zip(row(i)) {
                let d = v - *m;
                scatter += (w * rest * d) * (w * rest * d);
                size += (w * v) * (w * v);
                *m += d * part * part;
            }
            total = sum;
        }
        i += 1;
    }
    right.iter_mut().for_each(|v| *v *= total);
    (i, total, scatter, size)
}

/// Do two values for the sum of the squared residuals agree, up to 1e-6 of the norm of the data (`size`: its square)? One comes
/// from the rotations, one from the solution. They differ when rounding errors decide the solution.
pub(crate) fn agree(fp: f64, again: f64, size: f64) -> bool {
    (fp.sqrt() - again.sqrt()).abs() <= 1e-6 * size.sqrt()
}

/// Singular if the values of the spline at the data that count can be off by 1e-6 of the largest ordinate, because large coefficients
/// cancel there. `basis`: k+1 values for each datum, for the functions from `offset` on.
pub(crate) fn cancels(basis: &[f64], offset: &[usize], c: &[f64], y: &[f64], dim: usize, used: impl Fn(usize) -> bool, meter: &mut Meter) -> Result<(), Error> {
    let bound = (0..offset.len()).filter(|&i| used(i)).flat_map(|i| &y[i * dim..(i + 1) * dim]).fold(1e-294, |m: f64, v| m.max(v.abs())) * 1e-6;
    let width = basis.len() / offset.len().max(1);
    for (i, &at) in offset.iter().enumerate().filter(|p| used(p.0)) {
        for j in 0..dim {
            meter.tick(width)?;
            let sum: f64 = basis[i * width..(i + 1) * width].iter().enumerate().map(|(l, h)| (h * c[(at + l) * dim + j]).abs()).sum();
            if sum.is_nan() || sum * (0.5 * f64::EPSILON) > bound {
                return Err(Error::Singular(i));
            }
        }
    }
    Ok(())
}

/// The spline on the knots t that minimizes sum_i (w_i (y_i - s(x_i)))^2, for every component. The sign of a weight
/// doesn't matter; data with weight 0 are left out.
pub fn make_lsq_spline(x: &[f64], y: &[f64], dim: usize, t: &[f64], k: usize, w: Option<&[f64]>, cancel: Cancel) -> Result<BSpline, Error> {
    if dim == 0 || y.len() != cells(x.len(), dim)? || w.is_some_and(|w| w.len() != x.len()) {
        return Err(Error::Length);
    }
    increasing(x, false)?;
    finite_input(y)?;
    if let Some(w) = w {
        finite_input(w)?;
    }
    let knots = Knots::new(t, k)?;
    let mut meter = Meter::new(cancel)?;
    let d = crate::spline::design(&knots, x, 0, Outside::Error, &mut meter)?;
    if let Some(j) = unsupported(x, |i| w.is_none_or(|w| w[i] != 0.0), &knots).first() {
        return Err(Error::SchoenbergWhitney(*j));
    }
    let mut qr = BandQr::new(knots.count(), k + 1, false, dim)?;
    let mut row = vec![0.0; k + 1];
    let mut right = vec![0.0; dim];
    let (mut fp, mut size) = (0.0, 0.0);
    let mut i = 0;
    while i < x.len() {
        let (next, w, scatter, part) = join(x, y, dim, |i| w.map_or(1.0, |w| w[i]), i, &mut right);
        meter.tick((next - i) * dim)?;
        for (r, v) in row.iter_mut().zip(&d.data[i * (k + 1)..]) {
            *r = v * w;
        }
        size += part;
        fp += scatter + qr.add(d.offset[i], &row, &right, 0, &mut meter)?;
        i = next;
    }
    let c = qr.solve(&mut meter)?;
    let mut again = 0.0;
    for (i, row) in d.data.chunks_exact(k + 1).enumerate() {
        let w = w.map_or(1.0, |w| w[i]);
        for j in 0..dim {
            meter.tick(k + 1)?;
            let s: f64 = row.iter().enumerate().map(|(l, h)| h * c[(d.offset[i] + l) * dim + j]).sum();
            let e = w * (s - y[i * dim + j]);
            again += e * e;
        }
    }
    if size.is_finite() && !agree(fp, again, size) {
        return Err(Error::Singular(qr.smallest()));
    }
    cancels(&d.data, &d.offset, &c, y, dim, |i| w.is_none_or(|w| w[i] != 0.0), &mut meter)?;
    BSpline::computed(t, c, k, dim)
}
