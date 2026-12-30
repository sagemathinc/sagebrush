//! Independent check of an answer to: minimise c'x subject to rl <= Ax <= ru, l <= x <= u.
//! Everything is recomputed from the given data in exact fixed-point arithmetic, and every number that the answer
//! states is compared. No code is shared with lp-dual. Whatever is not finite is refused, never compared.

/// An exact sum of products of two doubles: one long two's complement number whose last bit is 2^-2148.
#[derive(Clone)]
pub struct Acc {
    w: Vec<u64>,
}

const WORDS: usize = 70;
const LAST: i32 = -2148;
/// The least positive double, 2^-1074.
const ETA: f64 = f64::from_bits(1);
/// 2^-52, the relative error that SPEC.md allows for a rounded sum.
const REL: f64 = f64::EPSILON;
/// 2^971, the last place of the largest double: f64::MAX + UNIT = 2^1024.
const UNIT: f64 = f64::from_bits((971 + 1023) << 52);

fn split(x: f64) -> (bool, u64, i32) {
    debug_assert!(x.is_finite());
    let b = x.to_bits();
    let e = ((b >> 52) & 0x7ff) as i32;
    let f = b & ((1 << 52) - 1);
    if e == 0 { (x < 0.0, f, -1074) } else { (x < 0.0, f | (1 << 52), e - 1075) }
}

impl Default for Acc {
    fn default() -> Acc {
        Acc { w: vec![0; WORDS] }
    }
}

impl Acc {
    /// Adds a b. Both have to be finite; the callers have checked it.
    fn mul(&mut self, a: f64, b: f64) {
        let ((na, fa, ea), (nb, fb, eb)) = (split(a), split(b));
        let p = fa as u128 * fb as u128;
        if p == 0 {
            return;
        }
        let s = (ea + eb - LAST) as usize;
        let (at, sh) = (s / 64, s % 64);
        let lo = p << sh;
        let hi = if sh == 0 { 0 } else { (p >> (128 - sh)) as u64 };
        let parts = [lo as u64, (lo >> 64) as u64, hi];
        let mut carry = false;
        for k in at..WORDS {
            let v = if k - at < 3 { parts[k - at] } else { 0 };
            if k - at >= 3 && !carry {
                break;
            }
            let (r, c1, c2);
            if na != nb {
                let (t, x) = self.w[k].overflowing_sub(v);
                let (t2, y) = t.overflowing_sub(carry as u64);
                (r, c1, c2) = (t2, x, y);
            } else {
                let (t, x) = self.w[k].overflowing_add(v);
                let (t2, y) = t.overflowing_add(carry as u64);
                (r, c1, c2) = (t2, x, y);
            }
            self.w[k] = r;
            carry = c1 || c2;
        }
    }

    fn add(&mut self, a: f64) {
        self.mul(a, 1.0);
    }

    fn sign(&self) -> i32 {
        if self.w[WORDS - 1] >> 63 == 1 {
            -1
        } else if self.w.iter().all(|w| *w == 0) {
            0
        } else {
            1
        }
    }

    fn abs(mut self) -> Acc {
        if self.sign() < 0 {
            let mut carry = true;
            for w in &mut self.w {
                let (t, c) = (!*w).overflowing_add(carry as u64);
                *w = t;
                carry = c;
            }
        }
        self
    }

    /// An enclosure by two doubles, equal when the sum is a double. The upper one is infinite when the sum is above
    /// the largest double, the lower one is 0 when the sum is below the least one (and the same for negative sums).
    fn bounds(&self) -> (f64, f64) {
        if self.sign() < 0 {
            let (a, b) = self.clone().abs().bounds();
            return (-b, -a);
        }
        let Some(top) = self.w.iter().rposition(|w| *w != 0) else { return (0.0, 0.0) };
        let first = top * 64 + 63 - self.w[top].leading_zeros() as usize;
        // the leading 53 bits, but none below 2^-1074
        let unit = (-1074 - LAST) as usize;
        let last = unit.max(first.saturating_sub(52));
        if first < last {
            return (0.0, ETA);
        }
        let (k, s) = (last / 64, last % 64);
        let next = if s > 0 && k + 1 < WORDS { self.w[k + 1] << (64 - s) } else { 0 };
        let f = (self.w[k] >> s | next) & ((1 << 53) - 1);
        let exact = self.w[..k].iter().all(|w| *w == 0) && self.w[k] & ((1 << s) - 1) == 0;
        let e = last as i32 + LAST;
        let times = |f: u64| {
            if e < -1022 {
                f as f64 * f64::from_bits(1 << (e + 1074))
            } else if e <= 1023 {
                f as f64 * f64::from_bits(((e + 1023) as u64) << 52)
            } else {
                f64::INFINITY
            }
        };
        (times(f).min(f64::MAX), times(if exact { f } else { f + 1 }))
    }

    fn near(&self) -> f64 {
        self.bounds().0
    }

    /// The magnitude, rounded up; what lies above the largest double is infinite only if it rounds to infinity.
    fn most(&self) -> f64 {
        let mut a = self.clone().abs();
        let up = a.bounds().1;
        if up == f64::INFINITY {
            // the border is the largest double and half a unit in its last place
            a.add(-f64::MAX);
            a.add(-0.5 * UNIT);
            if a.sign() < 0 {
                return f64::MAX;
            }
        }
        up
    }

    /// Is it at least the other one?
    fn reaches(&self, o: &Acc) -> bool {
        let mut carry = true; // self - o as self + !o + 1
        let mut top = 0;
        for (a, b) in self.w.iter().zip(&o.w) {
            let (t, c1) = a.overflowing_add(!b);
            let (t, c2) = t.overflowing_add(carry as u64);
            (top, carry) = (t, c1 || c2);
        }
        top >> 63 == 0
    }

    /// Is v this sum of `terms` products, rounded with a relative error of 2^-52 and at most 2^-1074 for each product?
    fn is(&self, v: f64, terms: usize) -> bool {
        let most = self.most();
        if !v.is_finite() || most == f64::INFINITY {
            return false;
        }
        let mut t = self.clone();
        t.add(-v);
        t.most() <= most * REL + terms as f64 * ETA
    }
}

#[derive(Clone, Copy)]
pub struct Lp<'a> {
    pub m: usize,
    pub n: usize,
    pub colptr: &'a [usize],
    pub rowind: &'a [usize],
    pub values: &'a [f64],
    pub c: &'a [f64],
    pub rl: &'a [f64],
    pub ru: &'a [f64],
    pub l: &'a [f64],
    pub u: &'a [f64],
}

/// Where the basis says that a column or row is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    Basic,
    Lower,
    Upper,
    /// At 0, without a finite bound.
    Free,
}

/// The numbers that every answer states. `side` has the columns, then the rows.
#[derive(Clone, Copy)]
pub struct Point<'a> {
    pub x: &'a [f64],
    pub y: &'a [f64],
    pub z: &'a [f64],
    pub side: &'a [Side],
    pub objective: f64,
    pub primal: f64,
    pub dual: f64,
    pub gap: f64,
}

/// Whether the basis is exactly nonsingular; `Untested` when the elimination would take too long.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BasisTest {
    Nonsingular,
    /// Up to a chance near 2^-61 that the prime divides a determinant that is not 0.
    Singular,
    Untested,
}

fn finite(name: &str, v: &[f64], len: usize) -> Result<(), String> {
    if v.len() != len {
        return Err(format!("{name} has the wrong length"));
    }
    match v.iter().position(|t| !t.is_finite()) {
        Some(k) => Err(format!("{name}[{k}] is {}", v[k])),
        None => Ok(()),
    }
}

impl Lp<'_> {
    fn col(&self, j: usize) -> impl Iterator<Item = (usize, f64)> + '_ {
        (self.colptr[j]..self.colptr[j + 1]).map(|k| (self.rowind[k], self.values[k]))
    }

    fn bound(&self, k: usize) -> (f64, f64) {
        if k < self.n { (self.l[k], self.u[k]) } else { (self.rl[k - self.n], self.ru[k - self.n]) }
    }

    fn name(&self, k: usize) -> String {
        if k < self.n { format!("column {k}") } else { format!("row {}", k - self.n) }
    }

    /// The problem itself: sizes, indices, finite A and c, bounds that are bounds.
    fn data(&self) -> Result<(), String> {
        finite("values", self.values, self.rowind.len())?;
        finite("c", self.c, self.n)?;
        let p = self.colptr;
        if p.len() != self.n + 1 || p[0] != 0 || p[self.n] != self.values.len() || p.windows(2).any(|w| w[0] > w[1]) {
            return Err("colptr is not valid".into());
        }
        if self.rowind.iter().any(|&i| i >= self.m) {
            return Err("a row index is out of range".into());
        }
        let mut seen = vec![usize::MAX; self.m];
        for j in 0..self.n {
            if self.col(j).any(|(i, _)| std::mem::replace(&mut seen[i], j) == j) {
                return Err(format!("column {j} names a row twice"));
            }
        }
        if [self.l, self.u].iter().any(|b| b.len() != self.n) || [self.rl, self.ru].iter().any(|b| b.len() != self.m) {
            return Err("a bound vector has the wrong length".into());
        }
        let low = |b: &[f64]| b.iter().any(|v| v.is_nan() || *v == f64::INFINITY);
        let high = |b: &[f64]| b.iter().any(|v| v.is_nan() || *v == f64::NEG_INFINITY);
        if low(self.l) || low(self.rl) || high(self.u) || high(self.ru) {
            return Err("a bound is not valid".into());
        }
        Ok(())
    }

    fn activity(&self, x: &[f64]) -> Vec<Acc> {
        let mut a = vec![Acc::default(); self.m];
        for j in 0..self.n {
            for (i, v) in self.col(j) {
                a[i].mul(v, x[j]);
            }
        }
        a
    }

    /// The basis has m members, and every side that it names exists.
    fn shape(&self, p: &Point) -> Result<(), String> {
        if [(p.x, self.n), (p.y, self.m), (p.z, self.n)].iter().any(|(v, len)| v.len() != *len) {
            return Err("x, y or z has the wrong length".into());
        }
        if p.side.len() != self.n + self.m || p.side.iter().filter(|s| **s == Side::Basic).count() != self.m {
            return Err("the basis does not have m members".into());
        }
        if p.x.iter().chain(p.y).chain(p.z).chain([&p.objective]).any(|v| v.is_nan()) {
            return Err("a number is NaN".into());
        }
        for (k, s) in p.side.iter().enumerate() {
            let (l, u) = self.bound(k);
            match s {
                Side::Lower if l.is_infinite() => return Err(format!("{} is at a bound that is infinite", self.name(k))),
                Side::Upper if u.is_infinite() => return Err(format!("{} is at a bound that is infinite", self.name(k))),
                Side::Free if l.is_finite() || u.is_finite() => {
                    return Err(format!("{} is free but has a bound", self.name(k)));
                }
                _ => {}
            }
        }
        Ok(())
    }

    /// An answer that calls its numbers meaningless by three infinite residuals. That needs a reason: an infinite
    /// number, or a z_j, an activity or the objective whose terms add up, in magnitude, to more than half the largest
    /// double, so that a partial sum can have overflowed. Nothing else is tested than this, the lengths, the sides and that no
    /// number is NaN.
    pub fn overflowed(&self, p: &Point) -> Result<(), String> {
        self.data()?;
        self.shape(p)?;
        if [p.primal, p.dual, p.gap].iter().any(|v| *v != f64::INFINITY) {
            return Err(format!("the residuals are {}, {}, {}", p.primal, p.dual, p.gap));
        }
        if p.x.iter().chain(p.y).chain(p.z).chain([&p.objective]).any(|v| v.is_infinite()) {
            return Ok(());
        }
        let large = |a: &Acc| a.most() >= 0.5 * f64::MAX;
        let mut row = vec![Acc::default(); self.m];
        let mut cost = Acc::default();
        for j in 0..self.n {
            let mut z = Acc::default();
            z.add(self.c[j].abs());
            cost.mul(self.c[j].abs(), p.x[j].abs());
            for (i, v) in self.col(j) {
                z.mul(v.abs(), p.y[i].abs());
                row[i].mul(v.abs(), p.x[j].abs());
            }
            if large(&z) {
                return Ok(());
            }
        }
        if large(&cost) || row.iter().any(large) { Ok(()) } else { Err("infinite residuals without a reason".into()) }
    }

    /// Column or row k (rows after the columns) has a lower bound above its upper bound. The other numbers of such an
    /// answer mean nothing; only the lengths, the sides, the infinite residuals and that no number is NaN are tested.
    pub fn crossed(&self, k: usize, p: &Point) -> Result<(), String> {
        self.data()?;
        self.shape(p)?;
        if k >= self.n + self.m || !(self.bound(k).0 > self.bound(k).1) {
            return Err(format!("bounds {k} are not crossed"));
        }
        if [p.primal, p.dual, p.gap].iter().any(|v| *v != f64::INFINITY) {
            return Err(format!("the residuals are {}, {}, {}", p.primal, p.dual, p.gap));
        }
        Ok(())
    }

    /// The numbers of any answer are what SPEC.md says they are: z = c - A'y, the objective c'x, the three residuals;
    /// the basis has m members, sides that exist, and nonbasic columns exactly there. Says nothing about optimality;
    /// a singular basis is reported and left to the caller.
    pub fn state(&self, p: &Point) -> Result<BasisTest, String> {
        self.data()?;
        self.shape(p)?;
        finite("x", p.x, self.n)?;
        finite("y", p.y, self.m)?;
        finite("z", p.z, self.n)?;
        let activity = self.activity(p.x);
        let (mut cost, mut gap, mut size) = (Acc::default(), Acc::default(), Acc::default());
        let (mut worst, mut dual) = (Acc::default(), 0.0f64);
        let raise = |worst: &mut Acc, v: Acc| {
            if v.reaches(worst) {
                *worst = v;
            }
        };
        for k in 0..self.n + self.m {
            let (l, u) = self.bound(k);
            let v = if k < self.n { p.z[k] } else { p.y[k - self.n] };
            let mut at = Acc::default();
            if k < self.n {
                let mut t = Acc::default();
                t.add(self.c[k]);
                self.col(k).for_each(|(i, a)| t.mul(-a, p.y[i]));
                if !t.is(v, self.colptr[k + 1] - self.colptr[k] + 1) {
                    return Err(format!("z[{k}] = {v} is not c - A'y = {}", t.near()));
                }
                at.add(p.x[k]);
                cost.mul(self.c[k], p.x[k]);
                gap.mul(self.c[k], p.x[k]);
                size.mul(self.c[k].abs(), p.x[k].abs());
            } else {
                at = activity[k - self.n].clone();
                if at.most() == f64::INFINITY {
                    return Err(format!("the activity of row {} overflows", k - self.n));
                }
            }
            let off = |b: f64| {
                let mut t = at.clone();
                t.add(-b);
                t
            };
            if l.is_finite() && off(l).sign() < 0 {
                raise(&mut worst, off(l).abs());
            }
            if u.is_finite() && off(u).sign() > 0 {
                raise(&mut worst, off(u));
            }
            let (named, wrong) = match p.side[k] {
                Side::Basic => (None, v.abs()),
                Side::Lower => (Some(l), -v),
                Side::Upper => (Some(u), v),
                Side::Free => (Some(0.0), v.abs()),
            };
            if l != u {
                dual = dual.max(wrong);
            }
            if let Some(b) = named {
                if k < self.n && p.x[k] != b {
                    return Err(format!("column {k} is at {}, not on its bound {b}", p.x[k]));
                }
                raise(&mut worst, off(b).abs());
            }
            let b = if v > 0.0 { l } else { u };
            if v != 0.0 && b.is_finite() {
                gap.mul(-v, b);
                size.mul(v.abs(), b.abs());
            }
        }
        if !cost.is(p.objective, self.n) {
            return Err(format!("the objective {} is not c'x = {}", p.objective, cost.near()));
        }
        // a violation beyond the range is infinite
        let beyond = p.primal == f64::INFINITY && worst.near() == f64::MAX;
        if !beyond && !worst.is(p.primal, self.n + 1) {
            return Err(format!("the primal residual {} is not {}", p.primal, worst.near()));
        }
        if p.dual != dual {
            return Err(format!("the dual residual {} is not {dual}", p.dual));
        }
        // an infinite gap means that a partial sum left the range of f64
        let beyond = p.gap == f64::INFINITY && size.most() >= 0.5 * f64::MAX;
        if !beyond && !gap.clone().abs().is(p.gap, 2 * self.n + self.m) {
            return Err(format!("the gap {} is not {}", p.gap, gap.near()));
        }
        Ok(self.nonsingular(p.side))
    }

    /// As `state`, and the basis is not singular.
    fn sound(&self, p: &Point) -> Result<BasisTest, String> {
        match self.state(p)? {
            BasisTest::Singular => Err("the basis is singular".into()),
            t => Ok(t),
        }
    }

    /// Every column bound and every row bound holds within `tol`, exactly.
    fn feasible(&self, x: &[f64], tol: f64) -> Result<(), String> {
        if !(tol >= 0.0 && tol.is_finite()) {
            return Err(format!("the primal tolerance is {tol}"));
        }
        let test = |at: &Acc, k: usize| {
            let (l, u) = self.bound(k);
            for (b, s) in [(l, 1.0), (u, -1.0)] {
                if b.is_finite() {
                    let mut t = at.clone();
                    t.add(-b);
                    t.add(s * tol);
                    if t.sign() as f64 * s < 0.0 {
                        return Err(format!("{} is {}, outside [{l}, {u}]", self.name(k), at.near()));
                    }
                }
            }
            Ok(())
        };
        for j in 0..self.n {
            let mut at = Acc::default();
            at.add(x[j]);
            test(&at, j)?;
        }
        self.activity(x).iter().enumerate().try_for_each(|(i, a)| test(a, self.n + i))
    }

    /// OPTIMAL. A multiplier of the wrong sign may be `dual_tol` times min(1, max |c_j|), or `dual_tol` when c = 0.
    pub fn optimal(&self, p: &Point, primal_tol: f64, dual_tol: f64) -> Result<BasisTest, String> {
        if !(dual_tol >= 0.0 && dual_tol.is_finite()) {
            return Err(format!("the dual tolerance is {dual_tol}"));
        }
        let basis = self.sound(p)?;
        let most = self.c.iter().fold(0.0f64, |s, v| s.max(v.abs()));
        let unit = if most == 0.0 { 1.0 } else { most.min(1.0) };
        self.feasible(p.x, primal_tol)?;
        let activity = self.activity(p.x);
        for k in 0..self.n + self.m {
            let (l, u) = self.bound(k);
            // the exact multiplier, not the rounded one
            let mut v = Acc::default();
            if k < self.n {
                v.add(self.c[k]);
                self.col(k).for_each(|(i, a)| v.mul(-a, p.y[i]));
            } else {
                v.add(p.y[k - self.n]);
                let named = match p.side[k] {
                    Side::Basic => None,
                    Side::Lower => Some(l),
                    Side::Upper => Some(u),
                    Side::Free => Some(0.0),
                };
                if let Some(b) = named {
                    let mut t = activity[k - self.n].clone();
                    t.add(-b);
                    let mut t = t.abs();
                    t.add(-primal_tol);
                    if t.sign() > 0 {
                        return Err(format!("nonbasic {} is not at {b}", self.name(k)));
                    }
                }
            }
            let (mut above, mut below) = (v.clone(), v.clone());
            above.mul(-dual_tol, unit);
            below.mul(dual_tol, unit);
            let (plus, minus) = (above.sign() > 0, below.sign() < 0);
            let bad = match p.side[k] {
                _ if l == u => false,
                Side::Lower => minus,
                Side::Upper => plus,
                Side::Basic | Side::Free => plus || minus,
            };
            if bad {
                return Err(format!("{}: multiplier {} on the side {:?}", self.name(k), v.near(), p.side[k]));
            }
        }
        Ok(basis)
    }

    /// The Farkas vector y with its z = -A'y, margin and radius. With an infinite radius the problem has no feasible
    /// point; else none with |x_j| <= radius on the columns where z_j needs a bound that is infinite.
    pub fn farkas(&self, y: &[f64], z: &[f64], margin: f64, radius: f64) -> Result<(), String> {
        self.data()?;
        finite("y", y, self.m)?;
        finite("z", z, self.n)?;
        if !(margin > 0.0 && margin.is_finite() && radius > 0.0) {
            return Err(format!("margin {margin}, radius {radius}"));
        }
        let mut total = Acc::default(); // a lower bound of the combination
        for i in 0..self.m {
            if y[i] != 0.0 {
                let b = if y[i] > 0.0 { self.rl[i] } else { self.ru[i] };
                if b.is_infinite() {
                    return Err(format!("y[{i}] = {} uses an infinite bound", y[i]));
                }
                total.mul(y[i], b);
            }
        }
        let mut dust = Vec::new();
        for j in 0..self.n {
            let mut t = Acc::default();
            self.col(j).for_each(|(i, v)| t.mul(-v, y[i]));
            if !t.is(z[j], self.colptr[j + 1] - self.colptr[j]) {
                return Err(format!("z[{j}] = {} is not -A'y = {}", z[j], t.near()));
            }
            if t.sign() == 0 {
                continue;
            }
            let (lo, hi) = t.bounds();
            // an end at +-2^1024 is the sum of two doubles
            let parts = |v: f64| if v.is_infinite() { [f64::MAX.copysign(v), UNIT.copysign(v)] } else { [v, 0.0] };
            let b = if t.sign() > 0 { self.l[j] } else { self.u[j] };
            if b.is_infinite() {
                dust.extend(parts(lo.abs().max(hi.abs())));
            } else {
                // the end of the enclosure of z_j that gives the smaller product
                parts(if b >= 0.0 { lo } else { hi }).iter().for_each(|v| total.mul(*v, b));
            }
        }
        let mut t = total.clone();
        t.add(-margin);
        if t.sign() < 0 {
            return Err(format!("the combination is {}, less than the margin {margin}", total.near()));
        }
        if t.most() > 1e-9 * total.most() + self.weight(y) * 1e-14 {
            return Err(format!("the margin {margin} is far below the combination {}", total.near()));
        }
        if radius == f64::INFINITY {
            return if dust.is_empty() { Ok(()) } else { Err("a multiplier meets an infinite bound".into()) };
        }
        if dust.is_empty() {
            return Err("the proof is complete, but its radius is finite".into());
        }
        dust.iter().for_each(|d| total.mul(-radius, *d));
        if total.sign() <= 0 {
            return Err(format!("the radius {radius} is too large"));
        }
        Ok(())
    }

    /// Sum of the magnitudes in a Farkas combination, in plain doubles: the scale of its rounding.
    fn weight(&self, y: &[f64]) -> f64 {
        let size = |v: f64, l: f64, u: f64| {
            let b = if v > 0.0 { l } else { u };
            if v != 0.0 && b.is_finite() { (v * b).abs() } else { 0.0 }
        };
        let rows: f64 = (0..self.m).map(|i| size(y[i], self.rl[i], self.ru[i])).sum();
        let z = |j: usize| self.col(j).map(|(i, v)| -v * y[i]).sum::<f64>();
        rows + (0..self.n).map(|j| size(z(j), self.l[j], self.u[j])).sum::<f64>()
    }

    /// The ray d with its cost c'd < 0 and its defect: by how much d and Ad leave the recession cone, relative to
    /// max |d_j|. It proves something about unboundedness only when the defect is 0.
    pub fn ray(&self, d: &[f64], cost: f64, defect: f64) -> Result<(), String> {
        self.data()?;
        finite("d", d, self.n)?;
        let mut c = Acc::default();
        for j in 0..self.n {
            c.mul(self.c[j], d[j]);
            if (d[j] < 0.0 && self.l[j].is_finite()) || (d[j] > 0.0 && self.u[j].is_finite()) {
                return Err(format!("d[{j}] = {} runs into a bound", d[j]));
            }
        }
        if c.sign() >= 0 || !c.is(cost, self.n) || cost >= 0.0 {
            return Err(format!("c'd is {}, stated {cost}", c.near()));
        }
        if !(defect >= 0.0 && defect.is_finite()) {
            return Err(format!("the defect is {defect}"));
        }
        let top = d.iter().fold(0.0, |s: f64, v| s.max(v.abs()));
        let mut worst = 0.0f64;
        for (i, a) in self.activity(d).into_iter().enumerate() {
            if a.most() == f64::INFINITY {
                return Err(format!("row {i} of Ad overflows"));
            }
            if (a.sign() < 0 && self.rl[i].is_finite()) || (a.sign() > 0 && self.ru[i].is_finite()) {
                let mut t = a.abs();
                worst = worst.max(t.most());
                t.mul(-defect, top);
                if t.sign() > 0 {
                    return Err(format!("row {i} leaves the cone by more than the defect {defect}"));
                }
            }
        }
        if defect > worst / top * (1.0 + 1e-14) {
            return Err(format!("the defect {defect} is overstated"));
        }
        Ok(())
    }

    /// UNBOUNDED: x within the tolerance and an exact ray (or, with `exact` false, one with a defect of
    /// at most 1e-9).
    pub fn unbounded(
        &self,
        p: &Point,
        primal_tol: f64,
        (d, cost, defect): (&[f64], f64, f64),
        exact: bool,
    ) -> Result<BasisTest, String> {
        let basis = self.sound(p)?;
        self.feasible(p.x, primal_tol)?;
        self.ray(d, cost, defect)?;
        if exact != (defect == 0.0) || defect > 1e-9 {
            return Err(format!("the defect {defect} does not go with the status"));
        }
        Ok(basis)
    }

    /// Elimination modulo a prime: nonsingular there means nonsingular. Singletons first, then the shortest row, then
    /// dense. Given up (`Untested`) when the dense part is too large.
    fn nonsingular(&self, side: &[Side]) -> BasisTest {
        const DENSE: usize = 1200;
        let mut rows: Vec<Vec<(u32, u64)>> = vec![Vec::new(); self.m];
        let mut cols: Vec<Vec<u32>> = Vec::new(); // may name rows that no longer have the entry
        for k in (0..side.len()).filter(|&k| side[k] == Side::Basic) {
            let at = cols.len() as u32;
            let mut list = Vec::new();
            if k >= self.n {
                rows[k - self.n].push((at, 1));
                list.push((k - self.n) as u32);
            } else {
                for (i, a) in self.col(k).filter(|e| e.1 != 0.0) {
                    rows[i].push((at, image(a)));
                    list.push(i as u32);
                }
            }
            cols.push(list);
        }
        let singular = || BasisTest::Singular;
        let m = self.m;
        let mut count: Vec<usize> = cols.iter().map(|c| c.len()).collect();
        let (mut row_done, mut col_done) = (vec![false; m], vec![false; m]);
        let mut left = m;
        let mut queue: Vec<usize> = (0..m).filter(|&q| count[q] == 1).collect();
        // a column with one entry: its row goes away with it
        while let Some(q) = queue.pop() {
            if col_done[q] {
                continue;
            }
            let Some(&i) = cols[q].iter().find(|&&i| !row_done[i as usize]) else { return singular() };
            (col_done[q], row_done[i as usize]) = (true, true);
            left -= 1;
            for &(t, _) in &rows[i as usize] {
                let t = t as usize;
                if !col_done[t] {
                    count[t] -= 1;
                    if count[t] == 1 {
                        queue.push(t);
                    }
                }
            }
        }
        for i in (0..m).filter(|&i| !row_done[i]) {
            rows[i].retain(|e| !col_done[e.0 as usize]);
        }
        let mut value = vec![0u64; m];
        let mut work = 0usize;
        while left > 0 {
            let active = || (0..m).filter(|&i| !row_done[i]);
            let entries: usize = active().map(|i| rows[i].len()).sum();
            if entries * 5 > left * left || work > 400_000_000 {
                if left > DENSE {
                    return BasisTest::Untested;
                }
                let mut local = vec![usize::MAX; m];
                (0..m).filter(|&q| !col_done[q]).enumerate().for_each(|(k, q)| local[q] = k);
                let mut b = Vec::new();
                for i in active() {
                    let mut r = vec![0u64; left];
                    rows[i].iter().for_each(|e| r[local[e.0 as usize]] = e.1);
                    b.push(r);
                }
                return if dense(b) { BasisTest::Nonsingular } else { singular() };
            }
            work += m;
            let Some(i) = active().min_by_key(|&i| rows[i].len()) else { break };
            let pivot = std::mem::take(&mut rows[i]);
            let Some(&(q, v)) = pivot.iter().min_by_key(|e| cols[e.0 as usize].len()) else { return singular() };
            (row_done[i], col_done[q as usize]) = (true, true);
            left -= 1;
            let inv = power(v, P - 2);
            for t in std::mem::take(&mut cols[q as usize]) {
                let t = t as usize;
                if row_done[t] {
                    continue;
                }
                let Some(at) = rows[t].iter().position(|e| e.0 == q) else { continue };
                let f = P - times(rows[t].swap_remove(at).1, inv);
                work += pivot.len() + rows[t].len();
                pivot.iter().filter(|e| e.0 != q).for_each(|e| value[e.0 as usize] = times(f, e.1));
                for e in rows[t].iter_mut() {
                    let w = std::mem::take(&mut value[e.0 as usize]);
                    e.1 = (e.1 + w) % P;
                }
                rows[t].retain(|e| e.1 != 0);
                for e in pivot.iter().filter(|e| e.0 != q) {
                    let w = std::mem::take(&mut value[e.0 as usize]);
                    if w != 0 {
                        rows[t].push((e.0, w));
                        cols[e.0 as usize].push(t as u32);
                    }
                }
            }
        }
        BasisTest::Nonsingular
    }
}

const P: u64 = (1 << 61) - 1;

fn times(a: u64, b: u64) -> u64 {
    let t = a as u128 * b as u128;
    let s = (t & P as u128) as u64 + (t >> 61) as u64;
    if s >= P { s - P } else { s }
}

fn power(mut b: u64, mut e: u64) -> u64 {
    let mut r = 1;
    while e > 0 {
        if e & 1 == 1 {
            r = times(r, b);
        }
        b = times(b, b);
        e >>= 1;
    }
    r
}

fn image(x: f64) -> u64 {
    let (n, f, e) = split(x);
    // 2^61 = 1 modulo P
    let v = times(f % P, 1u64 << e.rem_euclid(61));
    if n && v != 0 { P - v } else { v }
}

fn dense(mut b: Vec<Vec<u64>>) -> bool {
    let k = b.len();
    for i in 0..k {
        let Some(p) = (i..k).find(|&r| b[r][i] != 0) else { return false };
        b.swap(i, p);
        let (head, tail) = b.split_at_mut(i + 1);
        let pivot = &head[i];
        let inv = power(pivot[i], P - 2);
        for r in tail {
            let f = times(r[i], inv);
            if f != 0 {
                for (x, y) in r[i..].iter_mut().zip(&pivot[i..]) {
                    *x = (*x + times(P - f, *y)) % P;
                }
            }
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    const INF: f64 = f64::INFINITY;
    use Side::*;

    fn two(e: i32) -> f64 {
        if e < -1022 { f64::from_bits(1 << (e + 1074)) } else { f64::from_bits(((e + 1023) as u64) << 52) }
    }

    #[test]
    fn accumulator() {
        let mut a = Acc::default();
        a.mul(1e300, 1e300);
        a.mul(1e-300, -1e-300);
        a.mul(-1e300, 1e300);
        assert_eq!(a.sign(), -1);
        assert_eq!(a.bounds(), (-ETA, 0.0)); // not (0, 0)
        a.mul(1e-300, 1e-300);
        assert_eq!((a.sign(), a.bounds()), (0, (0.0, 0.0)));
        a.mul(-3.0, 0.25);
        assert_eq!(a.bounds(), (-0.75, -0.75));
        a.mul(1e-200, 1e-200);
        let (l, u) = a.bounds();
        assert!(l == -0.75 && u > -0.75 && u < -0.7499999999999998);
        for v in [ETA, 3.0 * ETA, two(-1030), two(-1022), two(-1022) - ETA, 1.0, f64::MAX, 0.1] {
            for v in [v, -v] {
                let mut a = Acc::default();
                a.add(v);
                assert_eq!(a.bounds(), (v, v));
                a.mul(two(-1000), two(-1000));
                let (l, u) = a.bounds();
                assert!(l < u && l <= v && v <= u, "{v} {l} {u}");
            }
        }
        let mut a = Acc::default();
        a.mul(1e200, 1e200);
        assert_eq!(a.bounds(), (f64::MAX, INF));
        assert!(!a.is(INF, 1) && !a.is(f64::MAX, 1) && !a.is(f64::NAN, 1));
        // what rounds to the largest double, and the first sum that does not
        for v in [ETA, 0.25 * UNIT, 0.5 * UNIT - 0.5 * UNIT * REL] {
            let mut a = Acc::default();
            a.add(-f64::MAX);
            a.add(-v);
            assert!(a.is(-f64::MAX, 2) && a.most() == f64::MAX && a.bounds() == (-INF, -f64::MAX));
        }
        let mut a = Acc::default();
        a.add(f64::MAX);
        a.add(0.5 * UNIT);
        assert!(a.most() == INF && !a.is(f64::MAX, 2));
    }

    /// min x + y with x + y >= 1, x - y = 0, x, y >= 0
    fn lp() -> Lp<'static> {
        Lp {
            m: 2,
            n: 2,
            colptr: &[0, 2, 4],
            rowind: &[0, 1, 0, 1],
            values: &[1.0, 1.0, 1.0, -1.0],
            c: &[1.0, 1.0],
            rl: &[1.0, 0.0],
            ru: &[INF, 0.0],
            l: &[0.0, 0.0],
            u: &[INF, INF],
        }
    }

    fn one<'a>(a: &'a [f64], c: &'a [f64], rl: &'a [f64], ru: &'a [f64], l: &'a [f64], u: &'a [f64]) -> Lp<'a> {
        Lp { m: 1, n: 1, colptr: &[0, 1], rowind: &[0], values: a, c, rl, ru, l, u }
    }

    const GOOD: Point<'static> = Point {
        x: &[0.5, 0.5],
        y: &[1.0, 0.0],
        z: &[0.0, 0.0],
        side: &[Basic, Basic, Lower, Lower],
        objective: 1.0,
        primal: 0.0,
        dual: 0.0,
        gap: 0.0,
    };

    #[test]
    fn broken_answers_are_refused() {
        let p = lp();
        let no = |q: Point| assert!(p.optimal(&q, 1e-7, 1e-7).is_err());
        assert_eq!(p.optimal(&GOOD, 1e-7, 1e-7), Ok(BasisTest::Nonsingular));
        no(Point { x: &[0.5, 0.4], ..GOOD }); // infeasible
        no(Point { y: &[-1.0, 0.0], z: &[2.0, 2.0], ..GOOD }); // wrong sign
        no(Point { x: &[1.0, 1.0], objective: 2.0, gap: 1.0, primal: 1.0, ..GOOD }); // a multiplier off its bound
        no(Point { z: &[0.0, 0.1], ..GOOD });
        no(Point { z: &[0.0, f64::NAN], ..GOOD });
        no(Point { x: &[0.5, f64::NAN], ..GOOD });
        no(Point { y: &[f64::NAN, 0.0], ..GOOD });
        no(Point { y: &[INF, 0.0], ..GOOD });
        no(Point { side: &[Basic, Lower, Lower, Lower], ..GOOD });
        no(Point { side: &[Basic, Lower, Lower, Basic], ..GOOD }); // not on its bound
        no(Point { side: &[Basic, Basic, Upper, Lower], ..GOOD }); // no such bound
        no(Point { side: &[Basic, Basic, Free, Lower], ..GOOD });
        // the numbers that go with the answer
        for v in [1.0 + 1e-6, -1.0, 2.0, f64::NAN, INF] {
            no(Point { objective: v, ..GOOD });
        }
        for v in [1e-9, INF, f64::NAN] {
            no(Point { primal: v, ..GOOD });
            no(Point { dual: v, ..GOOD });
            no(Point { gap: v, ..GOOD });
        }
    }

    #[test]
    fn tolerances_are_exact() {
        // min x with x >= 1 as a row
        let p = one(&[1.0], &[1.0], &[1.0], &[INF], &[-INF], &[INF]);
        let q = |x: &'static [f64], off: f64| Point {
            x,
            y: &[1.0],
            z: &[0.0],
            side: &[Basic, Lower],
            objective: x[0],
            primal: off,
            dual: 0.0,
            gap: off,
        };
        const X: f64 = 1.0 - 1e-4;
        let a = q(&[X], 1.0 - X);
        assert!(p.optimal(&a, 1e-3, 1e-7).is_ok());
        assert!(p.optimal(&a, 0.99e-4, 1e-7).is_err());
        // a nonbasic row 9.5e-6 from the bound 1e10, on the feasible side
        let p = one(&[1.0], &[1.0], &[1e10], &[INF], &[-INF], &[INF]);
        const Y: f64 = 1e10 + 9.5e-6;
        assert!(p.optimal(&q(&[Y], Y - 1e10), 1e-7, 1e-7).is_err());
        // a nonbasic column 9e-8 from its bound; a basic one 1.19e-7 outside near 2^29
        let p = one(&[1.0], &[1.0], &[-INF], &[INF], &[0.0], &[INF]);
        let mut a = Point { y: &[0.0], z: &[1.0], side: &[Lower, Basic], ..q(&[0.0], 0.0) };
        assert!(p.optimal(&a, 1e-7, 1e-7).is_ok());
        (a.x, a.objective, a.primal, a.gap) = (&[9e-8], 9e-8, 9e-8, 9e-8);
        assert!(p.optimal(&a, 1e-7, 1e-7).is_err());
        const B: f64 = 536870912.0;
        let p = one(&[1.0], &[0.0], &[B - 1.1920928955078125e-7], &[INF], &[B], &[INF]);
        let a = Point { y: &[0.0], objective: 0.0, gap: 0.0, ..q(&[B - 1.1920928955078125e-7], 1.1920928955078125e-7) };
        assert!(p.optimal(&a, 1.2e-7, 1e-7).is_ok());
        assert!(p.optimal(&a, 1e-7, 1e-7).is_err());
        // z = 1e10 - (1e10 + 1.5e-5), reported as 0
        const Y1: f64 = 1e10 + 1.52587890625e-5;
        let p = one(&[1.0], &[1e10], &[0.0], &[INF], &[-INF], &[INF]);
        let a = Point { x: &[0.0], y: &[Y1], z: &[0.0], objective: 0.0, primal: 0.0, gap: 0.0, ..GOOD };
        assert!(p.optimal(&Point { side: &[Basic, Lower], ..a }, 1e-7, 1e-7).is_err());
    }

    #[test]
    fn each_condition_on_its_own() {
        assert!(finite("v", &[0.0, f64::NAN], 2).is_err() && finite("v", &[-INF], 1).is_err());
        assert!(finite("v", &[1.0], 1).is_ok() && finite("v", &[1.0], 2).is_err());
        // min x over x >= 0 with a free row: z = 1, and z = 2 has the same residuals and gap
        let p = one(&[1.0], &[1.0], &[-INF], &[INF], &[0.0], &[INF]);
        let a = Point { x: &[0.0], y: &[0.0], z: &[1.0], side: &[Lower, Basic], objective: 0.0, ..GOOD };
        assert!(p.state(&a).is_ok());
        assert!(p.state(&Point { z: &[2.0], ..a }).is_err());
        // a basic column 1e-9 outside
        let p = one(&[1.0], &[0.0], &[-1e-9], &[INF], &[0.0], &[INF]);
        let a = Point { x: &[-1e-9], z: &[0.0], side: &[Basic, Lower], primal: 1e-9, ..a };
        assert!(p.optimal(&a, 1e-8, 1e-7).is_ok());
        assert!(p.optimal(&a, 1e-10, 1e-7).is_err());
        // multipliers +-1e-5 of a basic column
        for v in [[1e-5], [-1e-5]] {
            let p = one(&[1.0], &v, &[0.0], &[INF], &[-INF], &[INF]);
            let a = Point { x: &[0.0], z: &v, primal: 0.0, dual: 1e-5, ..a };
            assert!(p.optimal(&a, 1e-7, 1.0).is_ok());
            assert!(p.optimal(&a, 1e-7, 0.999).is_err());
        }
        // c = 0 and a multiplier 5e-8 of a basic row at 0: the tolerance is 1e-7 itself
        let p = one(&[1.0], &[0.0], &[-1.0], &[1.0], &[-INF], &[0.0]);
        let a = Point { x: &[0.0], y: &[5e-8], z: &[-5e-8], side: &[Upper, Basic], primal: 0.0, dual: 5e-8, gap: 5e-8, ..a };
        assert!(p.optimal(&a, 1e-7, 1e-7).is_ok());
        assert!(p.optimal(&a, 1e-7, 4.9e-8).is_err());
        // the same multiplier with max |c| = 0.25 and with max |c| = 4
        for (c, good) in [(0.25, false), (4.0, true)] {
            let c = [0.0, c];
            let p = Lp { m: 1, n: 2, colptr: &[0, 1, 1], rowind: &[0], values: &[1.0], c: &c, l: &[-INF, 0.0], u: &[0.0, 1.0], ..p };
            let z = [-5e-8, c[1]];
            let a = Point { x: &[0.0, 0.0], z: &z, side: &[Upper, Lower, Basic], ..a };
            assert_eq!(p.optimal(&a, 1e-7, 1e-7).is_ok(), good);
            assert!(p.optimal(&a, 1e-7, 4e-7).is_ok());
            assert!(p.optimal(&a, 1e-7, 4e-8).is_err());
        }
        // a margin that is too large by 1e-11
        let p = one(&[0.0], &[0.0], &[1.0], &[INF], &[0.0], &[1.0]);
        assert!(p.farkas(&[1.0], &[0.0], 1.0, INF).is_ok());
        assert!(p.farkas(&[1.0], &[0.0], 1.0 + 1e-11, INF).is_err());
        // an entry given twice
        let p = Lp { colptr: &[0, 2], rowind: &[0, 0], values: &[1.0, -1.0], ..p };
        assert!(p.farkas(&[1.0], &[0.0], 1.0, INF).is_err());
        // the basis is a column of zeros
        let p = one(&[0.0], &[0.0], &[0.0], &[0.0], &[0.0], &[1.0]);
        let a = Point { x: &[0.0], y: &[0.0], z: &[0.0], side: &[Basic, Lower], objective: 0.0, ..GOOD };
        assert_eq!(p.state(&a), Ok(BasisTest::Singular));
        assert!(p.optimal(&a, 1e-7, 1e-7).is_err());
    }

    /// Each answer is right but for one thing, and refused for that alone; `check/mutants.py` takes the tests away one
    /// by one.
    #[test]
    fn one_fault_at_a_time() {
        // min 0 x over 0 <= x <= 1 with a free row
        let p = one(&[1.0], &[0.0], &[-INF], &[INF], &[0.0], &[1.0]);
        let a = Point { x: &[0.0], y: &[0.0], z: &[0.0], side: &[Lower, Basic], objective: 0.0, ..GOOD };
        assert!(p.optimal(&a, 1e-7, 1e-7).is_ok());
        assert!(p.state(&Point { side: &[Lower, Free], ..a }).is_err()); // no member
        assert!(p.state(&Point { side: &[Basic, Basic], ..a }).is_err()); // two
        assert!(p.state(&Point { side: &[Lower], ..a }).is_err());
        for v in [f64::NAN, INF, -1.0] {
            assert!(p.optimal(&a, v, 1e-7).is_err() && p.optimal(&a, 1e-7, v).is_err());
        }
        // the row at a bound that it does not have; free, but with a bound
        let b = Point { side: &[Basic, Lower], ..a };
        assert!(p.state(&b).is_err() && p.state(&Point { primal: INF, ..b }).is_err());
        assert!(p.state(&Point { side: &[Basic, Upper], primal: INF, ..b }).is_err());
        assert!(p.state(&Point { side: &[Basic, Free], ..b }).is_ok());
        for (rl, ru) in [([0.0], [INF]), ([-INF], [0.0])] {
            assert!(Lp { rl: &rl, ru: &ru, ..p }.state(&Point { side: &[Basic, Free], ..b }).is_err());
        }
        // rays: one that leaves x <= 1, one with a free row at 1e400
        let p = one(&[1.0], &[-1.0], &[-INF], &[INF], &[0.0], &[1.0]);
        assert!(p.ray(&[1.0], -1.0, 0.0).is_err());
        assert!(Lp { u: &[INF], ..p }.ray(&[1.0], -1.0, 0.0).is_ok());
        assert!(Lp { u: &[INF], values: &[1e200], ..p }.ray(&[1e200], -1e200, 0.0).is_err());
        // Farkas: a = |y| = 1 + e, so that z = -+(1 + 2e + e^2) is no double; the sum is 2 + 2e - |z| = 1 - e^2 < 1
        const A: f64 = 1.0 + REL;
        const Z: f64 = 1.0 + 2.0 * REL;
        let p = one(&[A], &[0.0], &[2.0], &[INF], &[-INF], &[1.0]);
        assert!(p.farkas(&[A], &[-Z], 1.0 - 2.0 * REL, INF).is_ok());
        assert!(p.farkas(&[A], &[-Z], 1.0, INF).is_err());
        let p = one(&[A], &[0.0], &[-INF], &[-2.0], &[-1.0], &[INF]);
        assert!(p.farkas(&[-A], &[Z], 1.0 - 2.0 * REL, INF).is_ok());
        assert!(p.farkas(&[-A], &[Z], 1.0, INF).is_err());
        // (1 + e)^2 x >= (1 + e)^2 has the solution x = 1
        let p = one(&[A], &[0.0], &[A], &[INF], &[-INF], &[INF]);
        assert!(p.farkas(&[A], &[-Z], Z, 1.0 - 4.0 * REL).is_ok());
        assert!(p.farkas(&[A], &[-Z], Z, 1.0).is_err());
    }

    #[test]
    fn answers_without_meaning() {
        let p = one(&[1e200], &[1.0], &[-INF], &[INF], &[1e200], &[INF]);
        let a = Point { x: &[1e200], y: &[0.0], z: &[1.0], side: &[Lower, Basic], objective: 1e200, ..GOOD };
        let a = Point { primal: INF, dual: INF, gap: INF, ..a };
        assert!(p.overflowed(&a).is_ok()); // the activity is 1e400
        for v in [f64::NAN, 0.0, -INF, f64::MAX] {
            assert!(p.overflowed(&Point { primal: v, ..a }).is_err());
            assert!(p.overflowed(&Point { dual: v, ..a }).is_err());
            assert!(p.overflowed(&Point { gap: v, ..a }).is_err());
        }
        assert!(p.overflowed(&Point { x: &[f64::NAN], ..a }).is_err());
        assert!(p.overflowed(&Point { objective: f64::NAN, ..a }).is_err());
        assert!(p.overflowed(&Point { x: &[], ..a }).is_err());
        assert!(p.overflowed(&Point { side: &[Basic, Basic], ..a }).is_err());
        assert!(p.overflowed(&Point { side: &[Lower, Lower], ..a }).is_err());
        assert!(p.overflowed(&Point { side: &[Upper, Basic], ..a }).is_err());
        assert!(p.overflowed(&Point { x: &[1e100], ..a }).is_err()); // no reason
        assert!(p.overflowed(&Point { x: &[1e100], y: &[1e200], ..a }).is_ok());
        assert!(p.overflowed(&Point { x: &[1e100], y: &[INF], ..a }).is_ok());
        assert!(Lp { c: &[1e200], ..p }.overflowed(&Point { x: &[1e108], ..a }).is_ok());
        // crossed bounds
        let p = one(&[1.0], &[1.0], &[2.0], &[1.0], &[0.0], &[INF]);
        assert!(p.crossed(1, &a).is_ok());
        assert!(p.crossed(0, &a).is_err() && p.crossed(2, &a).is_err() && p.crossed(8, &a).is_err());
        assert!(p.crossed(1, &Point { side: &[Lower, Lower], ..a }).is_err());
        assert!(p.crossed(1, &Point { z: &[], ..a }).is_err());
        assert!(p.crossed(1, &Point { primal: f64::NAN, ..a }).is_err());
        let nan = &[f64::NAN];
        let column = Lp { rl: &[1.0], ru: &[2.0], l: &[3.0], u: &[2.0], ..p };
        assert!(column.crossed(0, &a).is_ok());
        for bad in [Point { x: nan, ..a }, Point { y: nan, ..a }, Point { z: nan, ..a }, Point { objective: f64::NAN, ..a }] {
            assert!(p.crossed(1, &bad).is_err() && column.crossed(0, &bad).is_err());
        }
    }

    #[test]
    fn violations_beyond_the_range() {
        const V: f64 = 1.7e308;
        // x basic at -V, l = V
        let p = one(&[1.0], &[0.0], &[-V], &[INF], &[V], &[INF]);
        let a = Point { x: &[-V], y: &[0.0], z: &[0.0], side: &[Basic, Lower], objective: 0.0, primal: INF, ..GOOD };
        assert!(p.state(&a).is_ok());
        for v in [0.0, 1.0, -5.0, V, f64::MAX, f64::NAN, -INF] {
            assert!(p.state(&Point { primal: v, ..a }).is_err(), "{v}");
        }
        // the violation V + 1e293 is in range
        let p = one(&[1.0], &[0.0], &[-1e293], &[INF], &[V], &[INF]);
        let a = Point { x: &[-1e293], primal: V + 1e293, ..a };
        assert!(p.state(&a).is_ok() && V + 1e293 != V);
        for v in [INF, V, f64::MAX] {
            assert!(p.state(&Point { primal: v, ..a }).is_err(), "{v}");
        }
        // comparison of sums
        let sum = |v: &[f64]| {
            let mut a = Acc::default();
            v.iter().for_each(|v| a.add(*v));
            a
        };
        assert!(sum(&[V, ETA]).reaches(&sum(&[V])) && !sum(&[V]).reaches(&sum(&[V, ETA])));
        assert!(sum(&[]).reaches(&sum(&[])) && !sum(&[]).reaches(&sum(&[ETA])));
    }

    #[test]
    fn right_answers_at_the_ends_of_the_range() {
        // min 5e-324 x over x >= 0 with a free empty row
        let p = one(&[0.0], &[ETA], &[-INF], &[INF], &[0.0], &[INF]);
        let a = Point { x: &[0.0], y: &[0.0], z: &[ETA], side: &[Lower, Basic], objective: 0.0, ..GOOD };
        assert!(p.optimal(&a, 1e-7, 1e-7).is_ok());
        // the activity is -f64::MAX
        let p = one(&[1.0], &[0.0], &[-INF], &[INF], &[-f64::MAX], &[INF]);
        let a = Point { x: &[-f64::MAX], z: &[0.0], ..a };
        assert!(p.optimal(&a, 1e-7, 1e-7).is_ok());
    }

    #[test]
    fn overflow_is_refused() {
        // the true z is -1e400
        let p = one(&[1e200], &[0.0], &[0.0], &[0.0], &[-1.0], &[INF]);
        let a = Point { x: &[0.0], y: &[1e200], z: &[0.0], side: &[Basic, Lower], objective: 0.0, ..GOOD };
        for z in [0.0, -f64::MAX, -INF] {
            assert!(p.optimal(&Point { z: &[z], ..a }, 1e-7, 1e-7).is_err());
        }
        // an activity of 1e400 on a free row
        let p = one(&[1e200], &[0.0], &[-INF], &[INF], &[1e200], &[INF]);
        let a = Point { x: &[1e200], y: &[0.0], z: &[0.0], side: &[Lower, Basic], objective: 0.0, ..GOOD };
        assert!(p.optimal(&a, 1e-7, 1e-7).is_err());
        assert!(one(&[f64::NAN], &[0.0], &[0.0], &[1.0], &[0.0], &[1.0]).farkas(&[1.0], &[0.0], 1.0, INF).is_err());
    }

    #[test]
    fn broken_proofs_are_refused() {
        // x + y >= 1 and x + y <= 0
        let mut p = lp();
        p.values = &[1.0, 1.0, 1.0, 1.0];
        p.rl = &[1.0, -INF];
        p.ru = &[INF, 0.0];
        let z = &[0.0, 0.0];
        assert!(p.farkas(&[1.0, -1.0], z, 1.0, INF).is_ok());
        assert!(p.farkas(&[1.0, -1.0], z, 2.0, INF).is_err());
        assert!(p.farkas(&[1.0, -1.0], z, 0.5, INF).is_err());
        assert!(p.farkas(&[1.0, -1.0], z, 1.0, 1e9).is_err());
        assert!(p.farkas(&[1.0, -1.0], &[0.0, 1e-9], 1.0, INF).is_err());
        assert!(p.farkas(&[1.0, 1.0], &[-2.0, -2.0], 1.0, INF).is_err()); // an infinite bound
        assert!(p.farkas(&[-1.0, -1.0], &[2.0, 2.0], 1.0, INF).is_err());
        assert!(p.farkas(&[0.0, -1.0], &[1.0, 1.0], 1.0, INF).is_err()); // proves nothing
        assert!(p.farkas(&[f64::NAN, -1.0], z, 1.0, INF).is_err());
        // x free, so that z = -1/2 is dust: 1 / (1/2 + 1/2) = 1
        p.l = &[-INF, -INF];
        assert!(p.farkas(&[1.0, -0.5], &[-0.5, -0.5], 1.0, 0.99).is_ok());
        assert!(p.farkas(&[1.0, -0.5], &[0.5, 0.5], 1.0, 0.99).is_err());
        assert!(p.farkas(&[1.0, -0.5], &[-0.5, -0.5], 1.0, 1.0).is_err());
        assert!(p.farkas(&[1.0, -0.5], &[-0.5, -0.5], 1.0, INF).is_err());
        // min -x - y with x - y = 0
        let mut p = lp();
        p.c = &[-1.0, -1.0];
        assert!(p.ray(&[2.0, 2.0], -4.0, 0.0).is_ok());
        for cost in [4.0, -4.1, 0.0, f64::NAN, -INF] {
            assert!(p.ray(&[2.0, 2.0], cost, 0.0).is_err());
        }
        assert!(p.ray(&[2.0, 2.0], -4.0, 1e-12).is_err()); // overstated
        assert!(p.ray(&[-2.0, -2.0], 4.0, 0.0).is_err());
        assert!(p.ray(&[2.0, 1.0], -3.0, 0.0).is_err());
        assert!(p.ray(&[2.0, 1.0], -3.0, 0.5).is_ok());
        assert!(p.ray(&[f64::NAN, 1.0], -3.0, 0.5).is_err());
        let at = Point { z: &[-1.0, -1.0], y: &[0.0, 0.0], objective: -1.0, dual: 1.0, gap: 1.0, ..GOOD };
        assert!(p.unbounded(&at, 1e-7, (&[2.0, 2.0], -4.0, 0.0), true).is_ok());
        assert!(p.unbounded(&at, 1e-7, (&[2.0, 2.0], -4.0, 0.0), false).is_err());
        assert!(p.unbounded(&at, 1e-7, (&[2.0, 1.0], -3.0, 0.5), false).is_err());
        assert!(p.unbounded(&Point { objective: 1.0, ..at }, 1e-7, (&[2.0, 2.0], -4.0, 0.0), true).is_err());
        p.c = &[1.0, -1.0];
        assert!(p.ray(&[2.0, 2.0], 0.0, 0.0).is_err()); // c'd = 0
    }

    #[test]
    fn false_proofs_at_the_ends_of_the_range() {
        // 1e-160 x >= 1e160 has the solution 1e320
        for l in [-INF, 0.0] {
            let (rl, l) = ([1e160], [l]);
            let p = one(&[1e-160], &[0.0], &rl, &[INF], &l, &[INF]);
            assert!(p.farkas(&[1.0], &[-1e-160], 1e160, INF).is_err());
            assert!(p.farkas(&[1.0], &[-1e-160], 1e160, f64::MAX).is_ok());
        }
        // 2^-1023 x >= 1/2 has the solution 2^1022
        let a = [two(-1023)];
        for u in [two(1023), INF] {
            let u = [u];
            let p = one(&a, &[0.0], &[0.5], &[INF], &[0.0], &u);
            for margin in [0.5, ETA] {
                assert!(p.farkas(&[1.0], &[-a[0]], margin, INF).is_err());
            }
        }
        // min -x with x <= 1 as a row
        let p = one(&[1.0], &[-1.0], &[-INF], &[1.0], &[0.0], &[INF]);
        assert!(p.ray(&[two(-1030)], -two(-1030), 0.0).is_err());
        assert!(p.ray(&[two(-1030)], -two(-1030), 1e-9).is_err());
        // a sum of 1e400
        let p = one(&[1e200], &[0.0], &[1.0], &[INF], &[0.0], &[1.0]);
        assert!(p.farkas(&[1e200], &[-f64::MAX], 1e200, INF).is_err());
    }

    #[test]
    fn singular_bases_of_any_size() {
        // columns e_j + e_(j+1), cyclic: singular for even m, nonsingular for odd m; then two equal columns
        for (m, equal, good) in [(80, false, false), (81, false, true), (3001, false, true), (3000, false, false), (81, true, false)] {
            let mut ind: Vec<usize> = (0..m).flat_map(|j| [j, (j + 1) % m]).collect();
            if equal {
                (ind[2], ind[3]) = (0, 1);
            }
            let ptr: Vec<usize> = (0..=m).map(|j| 2 * j).collect();
            let (val, zero) = (vec![1.0; 2 * m], vec![0.0; m]);
            let p = Lp { m, n: m, colptr: &ptr, rowind: &ind, values: &val, c: &zero, rl: &zero, ru: &zero, l: &zero, u: &zero };
            let side: Vec<Side> = (0..2 * m).map(|k| if k < m { Basic } else { Lower }).collect();
            assert_eq!(p.nonsingular(&side), if good { BasisTest::Nonsingular } else { BasisTest::Singular }, "{m} {equal}");
        }
        // two columns whose only entries are in the same row
        let zero = [0.0; 2];
        let p = Lp { m: 2, n: 2, colptr: &[0, 1, 2], rowind: &[0, 0], values: &[1.0, 2.0], c: &zero, rl: &zero, ru: &zero, l: &zero, u: &zero };
        assert_eq!(p.nonsingular(&[Basic, Basic, Lower, Lower]), BasisTest::Singular);
        // the work limit: columns e_j + e_(j+1), cyclic, with 1 in one more place; no column or row has a single entry
        let m = 21_000;
        let ind: Vec<usize> = (0..m).flat_map(|j| [j, (j + 1) % m, (j + 7000) % m]).collect();
        let ptr: Vec<usize> = (0..=m).map(|j| 3 * j).collect();
        let (val, zero) = (vec![1.0; 3 * m], vec![0.0; m]);
        let p = Lp { m, n: m, colptr: &ptr, rowind: &ind, values: &val, c: &zero, rl: &zero, ru: &zero, l: &zero, u: &zero };
        let side: Vec<Side> = (0..2 * m).map(|k| if k < m { Basic } else { Lower }).collect();
        assert_eq!(p.nonsingular(&side), BasisTest::Untested);
        // full matrices: random, and with a row that is the sum of two others
        let mut s = 88172645463325252u64; // xor64 of Marsaglia, Xorshift RNGs, J. Statistical Software 8 (2003) 14
        for (m, dependent) in [(1, false), (30, false), (30, true), (150, false), (150, true), (400, true), (1201, false)] {
            let mut val = vec![0.0; m * m];
            for v in &mut val {
                s ^= s << 13;
                s ^= s >> 7;
                s ^= s << 17;
                *v = (s >> 40) as f64 / 1024.0 - 3000.0;
            }
            if dependent {
                (0..m).for_each(|j| val[j * m + 2] = val[j * m] + val[j * m + 1]);
            }
            let ptr: Vec<usize> = (0..=m).map(|j| m * j).collect();
            let ind: Vec<usize> = (0..m * m).map(|k| k % m).collect();
            let zero = vec![0.0; m];
            let p = Lp { m, n: m, colptr: &ptr, rowind: &ind, values: &val, c: &zero, rl: &zero, ru: &zero, l: &zero, u: &zero };
            let side: Vec<Side> = (0..2 * m).map(|k| if k < m { Basic } else { Lower }).collect();
            assert_eq!(p.nonsingular(&side), if m > 1200 { BasisTest::Untested } else if dependent { BasisTest::Singular } else { BasisTest::Nonsingular }, "{m}");
        }
    }
}
