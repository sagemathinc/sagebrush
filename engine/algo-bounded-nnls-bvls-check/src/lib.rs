//! Independent check of a bounded least squares solution. Shares no code and no method of arithmetic with the solver.
//! Every sum of products is formed without any rounding, as one long integer (`Exact`); the few norms and quotients that a
//! tolerance needs are computed in doubles with a separate exponent (`Wide`), so nothing can under- or overflow.
//! Also: the exact optimum of small integer problems, by trying every active set in rational arithmetic.
//!
//! This is schoolbook integer arithmetic, not compared with any text. A checker only: it never ships.

use std::cmp::Ordering;

/// Words of an `Exact`, and the weight 2^-UNIT of its lowest bit. A product of three doubles is a multiple of 2^-3222 below 2^3072;
/// 128 bits are left for the number of terms.
const WORDS: usize = 101;
const UNIT: i32 = 3222;

/// x = (-1)^neg m 2^e with an integer m < 2^53
fn split(x: f64) -> (bool, u64, i32) {
    assert!(x.is_finite());
    let bits = x.to_bits();
    let (e, f) = ((bits >> 52 & 0x7ff) as i32, bits & ((1 << 52) - 1));
    if e == 0 { (x.is_sign_negative(), f, -1074) } else { (x.is_sign_negative(), f | 1 << 52, e - 1075) }
}

/// An exact sum of doubles and of products of two or three doubles: an integer in two's complement times 2^-UNIT.
#[derive(Clone)]
pub struct Exact([u64; WORDS]);

impl Default for Exact {
    fn default() -> Self {
        Exact([0; WORDS])
    }
}

/// A finished sum: sign, magnitude (without the zero words at both ends) and the exponent of its lowest bit.
#[derive(Clone, Default)]
pub struct Fixed {
    neg: bool,
    words: Vec<u64>,
    low: i32,
}

impl Exact {
    /// += (-1)^neg m 2^e
    fn put(&mut self, neg: bool, m: u128, e: i32) {
        if m == 0 {
            return;
        }
        // (words of a sum q reach below the bits that q has: those are 0)
        let below = (-UNIT - e).max(0) as u32;
        assert!(m.trailing_zeros() >= below, "more than three factors");
        let (m, at) = (m >> below, (e + UNIT).max(0) as usize);
        let (word, bit) = (at / 64, at % 64);
        let v = [(m << bit) as u64, ((m << bit) >> 64) as u64, if bit == 0 { 0 } else { (m >> (128 - bit)) as u64 }];
        let mut carry = false;
        for (k, w) in self.0[word..].iter_mut().enumerate() {
            if k > 2 && !carry {
                break;
            }
            let t = if k > 2 { 0 } else { v[k] };
            let ((x, c), (y, d));
            if neg {
                (x, c) = w.overflowing_sub(t);
                (y, d) = x.overflowing_sub(carry as u64);
            } else {
                (x, c) = w.overflowing_add(t);
                (y, d) = x.overflowing_add(carry as u64);
            }
            *w = y;
            carry = c | d;
        }
    }
    pub fn add(&mut self, a: f64) {
        self.add_product(a, 1.0);
    }
    pub fn add_product(&mut self, a: f64, b: f64) {
        let ((s, m, e), (t, n, f)) = (split(a), split(b));
        self.put(s != t, m as u128 * n as u128, e + f);
    }
    /// += q c, for a sum q of products of two doubles
    pub fn add_times(&mut self, q: &Fixed, c: f64) {
        let (s, m, e) = split(c);
        for (k, &w) in q.words.iter().enumerate() {
            self.put(s != q.neg, w as u128 * m as u128, q.low + 64 * k as i32 + e);
        }
    }
    pub fn sign(&self) -> Ordering {
        if self.0[WORDS - 1] >> 63 == 1 {
            Ordering::Less
        } else if self.0.iter().all(|&w| w == 0) {
            Ordering::Equal
        } else {
            Ordering::Greater
        }
    }
    pub fn fixed(&self) -> Fixed {
        let neg = self.sign() == Ordering::Less;
        let mut w = self.0;
        if neg {
            let mut carry = true;
            for x in &mut w {
                (*x, carry) = (!*x).overflowing_add(carry as u64);
            }
        }
        let Some(top) = w.iter().rposition(|&x| x != 0) else { return Fixed::default() };
        let from = w.iter().position(|&x| x != 0).unwrap();
        Fixed { neg, words: w[from..=top].to_vec(), low: 64 * from as i32 - UNIT }
    }
    pub fn wide(&self) -> Wide {
        self.fixed().wide()
    }
    /// Rounded (or cut: relative error below 2^-51).
    pub fn value(&self) -> f64 {
        self.wide().value()
    }
}

impl Fixed {
    fn of(x: f64) -> Fixed {
        let mut s = Exact::default();
        s.add(x);
        s.fixed()
    }
    fn trim(neg: bool, mut words: Vec<u64>, low: i32) -> Fixed {
        while words.last() == Some(&0) {
            words.pop();
        }
        let Some(from) = words.iter().position(|&w| w != 0) else { return Fixed::default() };
        words.drain(..from);
        Fixed { neg, words, low: low + 64 * from as i32 }
    }
    fn negative(mut self) -> Fixed {
        self.neg = !self.neg;
        self
    }
    fn plus(&self, o: &Fixed) -> Fixed {
        if self.words.is_empty() || o.words.is_empty() {
            return if o.words.is_empty() { self.clone() } else { o.clone() };
        }
        // (`low` of every number is the same modulo 64)
        let end = |f: &Fixed| f.low + 64 * f.words.len() as i32;
        let (low, high) = (self.low.min(o.low), end(self).max(end(o)));
        let word = |f: &Fixed, k: usize| usize::try_from((low - f.low) / 64 + k as i32).ok().and_then(|k| f.words.get(k)).copied().unwrap_or(0);
        let n = ((high - low) / 64) as usize;
        let sum = |p: &Fixed, q: &Fixed, minus: bool| {
            let mut carry = minus;
            let words: Vec<u64> = (0..n)
                .map(|k| {
                    let t = word(q, k);
                    let (x, c) = word(p, k).overflowing_add(if minus { !t } else { t });
                    let (x, d) = x.overflowing_add(carry as u64);
                    carry = c | d;
                    x
                })
                .collect();
            (words, carry)
        };
        if self.neg == o.neg {
            let (mut words, carry) = sum(self, o, false);
            words.push(carry as u64);
            return Fixed::trim(self.neg, words, low);
        }
        let (words, intact) = sum(self, o, true);
        if intact { Fixed::trim(self.neg, words, low) } else { Fixed::trim(o.neg, sum(o, self, true).0, low) }
    }
    fn times(&self, o: &Fixed) -> Fixed {
        let mut words = vec![0u64; self.words.len() + o.words.len()];
        for (i, &p) in self.words.iter().enumerate() {
            let mut carry = 0u128;
            for (j, &q) in o.words.iter().enumerate() {
                let t = p as u128 * q as u128 + words[i + j] as u128 + carry;
                (words[i + j], carry) = (t as u64, t >> 64);
            }
            words[i + o.words.len()] = carry as u64;
        }
        // (products keep `low` the same modulo 64: move them up to the multiples of the sums)
        let mut p = Fixed::trim(self.neg != o.neg, words, self.low + o.low);
        let up = (p.low + UNIT).rem_euclid(64) as u32;
        if up > 0 && !p.words.is_empty() {
            let mut carry = 0;
            for w in &mut p.words {
                (*w, carry) = (*w << up | carry, *w >> (64 - up));
            }
            p.words.push(carry);
            p = Fixed::trim(p.neg, p.words, p.low - up as i32);
        }
        p
    }
    fn sign(&self) -> Ordering {
        if self.words.is_empty() { Ordering::Equal } else if self.neg { Ordering::Less } else { Ordering::Greater }
    }
    pub fn wide(&self) -> Wide {
        let n = self.words.len();
        let mut v = Wide::default();
        for k in n.saturating_sub(3)..n {
            v = v.plus(Wide::new(self.words[k] as f64, self.low + 64 * k as i32));
        }
        if self.neg { Wide { f: -v.f, e: v.e } } else { v }
    }
}

/// f 2^e with f = 0 or 1 <= |f| < 2: a double without its limits on the exponent.
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Wide {
    f: f64,
    e: i32,
}

impl Wide {
    pub fn new(x: f64, e: i32) -> Wide {
        let (neg, m, k) = split(x);
        if m == 0 {
            return Wide::default();
        }
        let top = 63 - m.leading_zeros() as i32;
        let f = m as f64 / 2f64.powi(top);
        Wide { f: if neg { -f } else { f }, e: k + top + e }
    }
    fn times(self, o: Wide) -> Wide {
        Wide::new(self.f * o.f, self.e + o.e)
    }
    fn over(self, o: Wide) -> Wide {
        assert!(o.f != 0.0);
        Wide::new(self.f / o.f, self.e - o.e)
    }
    fn plus(self, o: Wide) -> Wide {
        if self.f == 0.0 {
            return o;
        }
        if o.f == 0.0 {
            return self;
        }
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        Wide::new(a.f + b.f * 2f64.powi((b.e - a.e).max(-200)), a.e)
    }
    fn abs(self) -> Wide {
        Wide { f: self.f.abs(), e: self.e }
    }
    fn root(self) -> Wide {
        let odd = self.e.rem_euclid(2);
        Wide::new((self.f * f64::from(1 + odd)).sqrt(), (self.e - odd) / 2)
    }
    fn above(self, o: Wide) -> bool {
        self.plus(Wide { f: -o.f, e: o.e }).f > 0.0
    }
    fn max(self, o: Wide) -> Wide {
        if o.above(self) { o } else { self }
    }
    pub fn value(self) -> f64 {
        if self.e > 1023 {
            return self.f * f64::INFINITY;
        }
        let e = self.e.max(-1100);
        self.f * 2f64.powi(e / 2) * 2f64.powi(e - e / 2)
    }
}

fn wide(x: f64) -> Wide {
    Wide::new(x, 0)
}

/// Dense data, column by column.
pub struct Data<'a> {
    pub m: usize,
    pub n: usize,
    pub a: &'a [f64],
    pub b: &'a [f64],
    pub l: &'a [f64],
    pub u: &'a [f64],
}

#[derive(Debug, PartialEq, Clone)]
pub enum Refusal {
    /// Lengths that disagree, or an index out of range.
    Size,
    /// NaN or infinity in A, b, w or the claimed bound, or a NaN bound of a variable.
    NotFinite,
    /// x_j isn't a number, or outside its bounds.
    Infeasible(usize),
    /// Gradient of the wrong sign (or nonzero at a free variable) beyond the tolerance.
    Gradient(usize),
    /// Residual and dual vector differ by more than rounding in this row.
    Row(usize),
    /// A'w has the wrong sign here, by more than rounding of the data can explain (or, for `Optimal`, rounding of w).
    Sign(usize),
    /// The claimed lower bound isn't implied by w.
    Bound,
    /// The minimiser isn't unique, or not to be shown so: the columns that may move are dependent.
    Several,
    /// The one minimiser is farther from x_j than claimed.
    Far(usize),
}

pub struct Report {
    pub residual: Vec<f64>,
    pub gradient: Vec<f64>,
    /// ||b - A x||
    pub norm: f64,
    /// ||b - A x||^2 / 2
    pub half: f64,
    /// Largest violation / (10 max(m,n) eps ||a_j|| scale) for scale = ||b||, and for ||b|| + sum ||a_k|| |x_k|.
    pub ratio: f64,
    pub ratio_backward: f64,
    worst: usize,
    exact: Vec<Exact>,
    norms: Vec<Wide>,
}

/// ||v||: the squares are added without rounding, however many they are.
fn length(v: &[f64]) -> Wide {
    let mut s = Exact::default();
    v.iter().for_each(|&x| s.add_product(x, x));
    s.wide().root()
}

/// v / size as a double; 0 / 0 = 0
fn quotient(v: Wide, size: Wide) -> f64 {
    if v.f == 0.0 {
        0.0
    } else if size.f == 0.0 {
        f64::INFINITY
    } else {
        v.over(size).value()
    }
}

/// Feasibility (exact) and the KKT violations.
pub fn examine(d: &Data, x: &[f64]) -> Result<Report, Refusal> {
    let (m, n) = (d.m, d.n);
    if d.a.len() != m * n || d.b.len() != m || d.l.len() != n || d.u.len() != n || x.len() != n {
        return Err(Refusal::Size);
    }
    if d.a.iter().chain(d.b).any(|v| !v.is_finite()) || d.l.iter().chain(d.u).any(|v| v.is_nan()) {
        return Err(Refusal::NotFinite);
    }
    if let Some(j) = (0..n).find(|&j| !(x[j].is_finite() && d.l[j] <= x[j] && x[j] <= d.u[j])) {
        return Err(Refusal::Infeasible(j));
    }
    let exact: Vec<Exact> = (0..m)
        .map(|i| {
            let mut s = Exact::default();
            s.add(d.b[i]);
            (0..n).for_each(|j| s.add_product(-d.a[i + j * m], x[j]));
            s
        })
        .collect();
    let fixed: Vec<Fixed> = exact.iter().map(Exact::fixed).collect();
    let square = fixed.iter().fold(Wide::default(), |s, r| s.plus(r.wide().times(r.wide())));
    let norms: Vec<Wide> = (0..n).map(|j| length(&d.a[j * m..(j + 1) * m])).collect();
    let small = length(d.b);
    let large = x.iter().zip(&norms).fold(small, |s, (&x, &a)| s.plus(wide(x).abs().times(a)));
    let unit = wide(10.0 * m.max(n) as f64 * f64::EPSILON);
    let mut rep = Report {
        residual: fixed.iter().map(|r| r.wide().value()).collect(),
        gradient: vec![],
        norm: square.root().value(),
        half: square.times(wide(0.5)).value(),
        ratio: 0.0,
        ratio_backward: 0.0,
        worst: 0,
        exact,
        norms,
    };
    for j in 0..n {
        let mut s = Exact::default();
        fixed.iter().enumerate().for_each(|(i, r)| s.add_times(r, -d.a[i + j * m]));
        let g = s.wide();
        rep.gradient.push(g.value());
        // A positive gradient is a violation unless x_j can't decrease; a negative one unless it can't increase.
        if (g.f > 0.0 && x[j] > d.l[j]) || (g.f < 0.0 && x[j] < d.u[j]) {
            let v = quotient(g.abs(), rep.norms[j].times(unit).times(small));
            if v > rep.ratio {
                (rep.ratio, rep.worst) = (v, j);
            }
            rep.ratio_backward = rep.ratio_backward.max(quotient(g.abs(), rep.norms[j].times(unit).times(large)));
        }
    }
    Ok(rep)
}

/// Rounding of the tolerances themselves: sums over the rows, and over the terms of a row, are exact; S is
/// a sum of n terms in doubles, a relative error of about n 2^-52 (below this for n <= 4000), and a few operations are left.
const EASE: f64 = 1.0 + 1.0 / (1u64 << 40) as f64;

pub struct Certificate {
    /// The largest part of what is allowed that a row or a sign uses; above 1: refused.
    pub ratio: f64,
    pub change: f64,
    pub refusal: Option<Refusal>,
}

/// How far (x, w) is within the certificate of SPEC.md: the largest of the row test and of the test on what is open, each as a fraction
/// of what is allowed, and the refusal that a value above 1 deserves. w is given as a sum w + low.
/// 1. |r_i - w_i| <= 4 eps (|b_i| + sum_j |a_ij x_j|) in every row;
/// 2. v_j <= 2^-48 sum_i |a_ij w_i| for every j, v_j the KKT violation of -A'w; `change` is the largest v_j over that sum.
pub fn certificate(d: &Data, x: &[f64], rep: &Report, w: &[f64], low: &[f64]) -> Result<Certificate, Refusal> {
    if w.len() != d.m || low.len() != d.m {
        return Err(Refusal::Size);
    }
    if w.iter().zip(low).any(|(w, l)| !(w.is_finite() && l.is_finite())) {
        return Err(Refusal::NotFinite);
    }
    let (mut most, mut why) = (0.0f64, None);
    for i in 0..d.m {
        let mut s = rep.exact[i].clone();
        s.add(-w[i]);
        s.add(-low[i]);
        let mut size = Exact::default();
        size.add(d.b[i].abs());
        for j in 0..d.n {
            size.add_product(d.a[i + j * d.m].abs(), x[j].abs());
        }
        let v = quotient(s.wide().abs(), size.wide().times(wide(4.0 * f64::EPSILON)));
        if v > most {
            (most, why) = (v, Some(Refusal::Row(i)));
        }
    }
    let mut change = 0.0f64;
    for j in 0..d.n {
        let col = &d.a[j * d.m..(j + 1) * d.m];
        let (mut s, mut terms) = (Exact::default(), Exact::default());
        for i in 0..d.m {
            s.add_product(-col[i], w[i]);
            s.add_product(-col[i], low[i]);
            // |w_i| = |w| + (low with the sign of w) if |low| <= |w|, as in what the solver returns; else less, and the test is stricter
            terms.add_product(col[i].abs(), w[i].abs());
            terms.add_product(col[i].abs(), if w[i] < 0.0 { -low[i] } else { low[i] });
        }
        let g = s.wide();
        // may x_j go the way that the sign of g points to?
        if g.f == 0.0 || (if g.f > 0.0 { d.l[j] } else { d.u[j] }) == x[j] {
            continue;
        }
        let v = quotient(g.abs(), terms.wide());
        change = change.max(v);
        let v = v * 2f64.powi(48);
        if v > most {
            (most, why) = (v, Some(Refusal::Sign(j)));
        }
    }
    Ok(Certificate { ratio: most, change, refusal: if most > EASE { why } else { None } })
}

/// How far x_j may be from 0 for the lower bound: 8 max(|x_j|, max_i t_i / max(|a_ij|, 2^-40 ||a_j||)) over the rows with
/// |a_ij| >= 2^-900 ||a_j||, t_i = |b_i| + sum_k |a_ik x_k|.
pub fn radius(d: &Data, rep: &Report, x: &[f64], j: usize) -> f64 {
    let (least, none) = (rep.norms[j].times(Wide::new(1.0, -40)), rep.norms[j].times(Wide::new(1.0, -900)));
    let mut most = wide(x[j]).abs();
    for i in 0..d.m {
        let a = wide(d.a[i + j * d.m]).abs();
        if a.f != 0.0 && !none.above(a) {
            let t = (0..d.n).fold(wide(d.b[i]).abs(), |s, k| s.plus(wide(d.a[i + k * d.m]).times(wide(x[k])).abs()));
            most = most.max(t.over(a.max(least)));
        }
    }
    most.times(wide(8.0)).value()
}

/// Accept x as optimal to the tolerance (backward: the larger of the two scales, and data changed by 2^-48; else signs right to 2^-80), with the
/// certificate. Then ||Ax - b||^2 / 2 exceeds the value at any feasible z by at most ||r - w||^2 / 2 + sum_j v_j |z_j - x_j|.
pub fn accept(d: &Data, x: &[f64], w: &[f64], low: &[f64], backward: bool) -> Result<Report, Refusal> {
    let rep = examine(d, x)?;
    if (if backward { rep.ratio_backward } else { rep.ratio }) > EASE {
        return Err(Refusal::Gradient(rep.worst));
    }
    let c = certificate(d, x, &rep, w, low)?;
    match c.refusal {
        Some(why) => Err(why),
        None if !backward && c.change > EASE * 2f64.powi(-80) => Err(Refusal::Sign(d.n)),
        None => Ok(rep),
    }
}

/// Verify a lower bound for ||Ax - b||^2 / 2 over the feasible points with |x_j| <= R for the listed (j, R), exactly,
/// from the vector w: ||y||^2 / 2 >= -w'y - ||w||^2 / 2 with y = Ax - b.
pub fn accept_bound(d: &Data, w: &[f64], low: &[f64], within: &[(usize, f64)], claim: f64) -> Result<(), Refusal> {
    let (m, n) = (d.m, d.n);
    if d.a.len() != m * n || [d.b.len(), w.len(), low.len()] != [m; 3] || [d.l.len(), d.u.len()] != [n; 2] || within.iter().any(|v| v.0 >= n) {
        return Err(Refusal::Size);
    }
    let data = d.a.iter().chain(d.b).chain(w).chain(low).chain([&claim]);
    if data.chain(within.iter().map(|v| &v.1)).any(|v| !v.is_finite()) || d.l.iter().chain(d.u).any(|v| v.is_nan()) {
        return Err(Refusal::NotFinite);
    }
    if claim <= 0.0 {
        return Ok(());
    }
    let (mut l, mut u) = (d.l.to_vec(), d.u.to_vec());
    for &(j, r) in within {
        l[j] = l[j].max(-r);
        u[j] = u[j].min(r);
    }
    if (0..n).any(|j| l[j] > u[j]) {
        return Err(Refusal::Bound); // (an empty set: every bound holds, and none says anything)
    }
    // twice the bound, so that no half is needed
    let mut s = Exact::default();
    for ((&w, &v), &b) in w.iter().zip(low).zip(d.b) {
        for _ in 0..2 {
            s.add_product(w, b);
            s.add_product(v, b);
            s.add_product(-w, v);
        }
        s.add_product(-w, w);
        s.add_product(-v, v);
    }
    for j in 0..n {
        let mut q = Exact::default();
        for i in 0..m {
            q.add_product(d.a[i + j * m], w[i]);
            q.add_product(d.a[i + j * m], low[i]);
        }
        let end = match q.sign() {
            Ordering::Equal => continue,
            Ordering::Greater => u[j],
            Ordering::Less => l[j],
        };
        if !end.is_finite() {
            return Err(Refusal::Bound);
        }
        let q = q.fixed();
        s.add_times(&q, -end);
        s.add_times(&q, -end);
    }
    s.add(-claim);
    s.add(-claim);
    if s.sign() == Ordering::Less { Err(Refusal::Bound) } else { Ok(()) }
}

/// The determinant, row by row over the sets of columns used so far: no division, so nothing but whole sums and products.
fn determinant(t: &[Vec<Fixed>]) -> Fixed {
    let k = t.len();
    let mut part = vec![Fixed::default(); 1 << k];
    part[0] = Fixed::of(1.0);
    for set in 1..1usize << k {
        let row = set.count_ones() as usize - 1;
        let mut s = Fixed::default();
        for c in (0..k).filter(|c| set >> c & 1 == 1) {
            let v = part[set ^ 1 << c].times(&t[row][c]);
            s = s.plus(&if (set >> c).count_ones() % 2 == 0 { v.negative() } else { v });
        }
        part[set] = s;
    }
    part[(1 << k) - 1].clone()
}

/// A minimiser as numerators over one positive denominator.
struct Minimiser {
    num: Vec<Fixed>,
    den: Fixed,
    /// The columns that are free or have gradient 0 are independent; then there is no other minimiser.
    alone: bool,
}

/// An exact minimiser for any data, n <= 8: the choices (free, at lower, at upper) that differ from the state of x in at most three
/// variables, nearest first, each solved by Cramer's rule, until one satisfies the KKT conditions. None if none does.
fn minimiser(d: &Data, x: &[f64]) -> Option<Minimiser> {
    let n = d.n;
    assert!(n <= 8);
    let column = |j: usize| -> Vec<Fixed> { d.a[j * d.m..(j + 1) * d.m].iter().map(|&v| Fixed::of(v)).collect() };
    let cols: Vec<Vec<Fixed>> = (0..n).map(column).chain([d.b.iter().map(|&v| Fixed::of(v)).collect()]).collect();
    let dot = |p: &[Fixed], q: &[Fixed]| p.iter().zip(q).fold(Fixed::default(), |s, (p, q)| s.plus(&p.times(q)));
    // A'A | A'b
    let g: Vec<Vec<Fixed>> = (0..n).map(|i| (0..=n).map(|j| dot(&cols[i], &cols[j])).collect()).collect();
    let ends: Vec<[Option<Fixed>; 2]> = (0..n).map(|j| [d.l[j], d.u[j]].map(|v| v.is_finite().then(|| Fixed::of(v)))).collect();
    let now: Vec<usize> = (0..n).map(|j| if x[j] == d.l[j] { 1 } else if x[j] == d.u[j] { 2 } else { 0 }).collect();
    let far = |code: usize| (0..n).filter(|&j| code / 3usize.pow(j as u32) % 3 != now[j]).count();
    let mut codes: Vec<(usize, usize)> = (0..3usize.pow(n as u32)).map(|c| (far(c), c)).filter(|c| c.0 <= 3).collect();
    codes.sort();
    'choice: for (_, code) in codes {
        let side: Vec<usize> = (0..n).map(|j| code / 3usize.pow(j as u32) % 3).collect();
        if (0..n).any(|j| side[j] > 0 && ends[j][side[j] - 1].is_none()) {
            continue;
        }
        let free: Vec<usize> = (0..n).filter(|&j| side[j] == 0).collect();
        let minor = |set: &[usize]| -> Vec<Vec<Fixed>> { set.iter().map(|&i| set.iter().map(|&j| g[i][j].clone()).collect()).collect() };
        let t = minor(&free);
        let den = determinant(&t);
        if den.sign() != Ordering::Greater {
            continue; // (a Gram determinant is never negative)
        }
        let held: Vec<Fixed> = (0..n).map(|j| if side[j] == 0 { Fixed::default() } else { ends[j][side[j] - 1].clone().unwrap() }).collect();
        let right: Vec<Fixed> = free.iter().map(|&i| (0..n).fold(g[i][n].clone(), |s, j| s.plus(&g[i][j].times(&held[j]).negative()))).collect();
        let mut num: Vec<Fixed> = held.iter().map(|v| v.times(&den)).collect();
        for (c, &j) in free.iter().enumerate() {
            let mut t = t.clone();
            t.iter_mut().zip(&right).for_each(|(row, r)| row[c] = r.clone());
            num[j] = determinant(&t);
            for (k, wrong) in [Ordering::Less, Ordering::Greater].into_iter().enumerate() {
                if ends[j][k].as_ref().is_some_and(|e| num[j].plus(&e.times(&den).negative()).sign() == wrong) {
                    continue 'choice;
                }
            }
        }
        let mut still = vec![];
        for j in (0..n).filter(|&j| d.l[j] < d.u[j]) {
            let slope = (0..n).fold(g[j][n].times(&den).negative(), |s, k| s.plus(&g[j][k].times(&num[k])));
            match (side[j], slope.sign()) {
                (_, Ordering::Equal) => still.push(j),
                (1, Ordering::Greater) | (2, Ordering::Less) => (),
                _ => continue 'choice,
            }
        }
        let alone = determinant(&minor(&still)).sign() == Ordering::Greater;
        return Some(Minimiser { num, den, alone });
    }
    None
}

/// Verify exactly, for n <= 8, that there is one minimiser and that x_j is within near_j of it. Ok(false): no exact minimiser was found
/// close to the state of x, so nothing is shown either way.
pub fn accept_unique(d: &Data, x: &[f64], near: &[f64]) -> Result<bool, Refusal> {
    examine(d, x)?;
    if near.len() != d.n || d.n > 8 {
        return Err(Refusal::Size);
    }
    if near.iter().any(|v| !v.is_finite()) {
        return Err(Refusal::NotFinite);
    }
    let Some(z) = minimiser(d, x) else { return Ok(false) };
    if !z.alone {
        return Err(Refusal::Several);
    }
    for j in 0..d.n {
        let mut off = Fixed::of(x[j]).times(&z.den).plus(&z.num[j].clone().negative());
        off.neg = false;
        if off.plus(&Fixed::of(near[j]).times(&z.den).negative()).sign() == Ordering::Greater {
            return Err(Refusal::Far(j));
        }
    }
    Ok(true)
}

/// Integer data (bounds: None = infinite), n <= 8. The exact optimum as numerators over one positive denominator,
/// found by solving the normal equations of every choice (free, at lower, at upper) until one satisfies the KKT conditions.
/// Such a choice with independent free columns always exists when some bound of each variable is finite or A has full rank.
pub fn enumerate(m: usize, n: usize, a: &[i64], b: &[i64], l: &[Option<i64>], u: &[Option<i64>]) -> Option<(Vec<i128>, i128)> {
    assert!(n <= 8);
    let at = |i: usize, j: usize| a[i + j * m] as i128;
    'choice: for code in 0..3usize.pow(n as u32) {
        let mut t = code;
        let mut x = vec![0i128; n];
        let mut free = vec![];
        let mut side = vec![0; n];
        for j in 0..n {
            side[j] = t % 3;
            t /= 3;
            match side[j] {
                0 => free.push(j),
                1 => match l[j] {
                    Some(v) => x[j] = v as i128,
                    None => continue 'choice,
                },
                _ => match u[j] {
                    Some(v) => x[j] = v as i128,
                    None => continue 'choice,
                },
            }
        }
        let rest: Vec<i128> = (0..m).map(|i| b[i] as i128 - (0..n).map(|j| at(i, j) * x[j]).sum::<i128>()).collect();
        let k = free.len();
        // Fraction-free elimination (Bareiss) on [A_F'A_F | A_F' rest], then back substitution by Cramer: Gauss-Jordan form.
        let mut t = vec![vec![0i128; k + 1]; k];
        for (r, &p) in free.iter().enumerate() {
            for (c, &q) in free.iter().enumerate() {
                t[r][c] = (0..m).map(|i| at(i, p) * at(i, q)).sum();
            }
            t[r][k] = (0..m).map(|i| at(i, p) * rest[i]).sum();
        }
        let mut last = 1i128;
        for c in 0..k {
            let pivot = t[c][c];
            if pivot == 0 {
                continue 'choice; // (positive semidefinite: a zero pivot means dependent columns)
            }
            for r in 0..k {
                if r != c {
                    let f = t[r][c];
                    for e in 0..=k {
                        t[r][e] = (t[r][e] * pivot - f * t[c][e]) / last;
                    }
                }
            }
            last = pivot;
        }
        let den = last;
        let mut num: Vec<i128> = x.iter().map(|v| v * den).collect();
        for (r, &j) in free.iter().enumerate() {
            num[j] = t[r][k];
            if l[j].is_some_and(|v| num[j] < v as i128 * den) || u[j].is_some_and(|v| num[j] > v as i128 * den) {
                continue 'choice;
            }
        }
        let r: Vec<i128> = (0..m).map(|i| b[i] as i128 * den - (0..n).map(|j| at(i, j) * num[j]).sum::<i128>()).collect();
        for j in 0..n {
            let g: i128 = -(0..m).map(|i| at(i, j) * r[i]).sum::<i128>();
            if l[j].is_some() && l[j] == u[j] {
                continue;
            }
            if (side[j] == 0 && g != 0) || (side[j] == 1 && g < 0) || (side[j] == 2 && g > 0) {
                continue 'choice;
            }
        }
        return Some((num, den));
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    const INF: f64 = f64::INFINITY;

    fn p(e: i32) -> f64 {
        Wide::new(1.0, e).value()
    }

    #[test]
    fn exact_sums() {
        let mut s = Exact::default();
        for x in [1e200, 1.0, -1e200, 1e-200, 1e100, -1.0, -1e100] {
            s.add(x);
        }
        assert!((s.value() / 1e-200 - 1.0).abs() < 1e-15);
        s.add(-1e-200);
        assert_eq!((s.sign(), s.value()), (Ordering::Equal, 0.0));
        s.add_product(-5e-324, 5e-324);
        assert_eq!((s.sign(), s.wide()), (Ordering::Less, Wide { f: -1.0, e: -2148 }));
        let q = s.fixed();
        s.add_times(&q, -5e-324);
        s.add_product(5e-324, 5e-324);
        assert_eq!((s.sign(), s.wide()), (Ordering::Greater, Wide { f: 1.0, e: -3222 }));
        s.add_product(f64::MAX, f64::MAX);
        let q = s.wide();
        assert_eq!((q.e, s.value()), (2047, INF));
        // against 128-bit integers
        let (mut s, mut sum, mut r) = (Exact::default(), 0i128, 1u64);
        for _ in 0..20000 {
            r = r.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            let (a, b) = ((r >> 20) as i64 - (1 << 43), (r << 30 >> 24) as i64 - (1 << 39));
            s.add_product(a as f64, b as f64);
            sum += a as i128 * b as i128;
            assert!((s.value() - sum as f64).abs() <= 1e-15 * (sum as f64).abs() && s.sign() == sum.cmp(&0));
        }
    }

    #[test]
    fn wide_numbers() {
        let (a, b) = (Wide::new(3.0, 5000), Wide::new(-5.0, 4999));
        assert_eq!(a.plus(b), Wide::new(1.0, 4999));
        assert_eq!(a.times(b).over(b), a);
        assert_eq!(a.times(a).root(), a);
        assert!(a.above(b) && !b.above(a) && !a.above(a) && a.max(b) == a);
        assert_eq!((wide(5e-324).value(), wide(-f64::MAX).value(), wide(0.0).value()), (5e-324, -f64::MAX, 0.0));
        assert_eq!((a.value(), b.value(), Wide::new(1.0, -5000).value()), (INF, -INF, 0.0));
    }

    fn unit<'a>(b: &'a [f64], l: &'a [f64], u: &'a [f64]) -> Data<'a> {
        Data { m: 2, n: 2, a: &[1.0, 0.0, 0.0, 1.0], b, l, u }
    }
    fn no(d: &Data, x: &[f64], w: &[f64], backward: bool) -> Option<Refusal> {
        accept(d, x, w, &vec![0.0; w.len()], backward).err()
    }

    // min (x1 - 1)^2 + (x2 + 2)^2 over x >= 0: x = (1, 0), gradient (0, 2).
    #[test]
    fn refuses_broken_solutions() {
        let d = unit(&[1.0, -2.0], &[0.0; 2], &[INF; 2]);
        let r = accept(&d, &[1.0, 0.0], &[0.0, -2.0], &[0.0; 2], false).ok().unwrap();
        assert_eq!((r.gradient, r.half, r.norm, r.ratio, r.ratio_backward), (vec![0.0, 2.0], 2.0, 2.0, 0.0, 0.0));
        let w = [0.0, -2.0];
        assert_eq!(no(&d, &[0.0, 0.0], &w, true), Some(Refusal::Gradient(0))); // zero variable, negative gradient
        assert_eq!(no(&d, &[1.0, -1e-9], &w, true), Some(Refusal::Infeasible(1))); // below a bound by 1e-9
        assert_eq!(no(&unit(&[1.0, 2.0], &[0.0; 2], &[INF, 1.0]), &[1.0, 1.0 + f64::EPSILON], &[0.0, 1.0], true), Some(Refusal::Infeasible(1))); // above one
        assert_eq!(no(&d, &[1.0 + 1e-9, 0.0], &w, true), Some(Refusal::Gradient(0)));
        assert_eq!(no(&d, &[f64::NAN, 0.0], &w, true), Some(Refusal::Infeasible(0)));
        assert_eq!(no(&d, &[1.0], &w, true), Some(Refusal::Size));
        assert_eq!(accept(&d, &[1.0, 0.0], &[0.0], &[0.0; 2], true).err(), Some(Refusal::Size));
        assert_eq!(no(&d, &[1.0, 0.0], &[0.0, -2.0 + 1e-13], true), Some(Refusal::Row(1)));
        assert_eq!(no(&d, &[1.0, 0.0], &[0.0, f64::NAN], true), Some(Refusal::NotFinite));
        for b in [[f64::NAN, 0.0], [INF, 0.0]] {
            assert_eq!(no(&unit(&b, &[0.0; 2], &[INF; 2]), &[1.0, 0.0], &w, true), Some(Refusal::NotFinite));
        }
        assert_eq!(no(&unit(&[1.0, -2.0], &[f64::NAN, 0.0], &[INF; 2]), &[1.0, 0.0], &w, true), Some(Refusal::NotFinite));
        assert_eq!(no(&Data { m: 1, n: 1, a: &[INF], b: &[1.0], l: &[0.0], u: &[INF] }, &[0.0], &[1.0], true), Some(Refusal::NotFinite));
    }

    /// Each limit is where SPEC.md says: a hair inside passes, a hair outside doesn't.
    #[test]
    fn limits_are_sharp() {
        let e = f64::EPSILON;
        // Gradient test: one variable, b = (1, 0), a = (1, 0), tolerance 20 eps; x = 1 - t has gradient -t.
        let d = Data { m: 2, n: 1, a: &[1.0, 0.0], b: &[1.0, 0.0], l: &[0.0], u: &[INF] };
        assert!(no(&d, &[1.0 - 18.0 * e], &[18.0 * e, 0.0], false) != Some(Refusal::Gradient(0)));
        assert_eq!(no(&d, &[1.0 - 22.0 * e], &[22.0 * e, 0.0], false), Some(Refusal::Gradient(0)));
        // relative to ||b|| + ||a|| |x| it is twice as much
        assert!(no(&d, &[1.0 - 38.0 * e], &[38.0 * e, 0.0], true) != Some(Refusal::Gradient(0)));
        assert_eq!(no(&d, &[1.0 - 42.0 * e], &[42.0 * e, 0.0], true), Some(Refusal::Gradient(0)));
        // Row test: 4 eps (|b_i| + |a_i x|) = 8 eps, at a point fixed by its bounds.
        let d = Data { m: 2, n: 1, a: &[1.0, 0.0], b: &[1.0, 1.0], l: &[1.0], u: &[1.0] };
        assert_eq!(no(&d, &[1.0], &[7.9 * e, 1.0], false), None);
        assert_eq!(no(&d, &[1.0], &[8.1 * e, 1.0], false), Some(Refusal::Row(0)));
        assert_eq!(accept(&d, &[1.0], &[0.0, 1.0], &[8.1 * e, 0.0], false).err(), Some(Refusal::Row(0))); // the second word counts
        assert_eq!(no(&d, &[1.0], &[8.0 * e * (1.0 - p(-30)), 1.0], false), None);
        assert_eq!(no(&d, &[1.0], &[8.0 * e * (1.0 + p(-30)), 1.0], false), Some(Refusal::Row(0)));
        // the gradient to a thousandth: 200 rows, 2000 eps
        let mut a = vec![0.0; 200];
        a[0] = 1.0;
        let d = Data { m: 200, n: 1, a: &a, b: &a, l: &[0.0], u: &[INF] };
        for (t, inside) in [(1999.0 * e, true), (2001.0 * e, false)] {
            let mut w = vec![0.0; 200];
            w[0] = t;
            assert_eq!(no(&d, &[1.0 - t], &w, false) != Some(Refusal::Gradient(0)), inside);
        }
        // ... which has no part from other rows. A row without terms: w_i = 0
        let big = p(80);
        let d = Data { m: 2, n: 1, a: &[1.0, 1.0], b: &[big, 0.0], l: &[0.0], u: &[0.0] };
        assert_eq!(no(&d, &[0.0], &[big, 0.0], false), None);
        assert_eq!(no(&d, &[0.0], &[big, 5e-324], false), Some(Refusal::Row(1)));
        let d = Data { b: &[big, p(-40)], ..d };
        assert_eq!(no(&d, &[0.0], &[big, p(-40)], false), None);
        assert_eq!(no(&d, &[0.0], &[big, 0.0], false), Some(Refusal::Row(1)));
    }

    /// The wrong point of the review of round 4: heavy rows that ask for x_1 = 0.7, and x_1 = x_2 in a light one.
    #[test]
    fn a_light_row_counts() {
        for h in [1e10, 1e27, 5e27, 1e28, 1e35, 1e100] {
            let d = Data { m: 3, n: 2, a: &[h, h / 3.0, 1.0, 0.0, 0.0, -1.0], b: &[0.7 * h, 0.7 * h / 3.0, 0.0], l: &[0.0; 2], u: &[INF; 2] };
            for w in [[0.0; 3], [0.0, 0.0, -0.7]] {
                for backward in [false, true] {
                    assert!(no(&d, &[0.7, 0.0], &w, backward).is_some(), "{h:e}");
                    assert_eq!(accept(&d, &[0.7, 0.7], &[0.0; 3], &[0.0; 3], backward).err(), None, "{h:e}");
                }
            }
        }
    }

    /// The choice "free" is tried first and lies outside the box: not a minimiser.
    #[test]
    fn minimisers_are_feasible() {
        for (b, l, u) in [(-1.0, 0.0, INF), (1.0, -INF, 0.0)] {
            let d = Data { m: 1, n: 1, a: &[1.0], b: &[b], l: &[l], u: &[u] };
            assert_eq!(accept_unique(&d, &[-b * 1e-20], &[1e-19]), Ok(true));
            assert_eq!(accept_unique(&d, &[-b * 1e-20], &[1e-21]), Err(Refusal::Far(0)));
        }
    }

    /// The certificate alone: wrong signs of A'w are measured by the terms of their own column.
    #[test]
    fn signs_count() {
        let judge = |a: [f64; 2], x: f64, l: f64, u: f64, w: [f64; 2], low: [f64; 2]| {
            let b = [a[0] * x + w[0], a[1] * x + w[1]];
            let d = Data { m: 2, n: 1, a: &a, b: &b, l: &[l], u: &[u] };
            let rep = examine(&d, &[x]).ok().unwrap();
            let c = certificate(&d, &[x], &rep, &w, &low).unwrap();
            (c.change, c.refusal)
        };
        // a'w = s, terms 2 - s: allowed up to 2^-48
        for h in [1.0, p(40), p(-300)] {
            for (s, ok) in [(1.01 * p(-47), false), (0.99 * p(-47), true), (p(-60), true)] {
                let s = 1.0 - (1.0 - s);
                let (a, w) = ([h, 1.0], [1.0 / h, s - 1.0]);
                let (v, why) = judge(a, 0.0, 0.0, INF, w, [0.0; 2]);
                assert!((v - s / (2.0 - s)).abs() <= 1e-15 * v, "{v} {s}");
                assert!(why.is_none() == ok, "{h} {s}");
                // at an upper bound of 0 the sign is right, from inside it is wrong both ways
                assert_eq!(judge(a, 0.0, -INF, 0.0, w, [0.0; 2]), (0.0, None));
                assert_eq!(judge(a, 0.0, -1.0, 1.0, w, [0.0; 2]).0, v);
                assert_eq!(judge([-h, -1.0], 0.0, -1.0, 1.0, w, [0.0; 2]).0, v);
                assert_eq!(judge([-h, -1.0], 0.0, 0.0, INF, w, [0.0; 2]), (0.0, None));
            }
        }
        // the second word: the first words cancel
        assert_eq!(judge([1.0, 1.0], 0.0, 0.0, INF, [1.0, -1.0], [0.0, p(-54)]).0, p(-55) / (1.0 - p(-56)));
        // ... and it counts in the terms: 1.5 - 1.25 over 1.5 + 1.25
        assert_eq!(judge([1.0, 1.0], 0.0, 0.0, INF, [1.0, -1.0], [0.5, -0.25]).0, 0.25 / 2.75);
        // `Optimal` asks for 2^-80, `OptimalBackward` for 2^-48
        let d = Data { m: 2, n: 1, a: &[1.0, 1.0], b: &[1.0, -1.0], l: &[0.0], u: &[INF] };
        for (e, exact, near) in [(p(-90), true, true), (p(-78), false, true), (p(-60), false, true)] {
            let go = |backward| accept(&d, &[0.0], &[1.0, -1.0], &[0.0, e], backward).is_ok();
            assert_eq!((go(false), go(true)), (exact, near));
        }
    }

    /// R_j: an entry below 2^-900 of its column has no part in it, one above counts as at least 2^-40 of the column.
    #[test]
    fn reach_of_the_bound() {
        for (small, want) in [(p(-10), 8.0 * p(10)), (p(-800), 8.0 * p(40)), (p(-950), 0.0)] {
            let d = Data { m: 2, n: 1, a: &[1.0, small], b: &[0.0, 1.0], l: &[0.0], u: &[INF] };
            assert_eq!(radius(&d, &examine(&d, &[0.0]).ok().unwrap(), &[0.0], 0), want);
        }
    }

    /// A million squares: 8.6e-12 off when they were added in doubles (found by the review of round 3).
    #[test]
    fn long_norms() {
        let v = length(&vec![0.1; 1_000_000]).value();
        assert!((v / 100.0 - 1.0).abs() < 1e-15, "{v}");
    }

    /// Weighted equations with right side 0: every wrong point of the round 3 reviews is refused, whatever w claims for it.
    #[test]
    fn refuses_heavy_equation_of_zero() {
        for h in [1e8, 1e13, 1e16, 1e30] {
            let a = [h, -3.0, 2.0, h, 0.0, 3.0, -h, 2.0, -3.0];
            let d = Data { m: 3, n: 3, a: &a, b: &[0.0, 6.0, -4.0], l: &[0.0; 3], u: &[INF; 3] };
            assert_eq!(no(&d, &[4.0, 5.0, 9.0], &[0.0; 3], true), None);
            for x in [[0.0, 3.0, 3.0], [0.0; 3]] {
                let r = examine(&d, &x).ok().unwrap().residual;
                assert!(no(&d, &x, &r, true).is_some() && no(&d, &x, &[0.0; 3], true).is_some());
                for c in [-1.0, 1.0, 2.0, 4.0] {
                    assert!(no(&d, &x, &[c / h, r[1], r[2]], true).is_some());
                }
            }
        }
    }

    /// A heavy row: x = (1, 0) passes the test relative to ||b|| alone, with residual 1, but the minimiser is (0, 1), residual 0.
    #[test]
    fn refuses_wrong_minimiser_of_heavy_row() {
        for (h, light, rows) in [(1e8, 1.0, 2), (1e13, 8.0, 100), (1e14, 1.0, 1000), (1e60, 1.0, 2)] {
            let mut a = vec![0.0; 2 * rows];
            (a[0], a[rows], a[rows + 1]) = (h, h, 1.0);
            let mut b = vec![0.0; rows];
            (b[0], b[1]) = (h, light);
            let d = Data { m: rows, n: 2, a: &a, b: &b, l: &[0.0; 2], u: &[1.0; 2] };
            assert!(examine(&d, &[1.0, 0.0]).ok().unwrap().ratio < 1.0);
            let mut w = vec![0.0; rows];
            assert_eq!(no(&d, &[1.0, 0.0], &w, false), Some(Refusal::Row(1)));
            w[1] = light;
            assert_eq!(no(&d, &[1.0, 0.0], &w, false), Some(Refusal::Sign(1)));
            w[0] = -light / h; // the best that w can do for column 2: then column 1 is open
            assert_eq!(no(&d, &[1.0, 0.0], &w, false), Some(Refusal::Sign(0)));
            (w[0], w[1]) = (0.0, light - 1.0);
            let good = no(&d, &[0.0, 1.0], &w, false);
            assert_eq!(good, None); // (x_2 = 1 is at its upper bound)
        }
    }

    /// A clock with an offset: b = t + d / 2, columns t = 1.7e9 + i and d = 0, 1, 0, 1, ...; x = (1, 0) leaves the offset in every
    /// second row, 3e-10 of the row.
    #[test]
    fn refuses_a_hidden_offset() {
        let m = 200_000;
        let t: Vec<f64> = (0..m).map(|i| 1.7e9 + i as f64).collect();
        let mut a = t.clone();
        a.extend((0..m).map(|i| (i % 2) as f64));
        let b: Vec<f64> = (0..m).map(|i| t[i] + 0.5 * (i % 2) as f64).collect();
        let d = Data { m, n: 2, a: &a, b: &b, l: &[0.0; 2], u: &[INF; 2] };
        assert_eq!(no(&d, &[1.0, 0.0], &vec![0.0; m], false), Some(Refusal::Row(1)));
        let r: Vec<f64> = (0..m).map(|i| 0.5 * (i % 2) as f64).collect();
        assert!(matches!(no(&d, &[1.0, 0.0], &r, false), Some(Refusal::Sign(_))));
        assert_eq!(no(&d, &[1.0, 0.5], &vec![0.0; m], false), None);
    }

    #[test]
    fn bounds() {
        let d = unit(&[1.0, -2.0], &[0.0; 2], &[INF; 2]);
        let go = |w: [f64; 2], low: [f64; 2], list: &[(usize, f64)], claim: f64| accept_bound(&d, &w, &low, list, claim);
        let e = f64::EPSILON;
        assert_eq!(go([0.0, -2.0], [0.0; 2], &[], 2.0), Ok(()));
        assert_eq!(go([0.0, -2.0], [0.0; 2], &[], 2.0 + 2.0 * e), Err(Refusal::Bound));
        assert_eq!(go([0.0, -2.0], [0.0; 2], &[], 2.0 + 1e-12), Err(Refusal::Bound));
        assert_eq!(go([0.0, -2.0], [0.0; 2], &[], -1.0), Ok(()));
        assert_eq!(go([1e-9, -2.0], [0.0; 2], &[], 1.0), Err(Refusal::Bound)); // infinite side
        assert_eq!(go([1e-9, -2.0], [0.0; 2], &[(0, 2.0)], 1.9), Ok(()));
        // the second word: (w + low)'b - |w + low|^2/2 with b = (1, -2) falls by the square of low
        assert_eq!(go([0.0, -2.0], [0.0, p(-54)], &[], 2.0), Err(Refusal::Bound));
        // -|x_1| >= -R: the left end counts too. w = (-t, -2): (A'w)_1 = -t, l = -inf or -R
        let f = unit(&[1.0, -2.0], &[-INF; 2], &[INF, 0.0]);
        let both = [(0, 4.0), (1, 4.0)];
        assert_eq!(accept_bound(&f, &[-0.125, 0.0], &[0.0; 2], &both, 1e-9), Err(Refusal::Bound)); // -1/8 - 1/128 - 1/2 < 0
        let f = unit(&[-8.0, 0.0], &[-INF; 2], &[INF; 2]);
        assert_eq!(accept_bound(&f, &[-4.0, 0.0], &[0.0; 2], &[(0, 1.0)], 20.0), Ok(())); // 32 - 8 - 4
        assert_eq!(accept_bound(&f, &[-4.0, 0.0], &[0.0; 2], &[(0, 1.0)], 20.0 + 32.0 * e), Err(Refusal::Bound));
        // nonsense
        assert_eq!(go([0.0, -2.0], [0.0; 2], &[(2, 1.0)], 1.0), Err(Refusal::Size));
        assert_eq!(go([0.0, -2.0], [0.0; 2], &[(0, -5.0)], 1.0), Err(Refusal::Bound));
        assert_eq!(go([0.0, -2.0], [0.0; 2], &[(0, f64::NAN)], 1.0), Err(Refusal::NotFinite));
        assert_eq!(go([0.0, -2.0], [0.0; 2], &[], f64::NAN), Err(Refusal::NotFinite));
        assert_eq!(go([0.0, INF], [0.0; 2], &[], 1.0), Err(Refusal::NotFinite));
        assert_eq!(accept_bound(&d, &[0.0], &[0.0; 2], &[], 1.0), Err(Refusal::Size));
    }

    /// The three programs of the round 2 check review.
    #[test]
    fn found_by_review() {
        let d = Data { m: 3, n: 1, a: &[1.0, p(-60), p(-120)], b: &[p(153), p(93), p(33)], l: &[p(153)], u: &[p(153)] };
        assert_eq!(accept_bound(&d, &[p(-15); 3], &[0.0; 3], &[], p(17)), Err(Refusal::Bound));
        for (a, b, x) in [(1e-170, 1e-160, 0.0), (1e-100, 1e-230, 0.0), (1e160, 1e160, 0.0)] {
            let d = Data { m: 1, n: 1, a: &[a], b: &[b], l: &[0.0], u: &[INF] };
            assert!(no(&d, &[x], &[b], false).is_some());
            let right = b / a;
            assert_eq!(no(&d, &[right], &[0.0], false).filter(|v| !matches!(v, Refusal::Gradient(_))), None);
        }
    }

    #[test]
    fn whole_numbers() {
        // against 128-bit integers
        let (mut r, mut s, mut sum) = (1u64, Fixed::default(), 0i128);
        for k in 0..20000 {
            r = r.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            let (a, b) = ((r >> 20) as i64 - (1 << 43), (r << 30 >> 24) as i64 - (1 << 39));
            let v = Fixed::of(a as f64).times(&Fixed::of(b as f64));
            (s, sum) = if k % 7 == 6 { (s.plus(&v.clone().negative()).plus(&s.clone().negative()), -(a as i128 * b as i128)) } else { (s.plus(&v), sum + a as i128 * b as i128) };
            assert!((s.wide().value() - sum as f64).abs() <= 1e-15 * (sum as f64).abs() && s.sign() == sum.cmp(&0), "{k}");
        }
        // (2^500 + 2^-500)^2 - (2^500 - 2^-500)^2 = 4
        let (p, q) = (Fixed::of(p(500)), Fixed::of(p(-500)));
        let (a, b) = (p.plus(&q), p.plus(&q.negative()));
        assert_eq!(a.times(&a).plus(&b.times(&b).negative()).wide(), Wide::new(4.0, 0));
        let t = |v: &[f64]| -> Vec<Vec<Fixed>> { v.chunks(3).map(|r| r.iter().map(|&x| Fixed::of(x)).collect()).collect() };
        assert_eq!(determinant(&t(&[2.0, 7.0, 1.0, 0.5, -3.0, 4.0, 6.0, 5.0, -1.0])).wide().value(), 158.0);
    }

    /// One claim at a time is false: more than one minimiser, or one that is farther away than claimed.
    #[test]
    fn uniqueness_is_exact() {
        let e = f64::EPSILON;
        // x = 1/3: the double is off by 1/3 of eps/4
        let d = Data { m: 1, n: 1, a: &[3.0], b: &[1.0], l: &[0.0], u: &[INF] };
        let x = 1.0 / 3.0;
        assert_eq!(accept_unique(&d, &[x], &[0.34 * e / 4.0]), Ok(true));
        assert_eq!(accept_unique(&d, &[x], &[0.33 * e / 4.0]), Err(Refusal::Far(0)));
        assert_eq!(accept_unique(&d, &[0.0], &[0.3]), Err(Refusal::Far(0))); // (also from a wrong state)
        // a free solution outside the box, from a state that says free: the minimiser is the bound
        let d2 = Data { m: 1, n: 1, a: &[1.0], b: &[2.0], l: &[0.0], u: &[1.0] };
        assert_eq!((accept_unique(&d2, &[0.5], &[0.5]), accept_unique(&d2, &[0.5], &[0.49])), (Ok(true), Err(Refusal::Far(0))));
        assert_eq!(accept_unique(&d, &[x], &[INF]), Err(Refusal::NotFinite));
        assert_eq!(accept_unique(&d, &[x], &[]), Err(Refusal::Size));
        // equal columns; one of them held by a gradient that is 0; held by one that isn't; nearly equal
        let two = |a: &[f64], b: &[f64], u: &[f64], x: &[f64]| accept_unique(&Data { m: 2, n: 2, a, b, l: &[0.0; 2], u }, x, &[1e-15; 2]);
        assert_eq!(two(&[1.0, 1.0, 1.0, 1.0], &[1.0, 1.0], &[INF; 2], &[1.0, 0.0]), Err(Refusal::Several));
        assert_eq!(two(&[1.0, 1.0, 1.0, 1.0], &[1.0, 1.0], &[INF, 0.0], &[1.0, 0.0]), Ok(true));
        assert_eq!(two(&[1.0, 1.0, 1.0, 1.0], &[-1.0, 0.0], &[INF; 2], &[0.0, 0.0]), Ok(true));
        assert_eq!(two(&[1.0, 1.0, 1.0, 1.0 + e], &[1.0, 1.0], &[INF; 2], &[1.0, 0.0]), Ok(true));
        assert_eq!(two(&[1.0, 1.0, 1.0, 1.0 + e], &[1.0, 1.0 + e], &[INF; 2], &[1.0, 0.0]), Err(Refusal::Far(0)));
    }

    #[test]
    fn enumeration() {
        let (x, d) = enumerate(2, 2, &[1, 0, 0, 1], &[1, -2], &[Some(0); 2], &[None; 2]).unwrap();
        assert_eq!((x[0], x[1]), (d, 0));
        // one column (1,1), b = (1,2): x = 3/2; with upper bound 1: x = 1
        assert_eq!(enumerate(2, 1, &[1, 1], &[1, 2], &[Some(0)], &[None]).unwrap(), (vec![3], 2));
        let (x, d) = enumerate(2, 1, &[1, 1], &[1, 2], &[Some(0)], &[Some(1)]).unwrap();
        assert_eq!(x[0], d);
    }
}
