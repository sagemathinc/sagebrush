//! Crossover from an exact optimal pair in rational arithmetic (Megiddo's theorem), and the exact value of a basis.
//!
//! The basis is kept through the integer matrix M = D B^-1, D = +-det B. Exchanging slot p for a column with
//! M a = v gives D' = v_p, M'_p = M_p and M'_i = (v_p M_i - v_i M_p) / D, where the division leaves no remainder.

use crate::{Problem, Status};
use sagebrush_bigint::{div_exact, gcd, rational, BigInt, BigRational, Sign};
use std::cmp::Ordering;
use std::fmt;

type Q = BigRational;

/// Bytes counted for a stored integer besides its digits.
const ENTRY: usize = 48;

fn int(v: i64) -> BigInt {
    BigInt::from(v)
}
fn zero() -> Q {
    Q::from_integer(int(0))
}
fn sign(q: &Q) -> Ordering {
    sign_int(q.numer())
}
fn sign_int(v: &BigInt) -> Ordering {
    match v.sign() {
        Sign::Minus => Ordering::Less,
        Sign::NoSign => Ordering::Equal,
        Sign::Plus => Ordering::Greater,
    }
}
fn is_zero(q: &Q) -> bool {
    sign(q) == Ordering::Equal
}
fn times(q: &Q, k: &BigInt) -> Q {
    rational::mul(q, &Q::from_integer(k.clone()))
}
fn sub(a: &Q, b: &Q) -> Q {
    rational::add(a, &-b.clone())
}
fn abs(q: &Q) -> Q {
    if sign(q) == Ordering::Less { -q.clone() } else { q.clone() }
}

/// Why an exact call gave no result. Variables are numbered with the rows after the columns.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExactError {
    Shape(&'static str),
    /// A number with denominator 0.
    ZeroDenominator,
    /// A lower bound above its upper bound.
    Bounds { index: usize },
    IndexOutOfRange { index: usize, limit: usize },
    RepeatedIndex { index: usize },
    /// An estimate of the memory for the numbers that are stored, in bytes, is over the limit.
    TooLarge { bytes: usize, limit: usize },
    /// x or Ax is outside its bounds at this variable.
    NotFeasible { index: usize },
    /// The reduced cost of this variable has a sign that its value doesn't allow.
    NotComplementary { index: usize },
    /// The status names a bound that this variable doesn't have.
    BadStatus { index: usize },
    /// The basic columns are linearly dependent.
    Singular,
    Cancelled,
}

impl fmt::Display for ExactError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        use ExactError::*;
        match self {
            Shape(s) => write!(f, "bad shape: {s}"),
            ZeroDenominator => f.write_str("a number has denominator 0"),
            Bounds { index } => write!(f, "the bounds of variable {index} (rows after columns) admit no value"),
            IndexOutOfRange { index, limit } => write!(f, "index {index} is not below {limit}"),
            RepeatedIndex { index } => write!(f, "index {index} is repeated"),
            TooLarge { bytes, limit } => write!(f, "about {bytes} bytes are needed, over the limit {limit}"),
            NotFeasible { index } => write!(f, "variable {index} (rows after columns) is outside its bounds"),
            NotComplementary { index } => write!(f, "the reduced cost of variable {index} (rows after columns) has a wrong sign"),
            BadStatus { index } => write!(f, "variable {index} (rows after columns) can't have its status"),
            Singular => f.write_str("the basis is singular"),
            Cancelled => f.write_str("cancelled"),
        }
    }
}

impl std::error::Error for ExactError {}

/// A linear program with rational data: minimise c'x subject to rl <= Ax <= ru, l <= x <= u. `None` is no bound.
#[derive(Debug, Clone)]
pub struct ExactProblem {
    m: usize,
    n: usize,
    /// The columns with row i multiplied by `mult[i]`, which makes all entries integers.
    cols: Vec<Vec<(usize, BigInt)>>,
    mult: Vec<BigInt>,
    c: Vec<Q>,
    /// Bounds of the n columns and of s_i = -mult_i (Ax)_i.
    lo: Vec<Option<Q>>,
    up: Vec<Option<Q>>,
}

/// v as a fraction; `None` if it isn't finite.
fn fraction(v: f64) -> Option<Q> {
    if !v.is_finite() {
        return None;
    }
    let bits = v.to_bits();
    let (e, f) = (((bits >> 52) & 0x7ff) as i32, bits & ((1 << 52) - 1));
    let (mant, e) = if e == 0 { (f, -1074) } else { (f | 1 << 52, e - 1075) };
    let mant = if v < 0.0 { -int(mant as i64) } else { int(mant as i64) };
    let power = int(2).pow(e.unsigned_abs());
    Some(if e >= 0 { Q::from_integer(mant * power) } else { Q::new(mant, power) })
}

impl ExactProblem {
    /// Column j of the m x n matrix A has the entries `ptr[j]..ptr[j + 1]` of `row` and `val`, in any order.
    ///
    /// Each row is multiplied by the common denominator of its entries, which can make them long: `limit` bounds an estimate of
    /// their bytes, made before they are computed. `cancel` is polled twice per entry.
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        m: usize, n: usize, ptr: &[usize], row: &[usize], val: &[Q], c: &[Q],
        rl: &[Option<Q>], ru: &[Option<Q>], l: &[Option<Q>], u: &[Option<Q>], limit: usize, cancel: &dyn Fn() -> bool,
    ) -> Result<Self, ExactError> {
        if c.len() != n || l.len() != n || u.len() != n {
            return Err(ExactError::Shape("c, l and u must have length n"));
        }
        if rl.len() != m || ru.len() != m {
            return Err(ExactError::Shape("rl and ru must have length m"));
        }
        if n.checked_add(m).is_none_or(|t| t >= u32::MAX as usize) {
            return Err(ExactError::Shape("too many variables"));
        }
        if ptr.len() != n + 1 || ptr[0] != 0 || ptr[n] != row.len() || row.len() != val.len() || ptr.windows(2).any(|w| w[0] > w[1]) {
            return Err(ExactError::Shape("the column pointers, the rows and the values must agree"));
        }
        let clean = |q: &Q| {
            if sign_int(q.denom()) == Ordering::Equal { Err(ExactError::ZeroDenominator) } else { Ok(Q::new(q.numer().clone(), q.denom().clone())) }
        };
        let val: Vec<Q> = val.iter().map(clean).collect::<Result<_, _>>()?;
        let mut mult = vec![int(1); m];
        let mut last = vec![usize::MAX; m];
        // each entry of a row, its two bounds and the denominator itself can get this many bits more
        let mut uses = vec![3u64; m];
        row.iter().for_each(|&i| if let Some(u) = uses.get_mut(i) { *u += 1 });
        let mut bits = val.iter().fold(0u64, |s, q| s.saturating_add(q.numer().bits()));
        let over = |bits: u64| {
            let bytes = usize::try_from(bits / 8).unwrap_or(usize::MAX).saturating_add(row.len().saturating_mul(ENTRY));
            if bytes > limit { Err(ExactError::TooLarge { bytes, limit }) } else { Ok(()) }
        };
        over(bits)?;
        for j in 0..n {
            for k in ptr[j]..ptr[j + 1] {
                if cancel() {
                    return Err(ExactError::Cancelled);
                }
                let i = row[k];
                if i >= m {
                    return Err(ExactError::IndexOutOfRange { index: i, limit: m });
                }
                if last[i] == j {
                    return Err(ExactError::RepeatedIndex { index: i });
                }
                last[i] = j;
                let d = val[k].denom();
                let old = mult[i].bits();
                mult[i] = div_exact(&mult[i] * d, &gcd(&mult[i], d));
                bits = bits.saturating_add(uses[i].saturating_mul(mult[i].bits() - old));
                over(bits)?;
            }
        }
        let mut cols = Vec::with_capacity(n);
        for j in 0..n {
            let mut col = Vec::new();
            for k in (ptr[j]..ptr[j + 1]).filter(|&k| !is_zero(&val[k])) {
                if cancel() {
                    return Err(ExactError::Cancelled);
                }
                col.push((row[k], val[k].numer() * div_exact(mult[row[k]].clone(), val[k].denom())));
            }
            cols.push(col);
        }
        let bound = |q: &Option<Q>| q.as_ref().map(clean).transpose();
        let turned = |i: usize, q: &Option<Q>| bound(q).map(|q| q.map(|q| -times(&q, &mult[i])));
        let mut lo: Vec<Option<Q>> = l.iter().map(bound).collect::<Result<_, _>>()?;
        let mut up: Vec<Option<Q>> = u.iter().map(bound).collect::<Result<_, _>>()?;
        for i in 0..m {
            lo.push(turned(i, &ru[i])?);
            up.push(turned(i, &rl[i])?);
        }
        if let Some(index) = (0..n + m).find(|&j| matches!((&lo[j], &up[j]), (Some(a), Some(b)) if a > b)) {
            return Err(ExactError::Bounds { index });
        }
        Ok(ExactProblem { m, n, cols, mult, c: c.iter().map(clean).collect::<Result<_, _>>()?, lo, up })
    }

    /// The same program with every double taken as the fraction it is; `limit` and `cancel` as in `new`.
    pub fn from_float(p: &Problem, limit: usize, cancel: &dyn Fn() -> bool) -> Result<Self, ExactError> {
        let (m, n) = (p.rows(), p.cols());
        let (mut ptr, mut row, mut val) = (vec![0], Vec::new(), Vec::new());
        for j in 0..n {
            let (idx, v) = p.a.column(j).unwrap_or((&[], &[]));
            row.extend(idx.iter().map(|&i| i as usize));
            val.extend(v.iter().map(|&v| fraction(v).unwrap_or_else(zero)));
            ptr.push(row.len());
        }
        let list = |v: &[f64]| v.iter().map(|&v| fraction(v)).collect::<Vec<_>>();
        let c: Vec<Q> = p.c.iter().map(|&v| fraction(v).unwrap_or_else(zero)).collect();
        Self::new(m, n, &ptr, &row, &val, &c, &list(&p.rl), &list(&p.ru), &list(&p.l), &list(&p.u), limit, cancel)
    }
    pub fn rows(&self) -> usize {
        self.m
    }
    pub fn cols(&self) -> usize {
        self.n
    }

    /// An estimate of the bytes of M, by Hadamard's bound for the minors of (A, I) in every place, and of the solutions, whose
    /// denominators divide D times those of the bounds, the costs and the given x and y.
    fn bytes(&self, x: &[Q], y: &[Q]) -> usize {
        let mut bits: Vec<u64> = self
            .cols
            .iter()
            .map(|c| c.iter().map(|e| e.1.bits()).max().unwrap_or(0) + (usize::BITS - c.len().leading_zeros()) as u64)
            .collect();
        bits.sort_unstable_by(|a, b| b.cmp(a));
        let bits = bits.iter().take(self.m).fold(0u64, |s, &b| s.saturating_add(b));
        let bytes = |b: u64| usize::try_from(b / 8).unwrap_or(usize::MAX).saturating_add(ENTRY);
        let sum = |v: &mut dyn Iterator<Item = u64>| v.fold(0u64, |s, b| s.saturating_add(b));
        let size = |q: &Option<Q>| q.as_ref().map_or(0, |q| q.numer().bits() + q.denom().bits());
        let both = |q: &Q| q.numer().bits() + q.denom().bits();
        let at = sum(&mut x.iter().map(both)).saturating_add(sum(&mut self.lo.iter().zip(&self.up).map(|(a, b)| size(a).max(size(b)))));
        let mut costs: Vec<u64> = self.c.iter().map(both).collect();
        costs.sort_unstable_by(|a, b| b.cmp(a));
        let price = sum(&mut costs.into_iter().take(self.m)).saturating_add(sum(&mut y.iter().map(both)));
        // numerator and denominator: twice the common denominator, and the value itself
        let long = |s: u64| bytes(bits.saturating_mul(4).saturating_add(s.saturating_mul(2)));
        let vectors = self.m.saturating_mul(long(at)).saturating_add((self.n + self.m).saturating_mul(long(price)));
        self.m.saturating_mul(self.m).saturating_mul(bytes(bits)).saturating_add(if self.m == 0 { 0 } else { vectors })
    }
}

/// An optimal basis found from an exact optimal pair.
#[derive(Debug, Clone, PartialEq)]
pub struct ExactCrossover {
    pub cols: Vec<Status>,
    pub rows: Vec<Status>,
    pub x: Vec<BigRational>,
    /// Ax.
    pub activity: Vec<BigRational>,
    pub y: Vec<BigRational>,
    /// c - A'y.
    pub z: Vec<BigRational>,
    pub objective: BigRational,
    pub primal_pushes: usize,
    pub primal_pivots: usize,
    pub dual_pushes: usize,
    pub dual_pivots: usize,
}

/// The exact solutions that a basis defines.
#[derive(Debug, Clone, PartialEq)]
pub struct ExactVertex {
    pub x: Vec<BigRational>,
    /// Ax.
    pub activity: Vec<BigRational>,
    pub y: Vec<BigRational>,
    /// c - A'y.
    pub z: Vec<BigRational>,
    pub objective: BigRational,
    /// Whether x and Ax are within their bounds.
    pub primal_feasible: bool,
    /// Whether every reduced cost has the sign its status asks for. With `primal_feasible` this proves optimality.
    pub dual_feasible: bool,
}

struct State<'a> {
    p: &'a ExactProblem,
    cancel: &'a dyn Fn() -> bool,
    inv: Vec<Vec<BigInt>>,
    det: BigInt,
    basis: Vec<usize>,
    slot: Vec<Option<usize>>,
    x: Vec<Q>,
    z: Vec<Q>,
}

impl<'a> State<'a> {
    fn new(p: &'a ExactProblem, given: (&[Q], &[Q]), limit: usize, cancel: &'a dyn Fn() -> bool) -> Result<Self, ExactError> {
        let bytes = p.bytes(given.0, given.1);
        if bytes > limit {
            return Err(ExactError::TooLarge { bytes, limit });
        }
        let (m, n) = (p.m, p.n);
        let inv = (0..m).map(|i| (0..m).map(|k| int((i == k) as i64)).collect()).collect();
        let mut slot = vec![None; n];
        slot.extend((0..m).map(Some));
        Ok(State { p, cancel, inv, det: int(1), basis: (n..n + m).collect(), slot, x: Vec::new(), z: Vec::new() })
    }
    fn poll(&self) -> Result<(), ExactError> {
        if (self.cancel)() { Err(ExactError::Cancelled) } else { Ok(()) }
    }
    /// M times column q.
    fn enter(&self, q: usize) -> Result<Vec<BigInt>, ExactError> {
        self.poll()?;
        Ok(match self.p.cols.get(q) {
            None => self.inv.iter().map(|r| r[q - self.p.n].clone()).collect(),
            Some(c) => self
                .inv
                .iter()
                .map(|r| c.iter().fold(int(0), |mut s, (i, v)| {
                    sagebrush_bigint::add_mul_assign(&mut s, &r[*i], v);
                    s
                }))
                .collect(),
        })
    }
    /// Variable q with M a_q = v takes slot p; v_p must not be 0.
    fn replace(&mut self, p: usize, q: usize, v: &[BigInt]) -> Result<(), ExactError> {
        let pivot_row = std::mem::take(&mut self.inv[p]);
        let mut stopped = false;
        for (i, row) in self.inv.iter_mut().enumerate() {
            stopped = stopped || (self.cancel)();
            if i == p || stopped {
                continue;
            }
            for (e, r) in row.iter_mut().zip(&pivot_row) {
                let mut t = &*e * &v[p];
                sagebrush_bigint::sub_mul_assign(&mut t, &v[i], r);
                *e = div_exact(t, &self.det);
            }
        }
        if stopped {
            return Err(ExactError::Cancelled);
        }
        self.inv[p] = pivot_row;
        self.det = v[p].clone();
        self.slot[self.basis[p]] = None;
        self.slot[q] = Some(p);
        self.basis[p] = q;
        Ok(())
    }
    fn at(&self, j: usize, b: &[Option<Q>]) -> bool {
        b[j].as_ref() == Some(&self.x[j])
    }
    fn between(&self, j: usize) -> bool {
        !self.at(j, &self.p.lo) && !self.at(j, &self.p.up)
    }
    fn fixed(&self, j: usize) -> bool {
        self.p.lo[j].is_some() && self.p.lo[j] == self.p.up[j]
    }
    fn is_free(&self, j: usize) -> bool {
        self.p.lo[j].is_none() && self.p.up[j].is_none()
    }
    /// Distance from the nearer bound, and that bound; `None` for a free variable.
    fn nearest(&self, j: usize) -> Option<(Q, &Q)> {
        let below = self.p.lo[j].as_ref().map(|b| (sub(&self.x[j], b), b));
        let above = self.p.up[j].as_ref().map(|b| (sub(b, &self.x[j]), b));
        match (below, above) {
            (Some(a), Some(b)) => Some(if a.0 <= b.0 { a } else { b }),
            (a, b) => a.or(b),
        }
    }

    /// Takes the columns of the list, in its order, that are independent of those taken before.
    fn crash(&mut self, list: &[usize]) -> Result<usize, ExactError> {
        let mut taken = vec![false; self.p.m];
        let mut count = 0;
        for &q in list {
            if count == self.p.m {
                break;
            }
            if let Some(p) = self.slot[q] {
                taken[p] = true;
                count += 1;
                continue;
            }
            let v = self.enter(q)?;
            if let Some(p) = (0..self.p.m).find(|&p| !taken[p] && sign_int(&v[p]) != Ordering::Equal) {
                self.replace(p, q, &v)?;
                taken[p] = true;
                count += 1;
            }
        }
        Ok(count)
    }

    /// z = c - A'y and z = -y for the slacks, with y by the multiplied rows.
    fn price(&mut self, y: &[Q]) -> Result<(), ExactError> {
        self.poll()?;
        self.z = self.p.cols.iter().zip(&self.p.c).map(|(c, cost)| c.iter().fold(cost.clone(), |s, (i, v)| sub(&s, &times(&y[*i], v)))).collect();
        self.z.extend(y.iter().map(|v| -v.clone()));
        Ok(())
    }
    /// The slacks of the first n entries of x.
    fn activity(&mut self) {
        let mut s = vec![zero(); self.p.m];
        for (c, x) in self.p.cols.iter().zip(&self.x) {
            for (i, v) in c {
                s[*i] = sub(&s[*i], &times(x, v));
            }
        }
        self.x.extend(s);
    }

    fn primal_push(&mut self, j: usize) -> Result<bool, ExactError> {
        let v = self.enter(j)?;
        let one = Q::from_integer(int(1));
        let free = self.is_free(j);
        let target = self.nearest(j).map_or_else(zero, |b| b.1.clone());
        let way = sub(&target, &self.x[j]);
        let first = sign(&way) != Ordering::Less;
        let mut best: Option<(Q, usize, bool, bool)> = None;
        for up in if free { vec![first, !first] } else { vec![first] } {
            for (p, a) in v.iter().enumerate() {
                if sign_int(a) == Ordering::Equal {
                    continue;
                }
                let i = self.basis[p];
                // x_i changes by -a / D for each unit of x_j
                let grows = (sign_int(a) != sign_int(&self.det)) == up;
                let Some(b) = (if grows { &self.p.up[i] } else { &self.p.lo[i] }) else { continue };
                let t = abs(&(rational::mul(&sub(b, &self.x[i]), &Q::new(self.det.clone(), a.clone()))));
                if best.as_ref().is_none_or(|b| t < b.0 || (t == b.0 && i < self.basis[b.1])) {
                    best = Some((t, p, grows, up));
                }
            }
            if best.is_some() {
                break;
            }
        }
        let blocked = best.filter(|b| free || b.0 < abs(&way));
        let step = match &blocked {
            Some((t, _, _, up)) => if *up { t.clone() } else { -t.clone() },
            None => way,
        };
        let per = rational::mul(&step, &Q::new(-one.numer().clone(), self.det.clone()));
        for (p, a) in v.iter().enumerate().filter(|e| sign_int(e.1) != Ordering::Equal) {
            let i = self.basis[p];
            self.x[i] = rational::add(&self.x[i], &times(&per, a));
        }
        self.x[j] = rational::add(&self.x[j], &step);
        if let Some((_, p, _, _)) = blocked {
            self.replace(p, j, &v)?;
            return Ok(true);
        }
        Ok(false)
    }

    fn dual_push(&mut self, i: usize) -> Result<bool, ExactError> {
        let Some(p) = self.slot[i] else { return Ok(false) };
        self.poll()?;
        let row = &self.inv[p];
        // D alpha_j for the nonbasic variables
        let alpha: Vec<(usize, BigInt)> = (0..self.p.n + self.p.m)
            .filter(|&j| self.slot[j].is_none())
            .map(|j| match self.p.cols.get(j) {
                None => (j, row[j - self.p.n].clone()),
                Some(c) => (j, c.iter().fold(int(0), |mut s, (k, v)| {
                    sagebrush_bigint::add_mul_assign(&mut s, &row[*k], v);
                    s
                })),
            })
            .filter(|e| sign_int(&e.1) != Ordering::Equal)
            .collect();
        // z_j becomes z_j - t alpha_j with t from 0 to z_i
        let mut best: Option<(Q, usize)> = None;
        let positive = sign(&self.z[i]) == Ordering::Greater;
        for (j, a) in &alpha {
            let falls = (sign_int(a) == sign_int(&self.det)) == positive;
            let blocks = !self.fixed(*j) && if falls { !self.at(*j, &self.p.up) } else { !self.at(*j, &self.p.lo) };
            if blocks {
                let t = abs(&rational::mul(&self.z[*j], &Q::new(self.det.clone(), a.clone())));
                if best.as_ref().is_none_or(|b| t < b.0) {
                    best = Some((t, *j));
                }
            }
        }
        let blocked = best.filter(|b| b.0 < abs(&self.z[i]));
        let step = match &blocked {
            Some((t, _)) => if positive { t.clone() } else { -t.clone() },
            None => self.z[i].clone(),
        };
        let per = rational::mul(&step, &Q::new(int(1), self.det.clone()));
        for (j, a) in &alpha {
            self.z[*j] = sub(&self.z[*j], &times(&per, a));
        }
        self.z[i] = sub(&self.z[i], &step);
        if let Some((_, q)) = blocked {
            let v = self.enter(q)?;
            self.replace(p, q, &v)?;
            return Ok(true);
        }
        Ok(false)
    }

    /// Turns the slacks back into rows: (Ax, y, c'x).
    fn rows(&self) -> (Vec<Q>, Vec<Q>, Q) {
        let n = self.p.n;
        let mult = |i: usize| Q::from_integer(self.p.mult[i].clone());
        let act = (0..self.p.m).map(|i| -(&self.x[n + i] / &mult(i))).collect();
        let y = (0..self.p.m).map(|i| -rational::mul(&self.z[n + i], &mult(i))).collect();
        (act, y, rational::dot(&self.p.c, &self.x[..n]))
    }
}

/// Finds an optimal basis from an exact optimal pair, with at most one pivot for each pushed variable (SPEC.md has the proof).
/// A pair that isn't optimal is refused. `limit` bounds an estimate, in bytes, of the basis inverse and the solutions, made before they are computed.
pub fn crossover_exact(p: &ExactProblem, x: &[BigRational], y: &[BigRational], limit: usize, cancel: &dyn Fn() -> bool) -> Result<ExactCrossover, ExactError> {
    let (m, n) = (p.m, p.n);
    if x.len() != n || y.len() != m {
        return Err(ExactError::Shape("x must have length n and y length m"));
    }
    if x.iter().chain(y).any(|q| sign_int(q.denom()) == Ordering::Equal) {
        return Err(ExactError::ZeroDenominator);
    }
    let clean = |q: &Q| Q::new(q.numer().clone(), q.denom().clone());
    let mut s = State::new(p, (x, y), limit, cancel)?;
    s.poll()?;
    s.x = x.iter().map(clean).collect();
    s.activity();
    let scaled: Vec<Q> = y.iter().zip(&p.mult).map(|(v, k)| &clean(v) / &Q::from_integer(k.clone())).collect();
    s.price(&scaled)?;
    for index in 0..n + m {
        if p.lo[index].as_ref().is_some_and(|b| s.x[index] < *b) || p.up[index].as_ref().is_some_and(|b| s.x[index] > *b) {
            return Err(ExactError::NotFeasible { index });
        }
    }
    for index in 0..n + m {
        let good = match sign(&s.z[index]) {
            Ordering::Equal => true,
            Ordering::Greater => s.at(index, &p.lo),
            Ordering::Less => s.at(index, &p.up),
        };
        if !good {
            return Err(ExactError::NotComplementary { index });
        }
    }
    // the order of preference: free, strictly between by decreasing distance, z = 0, the others by increasing |z|;
    // distances and reduced costs in the units of the given program
    let unit = |j: usize, q: Q, value: bool| match p.mult.get(j.wrapping_sub(n)) {
        None => q,
        Some(k) if value => &q / &Q::from_integer(k.clone()),
        Some(k) => times(&q, k),
    };
    let key = |j: usize| {
        if s.is_free(j) {
            (0, zero())
        } else if !is_zero(&s.z[j]) {
            (3, unit(j, abs(&s.z[j]), false))
        } else if s.between(j) {
            (1, -unit(j, s.nearest(j).map_or_else(zero, |b| b.0), true))
        } else {
            (2, zero())
        }
    };
    let mut keyed: Vec<((u8, Q), usize)> = (0..n + m).map(|j| (key(j), j)).collect();
    keyed.sort();
    let list: Vec<usize> = keyed.iter().map(|e| e.1).collect();
    s.crash(&list)?;
    let mut counts = [0usize; 4];
    // the nearest to a bound first, but free variables before all others
    let mut todo: Vec<usize> = keyed.iter().filter(|e| e.0 .0 == 0).map(|e| e.1).collect();
    let mut rest: Vec<(&Q, usize)> = keyed.iter().filter(|e| e.0 .0 == 1).map(|e| (&e.0 .1, e.1)).collect();
    rest.sort_by(|a, b| b.0.cmp(a.0).then(a.1.cmp(&b.1)));
    todo.extend(rest.iter().map(|e| e.1));
    for j in todo {
        if s.slot[j].is_none() && s.between(j) {
            counts[0] += 1;
            counts[1] += s.primal_push(j)? as usize;
        }
    }
    for &(_, i) in keyed.iter().filter(|e| e.0 .0 == 3) {
        if s.slot[i].is_some() && !is_zero(&s.z[i]) {
            counts[2] += 1;
            counts[3] += s.dual_push(i)? as usize;
        }
    }
    let status = |j: usize| {
        if s.slot[j].is_some() {
            Status::Basic
        } else if s.at(j, &p.lo) {
            Status::Lower
        } else if s.at(j, &p.up) {
            Status::Upper
        } else {
            Status::Free
        }
    };
    let cols = (0..n).map(status).collect();
    let rows = (0..m)
        .map(|i| match status(n + i) {
            Status::Lower if !s.fixed(n + i) => Status::Upper,
            Status::Upper => Status::Lower,
            t => t,
        })
        .collect();
    let (activity, y, objective) = s.rows();
    let (mut x, mut z) = (s.x, s.z);
    x.truncate(n);
    z.truncate(n);
    Ok(ExactCrossover {
        cols, rows, x, activity, y, z, objective,
        primal_pushes: counts[0], primal_pivots: counts[1], dual_pushes: counts[2], dual_pivots: counts[3],
    })
}

/// The exact basic solutions of the basis given by the statuses, and whether they are feasible. `limit` as in `crossover_exact`.
pub fn exact_vertex(p: &ExactProblem, cols: &[Status], rows: &[Status], limit: usize, cancel: &dyn Fn() -> bool) -> Result<ExactVertex, ExactError> {
    let (m, n) = (p.m, p.n);
    if cols.len() != n || rows.len() != m {
        return Err(ExactError::Shape("one status for each column and each row"));
    }
    let status: Vec<Status> = cols.iter().chain(rows).copied().collect();
    let basic: Vec<usize> = (0..n + m).filter(|&j| status[j] == Status::Basic).rev().collect();
    if basic.len() != m {
        return Err(ExactError::Shape("a basis needs as many basic variables as there are rows"));
    }
    let mut s = State::new(p, (&[], &[]), limit, cancel)?;
    s.poll()?;
    for (index, st) in status.iter().enumerate() {
        // the bounds of a row are those of -(Ax)_i
        let (lo, up) = if index < n { (&p.lo, &p.up) } else { (&p.up, &p.lo) };
        s.x.push(match st {
            Status::Basic => zero(),
            Status::Lower => lo[index].clone().ok_or(ExactError::BadStatus { index })?,
            Status::Upper => up[index].clone().ok_or(ExactError::BadStatus { index })?,
            Status::Free if s.is_free(index) => zero(),
            Status::Free => return Err(ExactError::BadStatus { index }),
        });
    }
    // the slacks come first in the list, so that no other column takes their slots
    if s.crash(&basic)? != m {
        return Err(ExactError::Singular);
    }
    let mut rhs = vec![zero(); m];
    for (j, x) in s.x.iter().enumerate().filter(|e| !is_zero(e.1)) {
        match p.cols.get(j) {
            None => rhs[j - n] = sub(&rhs[j - n], x),
            Some(c) => c.iter().for_each(|(i, v)| rhs[*i] = sub(&rhs[*i], &times(x, v))),
        }
    }
    let over = Q::new(int(1), s.det.clone());
    for q in 0..m {
        s.poll()?;
        let v = s.inv[q].iter().zip(&rhs).fold(zero(), |t, (k, r)| rational::add(&t, &times(r, k)));
        s.x[s.basis[q]] = rational::mul(&v, &over);
    }
    let mut y = vec![zero(); m];
    for (q, &j) in s.basis.iter().enumerate().filter(|e| *e.1 < n) {
        s.poll()?;
        for (v, k) in y.iter_mut().zip(&s.inv[q]) {
            *v = rational::add(v, &times(&p.c[j], k));
        }
    }
    y.iter_mut().for_each(|v| *v = rational::mul(v, &over));
    s.price(&y)?;
    let primal_feasible = (0..n + m).all(|j| p.lo[j].as_ref().is_none_or(|b| *b <= s.x[j]) && p.up[j].as_ref().is_none_or(|b| s.x[j] <= *b));
    let dual_feasible = (0..n + m).all(|j| {
        let turned = j >= n;
        match status[j] {
            Status::Basic | Status::Free => is_zero(&s.z[j]),
            _ if s.fixed(j) => true,
            Status::Lower => sign(&s.z[j]) != if turned { Ordering::Greater } else { Ordering::Less },
            Status::Upper => sign(&s.z[j]) != if turned { Ordering::Less } else { Ordering::Greater },
        }
    });
    let (activity, y, objective) = s.rows();
    let (mut x, mut z) = (s.x, s.z);
    x.truncate(n);
    z.truncate(n);
    Ok(ExactVertex { x, activity, y, z, objective, primal_feasible, dual_feasible })
}
