//! An independent check of exact values, doubles and families of nu.sf-wigner. It shares no code with src/ and,
//! families excepted, none of its formulas: no factorials, no single sums. Every value comes from an eigenvector of a tridiagonal matrix,
//! computed in exact integers:
//! - 3j symbols and Clebsch-Gordan coefficients from (J1 + J2)^2 psi = j3 (j3+1) psi, the definition itself, with the
//!   Condon-Shortley sign (SPEC.md, 5);
//! - 6j symbols from their recurrence in j1, normalisation and sign (Luscombe and Luban 1998, Table I);
//! - 9j symbols from three such vectors of 6j symbols;
//! - families of 3j symbols from the recurrence in j1 (DLMF 34.3.15), the one that src/ uses in
//!   floating point.
//!
//! All angular momenta are doubled.
use sagebrush_bigint::{gcd, BigInt};
use std::cmp::Ordering;

#[derive(Clone, Copy, Debug)]
pub enum Symbol {
    ThreeJ([i32; 3], [i32; 3]),
    ClebschGordan([i32; 3], [i32; 3]),
    /// j1 j2 j3 l1 l2 l3
    SixJ([i32; 6]),
    /// a b c d e f of W(abcd; ef)
    Racah([i32; 6]),
    NineJ([[i32; 3]; 3]),
    Gaunt([i32; 3], [i32; 3]),
}

/// The claim (-1)^negative s sqrt(n) / q, or this over sqrt(pi).
#[derive(Clone, Debug)]
pub struct Claim {
    pub negative: bool,
    pub s: BigInt,
    pub n: BigInt,
    pub q: BigInt,
    pub over_sqrt_pi: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// s, n, q aren't in lowest terms, n isn't squarefree, or 0 isn't written as 0 sqrt(1) / 1.
    Form,
    /// A number of the claim has more than `MAX_BITS` bits.
    TooLong,
    /// The factor 1/sqrt(pi) is there and shouldn't be, or the other way round. A zero has none.
    Pi,
    /// A nonzero value where the selection rules give 0.
    Selection,
    Sign,
    Size,
    /// A family that starts at another j1 or has another length.
    Range,
    /// A check inside this program failed, or the arguments aren't angular momenta.
    Internal,
}

/// sign * sqrt(num/den)
#[derive(Clone)]
struct Root {
    sign: i32,
    num: BigInt,
    den: BigInt,
}

fn big(x: i64) -> BigInt {
    BigInt::from(x)
}

fn zero() -> Root {
    Root { sign: 0, num: big(0), den: big(1) }
}

fn sign(x: &BigInt) -> i32 {
    match x.cmp(&big(0)) {
        Ordering::Less => -1,
        Ordering::Equal => 0,
        Ordering::Greater => 1,
    }
}

fn power(x: i64) -> i32 {
    if x.rem_euclid(2) == 0 { 1 } else { -1 }
}

/// One line  up e' x(k+1) + mid x(k) + down e x(k-1) = 0  of the equations, e = sqrt(e2) of the line before, e' its own.
struct Line {
    up: i64,
    mid: BigInt,
    down: i64,
    e2: BigInt,
    weight: i64,
}

/// The solution with sum weight x^2 = 1: x(k) = +-d(k) sqrt(r(k) / norm), the sign being the same for all k.
struct Vector {
    d: Vec<BigInt>,
    r: Vec<BigInt>,
    norm: BigInt,
}

impl Vector {
    fn new(lines: &[Line]) -> Result<Vector, Refusal> {
        let mut d = vec![big(1)];
        for (k, l) in lines.iter().enumerate() {
            let mut t = &l.mid * &d[k];
            if k > 0 {
                let p = &lines[k - 1];
                t += &(&p.e2 * big(p.up) * big(l.down)) * &d[k - 1];
            }
            if k + 1 < lines.len() {
                d.push(-t);
            } else if t != big(0) {
                return Err(Refusal::Internal); // the last equation must hold by itself
            }
        }
        let mut r = vec![big(1); lines.len()];
        for k in (0..lines.len() - 1).rev() {
            r[k] = &r[k + 1] * &(&lines[k].e2 * big(lines[k].up) * big(lines[k].up));
        }
        let mut norm = big(0);
        for k in 0..lines.len() {
            norm += &(&d[k] * &d[k]) * &r[k] * big(lines[k].weight);
        }
        Ok(Vector { d, r, norm })
    }

    /// x(k) if x(k0) has the sign s.
    fn at(&self, k: usize, k0: usize, s: i32) -> Root {
        Root { sign: sign(&self.d[k]) * sign(&self.d[k0]) * s, num: &(&self.d[k] * &self.d[k]) * &self.r[k], den: self.norm.clone() }
    }
}

fn triangle(a: i64, b: i64, c: i64) -> bool {
    (a + b + c) % 2 == 0 && (a - b).abs() <= c && c <= a + b
}

/// <j1 m1 j2 m2 | j m>
fn cg(j1: i64, m1: i64, j2: i64, m2: i64, j: i64, m: i64) -> Result<Root, Refusal> {
    if !triangle(j1, j2, j) || m1 + m2 != m || m1.abs() > j1 || m2.abs() > j2 || m.abs() > j {
        return Ok(zero());
    }
    let (from, to) = ((-j1).max(m - j2), j1.min(m + j2));
    let lines: Vec<Line> = (from..=to)
        .step_by(2)
        .map(|a| {
            let b = m - a;
            let mid = big(j1 * (j1 + 2) + j2 * (j2 + 2) + 2 * a * b - j * (j + 2));
            Line { up: 1, mid, down: 1, e2: big((j1 - a) * (j1 + a + 2)) * big((j2 + b) * (j2 - b + 2)), weight: 1 }
        })
        .collect();
    let v = Vector::new(&lines)?;
    Ok(v.at(((m1 - from) / 2) as usize, lines.len() - 1, 1))
}

fn three([j1, j2, j3]: [i64; 3], [m1, m2, m3]: [i64; 3]) -> Result<Root, Refusal> {
    let mut x = cg(j1, m1, j2, m2, j3, -m3)?;
    if x.sign != 0 {
        x.sign *= power((j1 - j2 - m3) / 2);
        x.den *= big(j3 + 1);
    }
    Ok(x)
}

/// All {x j2 j3; l1 l2 l3}, x from the first number returned.
fn sixes(j2: i64, j3: i64, l1: i64, l2: i64, l3: i64) -> Result<(i64, Vector), Refusal> {
    let (from, to) = ((j2 - j3).abs().max((l2 - l3).abs()), (j2 + j3).min(l2 + l3));
    let c = |j: i64| i128::from(j * (j + 2));
    let lines: Vec<Line> = (from..=to)
        .step_by(2)
        .map(|j| {
            let x = c(j);
            let mid = i128::from(j + 1)
                * (x * (c(j2) + c(j3) - 2 * c(l1) - x) + c(l2) * (x + c(j2) - c(j3)) + c(l3) * (x - c(j2) + c(j3)));
            let y = j + 2;
            let side = |a: i64, b: i64| big((y * y - (a - b) * (a - b)) * ((a + b + 2) * (a + b + 2) - y * y));
            let (up, mid) = if j == 0 { (1, 8 * (c(j2) + c(l2) - c(l1))) } else { (j, 2 * mid) };
            Line { up, mid: BigInt::from(mid), down: j + 2, e2: side(j2, j3) * side(l2, l3), weight: (j + 1) * (l1 + 1) }
        })
        .collect();
    Ok((from, Vector::new(&lines)?))
}

fn six([j1, j2, j3, l1, l2, l3]: [i64; 6]) -> Result<Root, Refusal> {
    if ![(j1, j2, j3), (j1, l2, l3), (l1, j2, l3), (l1, l2, j3)].iter().all(|t| triangle(t.0, t.1, t.2)) {
        return Ok(zero());
    }
    let (from, v) = sixes(j2, j3, l1, l2, l3)?;
    Ok(v.at(((j1 - from) / 2) as usize, v.d.len() - 1, power((j2 + j3 + l2 + l3) / 2)))
}

fn nine([[a, b, c], [d, e, f], [g, h, i]]: [[i64; 3]; 3]) -> Result<Root, Refusal> {
    let lines = [(a, b, c), (d, e, f), (g, h, i), (a, d, g), (b, e, h), (c, f, i)];
    if !lines.iter().all(|t| triangle(t.0, t.1, t.2)) {
        return Ok(zero());
    }
    // {a d g; h i x} = {x h d; g a i}, {b e h; d x f} = {x d h; e b f}, {c f i; x a b} = {x a i; c f b}
    let args = [(h, d, g, a, i), (d, h, e, b, f), (a, i, c, f, b)];
    let mut fam = vec![];
    for (p, q, r, s, t) in args {
        let (from, v) = sixes(p, q, r, s, t)?;
        let last = sign(&v.d[v.d.len() - 1]);
        if last == 0 {
            return Err(Refusal::Internal);
        }
        fam.push((from, v, last * power((p + q + s + t) / 2)));
    }
    let from = fam.iter().map(|x| x.0).max().unwrap_or(0);
    let to = fam.iter().map(|x| x.0 + 2 * (x.1.d.len() as i64 - 1)).min().unwrap_or(0);
    // The three factors under the root change from x to x+1 by a perfect square: g is the product of its roots.
    let (mut sum, mut g, mut top, mut above) = (big(0), big(1), None, big(1));
    let mut x = to;
    while x >= from {
        let (mut under, mut t) = (big(1), big(i64::from(power(x)) * (x + 1)));
        for (start, v, s) in &fam {
            let k = ((x - start) / 2) as usize;
            t = &t * &v.d[k] * big(i64::from(*s));
            under *= &v.r[k];
        }
        if top.is_none() {
            top = Some(under.clone());
        } else {
            let ratio = &under / &above;
            let root = ratio.sqrt();
            if &(&root * &root) * &above != under {
                return Err(Refusal::Internal);
            }
            g *= root;
        }
        above = under;
        sum += &t * &g;
        x -= 2;
    }
    let den = &(&fam[0].1.norm * &fam[1].1.norm) * &fam[2].1.norm;
    Ok(Root { sign: sign(&sum), num: &(&sum * &sum) * &top.unwrap_or(big(0)), den })
}

fn wide<const K: usize>(x: [i32; K]) -> [i64; K] {
    x.map(i64::from)
}

fn value(symbol: Symbol) -> Result<Root, Refusal> {
    let (js, ms): (Vec<i32>, Vec<i32>) = match symbol {
        Symbol::ThreeJ(j, m) | Symbol::ClebschGordan(j, m) | Symbol::Gaunt(j, m) => (j.to_vec(), m.to_vec()),
        Symbol::SixJ(j) | Symbol::Racah(j) => (j.to_vec(), vec![]),
        Symbol::NineJ(j) => (j.concat(), vec![]),
    };
    let most = if matches!(symbol, Symbol::NineJ(_)) { 400 } else { 2000 };
    if js.iter().any(|&j| !(0..=most).contains(&j)) || js.iter().zip(&ms).any(|(j, m)| (i64::from(*j) + i64::from(*m)) % 2 != 0) {
        return Err(Refusal::Internal);
    }
    match symbol {
        Symbol::ThreeJ(j, m) => three(wide(j), wide(m)),
        Symbol::ClebschGordan(j, m) => {
            let ([a, b, c], [x, y, z]) = (wide(j), wide(m));
            cg(a, x, b, y, c, z)
        }
        Symbol::SixJ(j) => six(wide(j)),
        Symbol::Racah(j) => {
            let [a, b, c, d, e, f] = wide(j);
            let mut x = six([a, b, e, d, c, f])?;
            x.sign *= if x.sign == 0 { 1 } else { power((a + b + c + d) / 2) };
            Ok(x)
        }
        Symbol::NineJ(j) => nine(j.map(wide)),
        Symbol::Gaunt(l, m) => {
            let l = wide(l);
            if l.iter().any(|l| l % 2 != 0) {
                return Err(Refusal::Internal);
            }
            let (x, y) = (three(l, wide(m))?, three(l, [0; 3])?);
            let f = big((l[0] + 1) * (l[1] + 1) * (l[2] + 1));
            Ok(Root { sign: x.sign * y.sign, num: &x.num * &y.num * f, den: &x.den * &y.den * big(4) })
        }
    }
}

/// Every prime of a right n divides a factorial of at most 3001 (SPEC.md, 3).
fn squarefree(n: &BigInt) -> bool {
    let mut n = n.clone();
    for p in 2..=3001 {
        if n == big(1) {
            break;
        }
        if &n % big(p) == big(0) {
            n = n / big(p);
            if &n % big(p) == big(0) {
                return false;
            }
        }
    }
    n == big(1)
}

/// The longest s, n and q that are looked at. The longest ones known of right values have 3846 bits. With this limit no
/// number here gets longer than about 249000 bits; the engine's integers have a known fault from 256000 on.
pub const MAX_BITS: u64 = 10_000;

/// Accepts exactly the canonical form of the true value (if it isn't longer than `MAX_BITS`).
pub fn exact(symbol: Symbol, claim: &Claim) -> Result<(), Refusal> {
    let one = big(1);
    if [&claim.s, &claim.n, &claim.q].iter().any(|x| x.bits() > MAX_BITS) {
        return Err(Refusal::TooLong);
    }
    if claim.s < big(0) || claim.n < one || claim.q < one || gcd(&claim.s, &claim.q) != one || !squarefree(&claim.n) {
        return Err(Refusal::Form);
    }
    if claim.over_sqrt_pi != (matches!(symbol, Symbol::Gaunt(..)) && claim.s != big(0)) {
        return Err(Refusal::Pi);
    }
    let v = value(symbol)?;
    if claim.s == big(0) {
        // gcd(0, q) = 1 has already said q = 1
        return if claim.negative || claim.n != one { Err(Refusal::Form) } else if v.sign != 0 { Err(Refusal::Size) } else { Ok(()) };
    }
    if v.sign == 0 {
        return Err(Refusal::Selection);
    }
    if &(&claim.s * &claim.s) * &claim.n * &v.den != &(&claim.q * &claim.q) * &v.num {
        return Err(Refusal::Size);
    }
    if claim.negative != (v.sign < 0) { Err(Refusal::Sign) } else { Ok(()) }
}

/// (m, e): |x| = m 2^e, x finite.
fn parts(x: f64) -> (i64, i64) {
    let (e, m) = (((x.to_bits() >> 52) & 2047) as i64, (x.to_bits() & ((1 << 52) - 1)) as i64);
    if e == 0 { (m, -1074) } else { (m + (1 << 52), e - 1075) }
}

/// Bounds of pi 2^256.
fn pi() -> (BigInt, BigInt) {
    // Gauss: pi/4 = 12 atan(1/18) + 8 atan(1/57) - 5 atan(1/239)
    let mut sum = big(0);
    for (m, f) in [(18, 48), (57, 32), (239, -20)] {
        let mut p = (big(f) << 300usize) / big(m);
        for i in 0..100 {
            let t = &p / big(2 * i + 1);
            sum += if i % 2 == 0 { t } else { -t };
            p = p / big(m * m);
        }
    }
    // 300 terms with errors below 3
    ((&sum - big(1000)) >> 44usize, ((sum + big(1000)) >> 44usize) + big(1))
}

/// Whether x is the double nearest to the claimed value (which `exact` has accepted): exact, but false if 256 bits of
/// pi don't decide it. A value that rounds to 0 must give the 0 with its sign.
pub fn nearest(claim: &Claim, x: f64) -> bool {
    if claim.s == big(0) {
        return x.to_bits() == 0;
    }
    if !x.is_finite() || x.is_sign_negative() != claim.negative {
        return false;
    }
    let (m, e) = parts(x);
    let (a, b) = (&(&claim.s * &claim.s) * &claim.n, &claim.q * &claim.q);
    // v^2 = a/b or a/(b pi) against (h 2^f)^2
    let cmp = |h: i64, f: i64| {
        let (mut l, mut r) = (a.clone(), &b * big(h) * big(h));
        if f < 0 { l = l << (-2 * f) as usize } else { r = r << (2 * f) as usize }
        if !claim.over_sqrt_pi {
            return Some(l.cmp(&r));
        }
        let (low, high) = pi();
        l = l << 256usize;
        if l < &r * &low { Some(Ordering::Less) } else if l > r * high { Some(Ordering::Greater) } else { None }
    };
    let even = m % 2 == 0;
    let above = match cmp(2 * m + 1, e - 1) {
        Some(Ordering::Less) => true,
        Some(Ordering::Equal) => even,
        _ => false,
    };
    // below a power of two the doubles are twice as dense
    let below = if m == 0 {
        true
    } else {
        let low = if m == 1 << 52 && e > -1074 { cmp(4 * m - 1, e - 2) } else { cmp(2 * m - 1, e - 1) };
        match low {
            Some(Ordering::Greater) => true,
            Some(Ordering::Equal) => even,
            _ => false,
        }
    };
    above && below
}

/// a/b as a double, to about 2^-50; a, b > 0; 0 or infinite outside the range.
fn quotient(a: &BigInt, b: &BigInt) -> f64 {
    let k = 60 + b.bits() as i64 - a.bits() as i64;
    let q = if k >= 0 { (a << k as usize) / b } else { a / &(b << (-k) as usize) };
    let q = q.to_string().parse::<f64>().unwrap_or(f64::NAN);
    q * 2f64.powi((-k / 2) as i32) * 2f64.powi((-k - -k / 2) as i32)
}

/// Checks a family of 3j symbols against exact values, 2 j2 and 2 j3 up to 2000. Returns for every value the relative
/// error, or 0 where the double is within one unit of 2^-1074 of the true value. A wrong sign, NaN, or an error above
/// `most` is refused. A true 0 must be claimed as 0.0, a value that underflows to 0 with its sign.
pub fn family(two_j2: i32, two_j3: i32, two_m2: i32, two_m3: i32, from: i32, values: &[f64], most: f64) -> Result<Vec<f64>, Refusal> {
    let [j2, j3, m2, m3] = wide([two_j2, two_j3, two_m2, two_m3]);
    if !(0..=2000).contains(&j2) || !(0..=2000).contains(&j3) || (j2 + m2) % 2 != 0 || (j3 + m3) % 2 != 0 {
        return Err(Refusal::Internal);
    }
    let m1 = -m2 - m3;
    if m2.abs() > j2 || m3.abs() > j3 {
        return if values.is_empty() { Ok(vec![]) } else { Err(Refusal::Range) };
    }
    let (first, last) = ((j2 - j3).abs().max(m1.abs()), j2 + j3);
    if i64::from(from) != first || values.len() as i64 != (last - first) / 2 + 1 {
        return Err(Refusal::Range);
    }
    let lines: Vec<Line> = (first..=last)
        .step_by(2)
        .map(|j| {
            let y = j + 2;
            let e2 = big((y * y - (j2 - j3) * (j2 - j3)) * ((j2 + j3 + 2) * (j2 + j3 + 2) - y * y)) * big(y * y - m1 * m1);
            let c = i128::from((j2 * (j2 + 2) - j3 * (j3 + 2)) * m1 - j * (j + 2) * (m3 - m2)) * i128::from(-2 * (j + 1));
            // j1 = 0: the line is divided by j1 (j1 + 1) first, else it says 0 = 0
            let (up, mid) = if j == 0 { (1, 4 * i128::from(m3 - m2)) } else { (j, c) };
            Line { up, mid: BigInt::from(mid), down: j + 2, e2, weight: j + 1 }
        })
        .collect();
    let v = Vector::new(&lines)?;
    let mut errors = vec![];
    for (k, &x) in values.iter().enumerate() {
        let r = v.at(k, lines.len() - 1, power((j2 - j3 - m1) / 2));
        if r.sign == 0 || x == 0.0 {
            // x = 0 for a true value below 2^-1074?
            if r.sign != 0 && x.is_sign_negative() != (r.sign < 0) || r.sign == 0 && x.to_bits() == (-0.0f64).to_bits() {
                return Err(Refusal::Sign);
            }
            if x != 0.0 || (r.sign != 0 && (&r.num << 2148usize) > r.den) {
                return Err(Refusal::Size);
            }
            errors.push(0.0);
            continue;
        }
        if !x.is_finite() {
            return Err(Refusal::Size);
        }
        if (x < 0.0) != (r.sign < 0) {
            return Err(Refusal::Sign);
        }
        let (m, e) = parts(x);
        let square = |m: i64| big(m) * big(m) * &r.den;
        // (m 2^e)^2 against num/den
        let num = if e < 0 { &r.num << (-2 * e) as usize } else { r.num.clone() };
        if e >= 0 {
            return Err(Refusal::Size); // above 1
        }
        if e == -1074 && square(m - 1) <= num && num <= square(m + 1) {
            errors.push(0.0);
            continue;
        }
        let diff = square(m) - &num;
        // x^2/v^2 = 1 + t, so x/v - 1 = t / (1 + sqrt(1 + t))
        let t = match sign(&diff) {
            0 => 0.0,
            s => f64::from(s) * quotient(&(&diff * big(i64::from(s))), &num),
        };
        let error = (t / (1.0 + (1.0 + t).sqrt())).abs();
        if !(error <= most) {
            return Err(Refusal::Size);
        }
        errors.push(error);
    }
    Ok(errors)
}
