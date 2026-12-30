//! The checked problem with a factored basis: values, prices, rows and columns of the simplex tableau, ratio tests.

use crate::lu::{Lu, Stop};
use crate::model::{Basis, Error, Ext, Lp, Options, Side, Status, Var};
use crate::num::Num;
use std::cmp::Ordering;

pub const NONE: usize = usize::MAX;

/// Everything that does not change with the basis. Variables 0..n are columns, n..n+m rows.
pub struct Problem<'a, T> {
    pub n: usize,
    pub m: usize,
    pub lp: Lp<T>,
    pub lo: Vec<Option<T>>,
    pub up: Vec<Option<T>>,
    pub opts: Options,
    pub stop: Stop<'a>,
}

/// A basis with its factors.
#[derive(Clone, Debug)]
pub struct State<T> {
    pub st: Vec<Status>,
    /// variable at each position, and position of each basic variable
    pub head: Vec<usize>,
    pub pos: Vec<usize>,
    pub lu: Lu<T>,
}

/// What is known of the accuracy of a computed f64 (exact types: nothing is needed).
#[derive(Clone, Copy, Debug)]
pub struct Size {
    /// the rounding error is about this times the rounding unit
    pub scale: f64,
    /// how large a contribution of the smallest term is that went into the value; infinite if there is no term
    pub least: f64,
}

impl Size {
    pub const NONE: Size = Size { scale: 0.0, least: f64::INFINITY };

    /// The size of a sum or difference of two numbers.
    pub fn with(self, o: Size) -> Size {
        Size { scale: self.scale.max(o.scale), least: self.least.min(o.least) }
    }

    /// The size after subtracting this given number.
    pub fn with_number(self, x: f64) -> Size {
        self.with(Size { scale: x, least: if x > 0.0 { x } else { f64::INFINITY } })
    }

    pub fn times(self, x: f64) -> Size {
        if x == 0.0 {
            return Size::NONE;
        }
        Size { scale: self.scale * x, least: self.least * x }
    }

    /// Below this a value is rounding noise.
    pub fn is_noise(self, x: f64) -> bool {
        x <= NOISE * self.scale
    }

    /// Can the value have lost one of its terms in the rounding errors? Then a zero says nothing.
    fn hides_a_term(self) -> bool {
        !self.scale.is_finite() || NOISE * self.scale >= LOST * self.least
    }
}

/// The estimated rounding error of a double-double result for a scale of 1, with a margin (the unit is 2^-106 = 1.2e-32).
const NOISE: f64 = 1e-30;
/// A term counts as lost if the rounding error is above this part of it.
const LOST: f64 = 1e-20;
/// Largest rounding error of a value that is not zero, as a part of it; and of an entry of the tableau.
const BLUR: f64 = 1e-12;
const RATE_BLUR: f64 = 1e-18;
/// Entries below this part of the largest one are not used in ratio tests.
const TINY: f64 = 1e-11;
/// Two places closer together than this (relative) count as one; if they differ by more than `EQUAL`, with a mark.
const TIE: f64 = 1e-12;
const EQUAL: f64 = 1e-24;

/// A value whose sign was decided, and whether the decision is doubtful (f64 only).
pub fn snap<T: Num>(x: T, size: Size, tol: f64) -> (T, bool) {
    if T::EXACT {
        return (x, false);
    }
    if x.mag() > tol * size.scale && !size.is_noise(x.mag()) {
        let doubt = NOISE * size.scale > BLUR * x.mag();
        return (x, doubt);
    }
    (T::zero(), !size.is_noise(x.mag()) || size.hides_a_term())
}

/// Is a slack, or a price counted from its right side, negative by more than rounding noise? (f64 only; whatever the
/// tolerance is.)
pub fn negative<T: Num>(x: &T, size: Size) -> bool {
    !T::EXACT && x.sgn() < 0 && !size.is_noise(x.mag())
}

/// A computed result: noise becomes zero; and the doubt.
pub fn settle<T: Num>(x: T, size: Size) -> (T, bool) {
    snap(x, size, 0.0)
}

/// Numbers so large or so small that products of a few of them may leave the range in which double-double is accurate.
pub fn extreme<T: Num>(x: &T) -> bool {
    !T::EXACT && !x.is_zero() && !(1e-60..=1e60).contains(&x.mag())
}

/// One condition of a ratio test: it holds as long as t * rate <= slack (rate > 0, slack >= 0).
pub struct Cond<T> {
    pub var: usize,
    pub slack: T,
    pub rate: T,
}

#[derive(Clone, Debug)]
pub struct Hit<T> {
    pub t: T,
    pub var: usize,
}

/// Is a smaller than b? For f64 by more than a relative 1e-12; the flag says that they differ by less, but do differ.
pub fn before<T: Num>(a: &T, b: &T) -> (bool, bool) {
    if a.compare(b) != Ordering::Less {
        return (false, !T::EXACT && a != b && tied(a, b) == (true, true));
    }
    let (tie, doubt) = tied(a, b);
    (!tie, doubt)
}

/// f64 only: do two places that count as one differ by more than rounding noise?
pub fn apart<T: Num>(a: &T, b: &T) -> bool {
    !T::EXACT && b.sub(a).mag() > NOISE * b.mag()
}

/// Do two places count as one, and is that doubtful?
fn tied<T: Num>(a: &T, b: &T) -> (bool, bool) {
    if T::EXACT {
        return (a == b, false);
    }
    let gap = b.sub(a).mag();
    let tie = gap <= TIE * b.mag();
    (tie, tie && gap > EQUAL * b.mag())
}

/// The first condition to fail, smallest index on ties; and the doubt flag.
pub fn ratio<T: Num>(conds: &[Cond<T>], largest: f64) -> Result<(Option<Hit<T>>, bool), Error> {
    let used = |c: &Cond<T>| T::EXACT || c.rate.mag() > TINY * largest;
    let mut best: Option<Hit<T>> = None;
    let mut skipped: Option<T> = None;
    for c in conds {
        let t = c.slack.div(&c.rate);
        if !used(c) {
            if skipped.as_ref().is_none_or(|s| t.compare(s) == Ordering::Less) {
                skipped = Some(t);
            }
            continue;
        }
        if !t.is_finite() {
            return Err(Error::Overflow);
        }
        let better = match &best {
            None => true,
            Some(h) => match t.compare(&h.t) {
                Ordering::Less => true,
                Ordering::Equal => c.var < h.var,
                Ordering::Greater => false,
            },
        };
        if better {
            best = Some(Hit { t, var: c.var });
        }
    }
    let mut doubt = false;
    if let (false, Some(h)) = (T::EXACT, &mut best) {
        // equal up to rounding: the smallest index, as in exact arithmetic
        for c in conds.iter().filter(|c| used(c)) {
            let (tie, open) = tied(&c.slack.div(&c.rate), &h.t);
            if tie {
                h.var = h.var.min(c.var);
                // a small pivot
                doubt |= open || c.rate.mag() < 1e-7 * largest;
            }
        }
    }
    if let Some(s) = &skipped {
        // rounding can put it behind the one used although both places are the same
        doubt |= best.as_ref().is_none_or(|h| s.compare(&h.t) != Ordering::Greater || tied(s, &h.t).0);
    }
    Ok((best, doubt))
}

pub fn largest<T: Num>(v: &[T]) -> f64 {
    if T::EXACT {
        1.0
    } else {
        v.iter().fold(0.0, |a, x| a.max(x.mag()))
    }
}

/// A number between one and two times the given size; sign and factor depend on i in no regular way, so that the terms
/// of a sum do not cancel by the structure of the data (with equal factors small integers do).
fn signed<T: Num>(i: usize, size: f64) -> T {
    let h = (i as u64 ^ 0x5bd1_e995).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    let factor = 1.0 + (h >> 32) as f64 / 4_294_967_296.0;
    T::noise(if (h ^ (h >> 29)) & 1 == 0 { size * factor } else { -size * factor })
}

/// The size of a number, infinite for zero: for minima over the nonzero ones.
fn nonzero<T: Num>(x: &T) -> f64 {
    if x.is_zero() {
        f64::INFINITY
    } else {
        x.mag()
    }
}

fn all_finite<T: Num>(v: &[T]) -> Result<(), Error> {
    if T::EXACT || v.iter().all(T::is_finite) {
        Ok(())
    } else {
        Err(Error::Overflow)
    }
}

fn bounds<T: Num>(v: &[Ext<T>], w: &[Ext<T>], var: impl Fn(usize) -> Var, lo: &mut Vec<Option<T>>, up: &mut Vec<Option<T>>) -> Result<(), Error> {
    for (i, (a, b)) in v.iter().zip(w).enumerate() {
        let bad = Err(Error::BadBounds(var(i)));
        let a = match a {
            Ext::NegInf => None,
            Ext::Fin(x) if x.is_finite() => Some(x.clone()),
            Ext::Fin(_) => return Err(Error::BadNumber),
            Ext::PosInf => return bad,
        };
        let b = match b {
            Ext::PosInf => None,
            Ext::Fin(x) if x.is_finite() => Some(x.clone()),
            Ext::Fin(_) => return Err(Error::BadNumber),
            Ext::NegInf => return bad,
        };
        if let (Some(a), Some(b)) = (&a, &b) {
            if a.compare(b) == Ordering::Greater {
                return bad;
            }
        }
        lo.push(a);
        up.push(b);
    }
    Ok(())
}

impl<'a, T: Num> Problem<'a, T> {
    pub fn new(lp: Lp<T>, opts: Options, stop: Stop<'a>) -> Result<Problem<'a, T>, Error> {
        let (n, m) = (lp.c.len(), lp.rows);
        if ![opts.primal_tol, opts.dual_tol].iter().all(|t| (0.0..1.0).contains(t)) {
            return Err(Error::BadRequest("a tolerance is not in [0, 1)"));
        }
        if lp.rl.len() != m || lp.ru.len() != m {
            return Err(Error::Dimension("rl and ru need one entry per row"));
        }
        if lp.l.len() != n || lp.u.len() != n {
            return Err(Error::Dimension("l and u need one entry per column"));
        }
        let nnz = lp.idx.len();
        if lp.ptr.len() != n + 1 || lp.val.len() != nnz || lp.ptr.first() != Some(&0) || lp.ptr.last() != Some(&nnz) {
            return Err(Error::Dimension("the column pointers do not fit the entries"));
        }
        if lp.ptr.windows(2).any(|w| w[0] > w[1]) {
            return Err(Error::Dimension("the column pointers do not fit the entries"));
        }
        let mut seen = vec![NONE; m];
        for j in 0..n {
            for &i in &lp.idx[lp.ptr[j]..lp.ptr[j + 1]] {
                if i >= m || seen[i] == j {
                    return Err(Error::BadIndex);
                }
                seen[i] = j;
            }
        }
        if !lp.c.iter().chain(&lp.val).all(T::is_finite) {
            return Err(Error::BadNumber);
        }
        let (mut lo, mut up) = (Vec::with_capacity(n + m), Vec::with_capacity(n + m));
        bounds(&lp.l, &lp.u, Var::Col, &mut lo, &mut up)?;
        bounds(&lp.rl, &lp.ru, Var::Row, &mut lo, &mut up)?;
        Ok(Problem { n, m, lp, lo, up, opts, stop })
    }

    pub fn var(&self, k: usize) -> Var {
        if k < self.n {
            Var::Col(k)
        } else {
            Var::Row(k - self.n)
        }
    }

    pub fn index(&self, v: Var) -> Result<usize, Error> {
        match v {
            Var::Col(j) if j < self.n => Ok(j),
            Var::Row(i) if i < self.m => Ok(self.n + i),
            _ => Err(Error::BadIndex),
        }
    }

    /// Is there a number of extreme size in the data?
    pub fn extreme(&self) -> bool {
        self.lp.c.iter().chain(&self.lp.val).chain(self.lo.iter().chain(&self.up).flatten()).any(extreme)
    }

    pub fn total(&self) -> usize {
        self.n + self.m
    }

    /// f64 only: has the price v the wrong sign for the status of the nonbasic variable k, by more than noise?
    pub fn wrong_price(&self, s: &State<T>, k: usize, v: &T, size: Size) -> bool {
        match s.st[k] {
            Status::Basic => false,
            Status::Lower => negative(v, size),
            Status::Upper => negative(&v.neg(), size),
            Status::Free => negative(v, size) || negative(&v.neg(), size),
        }
    }

    pub fn fixed(&self, k: usize) -> bool {
        matches!((&self.lo[k], &self.up[k]), (Some(a), Some(b)) if a == b)
    }

    pub fn check(&self) -> Result<(), Error> {
        if (self.stop)() {
            Err(Error::Cancelled)
        } else {
            Ok(())
        }
    }

    /// Column k of [A, -I] as (row, value).
    fn column(&self, k: usize) -> Vec<(usize, T)> {
        if k < self.n {
            let r = self.lp.ptr[k]..self.lp.ptr[k + 1];
            self.lp.idx[r.clone()].iter().copied().zip(self.lp.val[r].iter().cloned()).filter(|e| !e.1.is_zero()).collect()
        } else {
            vec![(k - self.n, T::one().neg())]
        }
    }

    pub fn factor(&self, head: &[usize]) -> Result<Lu<T>, Error> {
        let cols: Vec<_> = head.iter().map(|&k| self.column(k)).collect();
        Lu::new(self.m, &cols, self.opts.max_fill, self.stop)
    }

    pub fn state(&self, basis: &Basis) -> Result<State<T>, Error> {
        if basis.cols.len() != self.n || basis.rows.len() != self.m {
            return Err(Error::Dimension("the basis needs one status per column and per row"));
        }
        let st: Vec<Status> = basis.cols.iter().chain(&basis.rows).copied().collect();
        let mut head = vec![];
        let mut pos = vec![NONE; st.len()];
        for (k, s) in st.iter().enumerate() {
            let ok = match s {
                Status::Basic => {
                    pos[k] = head.len();
                    head.push(k);
                    true
                }
                Status::Lower => self.lo[k].is_some(),
                Status::Upper => self.up[k].is_some(),
                Status::Free => self.lo[k].is_none() && self.up[k].is_none(),
            };
            if !ok {
                return Err(Error::BadStatus(self.var(k)));
            }
        }
        if head.len() != self.m {
            return Err(Error::BasisSize { basic: head.len(), rows: self.m });
        }
        let lu = self.factor(&head)?;
        Ok(State { st, head, pos, lu })
    }

    /// B^-1 times column k: w with z_B = const - w z_k, indexed by positions; and doubt.
    pub fn ftran(&self, s: &State<T>, k: usize) -> Result<(Vec<T>, bool), Error> {
        let (z, sizes) = self.values(s, |q| if q == k { T::one() } else { T::zero() })?;
        let doubt = self.blurred(s, true, &z, &sizes);
        Ok((s.head.iter().map(|&i| z[i].neg()).collect(), doubt))
    }

    /// Row of the tableau at position r: z_head[r] = const - sum over nonbasic k of alpha_k z_k; zero for basic k. It is
    /// the change of the reduced costs when the cost of that basic variable falls by one. And doubt.
    pub fn row(&self, s: &State<T>, r: usize) -> Result<(Vec<T>, bool), Error> {
        let (alpha, sizes) = self.prices(s, |k| if k == s.head[r] { T::one().neg() } else { T::zero() })?;
        let doubt = self.blurred(s, false, &alpha, &sizes);
        Ok((alpha, doubt))
    }

    /// f64 only: are entries of the tableau that matter in a ratio test too inaccurate, or zeros that may have lost a term?
    fn blurred(&self, s: &State<T>, basic: bool, v: &[T], sizes: &[Size]) -> bool {
        let own = || (0..self.total()).filter(|&k| (s.st[k] == Status::Basic) == basic);
        if T::EXACT {
            return false;
        }
        let top = own().fold(0.0, |a: f64, k| a.max(v[k].mag()));
        own().any(|k| {
            let x = v[k].mag();
            if x > TINY * top {
                NOISE * sizes[k].scale > RATE_BLUR * x
            } else {
                // a small one is looked at by the ratio test
                x == 0.0 && sizes[k].hides_a_term()
            }
        })
    }

    /// All values (or rates), given those of the nonbasic variables; and for f64 the size of each basic one. Its scale
    /// is found by solving once more with a right-hand side of the size of the terms in each equation, those inside the
    /// LU solve included, and mixed signs. Its `least` is the change that shifts one of its equations by the smallest
    /// term there. Values that are only rounding noise are returned as zero.
    pub fn values(&self, s: &State<T>, nonbasic: impl Fn(usize) -> T) -> Result<(Vec<T>, Vec<Size>), Error> {
        self.check()?;
        let mut z = vec![T::zero(); self.total()];
        let mut a = vec![T::zero(); self.m];
        for k in 0..self.total() {
            if s.st[k] == Status::Basic {
                continue;
            }
            let v = nonbasic(k);
            if !v.is_zero() {
                if k < self.n {
                    for e in self.lp.ptr[k]..self.lp.ptr[k + 1] {
                        let i = self.lp.idx[e];
                        a[i] = a[i].sub_mul(&self.lp.val[e], &v);
                    }
                } else {
                    a[k - self.n] = a[k - self.n].add(&v);
                }
                z[k] = v;
            }
        }
        let mut size = vec![0f64; if T::EXACT { 0 } else { self.m }];
        let x = s.lu.ftran(a, if T::EXACT { None } else { Some(&mut size) });
        all_finite(&x)?;
        for (x, &k) in x.into_iter().zip(&s.head) {
            z[k] = x;
        }
        let mut sizes = vec![Size::NONE; self.total()];
        if !T::EXACT {
            self.check()?;
            size.iter_mut().zip(&z[self.n..]).for_each(|(g, x)| *g = g.max(x.mag()));
            for (k, zk) in z[..self.n].iter().enumerate().filter(|e| !e.1.is_zero()) {
                for e in self.lp.ptr[k]..self.lp.ptr[k + 1] {
                    let i = self.lp.idx[e];
                    size[i] = size[i].max(self.lp.val[e].mag() * zk.mag());
                }
            }
            let probe = s.lu.ftran(size.into_iter().enumerate().map(|(i, v)| signed(i, v)).collect(), None);
            all_finite(&probe)?;
            for (x, &k) in probe.iter().zip(&s.head) {
                sizes[k].scale = x.mag().max(z[k].mag());
                if sizes[k].is_noise(z[k].mag()) {
                    z[k] = T::zero();
                }
            }
            // the smallest term of each equation
            let mut least: Vec<f64> = z[self.n..].iter().map(nonzero).collect();
            for (k, zk) in z[..self.n].iter().enumerate().filter(|e| !e.1.is_zero()) {
                for (i, a) in self.entries(k) {
                    least[i] = least[i].min(a * zk.mag());
                }
            }
            for &k in &s.head {
                sizes[k].least = if k < self.n {
                    self.entries(k).fold(f64::INFINITY, |v, (i, a)| v.min(least[i] / a))
                } else {
                    least[k - self.n]
                };
            }
        }
        Ok((z, sizes))
    }

    /// The nonzero entries of column k < n of A as (row, size); f64 only.
    fn entries(&self, k: usize) -> impl Iterator<Item = (usize, f64)> + '_ {
        let r = self.lp.ptr[k]..self.lp.ptr[k + 1];
        self.lp.idx[r.clone()].iter().copied().zip(self.lp.val[r].iter().map(T::mag)).filter(|e| e.1 > 0.0)
    }

    /// Reduced costs of all variables for the given costs, and their sizes as in `values`; noise is returned as zero.
    pub fn prices(&self, s: &State<T>, cost: impl Fn(usize) -> T) -> Result<(Vec<T>, Vec<Size>), Error> {
        self.check()?;
        let cb: Vec<T> = s.head.iter().map(|&k| cost(k)).collect();
        let zero = cb.iter().all(T::is_zero);
        let mut size = vec![0f64; if T::EXACT { 0 } else { self.m }];
        let mut y = if zero {
            vec![T::zero(); self.m]
        } else {
            s.lu.btran(cb, if T::EXACT { None } else { Some(&mut size) })
        };
        all_finite(&y)?;
        // the largest term in the equation of a basic variable or in the reduced cost of a nonbasic one
        let largest_term = |k: usize| {
            let own = cost(k).mag();
            if k < self.n {
                (self.lp.ptr[k]..self.lp.ptr[k + 1]).fold(own, |a, e| a.max(self.lp.val[e].mag() * y[self.lp.idx[e]].mag()))
            } else {
                own.max(y[k - self.n].mag())
            }
        };
        let probe = if T::EXACT || zero {
            vec![]
        } else {
            self.check()?;
            let v = s.lu.btran(s.head.iter().zip(size).map(|(&k, g)| signed(k, g.max(largest_term(k)))).collect(), None);
            all_finite(&v)?;
            v
        };
        self.check()?;
        let mut d = vec![T::zero(); self.total()];
        let mut sizes = vec![Size::NONE; self.total()];
        for k in 0..self.total() {
            if s.st[k] == Status::Basic {
                continue;
            }
            d[k] = self.minus_product(cost(k), &y, k);
            if !T::EXACT {
                sizes[k].scale = largest_term(k);
                if !probe.is_empty() {
                    sizes[k].scale = sizes[k].scale.max(self.minus_product(T::zero(), &probe, k).mag());
                }
            }
        }
        all_finite(&d)?;
        if !T::EXACT {
            for (y, p) in y.iter_mut().zip(&probe) {
                if (Size { scale: y.mag().max(p.mag()), ..Size::NONE }).is_noise(y.mag()) {
                    *y = T::zero();
                }
            }
            // the smallest term of each reduced cost, and what a multiplier has to change by to make up for one
            let mut least = vec![f64::INFINITY; self.m];
            for k in 0..self.n {
                let terms = self.entries(k).filter(|(i, _)| !y[*i].is_zero());
                let v = terms.fold(nonzero(&cost(k)), |v, (i, a)| v.min(a * y[i].mag()));
                sizes[k].least = v;
                self.entries(k).for_each(|(i, a)| least[i] = least[i].min(v / a));
            }
            for (i, v) in least.into_iter().enumerate() {
                sizes[self.n + i].least = v.min(nonzero(&cost(self.n + i)));
            }
            for (d, g) in d.iter_mut().zip(&sizes) {
                if g.is_noise(d.mag()) {
                    *d = T::zero();
                }
            }
        }
        Ok((d, sizes))
    }

    /// v - y' (column k of [A, -I])
    fn minus_product(&self, mut v: T, y: &[T], k: usize) -> T {
        if k >= self.n {
            return v.add(&y[k - self.n]);
        }
        for e in self.lp.ptr[k]..self.lp.ptr[k + 1] {
            let yi = &y[self.lp.idx[e]];
            if !yi.is_zero() {
                v = v.sub_mul(yi, &self.lp.val[e]);
            }
        }
        v
    }

    /// f64 only: may the rounding error of some basic value (or nonbasic price) matter? True if it is above 1e-12 of the
    /// value, or for a zero, if it could hide a term.
    pub fn unsure(&self, s: &State<T>, basic: bool, v: &[T], sizes: &[Size]) -> bool {
        let tol = if basic { self.opts.primal_tol } else { self.opts.dual_tol };
        !T::EXACT && (0..self.total()).any(|k| (s.st[k] == Status::Basic) == basic && snap(v[k].clone(), sizes[k], tol).1)
    }

    /// The sum of c_j z_j over the columns, with its size.
    pub fn dot(&self, c: &[T], z: &[T], zs: &[Size]) -> Result<(T, Size), Error> {
        let mut f = T::zero();
        let mut size = Size::NONE;
        for ((c, x), g) in c.iter().zip(&z[..self.n]).zip(zs) {
            let term = c.mul(x);
            if !T::EXACT && !c.is_zero() {
                size = size.with_number(term.mag());
                size.scale = size.scale.max(c.mag() * g.scale);
            }
            f = f.add(&term);
        }
        if f.is_finite() {
            Ok((f, size))
        } else {
            Err(Error::Overflow)
        }
    }

    /// Exchange: k enters, the variable at position r leaves with the given status; w = `ftran(k)`.
    pub fn pivot(&self, s: &mut State<T>, k: usize, r: usize, w: &[T], leaves: Status) -> Result<(), Error> {
        let out = s.head[r];
        s.st[out] = leaves;
        s.pos[out] = NONE;
        s.st[k] = Status::Basic;
        s.pos[k] = r;
        s.head[r] = k;
        if !s.lu.update(r, w) {
            s.lu = self.factor(&s.head)?;
        }
        Ok(())
    }

    /// Primal step: nonbasic k moves in direction `up`. Slacks are the distances of z_B to its bounds.
    /// Returns the step (`None`: no limit), the leaving variable (`k` itself: it reaches its other bound), whether
    /// the variable leaves at its upper bound, and doubt.
    pub fn primal_step(&self, s: &State<T>, k: usize, up: bool, w: &[T], z: &[T], sizes: &[Size]) -> Result<(Option<Hit<T>>, bool, bool), Error> {
        let mut conds = vec![];
        let mut doubt = false;
        for (p, wp) in w.iter().enumerate() {
            if wp.is_zero() {
                continue;
            }
            let i = s.head[p];
            let falls = (wp.sgn() > 0) == up;
            if let Some((slack, d)) = self.gap(i, falls, z, sizes) {
                doubt |= d;
                conds.push(Cond { var: i, slack, rate: if wp.sgn() > 0 { wp.clone() } else { wp.neg() } });
            }
        }
        let (mut hit, d) = ratio(&conds, largest(w))?;
        doubt |= d;
        if let (Some(a), Some(b)) = (&self.lo[k], &self.up[k]) {
            let t = b.sub(a);
            let (first, open) = hit.as_ref().map_or((false, false), |h| before(&h.t, &t));
            doubt |= open;
            if !first {
                hit = Some(Hit { t, var: k });
            }
        }
        let at_upper = match &hit {
            Some(h) if h.var == k => up,
            Some(h) => (w[s.pos[h.var]].sgn() > 0) != up,
            None => false,
        };
        Ok((hit, at_upper, doubt))
    }

    /// Distance of basic i to its lower (or upper) bound, zero if within the tolerance; `None` if there is no bound.
    pub fn gap(&self, i: usize, lower: bool, z: &[T], sizes: &[Size]) -> Option<(T, bool)> {
        let b = if lower { &self.lo[i] } else { &self.up[i] };
        let b = b.as_ref()?;
        let g = if lower { z[i].sub(b) } else { b.sub(&z[i]) };
        let (g, d) = snap(g, sizes[i].with_number(b.mag_if_inexact()), self.opts.primal_tol);
        if g.sgn() < 0 {
            return Some((T::zero(), true));
        }
        Some((g, d))
    }

    /// Dual step: the basic variable of the row `alpha` has to rise (or fall) to its bound. Which nonbasic variable
    /// takes its place, with |step| of the reduced costs. `None`: no variable can move it that way.
    pub fn dual_step(&self, s: &State<T>, alpha: &[T], rise: bool, d: &[T], fixed: impl Fn(usize) -> bool) -> Result<(Option<Hit<T>>, bool), Error> {
        let mut conds = vec![];
        for (k, a) in alpha.iter().enumerate() {
            // z_r changes by -alpha_k per unit of z_k
            let helps = match s.st[k] {
                Status::Basic => false,
                Status::Free => !a.is_zero(),
                _ if fixed(k) => false,
                Status::Lower => a.sgn() == if rise { -1 } else { 1 },
                Status::Upper => a.sgn() == if rise { 1 } else { -1 },
            };
            if helps {
                let abs = |x: &T| if x.sgn() < 0 { x.neg() } else { x.clone() };
                let slack = if s.st[k] == Status::Free { T::zero() } else { abs(&d[k]) };
                conds.push(Cond { var: k, slack, rate: abs(a) });
            }
        }
        ratio(&conds, largest(alpha))
    }

    /// Checks optimality; snaps values and prices that are zero within the tolerance.
    pub fn validate(&self, s: &State<T>, z: &mut [T], zs: &[Size], d: &mut [T], ds: &[Size]) -> Result<bool, Error> {
        let mut doubt = self.unsure(s, true, z, zs) || self.unsure(s, false, d, ds);
        for k in 0..self.total() {
            if s.st[k] == Status::Basic {
                for (b, side) in [(&self.lo[k], Side::Lower), (&self.up[k], Side::Upper)] {
                    let Some(b) = b else { continue };
                    let g = if side == Side::Lower { z[k].sub(b) } else { b.sub(&z[k]) };
                    let (g, du) = snap(g, zs[k].with_number(b.mag_if_inexact()), self.opts.primal_tol);
                    doubt |= du;
                    if g.sgn() < 0 {
                        return Err(Error::PrimalInfeasible(self.var(k), side));
                    }
                    if g.is_zero() {
                        z[k] = b.clone();
                    }
                }
            }
        }
        for k in 0..self.total() {
            if s.st[k] != Status::Basic {
                let (v, du) = snap(d[k].clone(), ds[k], self.opts.dual_tol);
                doubt |= du;
                let bad = match s.st[k] {
                    _ if self.fixed(k) => false,
                    Status::Lower => v.sgn() < 0,
                    Status::Upper => v.sgn() > 0,
                    _ => !v.is_zero(),
                };
                if bad {
                    return Err(Error::DualInfeasible(self.var(k)));
                }
                d[k] = v;
            }
        }
        Ok(doubt)
    }
}

/// Sizes are needed only for the tolerances of the inexact types.
pub trait MagIfInexact {
    fn mag_if_inexact(&self) -> f64;
}

impl<T: Num> MagIfInexact for T {
    fn mag_if_inexact(&self) -> f64 {
        if T::EXACT {
            0.0
        } else {
            self.mag()
        }
    }
}

/// Fixed numbers on both sides of every threshold of SPEC.md, section 5.
#[cfg(test)]
mod tests {
    use super::*;
    use crate::num::{Dd, Scalar};

    fn dd(x: f64) -> Dd {
        x.up()
    }

    #[test]
    fn a_value_is_taken_as_zero_by_its_size() {
        let size = |scale, least| Size { scale, least };
        let run = |x: f64, s, tol| {
            let (v, doubt) = snap(dd(x), s, tol);
            (f64::down(&v), doubt)
        };
        let far = f64::INFINITY;
        // the tolerance, relative to the scale
        assert_eq!(run(2e-6, size(1e3, far), 1e-9), (2e-6, false));
        assert_eq!(run(-5e-7, size(1e3, far), 1e-9), (0.0, true));
        // noise: 1e-30 of the scale; without a mark
        assert_eq!(run(2e-30, size(1.0, far), 1e-9), (0.0, true));
        assert_eq!(run(5e-31, size(1.0, far), 1e-9), (0.0, false));
        // a rounding error above 1e-12 of the value
        assert_eq!(run(2e-18, size(1.0, far), 0.0), (2e-18, false));
        assert_eq!(run(5e-19, size(1.0, far), 0.0), (5e-19, true));
        // a zero can hide a term below 1e-10 of the scale
        assert_eq!(run(0.0, size(1.0, 2e-10), 1e-9), (0.0, false));
        assert_eq!(run(0.0, size(1.0, 5e-11), 1e-9), (0.0, true));
        assert_eq!(settle(dd(3.0), size(4.0, 1.0)), (dd(3.0), false));
    }

    /// The limit is 1e-30 of the scale, not the tolerance.
    #[test]
    fn a_violated_condition() {
        let size = |scale| Size { scale, least: f64::INFINITY };
        assert_eq!([-2e-30, -5e-31, 2e-30].map(|x| negative(&dd(x), size(1.0))), [true, false, false]);
        assert!(!negative(&crate::num::Rat::int(-1), size(0.0)));
        // prices -1, 1 and 1e-31 for the statuses: >= 0 at `Lower`, <= 0 at `Upper`, 0 if `Free`
        let ends = |a: &[Ext<f64>; 3]| a.to_vec();
        let (l, u) = (ends(&[Ext::Fin(0.0), Ext::NegInf, Ext::NegInf]), ends(&[Ext::PosInf, Ext::Fin(0.0), Ext::PosInf]));
        let p = Problem::new(Lp::dense(vec![0.0; 3], &[], vec![], vec![], l, u).unwrap().up(), Options::default(), &|| false).unwrap();
        let s = p.state(&Basis { cols: vec![Status::Lower, Status::Upper, Status::Free], rows: vec![] }).unwrap();
        let wrong = |k| [-1.0, 1.0, 1e-31].map(|v| p.wrong_price(&s, k, &dd(v), size(1.0)));
        assert_eq!([wrong(0), wrong(1), wrong(2)], [[true, false, false], [false, true, false], [true, true, false]]);
    }

    #[test]
    fn sizes_of_sums_and_products() {
        let parts = |s: Size| (s.scale, s.least);
        let a = Size { scale: 5.0, least: 2.0 };
        assert_eq!(parts(a.with(Size { scale: 7.0, least: 3.0 })), (7.0, 2.0));
        assert_eq!(parts(a.with_number(1.0)), (5.0, 1.0));
        assert_eq!(parts(a.with_number(0.0)), (5.0, 2.0));
        assert_eq!(parts(a.times(3.0)), (15.0, 6.0));
        assert_eq!(parts(a.times(0.0)), (0.0, f64::INFINITY));
    }

    #[test]
    fn places_that_count_as_one() {
        let run = |a: f64, b: Dd| before(&dd(a), &b);
        assert_eq!(run(1.0, dd(1.0 + 2e-12)), (true, false));
        assert_eq!(run(1.0, dd(1.0 + 5e-13)), (false, true));
        assert_eq!(run(1.0 + 5e-13, dd(1.0)), (false, true));
        assert_eq!(run(1.0, dd(1.0).add(&dd(2e-24))), (false, true));
        assert_eq!(run(1.0, dd(1.0).add(&dd(5e-25))), (false, false));
        assert_eq!(run(2.0, dd(1.0)), (false, false));
        assert_eq!([2e-30, 5e-31, -2e-30].map(|e| apart(&dd(4.0), &dd(4.0).add(&dd(4.0 * e)))), [true, false, true]);
    }

    #[test]
    fn the_first_condition_to_fail() {
        let run = |v: &[(usize, f64, f64)], largest: f64| {
            let conds: Vec<_> = v.iter().map(|&(var, slack, rate)| Cond { var, slack: dd(slack), rate: dd(rate) }).collect();
            let (hit, doubt) = ratio(&conds, largest).unwrap();
            (hit.map(|h| (f64::down(&h.t), h.var)), doubt)
        };
        assert_eq!(run(&[(4, 6.0, 2.0), (7, 5.0, 2.0), (9, 1.0, 0.1)], 2.0), (Some((2.5, 7)), false));
        // ties by smallest index, with a mark if they are not exact
        assert_eq!(run(&[(4, 6.0, 2.0), (3, 3.0, 1.0)], 2.0), (Some((3.0, 3)), false));
        assert_eq!(run(&[(3, 3.0 + 1e-12, 1.0), (4, 6.0, 2.0)], 2.0), (Some((3.0, 3)), true));
        // entries below 1e-11 of the largest are left out, with a mark if they would have come first
        assert_eq!(run(&[(1, 0.0, 5e-12), (2, 3.0, 1.0)], 1.0), (Some((3.0, 2)), true));
        assert_eq!(run(&[(1, 1.0, 5e-12), (2, 3.0, 1.0)], 1.0), (Some((3.0, 2)), false));
        // also if rounding puts them just behind: 3 (1 + 5e-13) counts as 3, 3 (1 + 2e-12) does not
        assert_eq!(run(&[(1, 1.5e-11 * (1.0 + 5e-13), 5e-12), (2, 3.0, 1.0)], 1.0), (Some((3.0, 2)), true));
        assert_eq!(run(&[(1, 1.5e-11 * (1.0 + 2e-12), 5e-12), (2, 3.0, 1.0)], 1.0), (Some((3.0, 2)), false));
        assert_eq!(run(&[(1, 0.0, 2e-11), (2, 3.0, 1.0)], 1.0), (Some((0.0, 1)), true));
        // a blocking entry below 1e-7 of the largest is marked
        assert_eq!(run(&[(1, 0.0, 5e-8)], 1.0), (Some((0.0, 1)), true));
        assert_eq!(run(&[(1, 0.0, 2e-7)], 1.0), (Some((0.0, 1)), false));
    }

    /// x = (1, 1, 0) solves 2 x0 + x1 + 3 x2 = 3, 4 x0 + 5 x1 + 7 x2 = 9; y = (1, 1) belongs to the costs 6, 6 of x0 and x1, and
    /// the price of x2 is 20 - 3 - 7. The terms of each equation are read off by hand.
    #[test]
    fn sizes_of_values_and_prices() {
        let a = [vec![2.0, 1.0, 3.0], vec![4.0, 5.0, 7.0]];
        let side = |v: &[f64]| v.iter().map(|x| Ext::Fin(*x)).collect::<Vec<_>>();
        let lp = Lp::dense(vec![6.0, 6.0, 20.0], &a, side(&[3.0, 9.0]), vec![Ext::PosInf; 2], side(&[0.0; 3]), vec![Ext::PosInf; 3]).unwrap();
        let p = Problem::new(lp.up(), Options::default(), &|| false).unwrap();
        let s = p.state(&Basis { cols: vec![Status::Basic, Status::Basic, Status::Lower], rows: vec![Status::Lower; 2] }).unwrap();
        let near = |v: &[f64], w: &[f64]| assert!(v.iter().zip(w).all(|(v, w)| (v - w).abs() < 1e-14), "{v:?} {w:?}");
        let get = |v: &[Dd]| v.iter().map(f64::down).collect::<Vec<_>>();
        let (z, zs) = p.values(&s, |k| p.at(&s, k)).unwrap();
        near(&get(&z), &[1.0, 1.0, 0.0, 3.0, 9.0]);
        // smallest terms 1 and 4: x0 has to change by 1/2 or 1, x1 by 1 or 4/5
        near(&[zs[0].least, zs[1].least], &[0.5, 0.8]);
        let (d, ds) = p.prices(&s, |k| p.cost(k)).unwrap();
        near(&get(&d), &[0.0, 0.0, 10.0, 1.0, 1.0]);
        // smallest terms 2, 1 and 3 of the columns: y0 has to change by 2/2, 1/1 or 3/3, y1 by 2/4, 1/5 or 3/7
        near(&[ds[2].least, ds[3].least, ds[4].least], &[3.0, 1.0, 0.2]);
        assert!(ds[2].scale >= 20.0 && zs[..2].iter().chain(&ds[3..]).all(|s| (1.0..200.0).contains(&s.scale)));
    }

    /// No scale is below the number itself, also where the terms of the extra solve cancel: all 2 x 2 matrices with entries 1 to 6.
    #[test]
    fn a_scale_is_never_below_its_number() {
        for (code, y) in (0..1296).flat_map(|c| [(c, [1.0, 1.0]), (c, [1.0, 9.0]), (c, [9.0, 1.0]), (c, [1.0, -1.0]), (c, [1.0, -9.0]), (c, [9.0, -1.0])]) {
            let e = |i: u32| f64::from(code / 6i32.pow(i) % 6 + 1);
            let a = [vec![e(0), e(1)], vec![e(2), e(3)]];
            let free = |x| vec![x; 2];
            let row = |r: &Vec<f64>| Ext::Fin(r[0] + 2.0 * r[1]);
            let lp = Lp::dense(vec![e(0) * y[0] + e(2) * y[1], e(1) * y[0] + e(3) * y[1]], &a, a.iter().map(row).collect(), free(Ext::PosInf), free(Ext::NegInf), free(Ext::PosInf)).unwrap();
            let p = Problem::new(lp.up(), Options::default(), &|| false).unwrap();
            let Ok(s) = p.state(&Basis { cols: vec![Status::Basic; 2], rows: vec![Status::Lower; 2] }) else { continue };
            let (z, zs) = p.values(&s, |k| p.at(&s, k)).unwrap();
            let (d, ds) = p.prices(&s, |k| p.cost(k)).unwrap();
            assert!((0..2).all(|k| zs[k].scale >= z[k].mag()) && (2..4).all(|k| ds[k].scale >= d[k].mag()), "{a:?}");
        }
    }

    /// The same where the extra solve alone gives less than a multiplier: B = (0 -1 1; -1 -1 1; 3 -2 -2), y = (-6, 7, -2), c = B'y.
    #[test]
    fn a_scale_is_never_below_a_multiplier() {
        let a = [vec![0.0, -1.0, 1.0], vec![-1.0, -1.0, 1.0], vec![3.0, -2.0, -2.0]];
        let zero = || vec![Ext::Fin(0.0); 3];
        let lp = Lp::dense(vec![-13.0, 3.0, 5.0], &a, zero(), vec![Ext::PosInf; 3], vec![Ext::NegInf; 3], vec![Ext::PosInf; 3]).unwrap();
        let p = Problem::new(lp.up(), Options::default(), &|| false).unwrap();
        let s = p.state(&Basis { cols: vec![Status::Basic; 3], rows: vec![Status::Lower; 3] }).unwrap();
        let (d, ds) = p.prices(&s, |k| p.cost(k)).unwrap();
        assert_eq!([3, 4, 5].map(|k| f64::down(&d[k])), [-6.0, 7.0, -2.0]);
        assert!((3..6).all(|k| ds[k].scale >= d[k].mag()));
    }

    /// 2 x0 + x1 = 5, 4 x0 + 5 x1 = 7 has the solution (3, -1). The largest terms are 6 and 12, larger than both sides and
    /// than what the elimination meets (5 and 10); the inverse is (5 -1; -4 2) / 6.
    #[test]
    fn the_scale_counts_the_largest_term_of_each_equation() {
        let row = |x: f64| Ext::Fin(x);
        let lp = Lp::dense(vec![0.0; 2], &[vec![2.0, 1.0], vec![4.0, 5.0]], vec![row(5.0), row(7.0)], vec![Ext::PosInf; 2], vec![Ext::NegInf; 2], vec![Ext::PosInf; 2]).unwrap();
        let p = Problem::new(lp.up(), Options::default(), &|| false).unwrap();
        let s = p.state(&Basis { cols: vec![Status::Basic; 2], rows: vec![Status::Lower; 2] }).unwrap();
        let (z, zs) = p.values(&s, |k| p.at(&s, k)).unwrap();
        assert!((z[0].mag() - 3.0).abs() + (z[1].mag() - 1.0).abs() < 1e-14);
        let (a, b) = (f64::down(&signed(0, 6.0)), f64::down(&signed(1, 12.0)));
        for (k, right) in [((5.0 * a - b) / 6.0).abs().max(3.0), ((2.0 * b - 4.0 * a) / 6.0).abs().max(1.0)].into_iter().enumerate() {
            assert!((zs[k].scale / right - 1.0).abs() < 1e-14, "{k} {} {right}", zs[k].scale);
        }
    }
}
