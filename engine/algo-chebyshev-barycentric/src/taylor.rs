//! Taylor coefficients of the interpolant at any point, in double-double arithmetic with exponents kept apart, each with a bound.
//!
//! One rule gives every bound (SPEC.md, section 2): next to each number a magnitude is computed by the same steps with absolute values,
//! and with + for every -. If no term went through more than r operations, the error is at most 1.01 r EPS times the magnitude.
//!
//! Two ways to the same coefficients, h the variable:
//!   direct    p(x + h) = l(x + h) sum_j sum_i b_(j,i) (d_j + h)^(i - s_j),  d_j = x - x_j,  b_j = w_j times the data of node j,
//!   from m    p(x + h) = T(x + h) + the same for the data minus T, without node m; T: the Taylor polynomial given at m.
//! The second is for x near the node m or on it. Where both are possible the smaller bound wins, entry by entry.
use crate::meter::{Meter, PIECE};
use crate::nodes::Nodes;
use crate::num::{narrow, Big, Mag, Scalar, U};
use crate::{check_finite, Derivatives, Error, Input};

pub struct Problem<'a, T: Scalar> {
    pub nodes: &'a Nodes<T>,
    /// Row start[j] + i belongs to node j, derivative i.
    pub start: &'a [usize],
    /// The weights, row by row, and their magnitudes.
    pub w: &'a [Big<T>],
    pub wa: &'a [Mag],
    /// The data divided by i!, and as they were given.
    pub c: &'a [Big<T>],
    pub raw: &'a [T],
    pub columns: usize,
}

/// A number and its magnitude.
type Pair<T> = (Big<T>, Mag);

fn plus<T: Scalar>(a: Pair<T>, b: Pair<T>) -> Pair<T> {
    (a.0.plus(b.0), a.1.plus(b.1))
}

fn times<T: Scalar>(a: Pair<T>, b: Pair<T>) -> Pair<T> {
    (a.0.times(b.0), a.1.times(b.1))
}

fn none<T: Scalar>() -> Pair<T> {
    (Big::zero(), Mag::ZERO)
}

/// a <- a / (d + h).
pub fn divide<T: Scalar>(a: &mut [Pair<T>], d: Pair<T>) {
    let mut last = none();
    for a in a {
        let v = (a.0.plus(last.0.minus()).over(d.0), a.1.plus(last.1).over(d.1));
        *a = v;
        last = v;
    }
}

/// a <- a (d + h).
fn multiply<T: Scalar>(a: &mut [Pair<T>], d: Pair<T>) {
    for k in (0..a.len()).rev() {
        let below = if k > 0 { a[k - 1] } else { none() };
        a[k] = plus(times(a[k], d), below);
    }
}

/// The relative error `f`, summed to first order, if 1.01 f covers the products of errors as well: they bring it to f / (1 - f) at most.
/// Larger ones only occur in closed forms, and say nothing.
fn trusted(f: f64) -> f64 {
    if f < 0.0098 {
        f
    } else {
        f64::INFINITY
    }
}

/// The coefficients of t(d + h), of which the first `keep` are wanted (Horner's rule, again and again).
fn shift<T: Scalar>(t: &mut [Pair<T>], d: Pair<T>, keep: usize, meter: &mut Meter) -> Result<(), Error> {
    for i in 0..keep.min(t.len()) {
        meter.long(t.len() - i)?;
        for q in (i..t.len() - 1).rev() {
            t[q] = plus(t[q], times(t[q + 1], d));
        }
    }
    Ok(())
}

/// What one way gives at one point: coefficient k of column c at k * columns + c.
struct Found<T> {
    value: Vec<T>,
    bound: Vec<f64>,
}

struct Work<T: Scalar> {
    /// x - x_j
    d: Vec<Pair<T>>,
    /// l(x + h), and a sum
    l: Vec<Pair<T>>,
    a: Vec<Pair<T>>,
    r: Vec<Pair<T>>,
    /// the products of weights and data: direct, and from node `node`
    direct: Vec<Pair<T>>,
    from: Vec<Pair<T>>,
    node: Option<usize>,
    /// the data of a node, and those of another: room for the largest multiplicity
    c: Vec<Pair<T>>,
    t: Vec<Pair<T>>,
}

impl<T: Scalar> Problem<'_, T> {
    fn row(&self, j: usize) -> std::ops::Range<usize> {
        self.start[j]..self.start[j + 1]
    }

    /// b = w c for one node and column; c given as pairs.
    fn blend(&self, j: usize, column: usize, c: &[Pair<T>], out: &mut [Pair<T>], meter: &mut Meter) -> Result<(), Error> {
        let rows = self.row(j);
        for i in 0..rows.len() {
            meter.long(i + 1)?;
            let mut b = none();
            for (r, row) in (rows.start..=rows.start + i).enumerate() {
                b = plus(b, times((self.w[row], self.wa[row]), c[i - r]));
            }
            out[(rows.start + i) * self.columns + column] = b;
        }
        Ok(())
    }

    fn data(&self, row: usize, column: usize) -> Pair<T> {
        let c = self.c[row * self.columns + column];
        (c, c.size())
    }

    /// The products for the data as they are, or minus the Taylor polynomial of node m.
    fn products(&self, m: Option<usize>, out: &mut [Pair<T>], c: &mut [Pair<T>], t: &mut [Pair<T>], meter: &mut Meter) -> Result<(), Error> {
        for j in 0..self.nodes.len() {
            let rows = self.row(j);
            let s = rows.len();
            if m == Some(j) {
                meter.work(1)?;
                continue;
            }
            let sm = m.map_or(0, |m| self.row(m).len());
            for column in 0..self.columns {
                meter.long(s + sm)?;
                for (c, row) in c.iter_mut().zip(rows.clone()) {
                    *c = self.data(row, column);
                }
                if let Some(m) = m {
                    for (t, row) in t.iter_mut().zip(self.row(m)) {
                        *t = self.data(row, column);
                    }
                    let n = self.nodes;
                    let d = Big::apart(n.x[j], n.low(j), n.x[m], n.low(m));
                    shift(&mut t[..sm], (d, d.size()), s, meter)?;
                    for (c, t) in c[..s].iter_mut().zip(&t[..sm]) {
                        *c = plus(*c, (t.0.minus(), t.1));
                    }
                }
                self.blend(j, column, c, out, meter)?;
            }
        }
        Ok(())
    }

    /// One way at one point. `f`: the relative error of every term. d is filled; `m`: the node to leave out.
    #[allow(clippy::too_many_arguments)]
    fn way(&self, m: Option<usize>, work: &mut Work<T>, order: usize, f: f64, factorial: &[Big<T>], out: &mut Found<T>, meter: &mut Meter) -> Result<(), Error> {
        let n = self.nodes.len();
        // l
        work.l.fill(none());
        work.l[0] = (Big::one(), Mag::ONE);
        for j in 0..n {
            let s = self.row(j).len();
            for _ in 0..s {
                meter.long(order + 1)?;
                multiply(&mut work.l, work.d[j]);
            }
        }
        for column in 0..self.columns {
            work.r.fill(none());
            let b = if m.is_some() { &work.from } else { &work.direct };
            for j in (0..n).filter(|j| m != Some(*j)) {
                let rows = self.row(j);
                work.a.fill(none());
                for row in rows {
                    meter.long(order + 1)?;
                    work.a[0] = plus(work.a[0], b[row * self.columns + column]);
                    divide(&mut work.a, work.d[j]);
                }
                for (r, a) in work.r.iter_mut().zip(&work.a) {
                    *r = plus(*r, *a);
                }
            }
            let mut given = 0;
            if let Some(m) = m {
                given = self.row(m).len();
                for (t, row) in work.t.iter_mut().zip(self.row(m)) {
                    *t = self.data(row, column);
                }
                shift(&mut work.t[..given], work.d[m], order + 1, meter)?;
            }
            for k in 0..=order {
                meter.long(k + 1)?;
                let mut v = if k < given { work.t[k] } else { none() };
                for i in 0..=k {
                    v = plus(v, times(work.l[i], work.r[k - i]));
                }
                let (v, size) = times(v, (factorial[k], factorial[k].size()));
                let at = k * self.columns + column;
                (out.value[at], out.bound[at]) = narrow(v, size, 1.01 * f);
            }
        }
        Ok(())
    }

    pub fn derivatives(&self, points: &[T], order: usize, meter: &mut Meter) -> Result<Derivatives<T>, Error> {
        check_finite(points, Input::Points, meter)?;
        let (n, cols) = (self.nodes.len(), self.columns);
        let rows = self.start[n];
        let each = order.checked_add(1).and_then(|k| k.checked_mul(cols)).ok_or(Error::TooLarge)?;
        let size = points.len().checked_mul(each).ok_or(Error::TooLarge)?;
        let (mut values, mut bounds) = (meter.room(size)?, meter.room(size)?);
        // coefficients from `rows` on are 0
        let top = order.min(rows - 1);
        let found = (top + 1) * cols;
        let mut one = Found { value: meter.filled(T::default(), found)?, bound: meter.filled(0.0, found)? };
        let mut two = Found { value: meter.filled(T::default(), found)?, bound: meter.filled(0.0, found)? };
        let mut widest = 1;
        for j in 0..n {
            if j % PIECE == 0 {
                meter.work(PIECE.min(n - j))?;
            }
            widest = widest.max(self.row(j).len());
        }
        let mut work = Work {
            d: meter.filled(none(), n)?,
            l: meter.filled(none(), top + 1)?,
            a: meter.filled(none(), top + 1)?,
            r: meter.filled(none(), top + 1)?,
            direct: meter.filled(none(), self.c.len())?,
            from: meter.filled(none(), self.c.len())?,
            node: None,
            c: meter.filled(none(), widest)?,
            t: meter.filled(none(), widest)?,
        };
        let mut factorial = meter.room(top + 1)?;
        let mut f = Big::<T>::one();
        for k in 0..=top {
            f = f.times(Big::of(T::real(k.max(1) as f64)));
            factorial.push(f);
        }
        // no term goes through more operations (SPEC.md, section 2)
        let steps = (10 * rows + 16 * widest + 8 * top + 300) as f64;
        let steps = steps * T::EPS;
        self.products(None, &mut work.direct, &mut work.c, &mut work.t, meter)?;
        for x in points {
            meter.work(1)?;
            let (near, on) = self.look(*x, &mut work, meter)?;
            // closed forms: what is unknown of the nodes themselves, apart from the nearest node's part
            let (mut rest, mut worst) = (0.0f64, 0.0f64);
            let mut own = 0.0f64;
            if !self.nodes.low.is_empty() {
                for a in (0..n).step_by(PIECE) {
                    let b = n.min(a + PIECE);
                    meter.work(b - a)?;
                    for j in a..b {
                        let d = work.d[j].1.get();
                        if j == near {
                            own = if on { 0.0 } else { self.nodes.blur(j) / d };
                        } else {
                            let r = (self.nodes.blur(j) + if on { self.nodes.blur(near) } else { 0.0 }) / d;
                            rest += r;
                            worst = worst.max(r);
                        }
                    }
                }
            }
            let turns = (top + 1) as f64;
            // good: every bound is small, or infinite with an infinite value; lost: there is such an infinite one
            let (mut good, mut lost) = (false, false);
            if !on {
                let f = steps + rest + own + turns * worst.max(own);
                self.way(None, &mut work, top, trusted(f), &factorial, &mut one, meter)?;
                good = one.value.iter().zip(&one.bound).all(|(v, b)| *b <= 2.0 * U * v.big() || *b == 0.0);
                lost = one.bound.contains(&f64::INFINITY);
            }
            if !good || lost {
                if work.node != Some(near) {
                    work.node = None;
                    self.products(Some(near), &mut work.from, &mut work.c, &mut work.t, meter)?;
                    work.node = Some(near);
                }
                let f = steps + rest + turns * worst;
                if own > 0.0 {
                    // x - x_near is known to the absolute error blur: as if its magnitude were larger by blur / f
                    let d = &mut work.d[near].1;
                    *d = d.plus(Mag::of(self.nodes.blur(near), 0).over(Mag::of(f, 0)));
                }
                self.way(Some(near), &mut work, top, trusted(f), &factorial, &mut two, meter)?;
                for i in 0..found {
                    if i % PIECE == 0 {
                        meter.work(PIECE.min(found - i))?;
                    }
                    if on || two.bound[i] < one.bound[i] && (!good || one.bound[i] == f64::INFINITY) {
                        (one.value[i], one.bound[i]) = (two.value[i], two.bound[i]);
                    }
                }
            }
            if on {
                // what was given comes back as it was
                for (k, row) in self.row(near).enumerate().take(top + 1) {
                    for c in 0..cols {
                        if c % PIECE == 0 {
                            meter.work(PIECE.min(cols - c))?;
                        }
                        (one.value[k * cols + c], one.bound[k * cols + c]) = (self.raw[row * cols + c], 0.0);
                    }
                }
            }
            for (v, b) in one.value.chunks(PIECE).zip(one.bound.chunks(PIECE)) {
                meter.work(v.len())?;
                values.extend_from_slice(v);
                bounds.extend_from_slice(b);
            }
            let mut left = each - found;
            while left > 0 {
                let now = left.min(PIECE);
                meter.work(now)?;
                values.resize(values.len() + now, T::default());
                bounds.resize(bounds.len() + now, 0.0);
                left -= now;
            }
        }
        Ok(Derivatives { order, columns: cols, values, bounds })
    }

    /// Fills d, and finds the nearest node (the first of several) and whether x is that node.
    fn look(&self, x: T, work: &mut Work<T>, meter: &mut Meter) -> Result<(usize, bool), Error> {
        let nodes = self.nodes;
        let n = nodes.len();
        let mut low = T::default();
        let mut on = None;
        for a in (0..n).step_by(PIECE) {
            meter.work(PIECE.min(n - a))?;
            if let Some(j) = nodes.x[a..n.min(a + PIECE)].iter().position(|y| *y == x) {
                (on, low) = (Some(a + j), nodes.low(a + j));
                break;
            }
        }
        let mut near = 0;
        for j in 0..n {
            if j % PIECE == 0 {
                meter.work(PIECE.min(n - j))?;
            }
            let d = Big::apart(x, low, nodes.x[j], nodes.low(j));
            work.d[j] = (d, d.size());
            if work.d[j].1.below(&work.d[near].1) {
                near = j;
            }
        }
        Ok((on.unwrap_or(near), on.is_some()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// f / (1 - f) stays below the 1.01 f that `way` takes, with room for the magnitudes' own rounding (2^-27).
    #[test]
    fn first_order_is_enough() {
        for i in 1..20000 {
            let f = i as f64 * 1e-6;
            assert!(trusted(f) == f64::INFINITY || f / (1.0 - f) < 1.01 * f * (1.0 - 1e-7), "{f}");
        }
        assert!(trusted(0.0097) == 0.0097 && trusted(0.0) == 0.0);
    }

    /// At a node of a closed form the uncertainties of both nodes are in every difference. Nine nodes one unit in the last place apart; the
    /// terms of p' at the middle one all have the same sign, so its bound must have the sum of all relative uncertainties in it.
    #[test]
    fn both_nodes_are_uncertain() {
        let nodes = Nodes::family(crate::Family::Equispaced, 9, 1.0, 1.0 + 16.0 * U, u64::MAX, &mut || false).unwrap();
        let m = 4;
        let sum: f64 = (0..9).filter(|j| *j != m).map(|j| (nodes.blur(j) + nodes.blur(m)) / (nodes.x[j] - nodes.x[m]).abs()).sum();
        let row = nodes.matrix(u64::MAX, &mut || false).unwrap().entries[9 * m..][..9].to_vec();
        let f: Vec<f64> = (0..9).map(|j| if j == m { 0.0 } else { row[j].signum() }).collect();
        let at = [nodes.x[m]];
        let d = crate::Lagrange::new(nodes, &f, 1, u64::MAX, &mut || false).unwrap().derivatives(&at, 1, u64::MAX, &mut || false).unwrap();
        assert!(sum > 100.0 * U && d.bounds[1] >= d.values[1] * sum * (1.0 - 1e-9), "{} {}", d.bounds[1], d.values[1] * sum);
    }

    /// High derivatives divide by a difference many times, and its uncertainty counts each time. In the 8th derivative at the middle one of
    /// nine nodes the terms prod_k d_k b_j / d_j^8 (k, j not the middle) have the relative uncertainty sum_k r_k + 6 r_j. With an odd
    /// function p^(8) is 0, so the bound is the relative error times the magnitude; and the magnitude is that of `Nodes::new`, whose
    /// relative error is `steps`.
    #[test]
    fn uncertainty_counts_with_every_division() {
        let closed = Nodes::family(crate::Family::Equispaced, 9, 1.0, 1.0 + 16.0 * U, u64::MAX, &mut || false).unwrap();
        let r = |j: usize| (closed.blur(j) + closed.blur(4)) / (closed.x[j] - closed.x[4]).abs();
        let needed = (0..9).filter(|j| *j != 4).map(r).sum::<f64>() + 6.0 * r(3);
        let f: Vec<f64> = (0..9).map(|j| [-3.0, 1.0, -2.0, 5.0, 0.0, -5.0, 2.0, -1.0, 3.0][j]).collect();
        let plain = Nodes::new(&closed.x, u64::MAX, &mut || false).unwrap();
        let at = [closed.x[4]];
        let bound = |nodes| crate::Lagrange::new(nodes, &f, 1, u64::MAX, &mut || false).unwrap().derivatives(&at, 8, u64::MAX, &mut || false).unwrap().bounds[8];
        let steps = (10 * 9 + 16 + 8 * 8 + 300) as f64 * f64::EPS;
        let taken = bound(closed.clone()) / bound(plain) * steps;
        assert!(needed > 300.0 * U && taken >= needed, "{taken} {needed}");
    }
}
