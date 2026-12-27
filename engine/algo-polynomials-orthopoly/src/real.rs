//! Degrees that are not nonnegative integers; norms and weights.
use crate::core::{precision_max, settle, settle_small, Climb, Map};
use crate::dd::{Dd, Sd};
use crate::hyp::{f11, f21, inside_dd, real_beyond_1, series_dd, Left, Val, TRY};
use crate::num::*;
use crate::poll::stopping;
use crate::{plan, Error, Family};
use sagebrush_ball::Ball;

/// Up to this degree and these parameters double-double arithmetic is asked first: its error estimates were measured there.
/// Beyond, ball arithmetic alone, whose bounds are proved.
const FAST_MAX: f64 = 2000.0;
/// 2^-62, the relative error of an accepted double-double value
const ACCEPT: f64 = 2.168404344971009e-19;
/// The ball crate's exp takes arguments below 2^40.
const EXP_MAX: f64 = 549755813888.0;
/// |log y| of a double y is below 2^10: so y^b is there for these b.
const POWER_MAX: f64 = 536870912.0;
const TOO_LARGE: Error = Error::NotCovered("a parameter beyond 2^53 with a degree that is negative or not whole");

/// The largest precision tried for a non-integer degree: a value that still isn't told from 0, or from a tie of two doubles, is
/// refused.  (The series' terms are up to about 2^(2 (|n|+|a|+|b|)) times their sum; 2^24: the largest the ball crate's functions take.)
pub fn real_precision_max(n: f64, a: f64, b: f64) -> u64 {
    (16.0 * (n.abs() + a.abs() + b.abs() + 128.0)).clamp(65536.0, 16777216.0) as u64
}

/// (a, b, whether to divide by C(2n+p-1, n)) of a family of Jacobi's type.
fn jacobi_params(f: &Family) -> (Ball, Ball, bool) {
    let [p, q] = f.params();
    match f {
        Family::Jacobi { .. } => (fl(p), fl(q), false),
        Family::ShJacobi { .. } => (subx(&fl(p), &fl(q)), addi(&fl(q), -1), true),
        _ => (Ball::zero(), Ball::zero(), false),
    }
}

fn mapped(f: &Family, x: f64) -> Ball {
    match f.map() {
        Map::Id => fl(x),
        Map::Shift => addi(&fl(x).mul_2exp(1), -1),
        Map::Half => fl(x).mul_2exp(-1),
    }
}

/// A negative integer degree n, not of Legendre, Chebyshev or Hermite type: the limit in the degree.
pub fn negative(f: &Family, n: f64, x: f64) -> Result<f64, Error> {
    if n < -9007199254740992.0 {
        return Err(Error::NotCovered("a degree below -2^53"));
    }
    let m = -n;
    let whole = |v: &Ball| to_i64(v).map(|k| k as f64);
    match f {
        Family::Gegenbauer { l } => {
            if is_nonpos_int(&addx(&fl(*l), &fl(0.5))) {
                return RealDegree::new(f, n)?.eval(x);
            }
            match whole(&fl(*l).mul_2exp(1)) {
                Some(j) if j >= 1.0 && j <= m => {
                    let v = plan(f, (m - j) as u64, 0, 0, false, false)?.map_or(Ok(0.0), |p| p.real(x))?;
                    Ok(if j % 2.0 == 0.0 && v != 0.0 { -v } else { v })
                }
                _ => Ok(0.0),
            }
        }
        Family::Laguerre | Family::GenLaguerre { .. } => {
            let a = f.params()[0];
            match whole(&fl(a)) {
                Some(a) if a < 0.0 => RealDegree::new(f, n)?.eval(x),
                Some(a) if a < m => {
                    let Some(p) = plan(f, (m - 1.0 - a) as u64, 0, 0, false, false)? else { return Ok(0.0) };
                    if x.is_infinite() {
                        // (e^x wins; L_N^a(-x) > 0 for x > 0)
                        return Ok(if x < 0.0 { 0.0 } else if a % 2.0 == 0.0 { f64::INFINITY } else { f64::NEG_INFINITY });
                    }
                    if x.abs() > EXP_MAX {
                        return Err(Error::NotCovered("e^x beyond |x| = 2^39, with a negative degree"));
                    }
                    if let (Some(v), Some(w)) = (p.quick(-x), fl(x).exp(140)) {
                        let v = sd_round(v.mul(to_sd(&w)));
                        return Ok(if a % 2.0 == 0.0 || v == 0.0 { v } else { -v });
                    }
                    settle(128 + (m - a) as u64, precision_max(m as u64), |b| {
                        let v = p.value(&fl(-x), b).mul(&fl(x).exp(b)?, b);
                        Some(if a % 2.0 == 0.0 { v } else { v.neg() })
                    })
                }
                _ => Ok(0.0),
            }
        }
        _ => {
            let (a, b, shifted) = jacobi_params(f);
            if shifted {
                return RealDegree::new(f, n)?.eval(x);
            }
            match whole(&a) {
                Some(k) if k < 0.0 => RealDegree::new(f, n)?.eval(x),
                Some(k) if k < m => {
                    if x.is_infinite() {
                        // y^-b P_N^(k,-b): leading coefficient (m-b)_N/(2^N N!), so (m-b)_N/N! y^(N-b)
                        let nn = m - 1.0 - k;
                        let e = subx(&fl(nn), &b);
                        let left = x < 0.0;
                        if left && !is_int(&b) {
                            return Err(Error::ComplexValue);
                        }
                        let neg = (k % 2.0 != 0.0) ^ (left && !is_int(&e.mul_2exp(-1)));
                        return if e.is_negative() {
                            Ok(0.0)
                        } else if e.is_positive() {
                            Ok(if neg { f64::NEG_INFINITY } else { f64::INFINITY })
                        } else {
                            // b = N: C(N+k, k)
                            settle_small(|p| match gamma_ratio(&[fl(m)], &[fl(nn + 1.0), fl(k + 1.0)], &Ball::zero(), p) {
                                GammaRatio::Value(v) => Some(if neg { v.neg() } else { v }),
                                _ => None,
                            })
                        };
                    }
                    if b.to_f64_approx().abs() > POWER_MAX {
                        return Err(Error::NotCovered("a power beyond 2^29, with a negative degree"));
                    }
                    let g = Family::Jacobi { a: f.params()[0], b: -f.params()[1] };
                    let Some(p) = plan(&g, (m - 1.0 - k) as u64, 0, 0, false, false)? else { return Ok(0.0) };
                    let y = addi(&fl(x), 1).mul_2exp(-1);
                    if y.is_negative() && !is_int(&b) {
                        return Err(Error::ComplexValue);
                    }
                    let big = m - 1.0 - k; // N, the polynomial's degree
                    if is_zero(&y) && b.is_positive() {
                        // y^-b P_N^(k,-b): (-1)^N P_N^(k,-b)(-1) = (1-b)_N/N!, and for an integer b <= N
                        // P_N^(k,-b) = C(N+k,b)/C(N,b) y^b P_(N-b)^(k,b)
                        let whole_b = to_i64(&b).filter(|b| *b as f64 <= big);
                        let Some(j) = whole_b else {
                            // (1-b)_N (-1)^N = (b-1)(b-2)...(b-N): a negative factor for each i > b, i <= N
                            let less = (big - b.to_f64_approx().floor()).max(0.0);
                            return Ok(if (less + k) % 2.0 == 0.0 { f64::INFINITY } else { f64::NEG_INFINITY });
                        };
                        let (nn, kk) = (big as i64, k as i64);
                        return settle_small(|p| {
                            // P_(N-b)^(k,b)(-1) = (-1)^(N-b) C(N,b)
                            let v = match gamma_ratio(&[int(nn + kk + 1)], &[int(j + 1), int(nn + kk - j + 1)], &Ball::zero(), p) {
                                GammaRatio::Value(v) => v,
                                _ => return None,
                            };
                            Some(if (nn - j + kk) % 2 == 0 { v } else { v.neg() })
                        });
                    }
                    let power = |p: u64| if y.is_negative() { y.pow_i64(-to_i64(&b)?, p) } else { pow(&y, &b.neg(), p) };
                    if let (Some(v), Some(w)) = (p.quick(x), power(140)) {
                        if w.is_nonzero() && w.rel_accuracy_bits() > 100 {
                            let v = sd_round(v.mul(to_sd(&w)));
                            return Ok(if k % 2.0 == 0.0 || v == 0.0 { v } else { -v });
                        }
                    }
                    settle(128 + (m - k) as u64, precision_max(m as u64), |bits| {
                        let v = p.value(&fl(x), bits);
                        let v = v.mul(&power(bits)?, bits);
                        Some(if k % 2.0 == 0.0 { v } else { v.neg() })
                    })
                }
                _ => Ok(0.0),
            }
        }
    }
}

/// The precision loop over a hypergeometric value times a factor.
fn hyper(start: u64, end: u64, f: impl Fn(u64) -> Result<Val, Error>) -> Result<f64, Error> {
    let mut p = start;
    while p <= end {
        if stopping() {
            break;
        }
        match f(p)? {
            Val::Fin(v) => {
                if let Some(r) = decide(&v) {
                    return Ok(r);
                }
            }
            Val::Inf(s) => return Ok(if s < 0 { f64::NEG_INFINITY } else { f64::INFINITY }),
            Val::Complex => return Err(Error::ComplexValue),
            Val::TooLong => return Err(Error::NotCovered("a hypergeometric series of more than 2^53 terms, or a gamma function out of range")),
            Val::Again => {}
        }
        p *= 2;
    }
    Err(Error::NotCovered("a value not told from 0 or from a tie at the largest precision tried"))
}

fn times(v: Val, w: &Ball, p: u64) -> Val {
    match v {
        Val::Fin(v) => Val::Fin(v.mul(w, p)),
        Val::Inf(s) if w.is_negative() => Val::Inf(-s),
        Val::Inf(_) if is_zero(w) => Val::Again,
        o => o,
    }
}

/// A family's function of one degree that is not a nonnegative integer:
///   K sign rise z^m F(a, b; c; z), z = (1-x)/2, or with 1F1(a; c; x) and x^m,
/// K = Gamma(num..)/Gamma(den..), rise = (r)_m / m!, sign = (-1)^m.
#[derive(Clone, Debug)]
pub struct RealDegree {
    f: Family,
    n: f64,
    cheb: Option<bool>,
    a: Ball,
    /// None: 1F1
    b: Option<Ball>,
    c: Ball,
    /// the gamma functions' arguments, each with its derivative in the degree
    num: Vec<(Ball, i64)>,
    den: Vec<(Ball, i64)>,
    /// a parameter -m, m > 0 (see SPEC.md: the limit)
    m: i64,
    /// K has the factor 2^two
    two: i64,
    r: Option<Ball>,
    /// for double-double arithmetic: a, b, c, and the factor (for m = 0)
    fast: Option<([Dd; 3], Sd)>,
    /// b fits a double-double, or isn't near 0, -1, ...: the series may be summed for this degree itself
    direct: bool,
    zero: bool,
    climb: Option<Box<Start>>,
}

/// Larger degrees: the functions of degree r and r+1, r = n - floor(n), and the recurrence from there.
#[derive(Clone, Debug)]
struct Start {
    /// a, b, c and the factor of the Jacobi functions of the two degrees
    two: [([Dd; 3], Dd, [Ball; 3]); 2],
    climb: Climb,
    /// this family's function over the Jacobi function of degree n
    k: Sd,
}

impl Start {
    /// Where the double-double series don't reach (x > 2, or very close to -1): the two first values
    /// by the ball path, which is quick for their small degrees, and the recurrence in double-double arithmetic.
    fn far(&self, x: &Ball) -> Option<(Sd, f64)> {
        let z = subx(&Ball::one(), x).mul_2exp(-1);
        let v = addi(x, 1).mul_2exp(-1);
        let (zf, vf) = (z.to_f64_approx(), v.to_f64_approx());
        if !(zf < -0.5 && zf > -1e60 || vf > 1e-60 && vf < 2e-17) {
            return None;
        }
        let left = Left::new(TRY);
        let mut y = [Dd::ZERO; 2];
        for (y, (_, k, [a, b, c])) in y.iter_mut().zip(&self.two) {
            let mut p = 256;
            *y = loop {
                match f21(a, b, c, &z, p, &left) {
                    Val::Fin(v) if v.rel_accuracy_bits() > 110 => break to_dd(&v).mul(*k),
                    Val::Fin(_) | Val::Again if p < 2000 => p *= 2,
                    _ => return None,
                }
            };
        }
        // 2^-100
        let (r, e) = self.climb.run(to_dd(x), vf, y[0], y[1], 7.888609052210118e-31);
        Some((r.mul(self.k), e))
    }
}

/// The recurrence's two first values, each a value with its error bound and its factor, and the larger error relative to the
/// larger value, both taken after the factors (binomials that can differ by a factor of about 2000).
fn first_two([(p, e, j), (q, d, k)]: [(Dd, f64, Dd); 2]) -> (Dd, Dd, f64) {
    let (y, z) = (p.mul(j), q.mul(k));
    (y, z, (e * j.hi.abs()).max(d * k.hi.abs()) / y.hi.abs().max(z.hi.abs()))
}

impl RealDegree {
    pub fn new(f: &Family, n: f64) -> Result<RealDegree, Error> {
        let one = Ball::one();
        let half = one.mul_2exp(-1);
        // P_v = P_(-1-v) (exact in doubles)
        let legendre = matches!(f, Family::Legendre | Family::ShLegendre) || *f == (Family::Jacobi { a: 0.0, b: 0.0 }) || *f == (Family::Gegenbauer { l: 0.5 });
        let n = if legendre && n < -0.5 { -1.0 - n } else { n };
        let nb = fl(n);
        let minus = nb.neg();
        let [p0, p1] = f.params();
        let cheb = match f {
            Family::ChebyshevT | Family::ChebyshevC | Family::ShChebyshevT => Some(false),
            Family::ChebyshevU | Family::ChebyshevS | Family::ShChebyshevU => Some(true),
            _ => None,
        };
        let mut s = RealDegree { f: *f, n, cheb, a: minus, b: None, c: one.clone(), num: vec![], den: vec![], m: 0, two: 0, r: None, fast: None, direct: true, zero: false, climb: None };
        if let Some(u) = cheb {
            // DLMF 15.9.5, 15.9.6
            if n.abs() < 1000.0 {
                let b = if u { addi(&nb, 2) } else { nb.clone() };
                let c = if u { addi(&half, 1) } else { half };
                let k = if u { addi(&nb, 1) } else if matches!(f, Family::ChebyshevC) { int(2) } else { one };
                s.fast = Some(([to_dd(&s.a), to_dd(&b), to_dd(&c)], to_sd(&k)));
            }
            return Ok(s);
        }
        let moderate = n.abs() <= FAST_MAX && p0.abs() <= FAST_MAX && p1.abs() <= FAST_MAX;
        // C(n+a, n); 1 for a = 0
        let binom = |a: &Ball| if is_zero(a) { (vec![], vec![]) } else { (vec![(addi(&addx(&nb, a), 1), 1)], vec![(addi(&nb, 1), 1), (addi(a, 1), 0)]) };
        match f {
            Family::Laguerre | Family::GenLaguerre { .. } => {
                let a = fl(p0);
                match to_i64(&a) {
                    Some(k) if k < 0 => {
                        s.m = -k;
                        s.a = addx(&int(s.m), &s.a);
                        s.c = int(s.m + 1);
                    }
                    _ => {
                        (s.num, s.den) = binom(&a);
                        s.c = addi(&a, 1);
                    }
                }
            }
            Family::Gegenbauer { .. } => {
                let l = fl(p0);
                s.c = addx(&l, &half);
                if is_nonpos_int(&s.c) {
                    // The limit in l, m = 1/2 - l: with F(a,b;c;z)/Gamma(c) -> (a)_m (b)_m/m! z^m F(a+m,b+m;m+1;z)
                    // and Gamma(l+1/2)/Gamma(2l) = sqrt(pi) 2^(1-2l)/Gamma(l) the gamma functions of n cancel:
                    // (-1)^m sqrt(pi) 4^m/(Gamma(l) m!) z^m F(m-n, n+1-m; m+1; z)
                    s.m = 1 - to_i64(&s.c).ok_or(TOO_LARGE)?;
                    s.a = addx(&int(s.m), &s.a);
                    s.b = Some(addi(&nb, 1 - s.m));
                    s.c = int(s.m + 1);
                    s.two = 2 * s.m;
                    (s.num, s.den) = (vec![(half, 0)], vec![(l, 0)]);
                } else {
                    let l2 = l.mul_2exp(1);
                    let b = addx(&nb, &l2);
                    (s.num, s.den) = (vec![(b.clone(), 1)], vec![(addi(&nb, 1), 1), (l2, 0)]);
                    s.b = Some(b);
                }
            }
            _ => {
                let (a, b, shifted) = jacobi_params(f);
                let sum = addi(&addx(&a, &b), 1); // a + b + 1 (= p for the shifted family)
                let np = addx(&nb, &sum);
                match to_i64(&a) {
                    Some(k) if k < 0 => {
                        // the limit: (-1)^M (n+a+b+1)_M / M! z^M F(M-n, n+b+1; M+1; z)
                        s.m = -k;
                        s.a = addx(&int(s.m), &s.a);
                        s.b = Some(addi(&addx(&nb, &b), 1));
                        s.c = int(s.m + 1);
                        if shifted {
                            // (Gamma(n+p) (n+p)_M = Gamma(n+b+1))
                            (s.num, s.den) = (vec![(addi(&nb, 1), 1), (addi(&addx(&nb, &b), 1), 1)], vec![(addx(&nb.mul_2exp(1), &sum), 2)]);
                        } else {
                            s.r = Some(np);
                        }
                    }
                    _ => {
                        s.c = addi(&a, 1);
                        s.b = Some(np.clone());
                        // shifted: over C(2n+p-1, n) = Gamma(2n+p) / (Gamma(n+1) Gamma(n+p)),
                        // where Gamma(n+1) cancels, as a negative integer degree needs
                        (s.num, s.den) = if shifted {
                            (vec![(addi(&addx(&nb, &a), 1), 1), (np, 1)], vec![(s.c.clone(), 0), (addx(&nb.mul_2exp(1), &sum), 2)])
                        } else {
                            binom(&a)
                        };
                    }
                }
            }
        }
        let k = s.factor(140)?;
        s.zero = is_zero(&k);
        if s.m == 0 && moderate {
            s.climb = s.start(&k).map(Box::new);
            s.direct = s.b.as_ref().is_none_or(|b| {
                let d = to_dd(b);
                is_zero(&subx(b, &addx(&fl(d.hi), &fl(d.lo)))) || d.hi > 0.0 && d.hi < 8.0
            });
            let abc = [to_dd(&s.a), s.b.as_ref().map_or(Dd::ZERO, to_dd), to_dd(&s.c)];
            // (a parameter next to 0 loses its low bits in products and quotients: 2^-400)
            if abc.iter().all(|v| v.is_zero() || v.hi.abs() > 3.872591914849318e-121) {
                s.fast = Some((abc, to_sd(&k)));
            }
        }
        Ok(s)
    }

    fn start(&self, k: &Ball) -> Option<Start> {
        self.b.as_ref()?;
        if self.n < 6.0 || self.n == self.n.floor() {
            return None;
        }
        let one = Ball::one();
        let half = one.mul_2exp(-1);
        let (a, b) = match &self.f {
            Family::Gegenbauer { l } => (subx(&fl(*l), &half), subx(&fl(*l), &half)),
            f => {
                let (a, b, _) = jacobi_params(f);
                (a, b)
            }
        };
        if addx(&a, &half).is_negative() || !addi(&b, 1).is_positive() || addi(&b, -4).is_positive() {
            return None;
        }
        let binom = |n: &Ball| if is_zero(&a) { Some(Ball::one()) } else { match gamma_ratio(&[addi(&addx(n, &a), 1)], &[addi(n, 1), addi(&a, 1)], &Ball::zero(), 140) {
            GammaRatio::Value(v) => Some(v),
            _ => None,
        }};
        let r = fl(self.n - self.n.floor());
        let one_of = |n: Ball| {
            let t = [n.neg(), addi(&addx(&n, &addx(&a, &b)), 1), addi(&a, 1)];
            Some((t.each_ref().map(to_dd), to_dd(&binom(&n)?), t))
        };
        Some(Start {
            two: [one_of(r.clone())?, one_of(addi(&r, 1))?],
            climb: Climb::new(&a, &b, &r, self.n.floor() as u64 - 1),
            k: to_sd(&k.div(&binom(&fl(self.n))?, 140)?),
        })
    }

    /// The limit at +-infinity.  K z^m F(a, b; c; z) has two terms there, (-z)^(m-a) and (-z)^(m-b) (DLMF 15.8.2):
    ///   K (-1)^m Gamma(c) Gamma(v-u)/(Gamma(v) Gamma(c-u)) (-z)^(m-u), (u, v) = (a, b), (b, a);
    /// the larger exponent decides, or the other if its constant is 0.  For z > 1 the function is real only if it is
    /// a power of z that is whole, times such a constant (`real_beyond_1`).
    fn at_infinity(&self, plus: bool) -> Result<f64, Error> {
        let inf = |neg: bool| if neg { f64::NEG_INFINITY } else { f64::INFINITY };
        let odd = |b: &Ball| !is_int(&b.mul_2exp(-1));
        if let Some(u) = self.cheb {
            // cosh(n s), sinh((n+1) s)/sinh s
            let k = if u { addi(&fl(self.n), 1) } else { fl(self.n) };
            return if !plus {
                Err(Error::ComplexValue)
            } else if u && !addi(&k.abs(), -1).is_positive() {
                Ok(0.0)
            } else {
                Ok(inf(u && k.is_negative()))
            };
        }
        let w = self.factor(64)?;
        let (m, a, c) = (int(self.m), &self.a, &self.c);
        let sign = |num: &[Ball], den: &[Ball]| match gamma_ratio(num, den, &Ball::zero(), 64) {
            GammaRatio::Value(v) => Some(v.is_negative() as i32),
            GammaRatio::Zero => None,
            _ => Some(2),
        };
        let unknown = Err(Error::NotCovered("a limit at infinity"));
        let Some(b) = &self.b else {
            // DLMF 13.7.1, 13.7.2: e^x x^(a-c) Gamma(c)/Gamma(a), and (-x)^-a Gamma(c)/Gamma(c-a)
            let neg = w.is_negative() ^ (!plus && self.m % 2 != 0);
            let u = if plus { a.clone() } else { subx(c, a) };
            let e = subx(&m, a);
            return match sign(&[c.clone()], &[u]) {
                Some(s) if s < 2 && (plus || e.is_positive()) => Ok(inf(neg ^ (s == 1))),
                Some(2) => unknown,
                Some(_) if is_zero(&e) => unknown,
                _ if plus => unknown,
                _ => Ok(0.0),
            };
        };
        if !plus && !real_beyond_1(a, b, c) {
            return Err(Error::ComplexValue);
        }
        let d = subx(b, a);
        let pairs = if d.is_negative() { [(b, a), (a, b)] } else { [(a, b), (b, a)] };
        for (u, v) in pairs {
            let e = subx(&m, u);
            if e.is_negative() {
                return Ok(0.0);
            }
            if is_zero(&d) {
                return unknown; // (a logarithm)
            }
            let (num, den) = ([c.clone(), subx(v, u)], [v.clone(), subx(c, u)]);
            let neg = (self.m % 2 != 0) ^ (!plus && odd(&e));
            match sign(&num, &den) {
                None => continue,
                Some(2) => return unknown,
                Some(_) if is_zero(&e) => {
                    return settle_small(|p| match gamma_ratio(&num, &den, &Ball::zero(), p) {
                        GammaRatio::Value(g) => {
                            let r = g.mul(&self.factor(p).ok()?, p);
                            Some(if neg { r.neg() } else { r })
                        }
                        _ => None,
                    });
                }
                Some(s) => return Ok(inf(neg ^ w.is_negative() ^ (s == 1))),
            }
        }
        unknown
    }

    fn factor(&self, p: u64) -> Result<Ball, Error> {
        let g = if self.num.is_empty() {
            Ball::one()
        } else {
            match gamma_limit(&self.num, &self.den, p) {
                GammaRatio::Pole => return Err(Error::Undefined),
                GammaRatio::Fail => return Err(Error::NotCovered("a gamma function out of range")),
                GammaRatio::Zero => Ball::zero(),
                GammaRatio::Value(v) => v,
            }
        };
        if self.m == 0 {
            return Ok(g);
        }
        let m = self.m as u64;
        let r = self.r.as_ref().map_or_else(Ball::one, |r| rising(r, m, p));
        let v = g.mul_2exp(self.two).mul(&r, p).div(&rising(&Ball::one(), m, p), p).unwrap_or_else(Ball::indeterminate);
        Ok(if m % 2 == 1 { v.neg() } else { v })
    }

    pub fn eval(&self, x: f64) -> Result<f64, Error> {
        if self.zero {
            return Ok(0.0);
        }
        if x.is_infinite() {
            return self.at_infinity(x > 0.0);
        }
        if let Some((v, e)) = self.fast(x) {
            if e <= ACCEPT {
                return Ok(sd_round(v));
            }
        }
        let xb = mapped(&self.f, x);
        if let Some(u) = self.cheb {
            let v = chebyshev(u, self.n, &xb)?;
            return Ok(if matches!(self.f, Family::ChebyshevC) { 2.0 * v } else { v });
        }
        if self.b.is_none() && x > 1e5 && self.n.abs() <= FAST_MAX && self.f.params()[0].abs() <= FAST_MAX {
            return self.laguerre_far();
        }
        if let Some((v, e)) = self.climb.as_ref().and_then(|s| s.far(&xb)) {
            if e <= ACCEPT {
                return Ok(sd_round(v));
            }
        }
        let z = if self.b.is_some() { subx(&Ball::one(), &xb).mul_2exp(-1) } else { xb };
        // the steps towards the singular point: log2 of 1/(1-z), or of 1 - z for z < 0, each losing a fraction of a bit
        let steps = if self.b.is_none() {
            0.0
        } else {
            let y = subx(&Ball::one(), &z);
            let (m, e) = y.mid();
            ((m.bits() as i64 + e) as f64).abs().max(1.0) - 1.0
        };
        let start = 128.0 + (steps / 4.0).floor();
        let left = Left::new(f64::INFINITY);
        let [a, b] = self.f.params();
        hyper(start as u64, real_precision_max(self.n, a, b), |p| self.value(&z, p, &left))
    }

    /// The value in ball arithmetic, z as in f21 or f11.
    fn value(&self, z: &Ball, p: u64, left: &Left) -> Result<Val, Error> {
        let mut w = self.factor(p)?;
        if self.m > 0 {
            w = w.mul(&z.pow_i64(self.m, p).unwrap_or_else(Ball::indeterminate), p);
        }
        if is_zero(&w) {
            return Ok(Val::Fin(w));
        }
        let v = match &self.b {
            Some(b) => f21(&self.a, b, &self.c, z, p, left),
            None => f11(&self.a, &self.c, z, p, left),
        };
        Ok(times(v, &w, p))
    }

    /// In double-double arithmetic, with an estimate of the relative error: |z| <= 1/2 or 1/2 < z < 1, or a 1F1 of moderate x.
    fn fast(&self, x: f64) -> Option<(Sd, f64)> {
        let ([a, b, c], k) = self.fast?;
        if x.abs() < 1e-200 && x != 0.0 {
            return None;
        }
        let (v, e) = if self.b.is_none() && self.cheb.is_none() {
            if !(-12.0..=150.0).contains(&x) {
                return None;
            }
            let r = series_dd(a, None, c, Dd::new(x))?;
            (r.0, r.2)
        } else {
            // z = (1-x)/2, v = (1+x)/2 of the family's variable, exactly
            let one = Dd::ONE;
            let (z, v) = match self.f.map() {
                Map::Id => (one.sub(Dd::new(x)).scale(0.5), one.add(Dd::new(x)).scale(0.5)),
                Map::Shift => (one.sub(Dd::new(x)), Dd::new(x)),
                Map::Half => (one.sub(Dd::new(0.5 * x)).scale(0.5), one.add(Dd::new(0.5 * x)).scale(0.5)),
            };
            if z.hi < -0.5 || v.hi < 2e-17 || z.hi != 0.0 && z.hi.abs() < 1e-200 {
                return None;
            }
            // the hypergeometric function; its error
            let hyp = |[a, b, c]: [Dd; 3]| {
                if z.hi < 0.0 { series_dd(a, Some(b), c, z).map(|r| (r.0, r.2)) } else { inside_dd(a, b, c, z, v) }
            };
            if let (Some(s), true) = (&self.climb, z.hi > 0.0) {
                let (p, e) = hyp(s.two[0].0)?;
                let (q, d) = hyp(s.two[1].0)?;
                let (p, q, rel) = first_two([(p, e, s.two[0].1), (q, d, s.two[1].1)]);
                let (v, e) = s.climb.run(one.sub(z.scale(2.0)), v.hi, p, q, 4.0 * rel);
                return Some((v.mul(s.k), e));
            }
            if z.is_zero() {
                (one, 0.0)
            } else if !self.direct {
                return None;
            } else {
                hyp([a, b, c])?
            }
        };
        (v.hi != 0.0).then(|| (Sd::new(v, 0).mul(k), e / v.hi.abs()))
    }

    /// Laguerre beyond x = 10^5: e^x x^(-n-a-1) Gamma(n+a+1)/(Gamma(n+1) Gamma(-n)) (DLMF 13.2.23)
    /// is beyond e^40000 in size for degrees and parameters up to `FAST_MAX`.
    fn laguerre_far(&self) -> Result<f64, Error> {
        let no = Err(Error::NotCovered("a gamma function out of range"));
        let (n, a) = (fl(self.n), fl(self.f.params()[0]));
        let mut s = false;
        for v in [addi(&addx(&n, &a), 1), addi(&n, 1), n.neg()] {
            match lgam(&v, 64) {
                Some((t, _)) => s ^= t < 0,
                None => return no,
            }
        }
        Ok(if s { f64::NEG_INFINITY } else { f64::INFINITY })
    }
}

/// cos(n t) or sin((n+1) t)/sin t, x = cos t, n not an integer.
fn chebyshev(u: bool, n: f64, x: &Ball) -> Result<f64, Error> {
    let one = Ball::one();
    let k = if u { addi(&fl(n), 1) } else { fl(n) };
    let (lo, hi) = (addi(x, 1), addi(x, -1)); // x + 1, x - 1
    if lo.is_negative() {
        return Err(Error::ComplexValue);
    }
    if is_zero(&hi) {
        return if u { settle_small(|_| Some(k.clone())) } else { Ok(1.0) };
    }
    if hi.is_positive() {
        // cosh(k s), sinh(k s)/sinh s, x = cosh s, s = log(x + sqrt(x^2 - 1)) >= low (core.rs, cheb_overflow)
        let d = hi.to_f64_approx();
        let low = if d <= 1.0 { 0.9 * (2.0 * d).sqrt() } else { 1.2 };
        let kf = k.to_f64_approx();
        if (kf.abs() - u as u8 as f64) * low > 2000.0 {
            return Ok(if u && kf < 0.0 { f64::NEG_INFINITY } else { f64::INFINITY });
        }
        return settle_small(|p| {
            let r = lo.mul(&hi, p).sqrt(p)?;
            let e = x.add(&r, p).log(p)?.mul(&k, p).exp(p)?;
            let i = e.recip(p)?;
            if u { e.sub(&i, p).div(&r.mul_2exp(1), p) } else { Some(e.add(&i, p).mul_2exp(-1)) }
        });
    }
    if is_zero(&lo) && u {
        // sin(k pi)/0+: the sign of sin(k pi)
        // (k = n+1 rounded can be the next integer)
        return Ok(if n.floor().rem_euclid(2.0) == 1.0 { f64::INFINITY } else { f64::NEG_INFINITY });
    }
    settle_small(|p| {
        // t = 2 atan(sqrt((1-x)/(1+x)))
        let t = if is_zero(&lo) { pi_ball(p) } else { hi.neg().div(&lo, p)?.sqrt(p)?.atan(p).mul_2exp(1) };
        let kt = t.mul(&k, p);
        if u { kt.sin(p)?.div(&one.sub(&x.sqr(p), 2 * p + 2200).sqrt(p)?, p) } else { kt.cos(p) }
    })
}

/// The integral of w p_n^2 (DLMF Table 18.3.1 and the changes of variable), orthogonal families only.
pub fn norm(f: &Family, n: u64, p: u64) -> Option<Ball> {
    let ni = n as i64;
    let nb = int(ni);
    let pi = || pi_ball(p + 8);
    let twice = |b: Ball| if n == 0 { b.mul_2exp(1) } else { b };
    let zero = Ball::zero();
    let get = |r: GammaRatio| match r {
        GammaRatio::Value(v) => Some(v),
        _ => None,
    };
    let half = Ball::one().mul_2exp(-1);
    Some(match f {
        Family::Legendre => int(2).div(&int(2 * ni + 1), p)?,
        Family::ShLegendre => Ball::one().div(&int(2 * ni + 1), p)?,
        Family::ChebyshevT | Family::ShChebyshevT => twice(pi().mul_2exp(-1)),
        Family::ChebyshevU => pi().mul_2exp(-1),
        Family::ChebyshevC => twice(pi().mul_2exp(2)),
        Family::ChebyshevS => pi(),
        Family::ShChebyshevU => pi().mul_2exp(-3),
        Family::Jacobi { .. } => {
            let (a, b, _) = jacobi_params(f);
            let s = addi(&addx(&a, &b), 1);
            let (x, y) = (addi(&addx(&nb, &a), 1), addi(&addx(&nb, &b), 1));
            if n == 0 {
                return get(gamma_ratio(&[x, y], &[addi(&s, 1)], &s, p));
            }
            get(gamma_ratio(&[x, y], &[addi(&nb, 1), addx(&nb, &s)], &s, p))?.div(&addx(&nb.mul_2exp(1), &s), p)?
        }
        Family::ShJacobi { p: p0, q } => {
            let (pb, qb) = (fl(*p0), fl(*q));
            let np = addx(&nb, &pb);
            let last = addi(&subx(&np, &qb), 1);
            if n == 0 {
                return get(gamma_ratio(&[qb, last], &[addi(&pb, 1)], &zero, p));
            }
            let d = addx(&nb, &np);
            get(gamma_ratio(&[addi(&nb, 1), addx(&nb, &qb), np, last], &[d.clone(), d.clone()], &zero, p))?.div(&d, p)?
        }
        Family::Gegenbauer { l } => {
            let l = fl(*l);
            if n == 0 {
                // sqrt(pi) Gamma(l + 1/2) / Gamma(l + 1)
                return get(gamma_ratio(&[addx(&l, &half), half], &[addi(&l, 1)], &zero, p));
            }
            if is_zero(&l) {
                return Some(zero);
            }
            // pi 2^(1-2l) Gamma(n+2l) / ((n+l) Gamma(l)^2 n!), Gamma(l) = Gamma(l+1)/l
            let l1 = addi(&l, 1);
            let g = get(gamma_ratio(&[addx(&nb, &l.mul_2exp(1))], &[l1.clone(), l1, addi(&nb, 1)], &addi(&l.mul_2exp(1).neg(), 1), p))?;
            g.mul(&l.sqr(p), p).mul(&pi(), p).div(&addx(&nb, &l), p)?
        }
        Family::Laguerre => Ball::one(),
        Family::GenLaguerre { a } => get(gamma_ratio(&[addi(&addx(&nb, &fl(*a)), 1)], &[addi(&nb, 1)], &zero, p))?,
        Family::Hermite => get(gamma_ratio(&[addi(&nb, 1), half], &[], &nb, p))?,
        Family::HermiteNorm => get(gamma_ratio(&[addi(&nb, 1), half.clone()], &[], &half, p))?,
    })
}

/// The weight at x; NaN outside the interval.
pub fn weight(f: &Family, x: f64) -> Result<f64, Error> {
    let (l, r) = f.limits();
    if x.is_nan() || x < l || x > r {
        return Ok(f64::NAN);
    }
    let one = Ball::one();
    let half = one.mul_2exp(-1);
    if x.is_infinite() {
        return Ok(0.0);
    }
    let xb = fl(x);
    // exp(-e) u^s v^t
    let (e, u, s, v, t) = match f {
        Family::Hermite => (xb.sqr(EXACT), one.clone(), Ball::zero(), one, Ball::zero()),
        Family::HermiteNorm => (xb.sqr(EXACT).mul_2exp(-1), one.clone(), Ball::zero(), one, Ball::zero()),
        Family::Laguerre | Family::GenLaguerre { .. } => (xb.clone(), xb, fl(f.params()[0]), one, Ball::zero()),
        Family::ShLegendre | Family::Legendre => return Ok(1.0),
        Family::ShJacobi { p, q } => (Ball::zero(), subx(&one, &xb), subx(&fl(*p), &fl(*q)), xb, addi(&fl(*q), -1)),
        Family::ShChebyshevT => (Ball::zero(), subx(&one, &xb), half.neg(), xb, half.neg()),
        Family::ShChebyshevU => (Ball::zero(), subx(&one, &xb), half.clone(), xb, half),
        _ => {
            let y = mapped(f, x);
            let (s, t) = match f {
                Family::Jacobi { a, b } => (fl(*a), fl(*b)),
                Family::ChebyshevT | Family::ChebyshevC => (half.neg(), half.neg()),
                Family::Gegenbauer { l } => (subx(&fl(*l), &half), subx(&fl(*l), &half)),
                _ => (half.clone(), half),
            };
            (Ball::zero(), subx(&one, &y), s, addx(&one, &y), t)
        }
    };
    if e.to_f64_approx() > 2000.0 && !(s.to_f64_approx() > 1.0) {
        return Ok(0.0);
    }
    if is_zero(&u) && s.is_negative() || is_zero(&v) && t.is_negative() {
        return Ok(f64::INFINITY);
    }
    if e.to_f64_approx() > EXP_MAX {
        // (x^a <= 2^(1024 a): a below 2^28 can't make up for e^-x)
        return if s.to_f64_approx() < POWER_MAX / 2.0 { Ok(0.0) } else { Err(Error::NotCovered("a weight of this size")) };
    }
    if s.to_f64_approx() > POWER_MAX || t.to_f64_approx() > POWER_MAX {
        return Err(Error::NotCovered("a weight of this size"));
    }
    settle_small(|p| pow(&u, &s, p)?.mul(&pow(&v, &t, p)?, p).mul(&e.neg().exp(p)?, p).rounded(p).into())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The error of the second value grows with its factor: relative to the larger value before the factors it would be 1e-28.
    #[test]
    fn error_of_the_first_two_values() {
        let (y, z, r) = first_two([(Dd::ONE, 1e-30, Dd::ONE), (Dd::new(2f64.powi(-10)), 1e-28, Dd::new(2048.0))]);
        assert_eq!((y.hi, z.hi), (1.0, 2.0));
        assert!((r / 1.024e-25 - 1.0).abs() < 1e-12, "{r}");
    }

    /// The double-double path of a real degree against the ball path: the true error over the estimate that lets it through.
    #[test]
    fn double_double_against_balls() {
        let mut z = 7u64;
        let mut u = || {
            z = z.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (z >> 11) as f64 / 9007199254740992.0
        };
        let (mut worst, mut used, mut climbed) = ([0.0f64; 2], [0, 0], 0);
        let total = 400;
        for i in 0..total {
            let n = if i % 2 == 0 { 6.0 + 150.0 * u() } else { 8.0 * u() - 1.5 };
            let p = 6.0 * u() - 0.5;
            let q = if i % 3 == 0 { 4.9 * u() - 0.9 } else { 2.0 * u() - 0.999 };
            let f = match i % 5 {
                0 => Family::Legendre,
                1 => Family::Gegenbauer { l: q.abs() + 0.001 },
                2 => Family::GenLaguerre { a: p },
                _ => Family::Jacobi { a: p, b: q },
            };
            let x = match i % 7 {
                _ if i % 5 == 2 => 40.0 * u(),
                0 => -1.0 + 2f64.powf(-50.0 * u()),
                1 => 1.0 - 2f64.powf(-50.0 * u()),
                2 => 1.0 + 2f64.powf(20.0 * u() - 4.0),
                _ => 2.0 * u() - 1.0,
            };
            let Ok(r) = RealDegree::new(&f, n) else { continue };
            let Some((v, e)) = r.fast(x).or_else(|| r.climb.as_ref()?.far(&fl(x))) else { continue };
            used[(e > ACCEPT) as usize] += 1;
            if e > ACCEPT {
                continue;
            }
            let z = if r.b.is_some() { subx(&Ball::one(), &fl(x)).mul_2exp(-1) } else { fl(x) };
            let mut p = 500;
            let d = loop {
                let Ok(Val::Fin(w)) = r.value(&z, p, &Left::new(1e9)) else { panic!("no reference") };
                match w.sub(&addx(&fl(v.v.hi), &fl(v.v.lo)).mul_2exp(v.e), 200).div(&w, 60) {
                    Some(d) if d.rad_f64_approx() < 1e-2 * e => break d,
                    _ => p *= 2,
                }
                assert!(p < 1 << 14, "the ball value doesn't settle: {f:?} n={n:?} x={x:?}");
            };
            let k = r.climb.is_some() as usize;
            climbed += k as u32;
            let q = d.to_f64_approx().abs() / e;
            if q > worst[k] {
                worst[k] = q;
                println!("{q:.3} {f:?} n={n:?} x={x:?}");
            }
        }
        println!("{used:?} of {total} accepted, not accepted, {climbed} with the recurrence; largest error / estimate {worst:?}");
        assert!(used[0] > total / 2 && climbed > 75 && worst[0] < 1.0 && worst[1] < 0.1);
    }
}
