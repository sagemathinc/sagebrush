//! The interpolant of plain values: first and second form with a bound for every value.
use crate::meter::{Meter, PIECE};
use crate::nodes::{blown, lower, plain_sum, scaled_sum, Nodes, Place, TAME};
use crate::num::{exponent, round, Big, Scalar, U};
use crate::taylor::Problem;
use crate::{check_finite, Cancel, Derivatives, Error, Evaluation, Form, Input};

/// The polynomial of degree < n through n nodes, `columns` polynomials at once.
#[derive(Clone, Debug)]
pub struct Lagrange<T: Scalar> {
    nodes: Nodes<T>,
    values: Vec<T>,
    columns: usize,
    /// All values are 0 or between 2^-TAME and 2^TAME.
    tame: bool,
}

/// Checks the shape and the entries, copies them and looks at their range.
fn take<T: Scalar>(values: &[T], columns: usize, n: usize, before: &[T], meter: &mut Meter) -> Result<(Vec<T>, bool), Error> {
    if columns == 0 {
        return Err(Error::Empty);
    }
    let expected = n.checked_mul(columns).ok_or(Error::TooLarge)?;
    if values.len() != expected {
        return Err(Error::Length { input: Input::Values, expected, got: values.len() });
    }
    check_finite(values, Input::Values, meter)?;
    let mut all = meter.copied(before, expected)?;
    let mut tame = true;
    for piece in values.chunks(PIECE) {
        meter.work(piece.len())?;
        tame &= piece.iter().all(|v| v.big() == 0.0 || exponent(v.big()).abs() < TAME);
        all.extend_from_slice(piece);
    }
    Ok((all, tame))
}

impl<T: Scalar> Lagrange<T> {
    /// `values`: `columns` numbers for each node, row after row.
    pub fn new(nodes: Nodes<T>, values: &[T], columns: usize, max_bytes: u64, cancel: Cancel) -> Result<Self, Error> {
        let (values, tame) = take(values, columns, nodes.len(), &[], &mut Meter::new(max_bytes, cancel)?)?;
        Ok(Lagrange { nodes, values, columns, tame })
    }

    pub fn nodes(&self) -> &Nodes<T> {
        &self.nodes
    }

    pub fn values(&self) -> &[T] {
        &self.values
    }

    pub fn columns(&self) -> usize {
        self.columns
    }

    /// Other values, perhaps with another number of columns; the nodes and weights aren't touched. After an error all is as it was.
    pub fn replace_values(&mut self, values: &[T], columns: usize, max_bytes: u64, cancel: Cancel) -> Result<(), Error> {
        (self.values, self.tame) = take(values, columns, self.nodes.len(), &[], &mut Meter::new(max_bytes, cancel)?)?;
        self.columns = columns;
        Ok(())
    }

    /// One more node with its row of values. O(n), and the same bits as a new object with all of them. After an error all is as it was.
    pub fn add_node(&mut self, x: T, row: &[T], max_bytes: u64, cancel: Cancel) -> Result<(), Error> {
        let meter = &mut Meter::new(max_bytes, cancel)?;
        let (values, tame) = take(row, self.columns, 1, &self.values, meter)?;
        self.nodes = self.nodes.with(x, meter)?;
        self.values = values;
        self.tame &= tame;
        Ok(())
    }

    /// p at the points: O(n) for each point and column. A point equal to a node gives the node's values, with bound 0.
    pub fn evaluate(&self, points: &[T], form: Form, max_bytes: u64, cancel: Cancel) -> Result<Evaluation<T>, Error> {
        let meter = &mut Meter::new(max_bytes, cancel)?;
        check_finite(points, Input::Points, meter)?;
        let cols = self.columns;
        let size = points.len().checked_mul(cols).ok_or(Error::TooLarge)?;
        let mut values = meter.room(size)?;
        let mut bounds = meter.room(size)?;
        let mut lebesgue = meter.room(points.len())?;
        let mut suspect = 0;
        let mut to = self.nodes.room_for_quotients(meter)?;
        for x in points {
            meter.work(1)?;
            let (flat, each, product) = match self.nodes.quotients(*x, self.tame, &mut to, meter)? {
                Place::Node(j) => {
                    for piece in self.values[j * cols..][..cols].chunks(PIECE) {
                        meter.work(piece.len())?;
                        values.extend_from_slice(piece);
                        bounds.resize(bounds.len() + piece.len(), 0.0);
                    }
                    lebesgue.push(1.0);
                    continue;
                }
                Place::Between { flat, each, product } => (flat, each, product),
            };
            let top = self.nodes.top;
            let (ones, ones_e) = if flat { (plain_sum(&to.q, |_| T::ONE, meter)?, top) } else { scaled_sum(&to, |_| T::ONE, meter)? };
            let l = if form == Form::First { Some(self.nodes.product(*x, meter)?) } else { None };
            // the second form's denominator, its largest component in [1, 2), and its error bound
            let d = Big::of(ones.end());
            let (dm, de) = (T::narrow(d.m), d.e);
            let d_err = crate::num::ldexp(ones.sizes, -de) * blown(each) + dm.size() * blown(1.0);
            let d_least = dm.size() * (1.0 - 8.0 * U) - d_err;
            lebesgue.push(match &l {
                Some(l) => lower(T::narrow(l.m).size() * ones.total(), ones_e + l.e, each + product),
                None if d.is_zero() || d_err.is_infinite() => 1.0,
                None => lower(crate::num::ldexp(ones.total(), -de) / (dm.size() + d_err), 0, each),
            });
            for c in 0..cols {
                meter.work(1)?;
                let f = |j: usize| self.values[j * cols + c];
                let (s, e) = if flat { (plain_sum(&to.q, f, meter)?, top) } else { scaled_sum(&to, f, meter)? };
                if s.sizes == 0.0 {
                    // all values are 0
                    values.push(T::default());
                    bounds.push(0.0);
                    continue;
                }
                let s_err = s.sizes * blown(each + T::TIMES);
                let (v, bound, at) = match &l {
                    Some(l) => {
                        let lm = T::narrow(l.m);
                        let v = s.end() * lm;
                        (v, lm.size() * s_err + v.size() * blown(2.02 + T::TIMES + product), e + l.e)
                    }
                    None => {
                        let s_err = s_err + s.end().size() * blown(1.0);
                        if d.is_zero() || d_least <= 0.0 {
                            suspect += 1;
                        }
                        // both parts near 1, so that nothing overflows; de counts from 2^(ones_e)
                        let k = exponent(s.sizes);
                        let v = s.end().ldexp(-k).over(dm);
                        let (own, theirs) = (v.size() * d_err, crate::num::ldexp(s_err, -k));
                        if d_least > 0.0 {
                            suspect += (own > 8.0 * theirs) as usize;
                            (v, 1.01 * (own + theirs) / d_least + v.size() * blown(T::OVER), e + k - ones_e - de)
                        } else {
                            (v, f64::INFINITY, e + k - ones_e - de)
                        }
                    }
                };
                let (v, b) = round(v, bound, at);
                values.push(v);
                bounds.push(b);
            }
        }
        Ok(Evaluation { columns: cols, values, bounds, lebesgue, suspect })
    }

    /// p, p', ..., p^(order) at the points, in double-double arithmetic: O(n order) for each point and column. At a node p is the value
    /// given there, with bound 0.
    pub fn derivatives(&self, points: &[T], order: usize, max_bytes: u64, cancel: Cancel) -> Result<Derivatives<T>, Error> {
        let meter = &mut Meter::new(max_bytes, cancel)?;
        let n = self.nodes.len();
        let mut start = meter.room(n + 1)?;
        let (mut w, mut wa) = (meter.room(n)?, meter.room(n)?);
        for a in (0..n).step_by(PIECE) {
            let b = n.min(a + PIECE);
            meter.work(b - a)?;
            for j in a..b {
                start.push(j);
                let v = Big::one().over(self.nodes.prod[j]);
                w.push(v);
                wa.push(v.size());
            }
        }
        start.push(n);
        let mut c = meter.room(self.values.len())?;
        for piece in self.values.chunks(PIECE) {
            meter.work(piece.len())?;
            c.extend(piece.iter().map(|v| Big::of(*v)));
        }
        Problem { nodes: &self.nodes, start: &start, w: &w, wa: &wa, c: &c, raw: &self.values, columns: self.columns }.derivatives(points, order, meter)
    }
}
