//! The nodes and their weights, the quotients w_j / (x - x_j) with their error, the Lebesgue function, the differentiation matrix.
use crate::closed::Shape;
use crate::meter::{Meter, PIECE};
use crate::num::{pow2, Big, Scalar, Sum, U};
use crate::{check_finite, Cancel, Error, Input};

/// Weights whose exponents lie at most this far apart are also kept as plain numbers.
const FLAT: i64 = 500;
/// Up to so many terms the error of a compensated sum is within the 1 % of `blown`.
const MANY: usize = 1 << 20;
/// Plain arithmetic is used for |x - x_j| and |f_j| from 2^-TAME to 2^TAME.
pub(crate) const TAME: i64 = 200;

/// Distinct nodes and l'(x_j) = prod_{k != j} (x_j - x_k), l the polynomial with these zeros; the weights are w_j = 1 / l'(x_j).
#[derive(Clone, Debug)]
pub struct Nodes<T: Scalar> {
    pub(crate) x: Vec<T>,
    /// The node is x_j + low_j. Empty: all 0. Only the closed forms have low parts.
    pub(crate) low: Vec<T>,
    /// The exact node is within 2^-100 (|x_j| + around) + 2^-1073 of x_j + low_j, if there are low parts.
    pub(crate) around: f64,
    /// The closed form, if it is one.
    shape: Option<Shape>,
    pub(crate) prod: Vec<Big<T>>,
    /// The weights m_j 2^(e_j), and m_j 2^(e_j - top) if the exponents lie close together.
    m: Vec<T>,
    e: Vec<i64>,
    flat: Vec<T>,
    pub(crate) top: i64,
    bottom: i64,
}

/// The weights with one common power of 2: w_j = mantissas[j] * 2^exponent.
#[derive(Clone, Debug, PartialEq)]
pub struct Weights<T> {
    pub mantissas: Vec<T>,
    pub exponent: i64,
}

/// The largest value found of the Lebesgue function sum_j |l_j(x)|.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Lebesgue {
    /// A lower bound of the Lebesgue function at this point, so of the Lebesgue constant of any set with the point in it.
    pub at_least: f64,
    /// The index of the point.
    pub point: usize,
}

/// The differentiation matrix, row after row: p'(x_i) = sum_j entries[i * n + j] f_j.
#[derive(Clone, Debug, PartialEq)]
pub struct Matrix<T> {
    pub n: usize,
    pub entries: Vec<T>,
}

/// A point seen from the nodes.
pub(crate) enum Place {
    Node(usize),
    /// Relative error bounds in units of U: `each` of every quotient, `product` that l(x) has beyond its rounding.
    Between { flat: bool, each: f64, product: f64 },
}

/// The quotients q_j = w_j / (x - x_j), times 2^-top if flat, else q_j 2^(e_j).
pub(crate) struct Quotients<T> {
    pub q: Vec<T>,
    pub e: Vec<i64>,
}

/// If r U bounds the errors relative to the exact numbers, this bounds them relative to the computed ones; 1 % is added for products of
/// errors and for the rounding of the bound itself.
pub(crate) fn blown(r: f64) -> f64 {
    let r = r * U;
    if r < 0.25 {
        1.01 * r / (1.0 - r)
    } else {
        f64::INFINITY
    }
}

impl<T: Scalar> Nodes<T> {
    /// Any order. Cost n (n - 1) double-double products. Every weight is within 1.01 * 2^-53 of its exact value.
    pub fn new(x: &[T], max_bytes: u64, cancel: Cancel) -> Result<Self, Error> {
        Self::build(x, &mut Meter::new(max_bytes, cancel)?)
    }

    pub(crate) fn build(x: &[T], meter: &mut Meter) -> Result<Self, Error> {
        Self::rebuild(x, &[], meter)
    }

    pub(crate) fn rebuild(x: &[T], saved: &[f64], meter: &mut Meter) -> Result<Self, Error> {
        if x.is_empty() {
            return Err(Error::Empty);
        }
        check_finite(x, Input::Nodes, meter)?;
        let x = meter.copied(x, 0)?;
        let known = saved.len().div_ceil(Big::<T>::NUMBERS);
        let mut prod = get(saved, known, x.len(), meter)?;
        if let Some(index) = prod.iter().position(Big::is_zero) {
            return Err(Error::NotFinite { input: Input::Saved, index });
        }
        prod.resize(x.len(), Big::one());
        for k in known.max(1)..x.len() {
            prod[k] = join(&x[..k], &mut prod[..k], x[k], k, meter)?;
        }
        Self::finish(x, Vec::new(), 0.0, None, prod, meter)
    }

    pub(crate) fn finish(x: Vec<T>, low: Vec<T>, around: f64, shape: Option<Shape>, prod: Vec<Big<T>>, meter: &mut Meter) -> Result<Self, Error> {
        let n = x.len();
        let (mut m, mut e) = (meter.room(n)?, meter.room(n)?);
        let (mut top, mut bottom) = (i64::MIN, i64::MAX);
        for piece in prod.chunks(PIECE) {
            meter.work(piece.len())?;
            for p in piece {
                let w = Big::one().over(*p);
                (top, bottom) = (top.max(w.e), bottom.min(w.e));
                m.push(T::narrow(w.m));
                e.push(w.e);
            }
        }
        let mut flat = Vec::new();
        if top - bottom <= FLAT {
            flat = meter.room(n)?;
            for (m, e) in m.chunks(PIECE).zip(e.chunks(PIECE)) {
                meter.work(m.len())?;
                flat.extend(m.iter().zip(e).map(|(m, e)| m.ldexp(e - top)));
            }
        }
        Ok(Nodes { x, low, around, shape, prod, m, e, flat, top, bottom })
    }

    /// One more node, at the end. O(n); the same bits as `new` with all nodes. After an error the nodes are what they were.
    /// Not for nodes from a closed form (`Error::ClosedForm`).
    pub fn add(&mut self, x: T, max_bytes: u64, cancel: Cancel) -> Result<(), Error> {
        *self = self.with(x, &mut Meter::new(max_bytes, cancel)?)?;
        Ok(())
    }

    pub(crate) fn with(&self, new: T, meter: &mut Meter) -> Result<Self, Error> {
        let n = self.x.len();
        if !self.low.is_empty() {
            return Err(Error::ClosedForm);
        }
        if !new.finite() {
            return Err(Error::NotFinite { input: Input::Nodes, index: n });
        }
        let mut x = meter.copied(&self.x, 1)?;
        let mut prod = meter.copied(&self.prod, 1)?;
        let own = join(&x, &mut prod, new, n, meter)?;
        x.push(new);
        prod.push(own);
        Self::finish(x, Vec::new(), 0.0, None, prod, meter)
    }

    /// What took O(n^2) steps, as numbers to keep elsewhere: for `restore`.
    pub fn save(&self, max_bytes: u64, cancel: Cancel) -> Result<Vec<f64>, Error> {
        if !self.low.is_empty() {
            return Err(Error::ClosedForm);
        }
        let meter = &mut Meter::new(max_bytes, cancel)?;
        let mut out = meter.room(self.len().checked_mul(Big::<T>::NUMBERS).ok_or(Error::TooLarge)?)?;
        put(&self.prod, &mut out, meter)?;
        Ok(out)
    }

    /// The object that gave `saved`, bit for bit, in O(n) steps. If that one had only the first of the nodes, the others are added: O(n)
    /// for each, and the bits of `new`. `saved` is believed: only its length and its range are looked at.
    pub fn restore(x: &[T], saved: &[f64], max_bytes: u64, cancel: Cancel) -> Result<Self, Error> {
        Self::rebuild(x, saved, &mut Meter::new(max_bytes, cancel)?)
    }

    pub fn len(&self) -> usize {
        self.x.len()
    }

    /// Never: there is at least one node.
    pub fn is_empty(&self) -> bool {
        self.x.is_empty()
    }

    /// The nodes; for a closed form, the exact ones rounded (SPEC.md, section 3).
    pub fn points(&self) -> &[T] {
        &self.x
    }

    /// w_j = mantissas[j] 2^(exponents[j]), the largest component of every mantissa in [1, 2). There for every set of nodes.
    pub fn scaled_weights(&self) -> (&[T], &[i64]) {
        (&self.m, &self.e)
    }

    /// The weights with one common power of 2: the mantissas' largest components are normal numbers. The largest is in [1, 2), or in
    /// [2^1022, 2^1023) if the weights' exponents lie more than 1022 apart. Each is within 1.01 * 2^-53 of its size of the exact value,
    /// for complex weights plus 2^-1074 (a component can be subnormal). Further apart than 2044: `Error::WeightRange`.
    pub fn weights(&self, max_bytes: u64, cancel: Cancel) -> Result<Weights<T>, Error> {
        let meter = &mut Meter::new(max_bytes, cancel)?;
        let spread = self.top - self.bottom;
        if spread > 2044 {
            return Err(Error::WeightRange { smallest: self.bottom, largest: self.top });
        }
        let exponent = if spread <= 1022 { self.top } else { self.top - 1022 };
        let mut mantissas = meter.room(self.len())?;
        for (m, e) in self.m.chunks(PIECE).zip(self.e.chunks(PIECE)) {
            meter.work(m.len())?;
            mantissas.extend(m.iter().zip(e).map(|(m, e)| m.ldexp(e - exponent)));
        }
        Ok(Weights { mantissas, exponent })
    }

    #[inline]
    pub(crate) fn low(&self, j: usize) -> T {
        self.low.get(j).copied().unwrap_or_default()
    }

    pub(crate) fn room_for_quotients(&self, meter: &mut Meter) -> Result<Quotients<T>, Error> {
        Ok(Quotients { q: meter.filled(T::default(), self.len())?, e: meter.filled(0, self.len())? })
    }

    /// Fills `to`. `plain`: plain numbers may be used if the nodes allow it.
    pub(crate) fn quotients(&self, x: T, plain: bool, to: &mut Quotients<T>, meter: &mut Meter) -> Result<Place, Error> {
        let n = self.len();
        let mut flat = plain && !self.flat.is_empty();
        let closed = !self.low.is_empty();
        if flat {
            let (mut near, mut far) = (f64::INFINITY, 0.0f64);
            for a in (0..n).step_by(PIECE) {
                let b = n.min(a + PIECE);
                meter.work(b - a)?;
                let (xs, ws, qs) = (&self.x[a..b], &self.flat[a..b], &mut to.q[a..b]);
                for (j, ((xj, w), q)) in xs.iter().zip(ws).zip(qs).enumerate() {
                    let mut d = x - *xj;
                    if closed && d != T::default() {
                        d = d - self.low[a + j];
                    }
                    let s = d.big();
                    near = near.min(s);
                    far = far.max(s);
                    *q = w.over(d);
                }
            }
            flat = near >= pow2(-TAME) && far <= pow2(TAME);
        }
        if !flat {
            for a in (0..n).step_by(PIECE) {
                let b = n.min(a + PIECE);
                meter.work(b - a)?;
                for j in a..b {
                    if x == self.x[j] {
                        return Ok(Place::Node(j));
                    }
                    let d = Big::apart(x, T::default(), self.x[j], self.low(j));
                    to.q[j] = self.m[j].over(T::narrow(d.m));
                    to.e[j] = self.e[j] - d.e;
                }
            }
        }
        let (mut each, mut product) = (3.01 + T::OVER - 1.0, 0.0);
        if n > MANY {
            // the sums' own error, g^2 for g = n U / (1 - n U), as if it were the quotients'
            each += 1.01 * n as f64 * n as f64 * U;
        }
        if closed {
            // the difference has 3 U instead of 1, and the node itself is known to 2^-100 = 2^-47 U
            let (mut worst, mut sum) = (0.0f64, 0.0);
            for a in (0..n).step_by(PIECE) {
                let b = n.min(a + PIECE);
                meter.work(b - a)?;
                for j in a..b {
                    let r = self.blur(j) / (x - self.x[j] - self.low[j]).size();
                    worst = worst.max(r);
                    sum += r;
                }
            }
            each += 2.0 + worst / U;
            product = sum / U;
        }
        Ok(Place::Between { flat, each, product })
    }

    /// How far the exact node may be from x_j + low_j. A node far smaller than the interval has its low part among the subnormal numbers,
    /// which adds an absolute error; a node 0 without `around` and the ends of equispaced nodes are exact. (The first or last
    /// Chebyshev point of the first kind isn't exact and can be nearly 0, but `size` has the middle in it and stays above 2^-950 then.
    /// Those of the second kind are the ends, exact; a single node is the middle, exact where `size` is below 2^-950.)
    pub(crate) fn blur(&self, j: usize) -> f64 {
        if self.low.is_empty() {
            return 0.0;
        }
        let size = self.x[j].size() + self.around;
        if size == 0.0 || size >= pow2(-950) || j == 0 || j + 1 == self.x.len() {
            // (2^-100 has room for it when it is small beside that)
            pow2(-100) * size
        } else {
            pow2(-100) * size + pow2(-1022) * pow2(-51)
        }
    }

    /// l(x) = prod (x - x_j) in double-double arithmetic, x no node.
    pub(crate) fn product(&self, x: T, meter: &mut Meter) -> Result<Big<T>, Error> {
        let mut l = Big::one();
        for a in (0..self.len()).step_by(PIECE) {
            let b = self.len().min(a + PIECE);
            meter.work(b - a)?;
            for j in a..b {
                l = l.times(Big::apart(x, T::default(), self.x[j], self.low(j)));
            }
        }
        Ok(l)
    }

    /// The largest value of the Lebesgue function at these points: O(n) for each. What it says: SPEC.md, section 5.
    pub fn lebesgue(&self, points: &[T], max_bytes: u64, cancel: Cancel) -> Result<Lebesgue, Error> {
        let meter = &mut Meter::new(max_bytes, cancel)?;
        if points.is_empty() {
            return Err(Error::Empty);
        }
        check_finite(points, Input::Points, meter)?;
        let mut to = self.room_for_quotients(meter)?;
        let mut best = Lebesgue { at_least: 1.0, point: 0 };
        for (point, x) in points.iter().enumerate() {
            meter.work(1)?;
            if let Place::Between { flat, each, product } = self.quotients(*x, true, &mut to, meter)? {
                let l = self.product(*x, meter)?;
                let (sum, e) = if flat { (plain_sum(&to.q, |_| T::ONE, meter)?, self.top) } else { scaled_sum(&to, |_| T::ONE, meter)? };
                let size = T::narrow(l.m).size() * sum.total();
                let at_least = lower(size, e + l.e, each + product);
                if at_least > best.at_least {
                    best = Lebesgue { at_least, point };
                }
            }
        }
        Ok(best)
    }

    /// The differentiation matrix. Off the diagonal w_j / (w_i (x_i - x_j)), each within 1.01 * 2^-53 of its size plus 2^-1074 of its
    /// exact value; on it minus the sum of the rest of the row (SPEC.md, section 6). For a closed form the exact nodes count, however
    /// narrow the interval. O(n^2) time and memory.
    pub fn matrix(&self, max_bytes: u64, cancel: Cancel) -> Result<Matrix<T>, Error> {
        let meter = &mut Meter::new(max_bytes, cancel)?;
        let n = self.len();
        let mut entries: Vec<T> = meter.room(n.checked_mul(n).ok_or(Error::TooLarge)?)?;
        let sines = self.shape.map_or(Ok(Vec::new()), |s| s.sines(n, meter))?;
        for i in 0..n {
            let start = entries.len();
            let mut top = i64::MIN;
            for a in (0..n).step_by(PIECE) {
                let b = n.min(a + PIECE);
                meter.work(b - a)?;
                for j in a..b {
                    if j == i {
                        entries.push(T::default());
                        continue;
                    }
                    let d = match &self.shape {
                        Some(shape) => {
                            let d = shape.gap(n, &sines, i, j);
                            Big { m: T::real_wide(d.m), e: d.e }
                        }
                        None => Big::apart(self.x[i], T::default(), self.x[j], T::default()),
                    };
                    let v = self.prod[i].over(self.prod[j].times(d));
                    let r = T::narrow(v.m).ldexp(v.e);
                    if !r.finite() {
                        return Err(Error::MatrixRange { row: i, column: j });
                    }
                    top = top.max(v.e);
                    entries.push(r);
                }
            }
            if n > 1 {
                let mut sum = Sum::default();
                for piece in entries[start..].chunks(PIECE) {
                    meter.work(piece.len())?;
                    // the plain entries, so that the row's sum is as near to 0 as can be
                    piece.iter().for_each(|r| sum.push(r.ldexp(-top)));
                }
                let d = (-sum.end()).ldexp(top);
                if !d.finite() {
                    return Err(Error::MatrixRange { row: i, column: i });
                }
                entries[start + i] = d;
            }
        }
        Ok(Matrix { n, entries })
    }
}

/// Appends numbers in the form `get` reads.
pub(crate) fn put<T: Scalar>(from: &[Big<T>], out: &mut Vec<f64>, meter: &mut Meter) -> Result<(), Error> {
    for piece in from.chunks(PIECE) {
        meter.work(piece.len())?;
        piece.iter().for_each(|b| b.save(out));
    }
    Ok(())
}

/// `n` numbers that `put` wrote, with room for `all`.
pub(crate) fn get<T: Scalar>(from: &[f64], n: usize, all: usize, meter: &mut Meter) -> Result<Vec<Big<T>>, Error> {
    let expected = n.min(all).checked_mul(Big::<T>::NUMBERS).ok_or(Error::TooLarge)?;
    if from.len() != expected {
        return Err(Error::Length { input: Input::Saved, expected, got: from.len() });
    }
    check_finite(from, Input::Saved, meter)?;
    let mut out = meter.room(all)?;
    for piece in from.chunks(PIECE * Big::<T>::NUMBERS) {
        meter.work(PIECE)?;
        out.extend(piece.chunks_exact(Big::<T>::NUMBERS).map(Big::restore));
    }
    Ok(out)
}

/// size 2^e, lowered by its relative error of `r` U and some more, and at least 1: the Lebesgue function is never below 1.
pub(crate) fn lower(size: f64, e: i64, r: f64) -> f64 {
    // lowered before the scaling, which can overflow
    let v = crate::num::ldexp(size * (1.0 - 2.0 * blown(r + 8.0)), e);
    // an infinite value is not a bound that binary64 can hold; minus infinity says nothing
    if v > 1.0 {
        v.min(f64::MAX)
    } else {
        1.0
    }
}

/// Multiplies prod_j by x_j - new for the nodes there are, and gives prod_j (new - x_j).
fn join<T: Scalar>(x: &[T], prod: &mut [Big<T>], new: T, index: usize, meter: &mut Meter) -> Result<Big<T>, Error> {
    let mut own = Big::one();
    for (k, (x, prod)) in x.chunks(PIECE).zip(prod.chunks_mut(PIECE)).enumerate() {
        meter.work(x.len())?;
        for (j, (x, p)) in x.iter().zip(prod).enumerate() {
            let d = Big::apart(new, T::default(), *x, T::default());
            if d.is_zero() {
                return Err(Error::EqualNodes { first: k * PIECE + j, second: index });
            }
            own = own.times(d);
            *p = p.times(d.minus());
        }
    }
    Ok(own)
}

/// sum_j q_j f(j).
pub(crate) fn plain_sum<T: Scalar>(q: &[T], f: impl Fn(usize) -> T, meter: &mut Meter) -> Result<Sum<T>, Error> {
    let mut sum = Sum::default();
    for (k, piece) in q.chunks(PIECE).enumerate() {
        meter.work(piece.len())?;
        for (j, q) in piece.iter().enumerate() {
            sum.push(*q * f(k * PIECE + j));
        }
    }
    Ok(sum)
}

/// The same with exponents kept apart: the sum is times 2^(the second value). Terms below 2^-1074 of the largest are dropped.
pub(crate) fn scaled_sum<T: Scalar>(q: &Quotients<T>, f: impl Fn(usize) -> T, meter: &mut Meter) -> Result<(Sum<T>, i64), Error> {
    let part = |j: usize| {
        let v = f(j);
        if v == T::default() {
            return (v, i64::MIN);
        }
        let k = crate::num::exponent(v.big());
        (v.ldexp(-k), q.e[j] + k)
    };
    let mut top = i64::MIN;
    let n = q.q.len();
    for a in (0..n).step_by(PIECE) {
        let b = n.min(a + PIECE);
        meter.work(b - a)?;
        top = (a..b).fold(top, |t, j| t.max(part(j).1));
    }
    let mut sum = Sum::default();
    if top == i64::MIN {
        return Ok((sum, 0));
    }
    for a in (0..n).step_by(PIECE) {
        let b = n.min(a + PIECE);
        meter.work(b - a)?;
        for j in a..b {
            let (v, e) = part(j);
            if e != i64::MIN {
                sum.push((q.q[j] * v).ldexp(e - top));
            }
        }
    }
    Ok((sum, top))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Family;
    use int_barycentric_check as check;

    /// Every quotient w_j / (x - x_j) of a closed form is within the error stated for it, next to a node too. -w_j / (x - x_j) is the
    /// weight of x_j among the nodes and x.
    #[test]
    fn quotients_of_closed_forms() {
        let mut most = 0f64;
        for (kind, family) in [Family::ChebyshevFirst, Family::ChebyshevSecond, Family::Equispaced].into_iter().enumerate() {
            let (n, a, b) = (23, -1.0, 1.7);
            let nodes = Nodes::family(family, n, a, b, u64::MAX, &mut || false).unwrap();
            for j in 1..n - 1 {
                for x in [nodes.x[j].next_up(), nodes.x[j].next_down(), nodes.x[j] + 1e-9] {
                    let go = &mut || false;
                    let meter = &mut Meter::new(u64::MAX, go).unwrap();
                    let mut to = nodes.room_for_quotients(meter).unwrap();
                    let Place::Between { each, .. } = nodes.quotients(x, false, &mut to, meter).unwrap() else { panic!() };
                    let exact = check::family(kind as u8, n, a, b);
                    let with_x = |prec| exact(prec).into_iter().chain(check::exact(&[[x, 0.0]])(prec)).collect();
                    let q: Vec<check::Z> = to.q.iter().map(|q| [-q, 0.0]).chain([[0.0; 2]]).collect();
                    // for x itself nothing is promised
                    let bounds: Vec<f64> = to.q.iter().map(|q| q.abs() * blown(each)).chain([f64::INFINITY]).collect();
                    to.e.push(0);
                    let r = check::check_weights(&with_x, &vec![1; n + 1], &q, &to.e, &bounds).unwrap();
                    assert_eq!((r.proved, r.unknown), (n, 1));
                    most = most.max(r.share * each);
                    // the errors met stay below 3.01 units; the proof (SPEC.md, section 4) needs 5.01 and the node's uncertainty
                    let needed = 5.01 + nodes.blur(j) / (x - nodes.x[j] - nodes.low[j]).abs() / U;
                    assert!(each >= needed * (1.0 - 1e-12), "{each} {needed}");
                }
            }
        }
        assert!(most > 1.5, "{most}");
    }

    /// l(x) is within the error stated for it (`product`, and its rounding) on intervals so narrow that the nodes' uncertainty adds up to
    /// many units. 1 / l(x) is the weight of x among the nodes and x.
    #[test]
    fn product_of_closed_forms() {
        let mut most = 0f64;
        for (kind, family) in [Family::ChebyshevFirst, Family::ChebyshevSecond, Family::Equispaced].into_iter().enumerate() {
            for i in 0..400 {
                let (n, a) = (3 + i % 8, 1.0 + i as f64 / 401.0);
                let b = a + (4 + i % 37) as f64 * 2.0 * U;
                let Ok(nodes) = Nodes::family(family, n, a, b, u64::MAX, &mut || false) else { continue };
                for x in [a - 2.0 * U, a + 2.0 * U, a + 8.0 * U, b - 2.0 * U, b + 2.0 * U].into_iter().filter(|x| !nodes.x.contains(x)) {
                    let go = &mut || false;
                    let meter = &mut Meter::new(u64::MAX, go).unwrap();
                    let mut to = nodes.room_for_quotients(meter).unwrap();
                    let Place::Between { product, .. } = nodes.quotients(x, false, &mut to, meter).unwrap() else { panic!() };
                    let own = Big::one().over(nodes.product(x, meter).unwrap());
                    let exact = check::family(kind as u8, n, a, b);
                    let with_x = |prec| exact(prec).into_iter().chain(check::exact(&[[x, 0.0]])(prec)).collect();
                    let mut w = vec![[0.0; 2]; n + 1];
                    let mut e = vec![0; n + 1];
                    let mut bounds = vec![f64::INFINITY; n + 1];
                    (w[n], e[n]) = ([f64::narrow(own.m), 0.0], own.e);
                    bounds[n] = w[n][0].abs() * blown(product + 1.01);
                    let r = check::check_weights(&with_x, &vec![1; n + 1], &w, &e, &bounds).unwrap();
                    most = most.max(r.share * (product + 1.01));
                }
            }
        }
        // units of U that were needed: more than the rounding has
        assert!(most > 1.5, "{most}");
    }

    /// Just below 2^1024 a lower bound must not become the largest number, which can be above the true value.
    #[test]
    fn lowered_before_it_overflows() {
        let two = |k: i64| pow2(k);
        assert_eq!(lower(1.0, 1024, 0.0), two(1023) * (2.0 * (1.0 - 2.0 * blown(8.0))));
        assert_eq!((lower(1.0, 1025, 0.0), lower(1.5, 1024, 5.0), lower(1.0, 1022, f64::INFINITY)), (f64::MAX, f64::MAX, 1.0));
        // nodes 0 and 1, x = 2^1023: |x| + |x - 1| = 2^1024 - 1 is above every binary64 number, and the bound below it
        let nodes = Nodes::new(&[0.0, 1.0], u64::MAX, &mut || false).unwrap();
        assert!(nodes.lebesgue(&[two(1023)], u64::MAX, &mut || false).unwrap().at_least < f64::MAX);
    }

    /// Past 2^20 nodes the sums' error goes into every bound: for 2^23 it is 1.01 * 2^-7 units. (Made without the O(n^2) products, which
    /// don't matter here.)
    #[test]
    fn more_than_a_million_nodes() {
        let each = |n: usize| {
            let go = &mut || false;
            let meter = &mut Meter::new(u64::MAX, go).unwrap();
            let x = (0..n).map(|j| j as f64).collect();
            let mut nodes = Nodes::finish(x, Vec::new(), 0.0, None, vec![Big::one(); n], meter).unwrap();
            if n == MANY {
                nodes.add(-1.0, u64::MAX, &mut || false).unwrap();
                assert_eq!(nodes.len(), MANY + 1);
                return 0.0;
            }
            let mut to = nodes.room_for_quotients(meter).unwrap();
            let Place::Between { each, .. } = nodes.quotients(0.5, true, &mut to, meter).unwrap() else { panic!() };
            each
        };
        each(MANY);
        assert_eq!((each(100), each(1 << 23)), (3.01, 3.01 + 1.01 * pow2(-7)));
    }
}
