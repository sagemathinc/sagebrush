//! Gauss, Gauss-Radau and Gauss-Lobatto quadrature rules from three-term recurrence coefficients, and for the classical weights.
//! See SPEC.md for definitions, accuracy and limits.

mod elem;
mod fact;
mod lanes;
mod ql;
mod twist;
mod weights;
mod wide;

#[allow(dead_code)]
mod dd;

use dd::Dw;
use elem::{dw, exp, exponent, frexp, ldexp, ln, pow2, LN2};
use fact::Fact;
use std::fmt;
use weights::Class;
use wide::Wide;

/// largest number of nodes: 4 j has to fit into 32 bits (there is no memory for so many on such a machine)
pub const MAX_N: usize = 1 << 30;
/// largest s of Laguerre and Hermite weights, and lambda. Beyond it the terms of ln Gamma, x ln x, are so large that double-double doesn't
/// hold the total mass to a double's digits any more (SPEC.md, 1)
pub const MAX_PARAMETER: f64 = 1.0e12;
/// largest s and t of Jacobi weights. A node can be (s+1)/t from an end of the interval, 1e-26 here; at 1e-28 double-double loses it
/// (SPEC.md, 1)
pub const MAX_JACOBI: f64 = 1.0e10;

/// Why there is no rule.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// no nodes were asked for, or one node with two prescribed ends
    TooFew,
    /// more than [`MAX_N`] nodes
    TooMany,
    /// a and b differ in length
    Length,
    /// a coefficient, an end point or a mass isn't finite; the index of the coefficient, or 0
    NotFinite(usize),
    /// b[i] isn't positive (i = 0: the total mass)
    NotPositive(usize),
    /// a parameter of the named weight is outside its range
    Parameter,
    /// a prescribed end point of a named weight lies inside the support; or one of a recurrence isn't outside the zeros of q_{n-1}, or is
    /// too close to one (SPEC.md, 1); or two are not in ascending order
    EndPoint,
    /// b[i] is too small beside the other entries (SPEC.md, 4); 0: a given logarithm of the mass is over 1e15 in size, or an end point
    /// of a named weight over 2^200
    Range(usize),
    /// nodes i-1 and i are the same double, or could not be told apart (closer than about 1e-28 of the largest entry of the matrix)
    Coincide(usize),
    /// an iteration reached its limit, or the weights don't add up to the total mass (seen only for two nodes too close to be told apart)
    NoConvergence,
    /// the cancel question was answered with true
    Cancelled,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::TooFew => f.write_str("too few nodes"),
            Error::TooMany => f.write_str("too many nodes"),
            Error::Length => f.write_str("a and b differ in length"),
            Error::NotFinite(i) => write!(f, "an input isn't finite (index {i})"),
            Error::NotPositive(i) => write!(f, "b[{i}] isn't positive"),
            Error::Parameter => f.write_str("a parameter of the weight is out of range"),
            Error::EndPoint => f.write_str("an end point is inside the support, or the end points aren't in order"),
            Error::Range(i) => write!(f, "the coefficients span too wide a range (index {i})"),
            Error::Coincide(i) => write!(f, "nodes at index {i} coincide in double precision"),
            Error::NoConvergence => f.write_str("no convergence"),
            Error::Cancelled => f.write_str("cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// A named weight function.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Weight {
    /// 1 on [-1, 1]
    Legendre,
    /// (1-x^2)^(-1/2)
    Chebyshev1,
    /// (1-x^2)^(1/2)
    Chebyshev2,
    /// (1-x)^s (1+x)^t on [-1, 1], s, t > -1
    Jacobi { s: f64, t: f64 },
    /// (1-x^2)^(alpha - 1/2) on [-1, 1], alpha > -1/2: near -1/2 alpha - 1/2 can't be given to `Jacobi` as a double
    Gegenbauer { alpha: f64 },
    /// x^s e^(-x) on [0, inf), s > -1
    Laguerre { s: f64 },
    /// |x|^(2s) e^(-x^2), s > -1/2
    Hermite { s: f64 },
    /// e^((2 phi - pi) x) |Gamma(lambda + i x)|^2 / (2 pi), lambda > 0, 1e-60 <= phi < pi.
    /// The double nearest to pi/2 is taken as pi/2 itself: that rule is symmetric.
    MeixnerPollaczek { lambda: f64, phi: f64 },
}

/// The kind of rule.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ends {
    /// Gauss: no prescribed node
    Free,
    /// Gauss-Radau: one node prescribed, at or beyond an end of the support
    One(f64),
    /// Gauss-Lobatto: the first and the last node prescribed
    Two(f64, f64),
}

/// The total mass of the measure.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Mass {
    /// as defined: b[0], or the integral of the named weight
    Own,
    /// 1: the weights are divided by the total mass
    Unit,
    /// e to this power
    Log(f64),
}

/// A quadrature rule; all vectors have one entry per node.
#[derive(Clone, Debug, PartialEq)]
pub struct Rule {
    /// strictly ascending
    pub nodes: Vec<f64>,
    /// what rounding took from the nodes: node + node_tail is accurate to more than double precision
    pub node_tails: Vec<f64>,
    /// 0 or infinite where the weight is outside the range of a double, see `out_of_range`.
    /// Less accurate where two nodes are close beside the largest coefficient: a relative error of about
    /// 1e-31 max(|a|, sqrt b) / distance, which the sum of the weights can have, too (SPEC.md, 5)
    pub weights: Vec<f64>,
    /// natural logarithms of the weights, always finite
    pub log_weights: Vec<f64>,
    /// logarithm of the total mass
    pub log_mass: f64,
    /// the total mass, rounded; 0 or infinite outside the range of a double
    pub mass: f64,
    /// how many entries of `weights` are 0, subnormal or infinite (use `log_weights` for those)
    pub out_of_range: usize,
}

/// a node and its weight 2^e / s (total mass 1)
pub(crate) struct Raw {
    x: Dw,
    s: Dw,
    e: i64,
}

type Stop<'a> = &'a mut dyn FnMut() -> bool;

/// f(0), ..., f(n-1), asking now and then
fn fill<T>(n: usize, stop: Stop, f: impl Fn(usize) -> T) -> Result<Vec<T>, Error> {
    let mut v = Vec::with_capacity(n);
    for j in 0..n {
        if j % 4096 == 4095 && stop() {
            return Err(Error::Cancelled);
        }
        v.push(f(j));
    }
    Ok(v)
}

/// The n-point rule for a named weight. `stop` is asked again and again; `true` ends the computation with [`Error::Cancelled`].
pub fn rule(weight: &Weight, n: usize, ends: Ends, mass: Mass, stop: Stop) -> Result<Rule, Error> {
    let c = weights::class(weight)?;
    size(n, ends)?;
    let lm = match mass {
        Mass::Own => c.log_mass(),
        m => given(m)?,
    };
    let natural = match (&c, ends) {
        (Class::Jacobi(..) | Class::Laguerre(_) | Class::Hermite(_), Ends::Free) => true,
        (Class::Jacobi(..), Ends::One(x)) if x.abs() >= 1.0 => x.abs() == 1.0,
        (Class::Jacobi(..), Ends::Two(x, y)) if x <= -1.0 && y >= 1.0 => x == -1.0 && y == 1.0,
        (Class::Laguerre(_), Ends::One(x)) if x <= 0.0 => x == 0.0,
        (Class::Pollaczek(..), Ends::Free) => false,
        _ => return Err(Error::EndPoint),
    };
    let raw = if natural {
        classical(&c, n, ends, stop)?
    } else {
        let mut w = c.coefficients(n, stop)?;
        let first = prescribe(&mut w, ends, stop)?;
        // one prescribed node breaks the symmetry; two keep it if they are symmetric
        let even = c.symmetric()
            && match ends {
                Ends::Free => true,
                Ends::One(_) => false,
                Ends::Two(x, y) => x == -y,
            };
        let a = w.iter().map(|x| if even { Dw::ZERO } else { x.0.to_dw(0) }).collect();
        let b = w.iter().map(|x| x.1.to_dw(0)).collect();
        let mut v = general(a, b, ends, first, even, stop)?;
        put(&mut v, ends, first);
        v
    };
    finish(raw, lm, stop)
}

/// The n-point rule of the measure with the monic recurrence q_{j+1} = (x - a[j]) q_j - b[j] q_{j-1}, n = a.len() = b.len(),
/// where b[0] is the total mass. The last entry of a (one end) or of a and b (two ends) is not used by the rule, but it is
/// checked like the others. With `Mass::Unit` or `Mass::Log` b[0] is not looked at.
pub fn rule_from_recurrence(a: &[f64], b: &[f64], ends: Ends, mass: Mass, stop: Stop) -> Result<Rule, Error> {
    let n = a.len();
    if b.len() != n {
        return Err(Error::Length);
    }
    size(n, ends)?;
    if let Some(i) = a.iter().position(|x| !x.is_finite()) {
        return Err(Error::NotFinite(i));
    }
    let from = usize::from(mass != Mass::Own);
    if let Some(i) = (from..n).find(|&i| !(b[i] > 0.0 && b[i].is_finite())) {
        return Err(if b[i].is_finite() { Error::NotPositive(i) } else { Error::NotFinite(i) });
    }
    let lm = match mass {
        Mass::Own => {
            let (m, e) = frexp(b[0]);
            ln(dw(m)) + LN2 * e as f64
        }
        m => given(m)?,
    };
    // the entries that the rule uses, scaled to at most 1 in absolute value
    let (na, nb, far) = match ends {
        Ends::Free => (n, n, 0.0),
        Ends::One(x) => (n - 1, n, x.abs()),
        Ends::Two(x, y) => (n - 1, n - 1, x.abs().max(y.abs())),
    };
    let top = a[..na].iter().fold(far, |t, x| t.max(x.abs()));
    let top = b[..nb].iter().skip(1).fold(top, |t, x| t.max(x.sqrt()));
    let k = if top > 0.0 { frexp(top).1 + 1 } else { 0 };
    // the last entries for the prescribed nodes, from the numbers as given
    let mut w: Vec<(Wide, Wide)> = a.iter().zip(b).map(|(&a, &b)| (Wide::new(a), Wide::new(if b.is_finite() { b } else { 0.0 }))).collect();
    let first = prescribe(&mut w, ends, stop)?;
    let mut sa = vec![0.0; n];
    for i in 0..na {
        sa[i] = ldexp(a[i], -k) + 0.0; // no -0.0: the signs in `twist::count` need +0.0
    }
    let mut sb = vec![Dw::ZERO; n];
    for i in 1..nb {
        sb[i] = dw(ldexp(b[i], -2 * k));
        if sb[i].hi < 1.0e-240 {
            return Err(Error::Range(i));
        }
    }
    let given = ends;
    let ends = match ends {
        Ends::Free => Ends::Free,
        Ends::One(x) => Ends::One(ldexp(x, -k)),
        Ends::Two(x, y) => Ends::Two(ldexp(x, -k), ldexp(y, -k)),
    };
    // symmetric about a[0]: solve about 0 and move the nodes
    let even = na > 0
        && sa[..na].iter().all(|&x| x == sa[0])
        && match ends {
            Ends::Free => true,
            Ends::One(_) => false,
            // only if the distances to the middle are doubles
            Ends::Two(x, y) => dw(x) - sa[0] == dw(sa[0]) - y && (dw(x) - sa[0]).lo == 0.0,
        };
    let mid = if even { sa[0] } else { 0.0 };
    let ends = match ends {
        Ends::Two(x, y) => Ends::Two(x - mid, y - mid),
        e => e,
    };
    let mut da: Vec<Dw> = sa.iter().map(|&x| dw(x - mid)).collect();
    if na < n {
        da[n - 1] = if even { Dw::ZERO } else { w[n - 1].0.to_dw(-k) };
    }
    if nb < n {
        sb[n - 1] = w[n - 1].1.to_dw(-2 * k);
    }
    let mut v = general(da, sb, ends, first, even, stop)?;
    // (no node can overflow here: sqrt b is below 1e155, and beside an a or an end point near 1e308 every b is refused above)
    for r in &mut v {
        let x = r.x + mid;
        r.x = Dw::new(ldexp(x.hi, k), ldexp(x.lo, k));
    }
    put(&mut v, given, first);
    finish(v, lm, stop)
}

/// The prescribed nodes as they were given (scaling can have rounded a tiny one). `first`: a single one is the first node.
fn put(v: &mut [Raw], ends: Ends, first: bool) {
    let n = v.len();
    match ends {
        Ends::Free => {}
        Ends::One(c) => v[if first { 0 } else { n - 1 }].x = dw(c),
        Ends::Two(c, d) => {
            v[0].x = dw(c);
            v[n - 1].x = dw(d);
        }
    }
}

/// The recurrence coefficients of a named weight, as doubles: a[0..n], b[0..n] with b[0] the total mass (infinite for
/// large parameters), and the logarithm of the total mass.
pub fn coefficients(weight: &Weight, n: usize) -> Result<(Vec<f64>, Vec<f64>, f64), Error> {
    let c = weights::class(weight)?;
    size(n, Ends::Free)?;
    let w = c.coefficients(n, &mut || false)?;
    let lm = c.log_mass();
    let mut b: Vec<f64> = w.iter().map(|x| x.1.to_f64(0)).collect();
    let (m, e) = exp(lm);
    b[0] = ldexp(m.hi, e);
    Ok((w.iter().map(|x| x.0.to_f64(0)).collect(), b, lm.hi))
}

fn size(n: usize, ends: Ends) -> Result<(), Error> {
    match ends {
        _ if n > MAX_N => Err(Error::TooMany),
        _ if n == 0 => Err(Error::TooFew),
        Ends::One(x) if !x.is_finite() => Err(Error::NotFinite(0)),
        Ends::Two(x, y) if !(x.is_finite() && y.is_finite()) => Err(Error::NotFinite(0)),
        Ends::Two(..) if n == 1 => Err(Error::TooFew),
        Ends::Two(x, y) if x >= y => Err(Error::EndPoint),
        _ => Ok(()),
    }
}

fn given(m: Mass) -> Result<Dw, Error> {
    match m {
        Mass::Log(x) if x.abs() <= 1.0e15 => Ok(dw(x)),
        Mass::Log(x) if x.is_finite() => Err(Error::Range(0)),
        Mass::Log(_) => Err(Error::NotFinite(0)),
        _ => Ok(Dw::ZERO),
    }
}

/// Jacobi, Laguerre and Hermite weights with no prescribed nodes but the ends of the support: from factors (SPEC.md, 3.1).
fn classical(c: &Class, n: usize, ends: Ends, stop: Stop) -> Result<Vec<Raw>, Error> {
    let two = matches!(ends, Ends::Two(..));
    if c.symmetric() && !matches!(ends, Ends::One(_)) {
        // in y = x^2: r_k = b_{2k+1}, g_k = b_{2k}
        let b = |j: usize| match c {
            _ if j == 0 || j >= n => Dw::ZERO,
            Class::Jacobi(s, _) if two && j == n - 1 => weights::even_lobatto_b(*s, j),
            _ => c.even_b(j),
        };
        let m = n.div_ceil(2);
        let f = Fact { r: fill(m, stop, |k| b(2 * k + 1))?, g: fill(m, stop, |k| b(2 * k))? };
        let mut fixed = Vec::new();
        if n % 2 == 1 {
            fixed.push((0, Dw::ZERO));
        }
        if two {
            fixed.push((m - 1, dw(1.0)));
        }
        let half = fact::solve(&f, &fixed, stop)?;
        return Ok(mirror(half.into_iter().map(|r| Raw { x: r.x.sqrt(), e: r.e - i64::from(r.x.hi > 0.0), s: r.s }).collect(), n));
    }
    let one = matches!(ends, Ends::One(_));
    match c {
        Class::Jacobi(s, t) => {
            // the prescribed end 1: the mirrored weight with the end -1
            let turn = ends == Ends::One(1.0);
            let (s, t) = if turn { (*t, *s) } else { (*s, *t) };
            let (mut r, mut g) = weights::jacobi_factors(s, t, n, stop)?;
            let mut fixed = Vec::new();
            if one || two {
                r[n - 1] = Dw::ZERO;
                fixed.push((0, Dw::ZERO));
            }
            if two {
                g[n - 1] = weights::jacobi_lobatto_g(s, t, n - 1);
                fixed.push((n - 1, dw(2.0)));
            }
            let mut v = fact::solve(&Fact { r, g }, &fixed, stop)?;
            for q in &mut v {
                q.x = q.x - 1.0;
                if turn {
                    q.x = -q.x;
                }
            }
            if turn {
                v.reverse();
            }
            Ok(v)
        }
        Class::Laguerre(s) | Class::Hermite(s) | Class::Pollaczek(_, s, _) => {
            let (mut r, g) = weights::laguerre_factors(*s, n, stop)?;
            let mut fixed = Vec::new();
            if one {
                r[n - 1] = Dw::ZERO;
                fixed.push((0, Dw::ZERO));
            }
            fact::solve(&Fact { r, g }, &fixed, stop)
        }
    }
}

/// The nodes >= 0 of a rule symmetric about 0, ascending, to all n nodes.
fn mirror(half: Vec<Raw>, n: usize) -> Vec<Raw> {
    let skip = n % 2;
    let mut v: Vec<Raw> = half.iter().skip(skip).rev().map(|r| Raw { x: -r.x, s: r.s, e: r.e }).collect();
    v.extend(half);
    v
}

/// Any recurrence (SPEC.md, 3.2), the last entries already changed for the prescribed nodes.
fn general(mut a: Vec<Dw>, mut b: Vec<Dw>, ends: Ends, first: bool, even: bool, stop: Stop) -> Result<Vec<Raw>, Error> {
    let n = a.len();
    // the size of the entries that belong to the measure, and of everything but the last a, which can be larger by any factor
    let m = if ends == Ends::Free { n } else { n - 1 };
    let unit = (0..m).fold(0.0f64, |t, j| t.max(a[j].hi.abs()).max(if j > 0 { b[j].hi.sqrt() } else { 0.0 }));
    let last = if n > 1 { b[n - 1].hi.sqrt() } else { 0.0 };
    let unit = if matches!(ends, Ends::Two(..)) { unit } else { unit.max(last) };
    let top = unit.max(last);
    let top = match ends {
        Ends::Free => top,
        Ends::One(x) => top.max(x.abs()),
        Ends::Two(x, y) => top.max(x.abs()).max(y.abs()),
    };
    // scale to at most 1 (named weights, and what is left of a recurrence once the middle is taken away)
    let k = if top > 0.0 { exponent(top) + 1 } else { 0 };
    if k > 200 {
        return Err(Error::Range(0));
    }
    let c = pow2(-k);
    for x in &mut a {
        *x = *x * c;
    }
    for (i, x) in b.iter_mut().enumerate().skip(1) {
        *x = *x * c * c;
        if x.hi < 1.0e-240 {
            return Err(Error::Range(i));
        }
    }
    let fixed: Vec<(usize, Dw)> = match ends {
        Ends::Free => Vec::new(),
        Ends::One(x) => vec![(if first { 0 } else { n - 1 }, dw(x) * c)],
        Ends::Two(x, y) => vec![(0, dw(x) * c), (n - 1, dw(y) * c)],
    };
    let big = a[n - 1].hi.abs().max(1.0);
    if big > pow2(200) {
        return Err(Error::EndPoint); // so close to a zero of q_{n-1} that another node is that far away
    }
    let mut v = twist::solve(&a, &b, &fixed, even, unit * c, big, stop)?;
    if even {
        v = mirror(v, n);
    }
    for r in &mut v {
        r.x = r.x * pow2(k);
    }
    Ok(v)
}

/// The last a (one prescribed node) or the last a and b (two) for the prescribed nodes, in 384 bits, with a bound for the error.
/// The answer: is the first node prescribed? An error if a point is not outside all zeros of q_{n-1}, or can't be told from one.
fn prescribe(w: &mut [(Wide, Wide)], ends: Ends, stop: Stop) -> Result<bool, Error> {
    let n = w.len();
    match ends {
        Ends::Free => Ok(false),
        Ends::One(x) => {
            let x = Wide::new(x);
            if n == 1 {
                w[0].0 = x;
                return Ok(true);
            }
            let q = ratio(w, x, stop)?;
            w[n - 1].0 = x.sub(w[n - 1].1.div(q));
            Ok(q.negative())
        }
        Ends::Two(x, y) => {
            let (x, y) = (Wide::new(x), Wide::new(y));
            let (p, q) = (ratio(w, x, stop)?, ratio(w, y, stop)?);
            if !p.negative() || q.negative() {
                return Err(Error::EndPoint);
            }
            // B = (y - x) / (1/q - 1/p), A = x - B/p = x + (y - x) q / (q - p): nothing cancels
            let s = y.sub(x).div(q.sub(p));
            w[n - 1] = (x.add(s.mul(q)), s.mul(q).mul(p).neg());
            Ok(true)
        }
    }
}

/// q_{n-1}(x) / q_{n-2}(x) for n > 1. All ratios r_j = q_{j+1}(x) / q_j(x) up to it have the same sign exactly if x is outside the zeros of
/// q_{n-1}. `e` bounds the relative error of the last one, to first order: r_{j+1} = x - a_{j+1} - b_{j+1} / r_j.
fn ratio(w: &[(Wide, Wide)], x: Wide, stop: Stop) -> Result<Wide, Error> {
    let (mut r, mut e) = (Wide::ZERO, 0.0);
    for (j, &(a, b)) in w[..w.len() - 1].iter().enumerate() {
        if j % 512 == 511 && stop() {
            return Err(Error::Cancelled);
        }
        let t = if j == 0 { Wide::ZERO } else { b.div(r) };
        let q = x.sub(a).sub(t);
        if j > 0 && q.negative() != r.negative() {
            return Err(Error::EndPoint);
        }
        // the terms beside the result (as doubles: a bound that is a little too large at each step would grow like a power)
        let part = |x: Wide| (x.to_f64(-q.exponent()) / q.to_f64(-q.exponent())).abs();
        e = part(t) * (e + 8.0 * wide::EPS) + (part(x) + part(a)) * 8.0 * wide::EPS;
        // more than a quarter of the digits must be left, more than double-double holds (q = 0: e is infinite or NaN, refused here, too)
        if !(e < 1.0e-33) {
            return Err(Error::EndPoint);
        }
        r = q;
    }
    Ok(r)
}

/// Is the sum of the weights 1 (the total mass, divided out) as well as the distances of the nodes allow (SPEC.md, 5)?
fn adds_up(v: &[Raw]) -> bool {
    let top = v.iter().fold(0.0f64, |t, r| t.max(r.x.hi.abs()));
    let gap = |i: usize| if i > 0 && i < v.len() { (v[i].x - v[i - 1].x).hi } else { f64::INFINITY };
    let (mut sum, mut slack) = (0.0, 1.0e-12);
    for (i, r) in v.iter().enumerate() {
        let w = ldexp(1.0 / r.s.hi, r.e);
        sum += w;
        slack += w * (1.0e-30 * top / gap(i).min(gap(i + 1)));
    }
    (sum - 1.0).abs() <= slack
}

fn finish(v: Vec<Raw>, lm: Dw, stop: Stop) -> Result<Rule, Error> {
    if let Some(i) = (1..v.len()).find(|&i| v[i - 1].x.hi >= v[i].x.hi) {
        return Err(Error::Coincide(i));
    }
    if !adds_up(&v) {
        return Err(Error::NoConvergence);
    }
    let (m, e) = exp(lm);
    let mut r = Rule {
        nodes: v.iter().map(|r| r.x.hi + 0.0).collect(),
        node_tails: v.iter().map(|r| r.x.lo + 0.0).collect(),
        weights: Vec::with_capacity(v.len()),
        log_weights: fill(v.len(), stop, |i| (ln(m / v[i].s) + LN2 * (v[i].e + e) as f64).hi)?,
        log_mass: lm.hi,
        mass: ldexp(m.hi, e),
        out_of_range: 0,
    };
    for q in &v {
        let x = m / q.s;
        let w = ldexp(x.hi, q.e + e);
        r.out_of_range += usize::from(!(f64::MIN_POSITIVE..=f64::MAX).contains(&w));
        r.weights.push(w);
    }
    Ok(r)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn weights_have_to_add_up() {
        let raw = |x: f64, w: f64| Raw { x: dw(x), s: dw(1.0) / w, e: 0 };
        assert!(adds_up(&[raw(3.0, 1.0)]) && !adds_up(&[raw(3.0, 1.0 + 1e-11)]) && !adds_up(&[raw(3.0, f64::NAN)]));
        assert!(adds_up(&[raw(-1.0, 0.25), raw(1.0, 0.75)]) && !adds_up(&[raw(-1.0, 0.25), raw(1.0, 0.7500001)]));
        // close nodes: 1e-30 / 1e-25 is allowed
        assert!(adds_up(&[raw(0.0, 0.5), raw(1e-25, 0.500001), raw(1.0, 1e-9)]) && !adds_up(&[raw(0.0, 0.5), raw(1e-25, 0.5001), raw(1.0, 1e-9)]));
        assert_eq!(finish(vec![raw(0.0, 0.5), raw(1.0, 0.4)], dw(0.0), &mut || false), Err(Error::NoConvergence));
        assert!(finish(vec![raw(0.0, 0.5), raw(1.0, 0.5)], dw(0.0), &mut || false).is_ok());
    }

    #[test]
    fn long_lists_ask() {
        let mut k = 0;
        let v = fill(10_000, &mut || {
            k += 1;
            false
        }, |j| j);
        assert_eq!((v.unwrap()[9999], k), (9999, 2));
        assert_eq!(fill(5000, &mut || true, |j| j), Err(Error::Cancelled));
        let many = |n: usize| (0..n).map(|i| Raw { x: dw(i as f64), s: dw(n as f64), e: 0 }).collect::<Vec<_>>();
        assert_eq!(finish(many(5000), dw(0.0), &mut || true), Err(Error::Cancelled));
    }

    #[test]
    fn the_ratio_asks_and_knows_its_error() {
        let one = || Wide::new(1.0);
        // q_j(2) = j + 1 for a = 0, b = 1
        let w = vec![(Wide::ZERO, one()); 1100];
        let mut k = 0;
        let r = ratio(&w, Wide::new(2.0), &mut || {
            k += 1;
            false
        });
        assert_eq!((r.unwrap().to_f64(0), k), (1100.0 / 1099.0, 2));
        assert_eq!(ratio(&w, Wide::new(2.0), &mut || true).err(), Some(Error::Cancelled));
        // x^2 - 1 at 1 + 2^-k: refused when too few digits are left
        let near = |k: i64| ratio(&w[..3], one().add(one().scale(-k)), &mut || false);
        assert!(near(200).is_ok() && near(260).is_ok() && near(280).is_err() && near(383).is_err() && near(400).is_err());
    }
}
