//! The interpolant of values and derivatives (Hermite interpolation).
use crate::meter::{Meter, PIECE};
use crate::nodes::{get, put, Nodes};
use crate::num::{Big, Mag, Scalar};
use crate::taylor::{divide, Problem};
use crate::{check_finite, Cancel, Derivatives, Error, Input};

/// The polynomial of degree < s_1 + ... + s_n with given p^(i)(x_j), i < s_j; `columns` polynomials at once.
///
/// Data come row after row: the rows of node 0 first (value, first derivative, second, ...), then those of node 1. Derivatives are
/// plain ones, not divided by i!.
#[derive(Clone, Debug)]
pub struct Hermite<T: Scalar> {
    nodes: Nodes<T>,
    /// The rows of node j are start[j]..start[j + 1].
    start: Vec<usize>,
    w: Vec<Big<T>>,
    wa: Vec<Mag>,
    raw: Vec<T>,
    /// raw / i!
    c: Vec<Big<T>>,
    columns: usize,
}

/// 1 / prod_k (x - x_k)^(s_k) = sum_j sum_(r < s_j) w_(j,r) / (x - x_j)^(s_j - r), with w_(j,r) = mantissas[row] 2^(exponents[row]) at
/// row s_0 + ... + s_(j-1) + r, to within errors[row] 2^(exponents[row]). The largest component of a mantissa is in [1, 2); a weight that
/// is 0, or lost in the rounding errors of its terms, can have a smaller one.
#[derive(Clone, Debug, PartialEq)]
pub struct HermiteWeights<T> {
    pub mantissas: Vec<T>,
    pub exponents: Vec<i64>,
    pub errors: Vec<f64>,
}

fn count(multiplicities: &[usize], meter: &mut Meter) -> Result<usize, Error> {
    let mut rows = 0usize;
    for (k, piece) in multiplicities.chunks(PIECE).enumerate() {
        meter.work(piece.len())?;
        for (i, s) in piece.iter().enumerate() {
            if *s == 0 {
                return Err(Error::Multiplicity { node: k * PIECE + i });
            }
            rows = rows.checked_add(*s).ok_or(Error::TooLarge)?;
        }
    }
    Ok(rows)
}

/// Checks the rows, and appends them and their quotients by i! to copies of `raw` and `c`.
#[allow(clippy::type_complexity)]
fn take<T: Scalar>(start: &[usize], values: &[T], columns: usize, raw: &[T], c: &[Big<T>], meter: &mut Meter) -> Result<(Vec<T>, Vec<Big<T>>), Error> {
    if columns == 0 {
        return Err(Error::Empty);
    }
    let first = start[0];
    let expected = (start[start.len() - 1] - first).checked_mul(columns).ok_or(Error::TooLarge)?;
    if values.len() != expected {
        return Err(Error::Length { input: Input::Values, expected, got: values.len() });
    }
    check_finite(values, Input::Values, meter)?;
    let mut raw = meter.copied(raw, expected)?;
    let mut c = meter.copied(c, expected)?;
    for s in start.windows(2) {
        let mut factorial = Big::one();
        for i in 0..s[1] - s[0] {
            meter.work(1)?;
            factorial = factorial.times(Big::of(T::real(i.max(1) as f64)));
            for piece in values[(s[0] - first + i) * columns..][..columns].chunks(PIECE) {
                meter.work(piece.len())?;
                raw.extend_from_slice(piece);
                c.extend(piece.iter().map(|v| if i < 2 { Big::of(*v) } else { Big::of(*v).over(factorial) }));
            }
        }
    }
    Ok((raw, c))
}

impl<T: Scalar> Hermite<T> {
    /// Cost: about N^2 steps of two double-double operations for N rows. Multiplicities from 1.
    pub fn new(x: &[T], multiplicities: &[usize], values: &[T], columns: usize, max_bytes: u64, cancel: Cancel) -> Result<Self, Error> {
        Self::make(x, multiplicities, values, columns, None, &mut Meter::new(max_bytes, cancel)?)
    }

    /// What took O(N^2) steps, as numbers to keep elsewhere: for `restore`.
    pub fn save(&self, max_bytes: u64, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let meter = &mut Meter::new(max_bytes, cancel)?;
        let len = (self.nodes.len() + self.w.len()).checked_mul(Big::<T>::NUMBERS).and_then(|k| k.checked_add(2 * self.w.len()));
        let mut out = meter.room(len.ok_or(Error::TooLarge)?)?;
        put(&self.nodes.prod, &mut out, meter)?;
        put(&self.w, &mut out, meter)?;
        for piece in self.wa.chunks(PIECE) {
            meter.work(piece.len())?;
            piece.iter().for_each(|m| out.extend(m.save()));
        }
        Ok(out)
    }

    /// The object with these data and the nodes, multiplicities and weights of the one that gave `saved`, bit for bit, in O(N) steps for
    /// each column. `saved` is believed: only its length and its range are looked at.
    pub fn restore(x: &[T], multiplicities: &[usize], values: &[T], columns: usize, saved: &[f64], max_bytes: u64, cancel: Cancel) -> Result<Self, Error> {
        Self::make(x, multiplicities, values, columns, Some(saved), &mut Meter::new(max_bytes, cancel)?)
    }

    fn make(x: &[T], multiplicities: &[usize], values: &[T], columns: usize, saved: Option<&[f64]>, meter: &mut Meter) -> Result<Self, Error> {
        if multiplicities.len() != x.len() {
            return Err(Error::Length { input: Input::Multiplicities, expected: x.len(), got: multiplicities.len() });
        }
        let rows = count(multiplicities, meter)?;
        if x.is_empty() {
            return Err(Error::Empty);
        }
        // everything is looked at before the O(N^2) work
        check_finite(x, Input::Nodes, meter)?;
        let mut start = meter.room(x.len() + 1)?;
        start.push(0);
        for piece in multiplicities.chunks(PIECE) {
            meter.work(piece.len())?;
            piece.iter().for_each(|s| start.push(start[start.len() - 1] + s));
        }
        let (raw, c) = take(&start, values, columns, &[], &[], meter)?;
        if let Some(saved) = saved {
            let (a, b) = (x.len().saturating_mul(Big::<T>::NUMBERS), rows.saturating_mul(Big::<T>::NUMBERS));
            let expected = a.saturating_add(b).saturating_add(rows.saturating_mul(2));
            if saved.len() != expected {
                return Err(Error::Length { input: Input::Saved, expected, got: saved.len() });
            }
            let nodes = Nodes::rebuild(x, &saved[..a], meter)?;
            let w = get(&saved[a..a + b], rows, rows, meter)?;
            check_finite(&saved[a + b..], Input::Saved, meter)?;
            let mut wa = meter.room(rows)?;
            for piece in saved[a + b..].chunks(2 * PIECE) {
                meter.work(PIECE)?;
                wa.extend(piece.chunks_exact(2).map(|m| Mag::restore(m[0], m[1])));
            }
            return Ok(Hermite { nodes, start, w, wa, raw, c, columns });
        }
        // finds equal nodes
        let nodes = Nodes::build(x, meter)?;
        let mut series = meter.filled(none::<T>(), multiplicities.iter().copied().max().unwrap_or(1))?;
        let (mut w, mut wa) = (meter.room(rows)?, meter.room(rows)?);
        for j in 0..x.len() {
            weights(&nodes.x, &start, j, &mut w, &mut wa, &mut series, meter)?;
        }
        Ok(Hermite { nodes, start, w, wa, raw, c, columns })
    }

    pub fn points(&self) -> &[T] {
        self.nodes.points()
    }

    pub fn multiplicity(&self, node: usize) -> Option<usize> {
        Some(self.start.get(node.checked_add(1)?)? - self.start[node])
    }

    pub fn columns(&self) -> usize {
        self.columns
    }

    /// The data, row after row.
    pub fn values(&self) -> &[T] {
        &self.raw
    }

    pub fn weights(&self, max_bytes: u64, cancel: Cancel) -> Result<HermiteWeights<T>, Error> {
        let meter = &mut Meter::new(max_bytes, cancel)?;
        let rows = self.w.len();
        let (mut mantissas, mut exponents, mut errors) = (meter.room(rows)?, meter.room(rows)?, meter.room(rows)?);
        let f = 1.01 * (4 * rows + 200) as f64 * T::EPS;
        for (w, wa) in self.w.chunks(PIECE).zip(self.wa.chunks(PIECE)) {
            meter.work(w.len())?;
            for (w, wa) in w.iter().zip(wa) {
                let mut e = w.e;
                let (mut m, mut error) = crate::num::narrow(Big { m: w.m, e: 0 }, wa.shifted(-e), f);
                if error == f64::INFINITY {
                    // the terms cancelled, to 0 as a rule, whose exponent says nothing: take the terms'
                    e = wa.exponent();
                    (m, error) = crate::num::narrow(Big { m: w.m, e: w.e - e }, wa.shifted(-e), f);
                }
                mantissas.push(m);
                exponents.push(e);
                errors.push(error);
            }
        }
        Ok(HermiteWeights { mantissas, exponents, errors })
    }

    /// Other data for the same nodes and multiplicities; the weights aren't touched. After an error all is as it was.
    pub fn replace_values(&mut self, values: &[T], columns: usize, max_bytes: u64, cancel: Cancel) -> Result<(), Error> {
        (self.raw, self.c) = take(&self.start, values, columns, &[], &[], &mut Meter::new(max_bytes, cancel)?)?;
        self.columns = columns;
        Ok(())
    }

    /// One more node with `multiplicity` rows of data: about 2 N `multiplicity` steps, and the same bits as a new object with all of
    /// them. After an error all is as it was.
    pub fn add_node(&mut self, x: T, multiplicity: usize, values: &[T], max_bytes: u64, cancel: Cancel) -> Result<(), Error> {
        let meter = &mut Meter::new(max_bytes, cancel)?;
        let n = self.nodes.len();
        let rows = self.w.len();
        if multiplicity == 0 {
            return Err(Error::Multiplicity { node: n });
        }
        let all = rows.checked_add(multiplicity).ok_or(Error::TooLarge)?;
        let nodes = self.nodes.with(x, meter)?;
        let mut start = meter.copied(&self.start, 1)?;
        start.push(all);
        let (raw, c) = take(&start[n..], values, self.columns, &self.raw, &self.c, meter)?;
        let mut w = meter.copied(&self.w, multiplicity)?;
        let mut wa = meter.copied(&self.wa, multiplicity)?;
        let mut scratch = meter.filled(none::<T>(), (0..=n).map(|j| start[j + 1] - start[j]).max().unwrap_or(1))?;
        for j in 0..n {
            let a = start[j]..start[j + 1];
            let series = &mut scratch[..a.len()];
            series.iter_mut().zip(a.clone()).for_each(|(s, row)| *s = (w[row], wa[row]));
            step(&nodes.x, j, n, multiplicity, series, meter)?;
            series.iter().zip(a).for_each(|(s, row)| (w[row], wa[row]) = *s);
        }
        weights(&nodes.x, &start, n, &mut w, &mut wa, &mut scratch, meter)?;
        *self = Hermite { nodes, start, w, wa, raw, c, columns: self.columns };
        Ok(())
    }

    /// p, p', ..., p^(order) at the points, in double-double arithmetic: order 0 evaluates p. At a node, what was given there comes back
    /// as it is, with bound 0. O(N (order + 1)) for each point and column.
    pub fn derivatives(&self, points: &[T], order: usize, max_bytes: u64, cancel: Cancel) -> Result<Derivatives<T>, Error> {
        let meter = &mut Meter::new(max_bytes, cancel)?;
        Problem { nodes: &self.nodes, start: &self.start, w: &self.w, wa: &self.wa, c: &self.c, raw: &self.raw, columns: self.columns }
            .derivatives(points, order, meter)
    }
}

/// Nothing, and its magnitude.
fn none<T: Scalar>() -> (Big<T>, Mag) {
    (Big::zero(), Mag::ZERO)
}

/// Appends the weights of node j (`series` is room for them): the first s_j coefficients of prod_(k != j) (x_j - x_k + z)^(-s_k).
fn weights<T: Scalar>(x: &[T], start: &[usize], j: usize, w: &mut Vec<Big<T>>, wa: &mut Vec<Mag>, series: &mut [(Big<T>, Mag)], meter: &mut Meter) -> Result<(), Error> {
    let series = &mut series[..start[j + 1] - start[j]];
    series.fill(none());
    series[0] = (Big::one(), Mag::ONE);
    for k in (0..x.len()).filter(|k| *k != j) {
        step(x, j, k, start[k + 1] - start[k], series, meter)?;
    }
    for s in series {
        w.push(s.0);
        wa.push(s.1);
    }
    Ok(())
}

/// Divides by (x_j - x_k + z)^s.
fn step<T: Scalar>(x: &[T], j: usize, k: usize, s: usize, series: &mut [(Big<T>, Mag)], meter: &mut Meter) -> Result<(), Error> {
    let d = Big::apart(x[j], T::default(), x[k], T::default());
    let d = (d, d.size());
    for _ in 0..s {
        meter.long(series.len())?;
        divide(series, d);
    }
    Ok(())
}
