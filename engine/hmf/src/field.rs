//! The ring of integers O_F = Z[w] of F = Q(sqrt 5), w = (1 + sqrt 5)/2,
//! w^2 = w + 1: elements, ideals (Hermite normal form), prime ideals with
//! totally positive generators, and factorization of principal ideals.
//!
//! F has class number one and narrow class number one (the fundamental
//! unit w has norm -1), so every ideal has a totally positive generator;
//! we choose one of small trace (Dembélé 2005, section 3: the Hecke
//! operator T_p uses a totally positive generator pi_p of p).

use std::cmp::Ordering;

/// a + b w.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Elt {
    pub a: i64,
    pub b: i64,
}

pub const ZERO: Elt = Elt { a: 0, b: 0 };
pub const ONE: Elt = Elt { a: 1, b: 0 };
/// The golden ratio w, a fundamental unit of norm -1.
pub const W: Elt = Elt { a: 0, b: 1 };

fn narrow(x: i128) -> i64 {
    i64::try_from(x).expect("Z[w] coefficient overflow")
}

impl Elt {
    pub const fn new(a: i64, b: i64) -> Elt {
        Elt { a, b }
    }
    pub const fn int(a: i64) -> Elt {
        Elt { a, b: 0 }
    }
    pub fn is_zero(&self) -> bool {
        self.a == 0 && self.b == 0
    }
    pub fn add(self, o: Elt) -> Elt {
        Elt { a: self.a + o.a, b: self.b + o.b }
    }
    pub fn sub(self, o: Elt) -> Elt {
        Elt { a: self.a - o.a, b: self.b - o.b }
    }
    pub fn neg(self) -> Elt {
        Elt { a: -self.a, b: -self.b }
    }
    pub fn scale(self, k: i64) -> Elt {
        Elt { a: self.a * k, b: self.b * k }
    }
    /// (a + b w)(c + d w) = ac + bd + (ad + bc + bd) w, since w^2 = w + 1.
    pub fn mul(self, o: Elt) -> Elt {
        let (a, b, c, d) = (self.a as i128, self.b as i128, o.a as i128, o.b as i128);
        Elt { a: narrow(a * c + b * d), b: narrow(a * d + b * c + b * d) }
    }
    /// The Galois conjugate: w -> 1 - w.
    pub fn conj(self) -> Elt {
        Elt { a: self.a + self.b, b: -self.b }
    }
    /// N(a + b w) = a^2 + ab - b^2. For i64 coefficients the value is exact
    /// in i128: |a^2 + ab - b^2| <= (5/4) 2^126 < 2^127 on the box
    /// |a|, |b| <= 2^63. Partial sums can overflow (a^2 + ab alone can exceed
    /// i128), so the sum is formed modulo 2^128, which gives that exact value.
    pub fn norm(self) -> i128 {
        let (a, b) = (self.a as i128, self.b as i128);
        a.wrapping_mul(a).wrapping_add(a.wrapping_mul(b)).wrapping_sub(b.wrapping_mul(b))
    }
    pub fn trace(self) -> i64 {
        2 * self.a + self.b
    }
    /// self / o, if o divides self in O_F. The product self conj(o) is formed
    /// in i128 and divided by N(o) before narrowing, so a quotient that fits
    /// is found even when the product does not fit in i64.
    pub fn div_exact(self, o: Elt) -> Option<Elt> {
        let n = o.norm();
        assert!(n != 0, "division by zero in Z[w]");
        // self conj(o) = (x + y w)(c' - d w), c' = c + d
        let (x, y, c, d) = (self.a as i128, self.b as i128, o.a as i128 + o.b as i128, -(o.b as i128));
        let checked = || -> Option<(i128, i128)> {
            let a = x.checked_mul(c)?.checked_add(y.checked_mul(d)?)?;
            let b = x.checked_mul(d)?.checked_add(y.checked_mul(c)?)?.checked_add(y.checked_mul(d)?)?;
            Some((a, b))
        };
        if let Some((a, b)) = checked() {
            if a % n != 0 || b % n != 0 {
                return None;
            }
            return Some(Elt { a: i64::try_from(a / n).ok()?, b: i64::try_from(b / n).ok()? });
        }
        // (an intermediate past i128, |x c| up to 2^127: in big integers,
        // where the quotient may still fit, as x / x = 1 at x = MIN + MIN w)
        use num_traits::ToPrimitive;
        use sagebrush_bigint::BigInt;
        let (x, y, c, d, n) = (BigInt::from(x), BigInt::from(y), BigInt::from(c), BigInt::from(d), BigInt::from(n));
        let a = &x * &c + &y * &d;
        let b = &x * &d + &y * &c + &y * &d;
        let zero = BigInt::from(0);
        if &a % &n != zero || &b % &n != zero {
            return None;
        }
        Some(Elt { a: (&a / &n).to_i64()?, b: (&b / &n).to_i64()? })
    }
    /// x / 2, if 2 divides x.
    pub fn half(self) -> Option<Elt> {
        if self.a % 2 != 0 || self.b % 2 != 0 {
            return None;
        }
        Some(Elt { a: self.a / 2, b: self.b / 2 })
    }
    pub fn pow(self, e: u32) -> Elt {
        let mut r = ONE;
        for _ in 0..e {
            r = r.mul(self);
        }
        r
    }
    /// Signs of the two real embeddings, w -> (1 + sqrt 5)/2 and
    /// w -> (1 - sqrt 5)/2, computed exactly.
    pub fn signs(self) -> (Ordering, Ordering) {
        // a + b w = (u + b sqrt 5)/2 with u = 2a + b
        let u = 2 * self.a as i128 + self.b as i128;
        let b = self.b as i128;
        (sign_u_v_sqrt5(u, b), sign_u_v_sqrt5(u, -b))
    }
    pub fn is_totally_positive(self) -> bool {
        self.signs() == (Ordering::Greater, Ordering::Greater)
    }
    /// A totally positive generator of the ideal (self) (one exists since w
    /// has norm -1), of least trace among its multiples by powers of w^2.
    pub fn totally_positive_associate(self) -> Elt {
        assert!(!self.is_zero());
        // in i128: a large associate shrinks only after a few unit steps
        type E = (i128, i128);
        let mul = |x: E, y: E| (x.0 * y.0 + x.1 * y.1, x.0 * y.1 + x.1 * y.0 + x.1 * y.1);
        let tr = |x: E| 2 * x.0 + x.1;
        let mut g: E = (self.a as i128, self.b as i128);
        if self.norm() < 0 {
            g = mul(g, (0, 1));
        }
        // the sign of the first embedding, as in signs()
        if sign_u_v_sqrt5(2 * g.0 + g.1, g.1) == Ordering::Less {
            g = (-g.0, -g.1);
        }
        let w2: E = (1, 1); // w^2, totally positive of norm 1
        let w2inv: E = (2, -1); // w^-2 = 2 - w
        loop {
            let up = mul(g, w2);
            if tr(up) < tr(g) {
                g = up;
                continue;
            }
            let down = mul(g, w2inv);
            if tr(down) < tr(g) {
                g = down;
                continue;
            }
            let g = Elt::new(narrow(g.0), narrow(g.1));
            debug_assert!(g.is_totally_positive());
            return g;
        }
    }
}

/// The sign of u + v sqrt 5.
fn sign_u_v_sqrt5(u: i128, v: i128) -> Ordering {
    let (su, sv) = (u.cmp(&0), v.cmp(&0));
    if su == sv || sv == Ordering::Equal {
        return su;
    }
    if su == Ordering::Equal {
        return sv;
    }
    // opposite signs: compare u^2 with 5 v^2 (never equal, sqrt 5 is
    // irrational), in big integers when they pass i128 (u up to 3 2^63)
    let bigger = match (u.checked_mul(u), v.checked_mul(v).and_then(|t| t.checked_mul(5))) {
        (Some(uu), Some(vv)) => uu > vv,
        _ => {
            use sagebrush_bigint::BigInt;
            let (u, v) = (BigInt::from(u), BigInt::from(v));
            &u * &u > BigInt::from(5) * &v * &v
        }
    };
    if bigger {
        su
    } else {
        sv
    }
}

impl std::fmt::Display for Elt {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        let wt = |b: i64| match b {
            1 => "w".to_string(),
            -1 => "-w".to_string(),
            _ => format!("{}*w", b),
        };
        match (self.a, self.b) {
            (a, 0) => write!(f, "{}", a),
            (0, b) => write!(f, "{}", wt(b)),
            (a, b) if b < 0 => write!(f, "{} - {}", a, wt(-b)),
            (a, b) => write!(f, "{} + {}", a, wt(b)),
        }
    }
}

/// An ideal of O_F as the lattice Z a + Z (b + c w) in Hermite normal
/// form: a, c > 0, c | a, c | b, 0 <= b < a. Its norm is a c, and a is the
/// least positive integer in the ideal.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Hnf {
    pub a: u64,
    pub b: u64,
    pub c: u64,
}

pub fn xgcd(a: i128, b: i128) -> (i128, i128, i128) {
    let (mut r0, mut r1, mut s0, mut s1, mut t0, mut t1) = (a, b, 1i128, 0i128, 0i128, 1i128);
    while r1 != 0 {
        let q = r0.div_euclid(r1);
        (r0, r1) = (r1, r0 - q * r1);
        (s0, s1) = (s1, s0 - q * s1);
        (t0, t1) = (t1, t0 - q * t1);
    }
    if r0 < 0 {
        (-r0, -s0, -t0)
    } else {
        (r0, s0, t0)
    }
}

impl Hnf {
    /// The principal ideal (g), from its Z-basis g, g w.
    pub fn principal(g: Elt) -> Hnf {
        assert!(!g.is_zero());
        // g w = b + (a + b) w, formed in i128 (no narrowing)
        let (x1, y1) = (g.a as i128, g.b as i128);
        let (x2, y2) = (y1, x1 + y1);
        let (c, s, t) = xgcd(y1, y2);
        // |det| / c = |N(g)| / c, exact in i128 as in Elt::norm
        let ax = (y2 / c).wrapping_mul(x1).wrapping_sub((y1 / c).wrapping_mul(x2)).abs();
        debug_assert!(ax < 1 << 64, "a principal ideal's HNF past u64");
        // (residues below ax < 2^64: their products formed in u128)
        let r = |u: i128| u.rem_euclid(ax) as u128;
        let m = ax as u128;
        let b = ((r(s) * r(x1) % m + r(t) * r(x2) % m) % m) as i128;
        let h = Hnf { a: ax as u64, b: b as u64, c: c as u64 };
        debug_assert!(h.a % h.c == 0 && h.b % h.c == 0, "{:?} is not an ideal", h);
        h
    }
    pub fn norm(&self) -> u64 {
        self.a * self.c
    }
    pub fn contains(&self, x: Elt) -> bool {
        let (xa, xb) = (x.a as i128, x.b as i128);
        let c = self.c as i128;
        if xb.rem_euclid(c) != 0 {
            return false;
        }
        (xa - (xb / c) * self.b as i128).rem_euclid(self.a as i128) == 0
    }
}

pub fn pow_mod(b: u64, mut e: u64, m: u64) -> u64 {
    let m = m as u128;
    let (mut r, mut x) = (1 % m, b as u128 % m);
    while e > 0 {
        if e & 1 == 1 {
            r = r * x % m;
        }
        x = x * x % m;
        e >>= 1;
    }
    r as u64
}

pub fn inv_mod(a: u64, m: u64) -> Option<u64> {
    let (g, s, _) = xgcd(a as i128, m as i128);
    if g != 1 {
        return None;
    }
    Some(s.rem_euclid(m as i128) as u64)
}

pub fn is_prime(n: u64) -> bool {
    if n < 2 {
        return false;
    }
    const BASES: [u64; 12] = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37];
    for p in BASES {
        if n % p == 0 {
            return n == p;
        }
    }
    // Miller-Rabin with the first 12 prime bases is deterministic below 3.3e24.
    let (mut d, mut s) = (n - 1, 0);
    while d % 2 == 0 {
        d /= 2;
        s += 1;
    }
    'base: for a in BASES {
        let mut x = pow_mod(a, d, n);
        if x == 1 || x == n - 1 {
            continue;
        }
        for _ in 1..s {
            x = (x as u128 * x as u128 % n as u128) as u64;
            if x == n - 1 {
                continue 'base;
            }
        }
        return false;
    }
    true
}

/// A square root of a modulo the odd prime p (Tonelli-Shanks), if a is a
/// square.
pub fn sqrt_mod_p(a: u64, p: u64) -> Option<u64> {
    let a = a % p;
    if a == 0 || p == 2 {
        return Some(a);
    }
    if pow_mod(a, (p - 1) / 2, p) != 1 {
        return None;
    }
    let (mut q, mut s) = (p - 1, 0u32);
    while q % 2 == 0 {
        q /= 2;
        s += 1;
    }
    let mut z = 2;
    while pow_mod(z, (p - 1) / 2, p) != p - 1 {
        z += 1;
    }
    let mulm = |x: u64, y: u64| (x as u128 * y as u128 % p as u128) as u64;
    let (mut m, mut c, mut t, mut r) = (s, pow_mod(z, q, p), pow_mod(a, q, p), pow_mod(a, (q + 1) / 2, p));
    while t != 1 {
        let (mut i, mut tt) = (0u32, t);
        while tt != 1 {
            tt = mulm(tt, tt);
            i += 1;
        }
        let b = pow_mod(c, 1u64 << (m - i - 1), p);
        m = i;
        c = mulm(b, b);
        t = mulm(t, c);
        r = mulm(r, b);
    }
    Some(r)
}

/// The work limit of [`factor_u64`], in Pollard-Brent steps over all its
/// composite cofactors. After trial division by the primes below 2^10, a
/// composite cofactor m < 2^64 has a prime factor below m^(1/2) < 2^32,
/// found in about 2^16 steps expected (the rho heuristic, Brent 1980): the
/// limit allows 64 times that before the factorization fails with an error
/// (daybreak HARD-3AE-2: trial division by every odd number took seconds,
/// without an interrupt check).
pub const FACTOR_STEPS: u64 = 1 << 22;

/// The factorization of n > 0, primes increasing: trial division by the
/// primes below 2^10, then Miller-Rabin (deterministic below 2^64, is_prime)
/// and Pollard-Brent rho within FACTOR_STEPS steps, with interrupt checks;
/// an Err if the steps run out.
pub fn factor_u64(n: u64) -> Result<Vec<(u64, u32)>, String> {
    factor_u64_steps(n, FACTOR_STEPS)
}

/// factor_u64 with a given step limit (for tests).
pub fn factor_u64_steps(mut n: u64, steps: u64) -> Result<Vec<(u64, u32)>, String> {
    if n == 0 {
        return Err("cannot factor 0".into());
    }
    let mut f: Vec<(u64, u32)> = vec![];
    let mut p = 2u64;
    while p < 1024 && p * p <= n {
        if n % p == 0 {
            let mut e = 0;
            while n % p == 0 {
                n /= p;
                e += 1;
            }
            f.push((p, e));
        }
        p += if p == 2 { 1 } else { 2 };
    }
    let mut budget = steps;
    let mut large: Vec<u64> = vec![];
    let mut stack = if n > 1 { vec![n] } else { vec![] };
    while let Some(m) = stack.pop() {
        sagebrush_interrupt::check();
        if is_prime(m) {
            large.push(m);
            continue;
        }
        let r = isqrt_u64(m);
        if r * r == m {
            stack.push(r);
            stack.push(r);
            continue;
        }
        let d = pollard_brent(m, &mut budget).ok_or_else(|| format!("could not factor {} within the work limit (unsupported)", n))?;
        stack.push(d);
        stack.push(m / d);
    }
    large.sort_unstable();
    for q in large {
        match f.last_mut() {
            Some((r, e)) if *r == q => *e += 1,
            _ => f.push((q, 1)),
        }
    }
    Ok(f)
}

/// floor(sqrt n).
fn isqrt_u64(n: u64) -> u64 {
    let mut r = (n as f64).sqrt() as u64;
    while (r as u128) * (r as u128) > n as u128 {
        r -= 1;
    }
    while ((r + 1) as u128) * ((r + 1) as u128) <= n as u128 {
        r += 1;
    }
    r
}

fn gcd_u64(mut a: u64, mut b: u64) -> u64 {
    while b != 0 {
        (a, b) = (b, a % b);
    }
    a
}

/// A proper factor of the odd composite n (not a prime power), by Brent's
/// variant of Pollard's rho (Brent, "An improved Monte Carlo factorization
/// algorithm", BIT 20 (1980)), with x -> x^2 + c for c = 1, 2, ...; None if
/// the steps in `budget` run out first.
fn pollard_brent(n: u64, budget: &mut u64) -> Option<u64> {
    let mulm = |x: u64, y: u64| (x as u128 * y as u128 % n as u128) as u64;
    const M: u64 = 128;
    for c in 1..n {
        let f = |x: u64| ((x as u128 * x as u128 + c as u128) % n as u128) as u64;
        let (mut y, mut r, mut q, mut g) = (2u64, 1u64, 1u64, 1u64);
        let (mut x, mut ys) = (y, y);
        while g == 1 {
            x = y;
            // the steps are debited before they are taken, and checked one
            // by one: r doubles, up to about 2^20 (daybreak HARD-FE6-2)
            *budget = budget.checked_sub(r)?;
            for _ in 0..r {
                sagebrush_interrupt::check();
                y = f(y);
            }
            let mut k = 0;
            while k < r && g == 1 {
                sagebrush_interrupt::check();
                ys = y;
                let steps = M.min(r - k);
                for _ in 0..steps {
                    // a check per step: check() asks the wasm host every
                    // 1024 calls, so every 1024 steps
                    sagebrush_interrupt::check();
                    y = f(y);
                    q = mulm(q, x.abs_diff(y));
                }
                *budget = budget.checked_sub(steps)?;
                g = gcd_u64(q, n);
                k += M;
            }
            r *= 2;
        }
        if g == n {
            // backtrack from ys one step at a time
            loop {
                sagebrush_interrupt::check();
                *budget = budget.checked_sub(1)?;
                ys = f(ys);
                g = gcd_u64(x.abs_diff(ys), n);
                if g > 1 {
                    break;
                }
            }
        }
        if g != n {
            return Some(g);
        }
    }
    None
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Kind {
    Split,
    Inert,
    Ramified,
}

/// A nonzero prime ideal of O_F.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Prime {
    /// The rational prime below.
    pub p: u64,
    /// The absolute norm, p or p^2.
    pub norm: u64,
    pub kind: Kind,
    /// A totally positive generator of least trace (see
    /// `Elt::totally_positive_associate`).
    pub gen: Elt,
    pub hnf: Hnf,
}

impl Prime {
    fn from_gen(p: u64, kind: Kind, g: Elt) -> Prime {
        let gen = g.totally_positive_associate();
        let hnf = Hnf::principal(gen);
        Prime { p, norm: hnf.norm(), kind, gen, hnf }
    }
    pub fn contains(&self, x: Elt) -> bool {
        self.hnf.contains(x)
    }
}

impl PartialOrd for Prime {
    fn partial_cmp(&self, o: &Prime) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl Ord for Prime {
    fn cmp(&self, o: &Prime) -> Ordering {
        (self.norm, self.p, self.hnf).cmp(&(o.norm, o.p, o.hnf))
    }
}

/// A shortest nonzero vector of the 2-dimensional lattice with basis u, v
/// (vectors x + y w as (x, y)) for the positive definite form
/// Q(x + y w) = 2x^2 + 2xy + 3y^2, the sum of the squares of the two real
/// embeddings, by Lagrange-Gauss reduction; None when a value it forms
/// passes i128 (checked: no fixed bound on the input).
fn shortest(mut u: (i128, i128), mut v: (i128, i128)) -> Option<(i128, i128)> {
    fn mul(a: i128, b: i128) -> Option<i128> {
        a.checked_mul(b)
    }
    fn add(terms: &[Option<i128>]) -> Option<i128> {
        terms.iter().try_fold(0i128, |acc, t| acc.checked_add((*t)?))
    }
    let q = |x: (i128, i128)| add(&[mul(2, x.0).and_then(|t| mul(t, x.0)), mul(2, x.0).and_then(|t| mul(t, x.1)), mul(3, x.1).and_then(|t| mul(t, x.1))]);
    let bil = |x: (i128, i128), y: (i128, i128)| {
        add(&[mul(2, x.0).and_then(|t| mul(t, y.0)), mul(x.0, y.1), mul(x.1, y.0), mul(3, x.1).and_then(|t| mul(t, y.1))])
    };
    if q(u)? > q(v)? {
        std::mem::swap(&mut u, &mut v);
    }
    loop {
        // v -= round(B(u, v) / Q(u)) u, the rounding as n div d plus one when
        // the remainder is at least half of d (2 r < 2 d never overflows
        // where d does not)
        let (n, d) = (bil(u, v)?, q(u)?);
        let (fl, r) = (n.div_euclid(d), n.rem_euclid(d));
        let m = if r >= d - r { fl.checked_add(1)? } else { fl };
        v = (v.0.checked_sub(mul(m, u.0)?)?, v.1.checked_sub(mul(m, u.1)?)?);
        if q(v)? >= q(u)? {
            return Some(u);
        }
        std::mem::swap(&mut u, &mut v);
    }
}

/// A basis of the lattice {x + y w : x + y r = 0 mod p} (r a root of
/// x^2 - x - 1 mod p, 0 < r < p) whose Gram values fit i128 for every
/// p < 2^64: (p, 0), (-r, 1) has Q((p, 0)) = 2 p^2, past i128 from 2^63.
/// Euclid on (p, r), stopped at the first remainder r_i below sqrt p,
/// gives the lattice vectors (r_i, -t_i) (r_i = s_i p + t_i r) with
/// |t_i| <= p / r_(i-1) <= sqrt p, so Q(u) <= 7 p (it can pass 6 p:
/// 6,484,807 at p = 1000381); the one before, of coordinates below p and
/// sqrt p, is size-reduced against it (B fits: below 2^64 2^33), to a w with
/// Q(w) <= 5 p^2 / Q(u) + Q(u) / 4 <= 6 p, as Q(u) >= 2 |N(u)| >= 2 p.
fn half_euclid(p: u64, r: u64) -> Option<((i128, i128), (i128, i128))> {
    let p128 = p as i128;
    let (mut r0, mut r1) = (p128, r as i128);
    let (mut t0, mut t1) = (0i128, 1i128);
    // (r1 < p < 2^64: its square in u128, so a root past 2^63.5 is not lost
    // to the stop test)
    while r1 != 0 && (r1 as u128) * (r1 as u128) >= p as u128 {
        let q = r0 / r1;
        (r0, r1) = (r1, r0 - q * r1);
        (t0, t1) = (t1, t0.checked_sub(q.checked_mul(t1)?)?);
    }
    let u = (r1, -t1);
    let v = (r0, -t0);
    let q = |x: (i128, i128)| -> Option<i128> {
        (2 * x.0).checked_mul(x.0)?.checked_add((2 * x.0).checked_mul(x.1)?)?.checked_add((3 * x.1).checked_mul(x.1)?)
    };
    let bil = |x: (i128, i128), y: (i128, i128)| -> Option<i128> {
        (2 * x.0).checked_mul(y.0)?.checked_add(x.0.checked_mul(y.1)?)?.checked_add(x.1.checked_mul(y.0)?)?.checked_add((3 * x.1).checked_mul(y.1)?)
    };
    let (n, d) = (bil(v, u)?, q(u)?);
    let (fl, rem) = (n.div_euclid(d), n.rem_euclid(d));
    let m = if rem >= d - rem { fl + 1 } else { fl };
    Some((u, (v.0.checked_sub(m.checked_mul(u.0)?)?, v.1.checked_sub(m.checked_mul(u.1)?)?)))
}

/// The primes of O_F above the rational prime p, sorted; an error if p is
/// not prime, is inert of norm p^2 >= 2^64 (p >= 2^32), past the u64 norms
/// of [`Prime`] and [`Hnf`], or is split and the generator's search
/// (checked i128 arithmetic) or its coefficients actually overflow.
pub fn primes_above(p: u64) -> Result<Vec<Prime>, String> {
    if !is_prime(p) {
        return Err(format!("{} is not prime", p));
    }
    if p == 5 {
        // (sqrt 5) = (2w - 1)
        return Ok(vec![Prime::from_gen(5, Kind::Ramified, Elt::new(-1, 2))]);
    }
    if p % 5 == 2 || p % 5 == 3 {
        // (p is inert: its prime (p) has norm p^2, which must fit a u64, and
        // p itself an i64 generator; a split prime's norm is p)
        if p >= 1 << 32 {
            return Err(format!("the prime above {} is inert of norm {}^2, at least 2^64: past the norms supported", p, p));
        }
        return Ok(vec![Prime::from_gen(p, Kind::Inert, Elt::int(p as i64))]);
    }
    // p = +-1 mod 5 splits: x^2 - x - 1 has the roots r = (1 +- sqrt 5)/2
    // mod p, and (p) = (p, w - r)(p, w - r'). The lattice (p, w - r) has
    // covolume p sqrt 5 in the Minkowski embedding, so a shortest vector g has
    // 2|N(g)| <= Q(g) <= (2/sqrt 3) p sqrt 5 < 4p: N(g) = +-p.
    let s = sqrt_mod_p(5, p).expect("5 is a square modulo a split prime");
    let half = (p + 1) / 2;
    let mut v = vec![];
    for t in [s, p - s] {
        let r = ((1 + t) as u128 * half as u128 % p as u128) as u64;
        let big = || format!("the primes above {} are split of norm {}, past the i128 arithmetic of their generators' search", p, p);
        let (u, w) = half_euclid(p, r).ok_or_else(big)?;
        let g = shortest(u, w).ok_or_else(big)?;
        let g = Elt::new(i64::try_from(g.0).map_err(|_| big())?, i64::try_from(g.1).map_err(|_| big())?);
        assert_eq!(g.norm().unsigned_abs(), p as u128, "no generator of norm p found");
        v.push(Prime::from_gen(p, Kind::Split, g));
    }
    v.sort();
    Ok(v)
}

/// A nonzero ideal of O_F with its factorization and a totally positive
/// generator.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Ideal {
    pub gen: Elt,
    pub hnf: Hnf,
    /// Distinct primes, sorted, with positive exponents.
    pub factors: Vec<(Prime, u32)>,
}

impl Ideal {
    /// The ideal generated by the nonzero element g.
    pub fn principal(g: Elt) -> Result<Ideal, String> {
        if g.is_zero() {
            return Err("the level must be a nonzero ideal".into());
        }
        let n = g.norm().unsigned_abs();
        if n >= 1u128 << 62 {
            return Err(format!("the norm {} of the level is too large", n));
        }
        let mut factors = vec![];
        let mut rest = g;
        for (p, _) in factor_u64(n as u64)? {
            for pr in primes_above(p)? {
                let mut e = 0;
                while let Some(q) = rest.div_exact(pr.gen) {
                    rest = q;
                    e += 1;
                }
                if e > 0 {
                    factors.push((pr, e));
                }
            }
        }
        assert_eq!(rest.norm().abs(), 1, "factorization of {} incomplete", g);
        factors.sort();
        Ok(Ideal::from_factors(factors))
    }
    /// The ideal generated by the given elements (not all zero). F has class
    /// number one, and a shortest vector of the ideal's lattice for the
    /// Minkowski form 2x^2 + 2xy + 3y^2 generates it: if the ideal has norm n
    /// (covolume n sqrt 5), that vector g has 2|N(g)| <= (2/sqrt 3) n sqrt 5
    /// < 4n, and n divides N(g), so |N(g)| = n.
    pub fn from_gens(gens: &[Elt]) -> Result<Ideal, String> {
        let nonzero: Vec<Elt> = gens.iter().copied().filter(|g| !g.is_zero()).collect();
        if nonzero.len() == 1 {
            return Ideal::principal(nonzero[0]);
        }
        let mut vecs: Vec<(i128, i128)> = vec![];
        for g in &nonzero {
            if g.a.unsigned_abs() >= 1 << 40 || g.b.unsigned_abs() >= 1 << 40 {
                return Err("generators of an ideal (when there are several) must have coefficients below 2^40".into());
            }
            let (a, b) = (g.a as i128, g.b as i128);
            vecs.push((a, b));
            vecs.push((b, a + b)); // g w
        }
        if vecs.is_empty() {
            return Err("the zero ideal is not a level".into());
        }
        // the lattice spanned, reduced to a basis by integer row operations
        let (mut u, mut v) = (vecs[0], vecs[1]);
        for &x in &vecs[2..] {
            // basis of span(u, v, x): eliminate with the second coordinate, then the first
            let rows = [u, v, x];
            let (g, s, t) = xgcd(rows[0].1, rows[1].1);
            let (g2, s2, t2) = xgcd(g, rows[2].1);
            let r = (s2 * (s * rows[0].0 + t * rows[1].0) + t2 * rows[2].0, g2);
            // vectors with second coordinate 0: their first coordinates' gcd
            let z1 = if g == 0 { 0 } else { (rows[1].1 / g) * rows[0].0 - (rows[0].1 / g) * rows[1].0 };
            let z2 = if g2 == 0 { 0 } else { (rows[2].1 / g2) * (s * rows[0].0 + t * rows[1].0) - (g / g2) * rows[2].0 };
            let a = xgcd(z1, z2).0;
            u = (a, 0);
            v = r;
        }
        if u.0 * v.1 - u.1 * v.0 == 0 {
            return Err("the elements do not generate a nonzero ideal".into());
        }
        if (u.0 * v.1 - u.1 * v.0).unsigned_abs() >= 1 << 62 {
            return Err("the norm of the ideal is too large".into());
        }
        // u = (A, 0) and v = (B, C) with C | A: reduce B modulo A
        let v = (v.0.rem_euclid(u.0.abs()), v.1);
        let g = shortest(u, v).ok_or("ideal too large")?;
        let g = Elt::new(i64::try_from(g.0).map_err(|_| "ideal too large")?, i64::try_from(g.1).map_err(|_| "ideal too large")?);
        let n = (u.0 * v.1 - u.1 * v.0).unsigned_abs();
        if g.norm().unsigned_abs() != n {
            return Err("internal error: no generator of the ideal's norm".into());
        }
        Ideal::principal(g)
    }
    pub fn from_factors(factors: Vec<(Prime, u32)>) -> Ideal {
        let mut g = ONE;
        for (p, e) in &factors {
            g = g.mul(p.gen.pow(*e));
        }
        let gen = g.totally_positive_associate();
        Ideal { gen, hnf: Hnf::principal(gen), factors }
    }
    pub fn norm(&self) -> u64 {
        self.hnf.norm()
    }
    pub fn is_one(&self) -> bool {
        self.factors.is_empty()
    }
}

/// The rational primes up to n.
pub fn rational_primes(n: u64) -> Vec<u64> {
    let n = n as usize;
    let mut sieve = vec![true; n + 1];
    let mut v = vec![];
    for i in 2..=n {
        if sieve[i] {
            v.push(i as u64);
            let mut j = i * i;
            while j <= n {
                sieve[j] = false;
                j += i;
            }
        }
    }
    v
}

/// The prime ideals of norm at most bound, sorted by norm.
pub fn primes_of_bounded_norm(bound: u64) -> Vec<Prime> {
    // (the only refusal of primes_above(p) for a prime p is an inert one of
    // norm p^2 >= 2^64, past any bound)
    let mut v: Vec<Prime> =
        rational_primes(bound).into_iter().filter_map(|p| primes_above(p).ok()).flatten().filter(|p| p.norm <= bound).collect();
    v.sort();
    v
}

/// All nonzero ideals of norm at most bound (the unit ideal included),
/// sorted by (norm, HNF).
pub fn ideals_of_bounded_norm(bound: u64) -> Vec<Ideal> {
    fn rec(primes: &[Prime], i: usize, norm: u64, bound: u64, cur: &mut Vec<(Prime, u32)>, out: &mut Vec<Ideal>) {
        if i == primes.len() {
            out.push(Ideal::from_factors(cur.clone()));
            return;
        }
        rec(primes, i + 1, norm, bound, cur, out);
        let (p, mut n, mut e) = (primes[i], norm, 0);
        while n <= bound / p.norm {
            n *= p.norm;
            e += 1;
            cur.push((p, e));
            rec(primes, i + 1, n, bound, cur, out);
            cur.pop();
        }
    }
    let primes = primes_of_bounded_norm(bound);
    let mut out = vec![];
    rec(&primes, 0, 1, bound, &mut vec![], &mut out);
    out.sort_by_key(|i| (i.norm(), i.hnf));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Inert primes whose norm p^2 passes 2^64 are refused, not wrapped: Sage
    /// 10.10 gives 2^63 - 25 and 2^64 - 59 one inert prime each, of norm p^2
    /// (85070591730234615404675050015203263089 and
    /// 340282366920938461286658806734041124249), where this gave norms 625 and
    /// 3481. The generator's search for a split prime is checked, so it
    /// starts from a half-Euclid basis whose Gram values fit i128: 2^62 + 135,
    /// 2^63 - 259 (which overflowed in a debug build before), and the first
    /// and last split primes in [2^63, 2^64), 2^63 + 123 and 2^64 - 95, are
    /// answered with Sage's norms. The largest inert prime below 2^32 is
    /// answered too.
    #[test]
    fn primes_above_norms_past_u64() {
        for p in [(1u64 << 63) - 25, u64::MAX - 58] {
            let e = primes_above(p).unwrap_err();
            assert!(e.contains("inert") && e.contains("2^64"), "{}", e);
        }
        let v = primes_above(4294967197).unwrap();
        assert_eq!((v.len(), v[0].norm, v[0].kind), (1, 18446743223306036809, Kind::Inert));
        let v = primes_above(4611686018427387761).unwrap();
        assert_eq!(v.len(), 2);
        for q in &v {
            assert_eq!((q.norm, q.kind), (4611686018427387761, Kind::Split));
        }
        // (past 2^62 the search's worst case passes i128, but not its actual
        // values: answered, with Sage's norms)
        for p in [4611686018427388039u64, 9223372036854775549] {
            let v = primes_above(p).unwrap();
            assert_eq!(v.len(), 2);
            for q in &v {
                assert_eq!((q.norm, q.kind), (p, Kind::Split));
            }
        }
        // (past 2^63, where the basis (p, 0), (-r, 1) has Gram values past
        // i128, the half-Euclid basis is used: the first and last split
        // primes in [2^63, 2^64), with Sage's norms)
        for p in [9223372036854775931u64, 18446744073709551521] {
            let v = primes_above(p).unwrap();
            assert_eq!(v.len(), 2);
            for q in &v {
                assert_eq!((q.norm, q.kind), (p, Kind::Split));
                assert!(q.contains(q.gen) && q.gen.norm().unsigned_abs() == p as u128);
            }
            assert_ne!(v[0], v[1]);
        }
        assert!(primes_above(91).unwrap_err().contains("not prime"));
        // (a root r past 2^63.5, whose square passed i128 in the half-Euclid
        // stop test: 2^64 - 199967; and windows of 200 split primes each
        // from 2^63, 1.3 10^19, 1.35 10^19 and below 2^64, all answered)
        let v = primes_above(18446744073709351649).unwrap();
        assert!(v.len() == 2 && v.iter().all(|q| q.norm == 18446744073709351649 && q.contains(q.gen)));
        for lo in [(1u64 << 63) + 1, 13_000_000_000_000_000_001, 13_500_000_000_000_000_001, u64::MAX - 2_000_000] {
            let (mut p, mut n) = (lo | 1, 0);
            while n < 200 {
                if (p % 5 == 1 || p % 5 == 4) && is_prime(p) {
                    let v = primes_above(p).unwrap();
                    assert!(v.len() == 2 && v.iter().all(|q| q.norm == p && q.gen.norm().unsigned_abs() == p as u128), "{}", p);
                    n += 1;
                }
                p += 2;
            }
        }
    }

    /// Embedding signs and exact division at the ends of i64, where the
    /// intermediates pass i128 (A10b): M(1 + w) = M w^2 (M = 2^63 - 1) and
    /// the unit w^92 are totally positive, as Sage 10.10 gives; x / x = 1 at
    /// x = MIN + MIN w (norm 2^126).
    #[test]
    fn signs_and_division_at_the_ends() {
        let m = Elt::new(i64::MAX, i64::MAX);
        assert_eq!(m.signs(), (Ordering::Greater, Ordering::Greater));
        let w92 = Elt::new(4660046610375530309, 7540113804746346429);
        assert_eq!(w92.signs(), (Ordering::Greater, Ordering::Greater));
        assert_eq!(Elt::new(-i64::MAX, -i64::MAX).signs(), (Ordering::Less, Ordering::Less));
        // a + b w with a = MAX, b = MIN: 2a + b = 2^63 - 2 > 0, conjugate signs
        // by u^2 against 5 b^2 (2^63 - 2)^2 < 5 2^126: (Less, Greater)
        assert_eq!(Elt::new(i64::MAX, i64::MIN).signs(), (Ordering::Less, Ordering::Greater));
        // past i128 (5 v^2 > 2^127) with 4 v^2 < u^2 < 5 v^2: only the exact
        // factor 5 decides (u = -1.206 10^19, v = 6 10^18; Sage 10.10)
        assert_eq!(Elt::new(-9030000000000000000, 6000000000000000000).signs(), (Ordering::Greater, Ordering::Less));
        let x = Elt::new(i64::MIN, i64::MIN);
        assert_eq!(x.div_exact(x), Some(Elt::int(1)));
        assert_eq!(m.div_exact(Elt::new(i64::MAX, 0)), Some(Elt::new(1, 1)));
        // (the principal HNF's residues multiplied in u128: Sage 10.10's
        // (18446744069414584319, 4294967295, 1) for -(2^32 - 1) - w and its
        // negative, the generator in it)
        for g in [Elt::new(-4294967295, -1), Elt::new(4294967295, 1)] {
            let h = Hnf::principal(g);
            assert_eq!((h.a, h.b, h.c), (18446744069414584319, 4294967295, 1));
            assert!(h.contains(g));
        }
    }

    /// For tests/wasm-stop.mjs (the Stop button in wasm): seconds of
    /// Pollard-Brent factorizations of products of two primes near 2^31,
    /// which must notice Stop and trap.
    #[test]
    #[ignore]
    fn stop_factor() {
        let mut n = 0;
        for p in (2147483000u64..2147483647).rev().filter(|&p| is_prime(p)) {
            for q in (2147480000u64..2147483000).rev().filter(|&q| is_prime(q)).take(40) {
                n += factor_u64(p * q).map(|f| f.len()).unwrap_or(0);
            }
        }
        println!("not interrupted: {}", n);
    }

    #[test]
    fn arithmetic() {
        let x = Elt::new(3, -2);
        let y = Elt::new(-1, 5);
        assert_eq!(x.mul(y).norm(), x.norm() * y.norm());
        assert_eq!(x.mul(y).div_exact(y), Some(x));
        assert_eq!(W.mul(W), Elt::new(1, 1));
        assert_eq!(W.norm(), -1);
        assert!(Elt::new(2, 1).is_totally_positive());
        assert!(!Elt::new(-1, 2).is_totally_positive());
        assert_eq!(Elt::new(-1, 2).totally_positive_associate().norm(), 5);
    }

    #[test]
    fn primes() {
        let ps = primes_of_bounded_norm(100);
        let norms: Vec<u64> = ps.iter().map(|p| p.norm).collect();
        assert_eq!(norms, vec![4, 5, 9, 11, 11, 19, 19, 29, 29, 31, 31, 41, 41, 49, 59, 59, 61, 61, 71, 71, 79, 79, 89, 89]);
        for p in &ps {
            assert!(p.gen.is_totally_positive());
            assert_eq!(p.gen.norm() as u64, p.norm);
            assert_eq!(p.hnf.norm(), p.norm);
        }
    }

    #[test]
    fn factorization() {
        let i = Ideal::principal(Elt::int(30)).unwrap();
        assert_eq!(i.norm(), 900);
        let f: Vec<(u64, u32)> = i.factors.iter().map(|(p, e)| (p.norm, *e)).collect();
        assert_eq!(f, vec![(4, 1), (5, 2), (9, 1)]);
        // ideals of norm <= 300 (PSAGE's tables.ideals_of_bounded_norm(300), plus (1))
        assert_eq!(ideals_of_bounded_norm(300).len(), 128);
        // ideals from generators
        for p in primes_of_bounded_norm(200) {
            let r = p.hnf;
            let i = Ideal::from_gens(&[Elt::int(p.p as i64), Elt::new(r.b as i64, r.c as i64)]).unwrap();
            assert_eq!(i.hnf, p.hnf);
        }
        let i = Ideal::from_gens(&[Elt::int(6), Elt::int(10)]).unwrap();
        assert_eq!(i.hnf, Ideal::principal(Elt::int(2)).unwrap().hnf);
        let i = Ideal::from_gens(&[Elt::new(-38, 2).mul(W), Elt::new(-38, 2).scale(3)]).unwrap();
        assert_eq!(i.norm(), 1364);
    }

    /// Inert primes just past 2^32, whose norms p^2 pass 2^64, are refused,
    /// the least and the greatest in [2^32, 2^33).
    #[test]
    fn inert_just_past_2_32() {
        for p in [4294967357u64, 8589934583] {
            assert!(p % 5 == 2 || p % 5 == 3);
            let e = primes_above(p).unwrap_err();
            assert!(e.contains("inert") && e.contains("2^64"), "{}", e);
        }
    }

    /// half_euclid's basis: Q(u) < 7 p, and the size-reduced w has Q(w) <=
    /// 6 p, over 400 split primes from 2^20 to 2^64 (both roots each).
    #[test]
    fn half_euclid_bound() {
        let q = |x: (i128, i128)| 2 * x.0 * x.0 + 2 * x.0 * x.1 + 3 * x.1 * x.1;
        let mut n = 0;
        let mut seen_u_past_6p = false;
        // nine split primes from each 2^b, b = 20..64: 396, and four more
        // from 2^64 - 10^6
        let starts: Vec<(u64, usize)> = (20..64).map(|b| (1u64 << b, 9)).chain([(u64::MAX - 1_000_000, 4)]).collect();
        for (start, count) in starts {
            let (mut p, mut got) = (start | 1, 0);
            while got < count {
                if (p % 5 == 1 || p % 5 == 4) && is_prime(p) {
                    let s = sqrt_mod_p(5, p).unwrap();
                    let half = (p + 1) / 2;
                    for t in [s, p - s] {
                        let r = ((1 + t) as u128 * half as u128 % p as u128) as u64;
                        let (u, w) = half_euclid(p, r).unwrap();
                        // (Q fits i128 here: coordinates below 2^33 each)
                        let (qu, qw) = (q(u) as u128, q(w) as u128);
                        assert!(qu < 7 * p as u128 && qw <= 6 * p as u128, "p = {} r = {}: Q(u) = {}, Q(w) = {}", p, r, qu, qw);
                        seen_u_past_6p |= qu > 6 * p as u128;
                    }
                    got += 1;
                    n += 1;
                }
                p += 2;
            }
        }
        assert_eq!(n, 400);
        let (u, _) = {
            let p = 1000381u64;
            let s = sqrt_mod_p(5, p).unwrap();
            let r = |t: u64| ((1 + t) as u128 * ((p + 1) / 2) as u128 % p as u128) as u64;
            let a = half_euclid(p, r(s)).unwrap();
            let b = half_euclid(p, r(p - s)).unwrap();
            if q(a.0) > q(b.0) { a } else { b }
        };
        assert_eq!(q(u), 6484807, "Q(u) passes 6 p at p = 1000381");
        let _ = seen_u_past_6p;
    }

    /// shortest() against a brute-force minimum of Q over the lattice, on
    /// random bases of small vectors made skewed by large multiples.
    #[test]
    fn shortest_is_a_minimum() {
        let q = |x: (i128, i128)| 2 * x.0 * x.0 + 2 * x.0 * x.1 + 3 * x.1 * x.1;
        let mut seed = 0x2371u64;
        let mut rnd = |m: i64| {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            ((seed >> 33) % (2 * m as u64 + 1)) as i64 - m
        };
        let mut tested = 0;
        while tested < 300 {
            let (e1, e2) = ((rnd(12) as i128, rnd(12) as i128), (rnd(12) as i128, rnd(12) as i128));
            let det = e1.0 * e2.1 - e1.1 * e2.0;
            if det == 0 {
                continue;
            }
            // skewed: u = e1 + a e2, v = e2 + b u, a and b up to 10^4
            let a = rnd(10_000) as i128;
            let u = (e1.0 + a * e2.0, e1.1 + a * e2.1);
            let b = rnd(10_000) as i128;
            let v = (e2.0 + b * u.0, e2.1 + b * u.1);
            let g = shortest(u, v).unwrap();
            // the minimum over the lattice points in the box Q <= Q(e1)
            let bound = q(e1).min(q(e2));
            let r = (bound as f64).sqrt() as i128 + 1;
            let mut best = bound;
            for x in -r..=r {
                for y in -r..=r {
                    if (x, y) != (0, 0) && (x * e2.1 - y * e2.0) % det == 0 && (e1.0 * y - e1.1 * x) % det == 0 {
                        best = best.min(q((x, y)));
                    }
                }
            }
            assert_eq!(q(g), best, "basis {:?} {:?}: shortest gave {:?}", u, v, g);
            tested += 1;
        }
    }
}
