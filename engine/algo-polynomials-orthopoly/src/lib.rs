//! Classical orthogonal polynomials: see SPEC.md.
mod core;
mod dd;
mod hyp;
mod num;
mod poll;
mod real;

pub use crate::core::{precision_max, DEGREE_MAX};
pub use crate::poll::{stopped, stopping, with_stop};
pub use crate::real::real_precision_max;
use crate::core::{settle_small, Fac, Kind, Map, Plan};
use crate::num::*;
use sagebrush_ball::Ball;

/// A family and its parameters (SciPy's names and order).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Family {
    Legendre,
    ShLegendre,
    ChebyshevT,
    ChebyshevU,
    /// 2 T_n(x/2)
    ChebyshevC,
    /// U_n(x/2)
    ChebyshevS,
    ShChebyshevT,
    ShChebyshevU,
    Jacobi { a: f64, b: f64 },
    ShJacobi { p: f64, q: f64 },
    Gegenbauer { l: f64 },
    Laguerre,
    GenLaguerre { a: f64 },
    /// weight exp(-x^2)
    Hermite,
    /// weight exp(-x^2/2)
    HermiteNorm,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// The degree isn't one the function is defined for.
    Degree,
    /// The function has a pole in its parameters there.
    Undefined,
    /// The value isn't real.
    ComplexValue,
    /// Not the parameters of an orthogonal family.
    Parameter,
    /// Outside this pack's limits.
    NotCovered(&'static str),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Degree => f.write_str("the degree must be a nonnegative integer"),
            Error::Undefined => f.write_str("the function is infinite or undefined for these parameters"),
            Error::ComplexValue => f.write_str("the value is complex"),
            Error::Parameter => f.write_str("the parameters are not those of an orthogonal family"),
            Error::NotCovered(w) => write!(f, "not covered: {w}"),
        }
    }
}
impl std::error::Error for Error {}

impl Family {
    pub(crate) fn params(&self) -> [f64; 2] {
        match *self {
            Family::Jacobi { a, b } => [a, b],
            Family::ShJacobi { p, q } => [p, q],
            Family::Gegenbauer { l } => [l, 0.0],
            Family::GenLaguerre { a } => [a, 0.0],
            _ => [0.0, 0.0],
        }
    }
    fn map(&self) -> Map {
        match self {
            Family::ShLegendre | Family::ShChebyshevT | Family::ShChebyshevU | Family::ShJacobi { .. } => Map::Shift,
            Family::ChebyshevC | Family::ChebyshevS => Map::Half,
            _ => Map::Id,
        }
    }
    /// The interval of orthogonality.
    pub fn limits(&self) -> (f64, f64) {
        match self {
            Family::Laguerre | Family::GenLaguerre { .. } => (0.0, f64::INFINITY),
            Family::Hermite | Family::HermiteNorm => (f64::NEG_INFINITY, f64::INFINITY),
            _ => match self.map() {
                Map::Shift => (0.0, 1.0),
                Map::Half => (-2.0, 2.0),
                Map::Id => (-1.0, 1.0),
            },
        }
    }
    /// The parameters give a positive weight with finite moments.
    fn orthogonal(&self) -> bool {
        let [a, b] = self.params();
        a.is_finite() && b.is_finite() && match self {
            Family::Jacobi { .. } => a > -1.0 && b > -1.0,
            Family::ShJacobi { .. } => b > 0.0 && addi(&subx(&fl(a), &fl(b)), 1).is_positive(),
            Family::Gegenbauer { .. } => a > -0.5,
            Family::GenLaguerre { .. } => a > -1.0,
            _ => true,
        }
    }
}

/// The plan of the k-th derivative of the degree-n polynomial, times 1/j! for
/// j = `over`, divided by the leading coefficient if `monic`.
/// (DLMF 18.9.15, 18.9.19, 18.9.20, 18.9.21, 18.9.23, 18.9.25, 18.9.27 repeated)
fn plan(f: &Family, n: u64, k: u64, over: u64, monic: bool, table: bool) -> Result<Option<Plan>, Error> {
    if k > n {
        return Ok(None);
    }
    if n > DEGREE_MAX {
        return Err(Error::NotCovered("a degree above 2^53"));
    }
    let [a, b] = f.params();
    let (a, b) = (fl(a), fl(b));
    let one = Ball::one();
    let half = one.mul_2exp(-1);
    let mut c = Fac::default();
    let ki = k as i64;
    let m = n - k;
    let cheb_c = |c: &mut Fac| c.two += 1;
    let geg = |l: Ball, c: &mut Fac| {
        c.two += ki;
        c.num.push((l.clone(), k));
        Kind::Geg(addi(&l, ki))
    };
    let kind = match f {
        Family::Legendre | Family::ShLegendre => geg(half, &mut c),
        Family::Gegenbauer { .. } => geg(a, &mut c),
        Family::ChebyshevT | Family::ChebyshevC | Family::ShChebyshevT => {
            if matches!(f, Family::ChebyshevC) {
                cheb_c(&mut c);
            }
            if k == 0 {
                Kind::T
            } else {
                // T_n^(k) = 2^(k-1) (k-1)! n C_(n-k)^(k)
                c.two += ki - 1;
                c.num.push((one.clone(), k - 1));
                c.num.push((int(n as i64), 1));
                Kind::Geg(int(ki))
            }
        }
        Family::ChebyshevU | Family::ChebyshevS | Family::ShChebyshevU => {
            if k == 0 { Kind::U } else { geg(one.clone(), &mut c) }
        }
        Family::Jacobi { .. } | Family::ShJacobi { .. } => {
            let (x, y) = if let Family::Jacobi { .. } = f { (a.clone(), b.clone()) } else { (subx(&a, &b), addi(&b, -1)) };
            c.two -= ki;
            c.num.push((addi(&addx(&x, &y), n as i64 + 1), k));
            if let Family::ShJacobi { .. } = f {
                // 1 / C(2n+p-1, n) = n! / (n+p)_n
                c.num.push((one.clone(), n));
                c.den.push((addi(&a, n as i64), n));
            }
            Kind::Jac(addi(&x, ki), addi(&y, ki))
        }
        Family::Laguerre | Family::GenLaguerre { .. } => {
            c.neg = k % 2 == 1;
            Kind::Lag(addi(&a, ki))
        }
        Family::Hermite => {
            c.two += ki;
            c.num.push((int(m as i64 + 1), k));
            Kind::H
        }
        Family::HermiteNorm => {
            c.num.push((int(m as i64 + 1), k));
            Kind::He
        }
    };
    match f.map() {
        Map::Id => {}
        Map::Shift => c.two += ki,
        Map::Half => c.two -= ki,
    }
    if over > 1 {
        c.den.push((one, over));
    }
    if monic {
        let l = leading(f, n);
        c.neg ^= l.neg;
        c.two -= l.two;
        c.num.extend(l.den);
        c.den.extend(l.num);
    }
    c.num.retain(|x| x.1 > 0);
    c.den.retain(|x| x.1 > 0);
    Plan::new(kind, m, f.map(), c, table).map(Some)
}

/// The coefficient of x^n (DLMF Table 18.3.1, and the changes of variable).
fn leading(f: &Family, n: u64) -> Fac {
    let [a, b] = f.params();
    let (a, b) = (fl(a), fl(b));
    let one = Ball::one();
    let mut c = Fac::default();
    let ni = n as i64;
    if n == 0 {
        c.two = matches!(f, Family::ChebyshevC) as i64;
        return c;
    }
    match f {
        Family::Legendre | Family::ShLegendre => {
            c.two = ni;
            c.num.push((one.mul_2exp(-1), n));
            c.den.push((one, n));
        }
        Family::Gegenbauer { .. } => {
            c.two = ni;
            c.num.push((a, n));
            c.den.push((one, n));
        }
        Family::ChebyshevT | Family::ShChebyshevT => c.two = ni - 1,
        Family::ChebyshevU | Family::ShChebyshevU | Family::Hermite => c.two = ni,
        Family::ChebyshevC | Family::ChebyshevS | Family::HermiteNorm | Family::ShJacobi { .. } => {}
        Family::Jacobi { .. } => {
            c.two = -ni;
            c.num.push((addi(&addx(&a, &b), ni + 1), n));
            c.den.push((one, n));
        }
        Family::Laguerre | Family::GenLaguerre { .. } => {
            c.neg = n % 2 == 1;
            c.den.push((one, n));
        }
    }
    if matches!(f, Family::ShLegendre | Family::ShChebyshevT | Family::ShChebyshevU) {
        c.two += ni;
    }
    c
}

/// The family's function of real degree n at a real x: SciPy's `eval_*(n, ..., x)`.
pub fn eval(f: &Family, n: f64, x: f64) -> Result<f64, Error> {
    let [a, b] = f.params();
    if n.is_nan() || x.is_nan() || a.is_nan() || b.is_nan() {
        return Ok(f64::NAN);
    }
    let hermite = matches!(f, Family::Hermite | Family::HermiteNorm);
    if hermite && (n < 0.0 || n != n.floor()) {
        return Err(Error::Degree);
    }
    if n.is_infinite() || a.is_infinite() || b.is_infinite() {
        return Ok(f64::NAN);
    }
    if n == n.floor() {
        let (m, neg) = match f {
            _ if n >= 0.0 => (n, false),
            Family::Legendre | Family::ShLegendre => (-1.0 - n, false),
            Family::ChebyshevT | Family::ChebyshevC | Family::ShChebyshevT => (-n, false),
            _ if n == -1.0 && cheb_u(f) => return Ok(0.0),
            _ if cheb_u(f) => (-2.0 - n, true),
            _ => return real::negative(f, n, x),
        };
        if m > DEGREE_MAX as f64 {
            return Err(Error::NotCovered("a degree above 2^53"));
        }
        let v = plan(f, m as u64, 0, 0, false, false)?.map_or(Ok(0.0), |p| p.real(x))?;
        return Ok(if neg && v != 0.0 { -v } else { v });
    }
    real::RealDegree::new(f, n)?.eval(x)
}

fn cheb_u(f: &Family) -> bool {
    matches!(f, Family::ChebyshevU | Family::ChebyshevS | Family::ShChebyshevU)
}

/// The polynomial of degree n at a complex x = (re, im); NaN in both parts unless x is finite.
pub fn eval_complex(f: &Family, n: f64, x: (f64, f64)) -> Result<(f64, f64), Error> {
    if n.is_nan() || n.is_infinite() {
        return Ok((f64::NAN, f64::NAN));
    }
    if n < 0.0 || n != n.floor() || n > 9007199254740992.0 {
        return Err(Error::Degree);
    }
    Evaluator::build(f, n as u64, 0, false, false)?.eval_complex(x)
}

/// A function of one degree, or a derivative of a polynomial, ready for many points:
/// the recurrence's coefficients (up to degree 65536) or the gamma functions are kept.
#[derive(Clone, Debug)]
pub struct Evaluator {
    plan: Way,
}

#[derive(Clone, Debug)]
enum Way {
    Poly(Box<Plan>),
    Real(Box<real::RealDegree>),
    /// everything else: `eval` per point
    Direct(Family, f64),
    /// parameters that aren't finite
    Nan,
}

impl Evaluator {
    /// The k-th derivative of the degree-n polynomial, for any real parameters.
    pub fn new(f: &Family, n: u64, k: u64) -> Result<Evaluator, Error> {
        Evaluator::build(f, n, k, false, true)
    }
    /// The function of degree n, any real number: then `eval(x)` is `eval(f, n, x)`.
    pub fn of_degree(f: &Family, n: f64) -> Result<Evaluator, Error> {
        let [a, b] = f.params();
        if (0.0..=DEGREE_MAX as f64).contains(&n) && n == n.floor() {
            return Evaluator::build(f, n as u64, 0, false, true);
        }
        let hermite = matches!(f, Family::Hermite | Family::HermiteNorm);
        if n.is_finite() && n != n.floor() && a.is_finite() && b.is_finite() && !hermite {
            return Ok(Evaluator { plan: Way::Real(Box::new(real::RealDegree::new(f, n)?)) });
        }
        Ok(Evaluator { plan: Way::Direct(*f, n) })
    }
    fn build(f: &Family, n: u64, k: u64, monic: bool, table: bool) -> Result<Evaluator, Error> {
        let [a, b] = f.params();
        if !a.is_finite() || !b.is_finite() {
            return Ok(Evaluator { plan: Way::Nan });
        }
        let p = match plan(f, n, k, 0, monic, table)? {
            Some(p) => p,
            // (the zero polynomial, as C_1^0)
            None => Plan::new(Kind::Geg(Ball::zero()), 1, Map::Id, Fac::default(), false)?,
        };
        Ok(Evaluator { plan: Way::Poly(Box::new(p)) })
    }
    /// The value at x.
    pub fn eval(&self, x: f64) -> Result<f64, Error> {
        match &self.plan {
            _ if x.is_nan() => Ok(f64::NAN),
            Way::Poly(p) => p.real(x),
            Way::Real(p) => p.eval(x),
            Way::Direct(f, n) => eval(f, *n, x),
            Way::Nan => Ok(f64::NAN),
        }
    }
    /// The value at a complex x (NaN in both parts unless x is finite).
    pub fn eval_complex(&self, x: (f64, f64)) -> Result<(f64, f64), Error> {
        match &self.plan {
            Way::Poly(p) if x.0.is_finite() && x.1.is_finite() => p.complex(x.0, x.1),
            Way::Real(_) => Err(Error::Degree),
            Way::Direct(f, n) => eval_complex(f, *n, x),
            _ => Ok((f64::NAN, f64::NAN)),
        }
    }
}

/// What SciPy's `orthopoly1d` holds, without the nodes and weights (spf.gauss-rules).
#[derive(Clone, Debug)]
pub struct Poly {
    f: Family,
    n: u64,
    monic: bool,
    ev: Evaluator,
}

impl Poly {
    /// SciPy's `legendre(n, monic)`, `jacobi(n, a, b, monic)`, ...; `Parameter` where SciPy raises ValueError.
    pub fn new(f: Family, n: u64, monic: bool) -> Result<Poly, Error> {
        if !f.orthogonal() {
            return Err(Error::Parameter);
        }
        // (C_n^0 = 0, but the monic polynomials have the limit T_n / 2^(n-1))
        let f = if monic && f == (Family::Gegenbauer { l: 0.0 }) { Family::Jacobi { a: -0.5, b: -0.5 } } else { f };
        let ev = Evaluator::build(&f, n, 0, monic, true)?;
        Ok(Poly { f, n, monic, ev })
    }
    pub fn degree(&self) -> u64 {
        self.n
    }
    /// The value at x.
    pub fn eval(&self, x: f64) -> Result<f64, Error> {
        self.ev.eval(x)
    }
    pub fn eval_complex(&self, x: (f64, f64)) -> Result<(f64, f64), Error> {
        self.ev.eval_complex(x)
    }
    /// Its values alone.
    pub fn evaluator(self) -> Evaluator {
        self.ev
    }
    /// The k-th derivative.
    pub fn derivative(&self, k: u64) -> Result<Evaluator, Error> {
        Evaluator::build(&self.f, self.n, k, self.monic, true)
    }
    pub fn limits(&self) -> (f64, f64) {
        self.f.limits()
    }
    /// The coefficients, highest power first (as `np.poly1d.coeffs`), each correctly rounded.
    pub fn coeffs(&self) -> Result<Vec<f64>, Error> {
        // the coefficient of x^j is p^(j)(0) / j!
        (0..=self.n).rev().take_while(|_| !stopping()).map(|j| plan(&self.f, self.n, j, j, self.monic, false)?.map_or(Ok(0.0), |p| p.real(0.0))).collect()
    }
    /// The leading coefficient of the polynomial with its usual normalisation.
    pub fn leading(&self) -> Result<f64, Error> {
        let l = leading(&self.f, self.n);
        settle_small(|p| l.ball(p))
    }
    /// The integral of w(x) p(x)^2 for the usual normalisation.
    pub fn norm(&self) -> Result<f64, Error> {
        settle_small(|p| self.norm_ball(p))
    }
    /// SciPy's `normcoef`: the square root of the integral of w p^2 for this polynomial (monic or not).
    pub fn normcoef(&self) -> Result<f64, Error> {
        let l = leading(&self.f, self.n);
        settle_small(|p| {
            let r = self.norm_ball(p)?;
            if is_zero(&r) {
                return Some(r);
            }
            let r = r.sqrt(p)?;
            if self.monic { r.div(&l.ball(p)?.abs(), p) } else { Some(r) }
        })
    }
    /// The weight function; NaN outside the interval.
    pub fn weight(&self, x: f64) -> Result<f64, Error> {
        real::weight(&self.f, x)
    }
    fn norm_ball(&self, p: u64) -> Option<Ball> {
        real::norm(&self.f, self.n, p)
    }
}
