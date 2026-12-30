//! Checks rolling statistics window by window in exact integer arithmetic. The definitions and the error bounds are those of
//! SPEC.md, written again from there: raw power sums, no centring, no floating point before the final comparison.
use sagebrush_bigint::{BigInt, Sign};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Sum,
    Mean,
    Var(usize),
    Std(usize),
    Sem(usize),
    /// true: G1, G2; false: g1, g2
    Skew(bool),
    Kurt(bool),
    Cov(usize),
    Corr,
    /// The second column is the weights
    WSum,
    WMean,
    WVar(usize),
    WStd(usize),
}

/// p/q * 2^e, or its square root with the sign of p; q > 0
#[derive(Clone, Debug)]
pub struct Exact {
    p: BigInt,
    q: BigInt,
    e: i64,
    root: bool,
}

fn big(x: i64) -> BigInt {
    BigInt::from(x)
}
fn neg(x: &BigInt) -> bool {
    x.sign() == Sign::Minus
}
fn abs(x: BigInt) -> BigInt {
    if neg(&x) {
        -x
    } else {
        x
    }
}
/// floor(x * 2^k) for x >= 0
fn shift(x: BigInt, k: i64) -> BigInt {
    if k >= 0 {
        x << k as usize
    } else {
        x >> (-k) as usize
    }
}
/// x = m * 2^e
fn parts(x: f64) -> (i64, i64) {
    let b = x.to_bits();
    let (f, e) = ((b & ((1 << 52) - 1)) as i64, (b >> 52 & 0x7ff) as i64);
    let (m, e) = if e == 0 { (f, -1074) } else { (f | 1 << 52, e - 1075) };
    (if x < 0.0 { -m } else { m }, e)
}
/// Integers and one exponent: x[i] = m[i] * 2^e
fn integers(x: &[f64]) -> (Vec<BigInt>, i64) {
    let e = x.iter().filter(|v| **v != 0.0).map(|v| parts(*v).1).min().unwrap_or(0);
    (x.iter().map(|v| if *v == 0.0 { big(0) } else { let (m, f) = parts(*v); big(m) << (f - e) as usize }).collect(), e)
}
fn dot(a: &[BigInt], b: &[BigInt]) -> BigInt {
    a.iter().zip(b).fold(big(0), |s, (x, y)| s + x * y)
}
fn total(a: &[BigInt]) -> BigInt {
    a.iter().fold(big(0), |s, x| s + x)
}
/// n sum(ab) - sum(a) sum(b)
fn second(a: &[BigInt], b: &[BigInt]) -> BigInt {
    big(a.len() as i64) * dot(a, b) - total(a) * total(b)
}
fn zero(x: &BigInt) -> bool {
    *x == big(0)
}

impl Exact {
    /// floor(|value| * 2^k)
    fn fixed(&self, k: i64) -> BigInt {
        let p = abs(self.p.clone());
        if self.root {
            let s = self.e + 2 * k;
            (if s >= 0 { shift(p, s) / &self.q } else { p / (self.q.clone() << (-s) as usize) }).sqrt()
        } else {
            let s = self.e + k;
            if s >= 0 { shift(p, s) / &self.q } else { p / (self.q.clone() << (-s) as usize) }
        }
    }
    /// k for which fixed(k) has about 400 bits
    fn scale(&self) -> i64 {
        let l = self.p.bits() as i64 - self.q.bits() as i64 + self.e;
        400 - if self.root { l / 2 } else { l }
    }
    pub fn is_zero(&self) -> bool {
        zero(&self.p)
    }
    /// The nearest f64 (ties, which for roots 400 bits can't exclude for irrational values only in theory, go to even)
    pub fn nearest(&self) -> f64 {
        if self.is_zero() {
            return 0.0;
        }
        // (a rational value to its last bit, and whether a division leaves a rest: 2^1000 + 2^947 + 2^-9 is above a tie)
        let k = if self.root { self.scale() } else { self.scale().max(-self.e) };
        let more = !self.root && !zero(&(shift(abs(self.p.clone()), self.e + k) % &self.q));
        let v = self.fixed(k);
        let len = v.bits() as i64;
        let top = len - 1 - k; // floor(log2 |value|)
        if top > 1023 {
            return if neg(&self.p) { f64::NEG_INFINITY } else { f64::INFINITY };
        }
        let last = (top - 52).max(-1074); // the exponent of the last bit kept
        let cut = last + k;
        let mut m = shift(v.clone(), -cut);
        let rest = v - (m.clone() << cut as usize);
        let half = big(1) << (cut - 1) as usize;
        if rest > half || (rest == half && (more || m.bit(0))) {
            m += big(1);
        }
        let mut r = 0.0;
        for d in m.to_u64_digits().1.iter().rev() {
            r = r * 18446744073709551616.0 + *d as f64;
        }
        let a = last / 2;
        let r = r * 2f64.powi(a as i32) * 2f64.powi((last - a) as i32);
        if neg(&self.p) { -r } else { r }
    }
}

/// The value for finite data; None where the statistic is undefined (NaN).
pub fn exact(kind: Kind, x: &[f64], y: &[f64]) -> Option<Exact> {
    let n = x.len();
    let (a, e) = integers(x);
    let bn = big(n as i64);
    let ratio = |p: BigInt, q: BigInt, e: i64, root: bool| Some(Exact { p, q, e, root });
    match kind {
        Kind::Sum => ratio(total(&a), big(1), e, false),
        Kind::Mean if n == 0 => None,
        Kind::Mean => ratio(total(&a), bn, e, false),
        Kind::Var(d) | Kind::Std(d) | Kind::Sem(d) => {
            if n <= d {
                return None;
            }
            let q = &bn * big((n - d) as i64);
            let sem = matches!(kind, Kind::Sem(_));
            ratio(second(&a, &a), if sem { q * &bn } else { q }, 2 * e, !matches!(kind, Kind::Var(_)))
        }
        Kind::Skew(g) | Kind::Kurt(g) => {
            let cubic = matches!(kind, Kind::Skew(_));
            if n < if !g { 1 } else if cubic { 3 } else { 4 } {
                return None;
            }
            // deviations times n: b_i = n a_i - sum
            let s = total(&a);
            let b: Vec<BigInt> = a.iter().map(|v| &bn * v - &s).collect();
            let b2: Vec<BigInt> = b.iter().map(|v| v * v).collect();
            let m2 = total(&b2);
            if zero(&m2) {
                return None;
            }
            if cubic {
                // g1^2 = n M3^2 / M2^3
                let m3 = dot(&b, &b2);
                let mut p = &m3 * &m3 * &bn;
                let mut q = &m2 * &m2 * &m2;
                if g {
                    p = p * &bn * big(n as i64 - 1);
                    q = q * big(n as i64 - 2) * big(n as i64 - 2);
                }
                return ratio(if neg(&m3) { -p } else { p }, q, 0, true);
            }
            let (p, q) = (&bn * dot(&b2, &b2), &m2 * &m2); // m4/m2^2
            let k = n as i64;
            if g {
                ratio((p * big(k + 1) - &q * big(3 * (k - 1))) * big(k - 1), q * big(k - 2) * big(k - 3), 0, false)
            } else {
                ratio(p - &q * big(3), q, 0, false)
            }
        }
        Kind::Cov(d) => {
            if n <= d {
                return None;
            }
            let (b, f) = integers(y);
            ratio(second(&a, &b), &bn * big((n - d) as i64), e + f, false)
        }
        Kind::Corr => {
            let (b, _) = integers(y);
            let (xx, yy, xy) = (second(&a, &a), second(&b, &b), second(&a, &b));
            if zero(&xx) || zero(&yy) {
                return None;
            }
            let p = &xy * &xy;
            ratio(if neg(&xy) { -p } else { p }, xx * yy, 0, true)
        }
        Kind::WSum => {
            let (w, f) = integers(y);
            ratio(dot(&a, &w), big(1), e + f, false)
        }
        Kind::WMean | Kind::WVar(_) | Kind::WStd(_) => {
            let (w, _) = integers(y);
            let s = total(&w);
            if zero(&s) {
                return None;
            }
            let (p, q) = if neg(&s) { (-dot(&a, &w), -s) } else { (dot(&a, &w), s) };
            let d = match kind {
                Kind::WVar(d) | Kind::WStd(d) => d,
                _ => return ratio(p, q, e, false),
            };
            let m = y.iter().filter(|v| **v != 0.0).count();
            if m <= d {
                return None;
            }
            let a2: Vec<BigInt> = a.iter().map(|v| v * v).collect();
            let t = &q * dot(&a2, &w) - &p * &p;
            ratio(t * big(m as i64), &q * &q * big((m - d) as i64), 2 * e, matches!(kind, Kind::WStd(_)))
        }
    }
}

/// SPEC.md's bound beyond the last rounding: c * 2^-106 * size
fn slack(kind: Kind, x: &[f64], y: &[f64], signed: bool, v: &Exact) -> (f64, Exact) {
    let n = x.len() as f64;
    let positive = |v: &[f64]| v.iter().map(|a| a.abs()).collect::<Vec<_>>();
    let one = Exact { p: big(1), q: big(1), e: 0, root: false };
    let size = |k, a: &[f64], b: &[f64]| exact(k, a, b).unwrap_or(one.clone());
    let itself = || Exact { p: abs(v.p.clone()), ..v.clone() };
    match kind {
        // with a negative weight the sums are exact
        Kind::WSum | Kind::WMean if signed => (if kind == Kind::WSum { 13.0 } else { 42.0 }, itself()),
        Kind::Sum => (0.0, itself()),
        Kind::Mean => (42.0, itself()),
        Kind::Var(_) => (36.0 * n * n + 90.0 * n + 29.0, itself()),
        Kind::Std(_) | Kind::Sem(_) => (18.0 * n * n + 45.0 * n + 24.0, itself()),
        Kind::Skew(g) => ((310.0 * n.powf(2.5) + 870.0 * n.powf(1.5)) * if g { (n * (n - 1.0)).sqrt() / (n - 2.0) } else { 1.0 }, one),
        Kind::Kurt(g) => ((1155.0 * n * n * n + 3300.0 * n * n) * if g { (n + 1.0) * (n - 1.0) / ((n - 2.0) * (n - 3.0)) } else { 1.0 }, one),
        Kind::Cov(d) => {
            let (s, t) = (size(Kind::Var(d), x, y), size(Kind::Var(d), y, x));
            (36.0 * n * n + 119.0 * n, Exact { p: s.p * t.p, q: s.q * t.q, e: s.e + t.e, root: true })
        }
        Kind::Corr => (72.0 * n * n + 222.0 * n, one),
        Kind::WSum => (3.0 * n + 7.0, size(Kind::WSum, &positive(x), &positive(y))),
        Kind::WMean => (6.0 * n + 22.0, size(Kind::WMean, &positive(x), y)),
        Kind::WVar(_) | Kind::WStd(_) => (12.0 * n * n + 80.0 * n + 100.0, itself()),
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Refusal {
    /// The number of results or bounds is wrong
    Shape,
    /// NaN where there is a value, or a value where there is none
    Defined { row: usize, got: f64 },
    /// Too far from the exact value, of which `want` is the nearest f64
    Far { row: usize, got: f64, want: f64 },
}

/// One window of finite data: |out - value| <= u |value| + slack, u = 2^-53. Ok: the error over the bound,
/// 0 when `out` is the nearest f64.
/// For |value| < 2^-1022 one unit of 2^-1074 more is allowed; an infinity must be right for Sum, Cov and WSum, and is judged as the largest f64 of its sign.
/// For weights that is the bound of the weights given; `weighted` takes them from the whole call.
pub fn window(kind: Kind, x: &[f64], y: &[f64], out: f64) -> Result<f64, Option<f64>> {
    judge(kind, x, y, y.iter().any(|w| *w < 0.0), out)
}
fn judge(kind: Kind, x: &[f64], y: &[f64], signed: bool, out: f64) -> Result<f64, Option<f64>> {
    let Some(v) = exact(kind, x, y) else {
        return if out.is_nan() { Ok(0.0) } else { Err(None) };
    };
    if out.is_nan() {
        return Err(None);
    }
    let want = v.nearest();
    let zero_exact = matches!(kind, Kind::Var(_) | Kind::Std(_) | Kind::Sem(_) | Kind::WVar(_) | Kind::WStd(_));
    if out == want {
        return Ok(0.0);
    }
    if zero_exact && v.is_zero() {
        return Err(Some(want));
    }
    // these overflow only if the exact value does: a finite result for one that does is the largest f64
    if matches!(kind, Kind::Sum | Kind::Cov(_) | Kind::WSum) && (out.is_infinite() || want.is_infinite() && out.abs() < f64::MAX) {
        return Err(Some(want));
    }
    // an infinity stands for a computed value that rounds beyond the largest f64
    let out = out.clamp(-f64::MAX, f64::MAX);
    let (c, size) = slack(kind, x, y, signed, &v);
    // everything as integers over 2^k
    let mut k = 400 + 1074;
    for t in [&v, &size] {
        if !t.is_zero() {
            k = k.max(t.scale());
        }
    }
    let (m, e) = parts(out);
    let o = shift(big(m.abs()), e + k);
    let w = v.fixed(k);
    let err = if (out < 0.0) == neg(&v.p) || out == 0.0 || v.is_zero() { abs(o - &w) } else { o + &w };
    let c = BigInt::from((c * 1.01).ceil() as u128);
    let mut allowed = shift(w.clone(), -53) + shift(size.fixed(k) * c, -106) + big(2);
    if w < big(1) << (k - 1022) as usize {
        allowed += big(1) << (k - 1074) as usize;
    }
    if err > allowed {
        return Err(Some(want));
    }
    let t = 60i64;
    let r = shift(err, t) / allowed + big(1);
    Ok(r.to_u64_digits().1.first().copied().unwrap_or(0) as f64 / 2f64.powi(t as i32))
}

/// Every window of a rolling result under pandas' rules: NaN and infinities are missing, fewer than `min_periods` values give NaN.
/// `y` is empty for a statistic of one column. Ok: the largest error over the bound,
/// and the number of results that aren't the nearest f64.
pub fn rolling(kind: Kind, x: &[f64], y: &[f64], start: &[usize], end: &[usize], min_periods: usize, out: &[f64]) -> Result<(f64, usize), Refusal> {
    if out.len() != start.len() || start.len() != end.len() || !(y.is_empty() || y.len() == x.len()) || end.iter().any(|e| *e > x.len()) {
        return Err(Refusal::Shape);
    }
    let (mut worst, mut off) = (0.0f64, 0);
    for (row, ((&s, &e), &got)) in start.iter().zip(end).zip(out).enumerate() {
        let (mut a, mut b) = (Vec::new(), Vec::new());
        for i in s..e {
            if x[i].is_finite() && y.get(i).is_none_or(|v| v.is_finite()) {
                a.push(x[i]);
                b.extend(y.get(i));
            }
        }
        if a.len() < min_periods {
            if !got.is_nan() {
                return Err(Refusal::Defined { row, got });
            }
            continue;
        }
        match window(kind, &a, &b, got) {
            Ok(r) => {
                worst = worst.max(r);
                off += (r > 0.0) as usize;
            }
            Err(None) => return Err(Refusal::Defined { row, got }),
            Err(Some(want)) => return Err(Refusal::Far { row, got, want }),
        }
    }
    Ok((worst, off))
}

/// Every window of a weighted result, step 1, NaN and infinities missing: weights[j] belongs to row i - before + j. One negative weight, wherever
/// it is, promises exact sums for every row.
pub fn weighted(kind: Kind, x: &[f64], weights: &[f64], before: usize, min_periods: usize, out: &[f64]) -> Result<(f64, usize), Refusal> {
    if out.len() != x.len() {
        return Err(Refusal::Shape);
    }
    let signed = weights.iter().any(|w| *w < 0.0);
    let (mut worst, mut off) = (0.0f64, 0);
    for (row, &got) in out.iter().enumerate() {
        let on = |j: usize| (row + j).checked_sub(before).and_then(|i| x.get(i)).filter(|v| v.is_finite());
        let (a, b): (Vec<f64>, Vec<f64>) = weights.iter().enumerate().filter_map(|(j, w)| Some((*on(j)?, *w))).unzip();
        if a.len() < min_periods {
            if !got.is_nan() {
                return Err(Refusal::Defined { row, got });
            }
            continue;
        }
        match judge(kind, &a, &b, signed, got) {
            Ok(r) => {
                worst = worst.max(r);
                off += (r > 0.0) as usize;
            }
            Err(None) => return Err(Refusal::Defined { row, got }),
            Err(Some(want)) => return Err(Refusal::Far { row, got, want }),
        }
    }
    Ok((worst, off))
}
