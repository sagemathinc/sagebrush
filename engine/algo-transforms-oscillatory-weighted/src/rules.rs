//! The rules for one interval. Adapted from QUADPACK's dqk15w, dqcheb, dqc25f, dqc25c, dqc25s, dqmomo and from SciPy
//! 1.18.1's scipy/integrate/__quadpack.c (the same routines in C), whose order of operations is kept so that sums round
//! in the same way. Not in QUADPACK: `Angle`, where the system for the moments starts and ends, the tail of the series at
//! large phases, the pole's logarithm, large exponents, the peak of the weight, powers that over- or underflow and the
//! rounding errors near -1.
use crate::Log;
use sagebrush_glibm::{log, pow};

/// One application of a rule on one interval.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Local {
    pub value: f64,
    pub abserr: f64,
    /// (an upper estimate of) the integral of |f w|, or of |f| for the Clenshaw-Curtis rule of `Oscillatory`;
    /// 0 for the other two, where nobody needs it
    pub resabs: f64,
    /// the integral of |f w - its mean|; f64::MAX if a Clenshaw-Curtis rule was used
    pub resasc: f64,
    pub points: u64,
    /// abserr is that of the rounding errors: cutting the interval doesn't help
    pub floor: bool,
}

/// Half of b - a, also where b - a overflows.
pub(crate) fn half_length(a: f64, b: f64) -> f64 {
    let d = b - a;
    if d.is_finite() {
        0.5 * d
    } else {
        0.5 * b - 0.5 * a
    }
}

/// The middle, also where a + b overflows.
pub(crate) fn middle(a: f64, b: f64) -> f64 {
    let s = a + b;
    if s.is_finite() {
        0.5 * s
    } else {
        0.5 * a + 0.5 * b
    }
}

// dqk15w's table has fewer digits than dqk15's; both are kept as they are, so that the bits agree
const XGK: [f64; 8] = [
    0.9914553711208126,
    0.9491079123427585,
    0.8648644233597691,
    0.7415311855993944,
    0.5860872354676911,
    0.4058451513773972,
    0.2077849550078985,
    0.0,
];
const WGK: [f64; 8] = [
    0.02293532201052922,
    0.06309209262997855,
    0.1047900103222502,
    0.1406532597155259,
    0.1690047266392679,
    0.1903505780647854,
    0.2044329400752989,
    0.2094821410847278,
];
const WG: [f64; 4] = [
    0.1294849661688697,
    0.2797053914892767,
    0.3818300505051189,
    0.4179591836734694,
];

/// Gauss-Kronrod with 15 points for f w. `w(x, d)`: the weight at x = centre + d. `root`: the square root of the factor of
/// the sums, if that isn't half the length.
fn gk15w<E>(f: &mut impl FnMut(f64) -> Result<f64, E>, w: impl Fn(f64, f64) -> f64, a: f64, b: f64, root: Option<f64>) -> Result<Local, E> {
    let (centre, half) = (middle(a, b), half_length(a, b));
    // (0 stays 0 when root is infinite)
    let scale = |x: f64| match root {
        None => x * half,
        Some(root) => if x == 0.0 { x } else { x * root * root },
    };
    let fc = f(centre)? * w(centre, 0.0);
    let (mut v1, mut v2) = ([0.0; 7], [0.0; 7]);
    let mut resg = WG[3] * fc;
    let mut resk = WGK[7] * fc;
    let mut resabs = resk.abs();
    for j in [1, 3, 5, 0, 2, 4, 6] {
        let d = half * XGK[j];
        let (x1, x2) = (centre - d, centre + d);
        let f1 = f(x1)? * w(x1, -d);
        let f2 = f(x2)? * w(x2, d);
        (v1[j], v2[j]) = (f1, f2);
        if j % 2 == 1 {
            resg += WG[j / 2] * (f1 + f2);
        }
        resk += WGK[j] * (f1 + f2);
        resabs += WGK[j] * (f1.abs() + f2.abs());
    }
    let mean = resk * 0.5;
    let mut resasc = WGK[7] * (fc - mean).abs();
    for j in 0..7 {
        resasc += WGK[j] * ((v1[j] - mean).abs() + (v2[j] - mean).abs());
    }
    (resabs, resasc) = (scale(resabs), scale(resasc));
    let mut abserr = scale(resk - resg).abs();
    if resasc != 0.0 && abserr != 0.0 {
        abserr = resasc * f64::min(1.0, pow(200.0 * abserr / resasc, 1.5));
    }
    if resabs > f64::MIN_POSITIVE / (50.0 * f64::EPSILON) {
        abserr = f64::max(f64::EPSILON * 50.0 * resabs, abserr);
    }
    Ok(Local { value: scale(resk), abserr, resabs, resasc, points: 15, floor: false })
}

/// cos(k pi/24), k = 1 .. 11
const X: [f64; 11] = [
    0.991444861373810411144557526928563,
    0.965925826289068286749743199728897,
    0.923879532511286756128183189396788,
    0.866025403784438646763723170752936,
    0.793353340291235164579776961501299,
    0.707106781186547524400844362104849,
    0.608761429008720639416097542898164,
    0.500000000000000000000000000000000,
    0.382683432365089771728459984030399,
    0.258819045102520762348898837624048,
    0.130526192220051591548406227895489,
];

/// The coefficients of the Chebyshev sums of degree 12 and 24 that interpolate g at centre + half cos(k pi/12) and
/// centre + half cos(k pi/24). `g(x, u)` is called with x = centre + u.
fn chebyshev<E>(mut g: impl FnMut(f64, f64) -> Result<f64, E>, centre: f64, half: f64) -> Result<([f64; 13], [f64; 25]), E> {
    let mut f = [0.0; 25];
    f[0] = 0.5 * g(centre + half, half)?;
    f[12] = g(centre, 0.0)?;
    f[24] = 0.5 * g(centre - half, -half)?;
    for i in 1..12 {
        let u = half * X[i - 1];
        f[i] = g(centre + u, u)?;
        f[24 - i] = g(centre - u, -u)?;
    }
    let x = &X;
    let mut c12 = [0.0; 13];
    let mut c24 = [0.0; 25];
    let mut v = [0.0; 12];
    // splits into the odd part v and the even part f, of the first n values
    let fold = |f: &mut [f64; 25], v: &mut [f64; 12], n: usize| {
        for i in 0..n {
            let j = 2 * n - i;
            (v[i], f[i]) = (f[i] - f[j], f[i] + f[j]);
        }
    };
    // a coefficient of degree 12 and what the additional nodes contribute to degree 24
    let put = |c12: &[f64; 13], c24: &mut [f64; 25], k: usize, more: f64| {
        c24[k] = c12[k] + more;
        c24[24 - k] = c12[k] - more;
    };
    fold(&mut f, &mut v, 12);
    let (p, q) = (v[0] - v[8], x[5] * (v[2] - v[6] - v[10]));
    (c12[3], c12[9]) = (p + q, p - q);
    let (p, q) = (v[1] - v[7] - v[9], v[3] - v[5] - v[11]);
    put(&c12, &mut c24, 3, x[2] * p + x[8] * q);
    put(&c12, &mut c24, 9, x[8] * p - x[2] * q);
    let (p1, p2, p3) = (x[3] * v[4], x[7] * v[8], x[5] * v[6]);
    let (p, q) = (v[0] + p1 + p2, x[1] * v[2] + p3 + x[9] * v[10]);
    (c12[1], c12[11]) = (p + q, p - q);
    put(&c12, &mut c24, 1, x[0] * v[1] + x[2] * v[3] + x[4] * v[5] + x[6] * v[7] + x[8] * v[9] + x[10] * v[11]);
    put(&c12, &mut c24, 11, x[10] * v[1] - x[8] * v[3] + x[6] * v[5] - x[4] * v[7] + x[2] * v[9] - x[0] * v[11]);
    let (p, q) = (v[0] - p1 + p2, x[9] * v[2] - p3 + x[1] * v[10]);
    (c12[5], c12[7]) = (p + q, p - q);
    put(&c12, &mut c24, 5, x[4] * v[1] - x[8] * v[3] - x[0] * v[5] - x[10] * v[7] + x[2] * v[9] + x[6] * v[11]);
    put(&c12, &mut c24, 7, x[6] * v[1] - x[2] * v[3] - x[10] * v[5] + x[0] * v[7] - x[8] * v[9] - x[4] * v[11]);
    fold(&mut f, &mut v, 6);
    let (p, q) = (v[0] + x[7] * v[4], x[3] * v[2]);
    (c12[2], c12[10]) = (p + q, p - q);
    c12[6] = v[0] - v[4];
    put(&c12, &mut c24, 2, x[1] * v[1] + x[5] * v[3] + x[9] * v[5]);
    put(&c12, &mut c24, 6, x[5] * (v[1] - v[3] - v[5]));
    put(&c12, &mut c24, 10, x[9] * v[1] - x[5] * v[3] + x[1] * v[5]);
    fold(&mut f, &mut v, 3);
    c12[4] = v[0] + x[7] * v[2];
    c12[8] = f[0] - x[7] * f[2];
    put(&c12, &mut c24, 4, x[3] * v[1]);
    put(&c12, &mut c24, 8, x[7] * f[1] - f[3]);
    c12[0] = f[0] + f[2];
    put(&c12, &mut c24, 0, f[1] + f[3]);
    c12[12] = v[0] - v[2];
    c24[12] = c12[12];
    for (c, scale) in [(&mut c12[..], 1.0 / 6.0), (&mut c24[..], 1.0 / 12.0)] {
        let n = c.len() - 1;
        c[1..n].iter_mut().for_each(|v| *v *= scale);
        c[0] *= 0.5 * scale;
        c[n] *= 0.5 * scale;
    }
    Ok((c12, c24))
}

fn dot(c: &[f64], m: &[f64; 25]) -> f64 {
    c.iter().zip(m).fold(0.0, |s, (c, m)| s + c * m)
}

// ---- cos and sin

/// An angle omega x as a sum of two doubles.
#[derive(Clone, Copy, PartialEq)]
struct Angle(f64, f64);

impl Angle {
    /// omega (x + dx)
    fn new(omega: f64, x: f64, dx: f64) -> Self {
        let hi = omega * x;
        Angle(hi, omega.mul_add(x, -hi) + omega * dx)
    }

    fn sin_cos(self) -> (f64, f64) {
        let (s, c) = (self.0.sin(), self.0.cos());
        if self.1 == 0.0 {
            return (s, c);
        }
        let (ds, dc) = (self.1.sin(), self.1.cos());
        (s * dc + c * ds, c * dc - s * ds)
    }
}

/// The error of the double s = a + b (Knuth's two-sum).
fn sum_error(a: f64, b: f64, s: f64) -> f64 {
    let t = s - a;
    (a - (s - t)) + (b - t)
}

/// Above this |omega x| the angles are made with their rounding errors.
const LARGE_PHASE: f64 = 1024.0;
/// 2^-44: a Chebyshev series whose coefficients from the 13th on add up to less than this part of all is resolved.
const RESOLVED: f64 = 256.0 * f64::EPSILON;

struct Level {
    /// omega times half the length
    p: Angle,
    m: [f64; 25],
}

pub(crate) struct Oscillatory {
    omega: f64,
    sine: bool,
    levels: Vec<Level>,
}

impl Oscillatory {
    /// omega >= 0
    pub fn new(omega: f64, sine: bool) -> Self {
        Oscillatory { omega, sine, levels: vec![] }
    }

    pub fn omega(&self) -> f64 {
        self.omega
    }

    pub fn moments<E>(self) -> Result<Vec<[f64; 25]>, crate::Error<E>> {
        let mut v = Vec::new();
        v.try_reserve_exact(self.levels.len()).map_err(|_| crate::Error::Memory)?;
        v.extend(self.levels.iter().map(|l| l.m));
        Ok(v)
    }

    /// dqc25f. `level`: how often the first interval was halved to make this one.
    pub fn apply<E>(&mut self, f: &mut impl FnMut(f64) -> Result<f64, E>, a: f64, b: f64, level: usize) -> Result<Local, crate::Error<E>> {
        let (omega, sine) = (self.omega, self.sine);
        let (centre, half) = (middle(a, b), half_length(a, b));
        let large = omega * f64::max(a.abs(), b.abs()) > LARGE_PHASE;
        let (at, p) = if large {
            let (s, d) = (a + b, b - a);
            // (an overflow here has omega so small that the errors don't matter)
            let error = |x: f64, y: f64, s: f64| if s.is_finite() { 0.5 * sum_error(x, y, s) } else { 0.0 };
            (Angle::new(omega, centre, error(a, b, s)), Angle::new(omega, half, error(b, -a, d)))
        } else {
            (Angle(centre * omega, 0.0), Angle(omega * half, 0.0))
        };
        if p.0 <= 2.0 {
            let (s, c) = at.sin_cos();
            let w = |x: f64, d: f64| {
                if large {
                    let (sd, cd) = (omega * d).sin_cos();
                    if sine {
                        s * cd + c * sd
                    } else {
                        c * cd - s * sd
                    }
                } else if sine {
                    (omega * x).sin()
                } else {
                    (omega * x).cos()
                }
            };
            return gk15w(f, w, a, b, None).map_err(crate::Error::Integrand);
        }
        let known = self.levels.get(level).filter(|l| !large || l.p == p).map(|l| l.m);
        let m = match known {
            Some(m) => m,
            None => {
                let m = trig_moments(p.0, p.1);
                if self.levels.len() == level {
                    self.levels.try_reserve(1).map_err(|_| crate::Error::Memory)?;
                    self.levels.push(Level { p, m });
                }
                m
            }
        };
        let (low, high) = chebyshev(|x, _| f(x), centre, half).map_err(crate::Error::Integrand)?;
        let mut c12 = low[12] * m[12];
        let mut s12 = 0.0;
        for k in (0..12).step_by(2).rev() {
            c12 += low[k] * m[k];
            s12 += low[k + 1] * m[k + 1];
        }
        let mut c24 = high[24] * m[24];
        let mut s24 = 0.0;
        let mut size = high[24].abs();
        for k in (0..24).step_by(2).rev() {
            c24 += high[k] * m[k];
            s24 += high[k + 1] * m[k + 1];
            size = size + high[k].abs() + high[k + 1].abs();
        }
        let (ec, es) = ((c24 - c12).abs(), (s24 - s12).abs());
        let (s, c) = at.sin_cos();
        let (c, s) = (half * c, half * s);
        let (value, mut abserr) = if sine {
            (c * s24 + s * c24, (c * es).abs() + (s * ec).abs())
        } else {
            (c * c24 - s * s24, (c * ec).abs() + (s * es).abs())
        };
        if p.0 > LARGE_PHASE {
            // all moments are nearly the same now, and c24 - c12 sees f at the ends only. What f has beyond degree 12 inside
            // counts in full, unless it is rounding errors
            let tail: f64 = high[13..].iter().map(|v| v.abs()).sum();
            if !(tail <= RESOLVED * size) {
                abserr = f64::max(abserr, 2.0 * half * tail);
            }
        }
        Ok(Local { value, abserr, resabs: size * half.abs(), resasc: f64::MAX, points: 25, floor: false })
    }
}

/// Integrals over [-1, 1] of T_k(x) cos(px) (k even) or sin(px) (k odd), for the angle p + dp, p > 2.
pub(crate) fn trig_moments(p: f64, dp: f64) -> [f64; 25] {
    let p2 = p * p;
    let (s, c) = Angle(p, dp).sin_cos();
    let mut even = [0.0; 38];
    even[0] = 2.0 * s / p;
    even[1] = (8.0 * c + (p2 + p2 - 8.0) * s / p) / p2;
    even[2] = (32.0 * (p2 - 12.0) * c + (2.0 * ((p2 - 80.0) * p2 + 192.0) * s) / p) / (p2 * p2);
    recur(&mut even, 3, 6.0, -8.0 * c, 24.0 * p * s, p);
    let mut odd = [0.0; 38];
    odd[0] = 2.0 * (s - p * c) / p2;
    odd[1] = (18.0 - 48.0 / p2) * s / p2 + (-2.0 + 48.0 / p2) * c / p;
    recur(&mut odd, 2, 5.0, -8.0 * s, -24.0 * p * c, p);
    let mut m = [0.0; 25];
    for (k, m) in m.iter_mut().enumerate() {
        *m = if k % 2 == 0 { even[k / 2] } else { odd[k / 2] };
    }
    m
}

/// Fills v[at..13], v[at] of degree `n`, by the recurrence with the right-hand side `add + (n^2 - 4) * ac`. Up to the
/// degree p + 1 it runs forwards; there it is stable. The rest solves a tridiagonal system whose 26th value is taken as 0:
/// its rows are diagonally dominant, so no pivot vanishes, and what is wrong with the last value dies out on the way.
/// (QUADPACK starts the system at once for p <= 24. The decaying solution of the recurrence can vanish there, and the
/// matrix is singular then, for instance near p = 13.0152007.)
fn recur(v: &mut [f64; 38], mut at: usize, mut n: f64, ac: f64, add: f64, p: f64) {
    let p2 = p * p;
    // the row of degree n: below * v(n - 2) + diagonal * v(n) + above * v(n + 2) = right
    let row = |n: f64| {
        let n2 = n * n;
        let diagonal = -2.0 * (n2 - 4.0) * (p2 + 2.0 - n2 - n2);
        ((n + 1.0) * (n + 2.0) * p2, diagonal, (n - 1.0) * (n - 2.0) * p2, add + (n2 - 4.0) * ac)
    };
    while at < 13 && n < p + 1.0 {
        let (below, diagonal, above, right) = row(n - 2.0);
        v[at] = (right - diagonal * v[at - 1] - below * v[at - 2]) / above;
        at += 1;
        n += 2.0;
    }
    if at == 13 {
        return;
    }
    // elimination: v(n) = known - ratio[i] * v(n + 2)
    let mut ratio = [0.0; 25];
    let (mut known, mut last) = (v[at - 1], 0.0);
    for i in 0..25 {
        let (below, diagonal, above, right) = row(n);
        let pivot = diagonal - below * last;
        known = (right - below * known) / pivot;
        last = above / pivot;
        ratio[i] = last;
        v[at + i] = known;
        n += 2.0;
    }
    for i in (0..24).rev() {
        v[at + i] -= ratio[i] * v[at + i + 1];
    }
}

// ---- 1/(x - c)

/// dqc25c on [a, b], a < b.
pub(crate) fn cauchy<E>(f: &mut impl FnMut(f64) -> Result<f64, E>, a: f64, b: f64, c: f64) -> Result<Local, E> {
    let length = b - a;
    let mut cc = (2.0 * c - b - a) / length;
    if !(length.is_finite() && (2.0 * c - b - a).is_finite()) {
        cc = (0.5 * c - 0.25 * b - 0.25 * a) / (0.25 * b - 0.25 * a);
    }
    if cc.abs() >= 1.1 {
        return gk15w(f, |x, _| 1.0 / (x - c), a, b, None);
    }
    let (low, high) = chebyshev(|x, _| f(x), middle(a, b), half_length(a, b))?;
    // near an end 1 - |cc| has lost digits, or is 0; the distances haven't
    let q = if cc.abs() > 0.875 { (b - c) / (c - a) } else { (1.0 - cc) / (1.0 + cc) };
    let mut m0 = log(q.abs());
    let mut m1 = 2.0 + cc * m0;
    let mut r12 = low[0] * m0 + low[1] * m1;
    let mut r24 = high[0] * m0 + high[1] * m1;
    for k in 2..25 {
        let mut m2 = 2.0 * cc * m1 - m0;
        if k % 2 == 1 {
            let n = (k - 1) as f64;
            m2 -= 4.0 / (n * n - 1.0);
        }
        if k < 13 {
            r12 += low[k] * m2;
        }
        r24 += high[k] * m2;
        (m0, m1) = (m1, m2);
    }
    Ok(Local { value: r24, abserr: (r24 - r12).abs(), resabs: 0.0, resasc: f64::MAX, points: 25, floor: false })
}

// ---- (x - a)^alpha (b - x)^beta

/// Integrals of T_k(x) (1 + x)^alpha, and of the same times log((1 + x)/2); `scale` stands for 2^(alpha + 1).
pub(crate) fn algebraic_moments(alpha: f64, scale: f64) -> ([f64; 25], [f64; 25]) {
    let (a1, a2) = (alpha + 1.0, alpha + 2.0);
    let (mut r, mut g) = ([0.0; 25], [0.0; 25]);
    r[0] = scale / a1;
    r[1] = r[0] * alpha / a2;
    for k in 2..25 {
        let n = k as f64;
        r[k] = -(scale + n * (n - a2) * r[k - 1]) / ((n - 1.0) * (n + a1));
    }
    g[0] = -r[0] / a1;
    g[1] = -(scale + scale) / (a2 * a2) - g[0];
    for k in 2..25 {
        let n = k as f64;
        g[k] = -(n * (n - a2) * g[k - 1] - n * r[k - 1] + (n - 1.0) * r[k]) / ((n - 1.0) * (n + a1));
    }
    (r, g)
}

/// One end of the range: its exponent, whether its logarithm is in the weight, its moments.
struct End {
    exponent: f64,
    log: bool,
    r: [f64; 25],
    g: [f64; 25],
}

/// Above this (x - a)^alpha isn't treated as a singularity, and the rounding errors of the nodes count. (2^(alpha + 1), a
/// factor of the moments, overflows from 1023 on.)
const LARGE_EXPONENT: f64 = 100.0;
/// 2^-40: rounding errors above this part of the value of a rule for (x - a)^alpha are reported.
const CANCELLED: f64 = 4096.0 * f64::EPSILON;
/// The pieces at the peak of the weight are at most this many times as long as the peak is wide.
const PEAK_PIECE: f64 = 32.0;

/// Neither 0, subnormal, infinite nor NaN.
fn normal(x: f64) -> bool {
    x.is_normal()
}

/// x e^t, also where e^t alone is too large or too small.
fn times_exp(x: f64, t: f64) -> f64 {
    if x == 0.0 {
        return x;
    }
    let root = pow(std::f64::consts::E, 0.5 * t);
    x * root * root
}

impl End {
    fn new(exponent: f64, log: bool, upper: bool) -> Self {
        // (not used for a large exponent)
        let (mut r, mut g) = algebraic_moments(exponent, pow(2.0, f64::min(exponent, LARGE_EXPONENT) + 1.0));
        if upper {
            // T_k(-x) = -T_k(x) for odd k
            for k in (1..25).step_by(2) {
                (r[k], g[k]) = (-r[k], -g[k]);
            }
        }
        End { exponent, log, r, g }
    }

    fn singular(&self) -> bool {
        (self.exponent != 0.0 || self.log) && self.exponent <= LARGE_EXPONENT
    }

    fn weight(&self, distance: f64) -> f64 {
        pow(distance, self.exponent)
    }
}

pub(crate) struct Algebraic {
    pub a: f64,
    pub b: f64,
    lower: End,
    upper: End,
    /// where (x - a)^alpha (b - x)^beta has its peak (negative exponents count as 0), and its width as a part of b - a
    peak: f64,
    width: f64,
}

impl Algebraic {
    /// a < b
    pub fn new(a: f64, b: f64, alpha: f64, beta: f64, log: Log) -> Self {
        let lower = End::new(alpha, matches!(log, Log::Lower | Log::Both), false);
        let upper = End::new(beta, matches!(log, Log::Upper | Log::Both), true);
        let (p, q) = (f64::max(alpha, 0.0), f64::max(beta, 0.0));
        // p/(p + q) and q/(p + q), each with all its digits
        let part = |p: f64, q: f64| if p >= q { 1.0 / (1.0 + q / p) } else { p / q / (1.0 + p / q) };
        let peak = if p == 0.0 && q == 0.0 { middle(a, b) } else { (a * part(q, p) + b * part(p, q)).clamp(a, b) };
        // the standard deviation of the beta distribution with this density (0 where the sum overflows)
        let n = p + q + 2.0;
        let width = ((p + 1.0) / n * ((q + 1.0) / n) / (n + 1.0)).sqrt();
        Algebraic { a, b, lower, upper, peak, width }
    }

    /// The piece [l, r] meets the peak of the weight and is so long that the nodes of a rule can miss it.
    pub fn hides_peak(&self, l: f64, r: f64) -> bool {
        let half = self.width * half_length(self.a, self.b);
        half_length(l, r) > PEAK_PIECE * half && l <= self.peak + 16.0 * half && r >= self.peak - 16.0 * half
    }

    /// The relative error that the weight has from the rounding of the nodes x in [l, r] and of x - a = u and b - x = v;
    /// 0 without a large exponent.
    fn blur(&self, l: f64, r: f64, u: f64, v: f64) -> f64 {
        let size = f64::max(l.abs(), r.abs());
        let part = |e: &End, distance: f64| if e.exponent > LARGE_EXPONENT { e.exponent * f64::max(1.0, size / distance) } else { 0.0 };
        f64::EPSILON * (part(&self.lower, u) + part(&self.upper, v))
    }

    /// The Kronrod rule for a piece that touches no singular end.
    fn inner<E>(&self, f: &mut impl FnMut(f64) -> Result<f64, E>, l: f64, r: f64) -> Result<Local, E> {
        let (lower, upper) = (&self.lower, &self.upper);
        let logs = |mut w: f64, u: f64, v: f64| {
            if lower.log {
                w *= log(u);
            }
            if upper.log {
                w *= log(v);
            }
            w
        };
        // the place where the powers are largest, and whether they can be multiplied as they are
        let top = self.peak.clamp(l, r);
        let (u, v) = (top - self.a, self.b - top);
        let (p, q) = (lower.weight(u), upper.weight(v));
        let end = |e: &End, near: f64, far: f64| e.weight(if e.exponent > 0.0 { far } else { near }).is_finite();
        let plain = normal(p) && normal(q) && normal(p * q) && end(lower, l - self.a, r - self.a) && end(upper, self.b - r, self.b - l);
        let mut local = if plain {
            gk15w(f, |x, _| logs(lower.weight(x - self.a) * upper.weight(self.b - x), x - self.a, self.b - x), l, r, None)?
        } else {
            // relative to the largest value
            let part = |e: &End, x: f64, top: f64| if e.exponent == 0.0 { 0.0 } else { e.exponent * log(x / top) };
            let w = |x: f64, _: f64| {
                let (x, y) = (x - self.a, self.b - x);
                logs(pow(std::f64::consts::E, part(lower, x, u) + part(upper, y, v)), x, y)
            };
            let t = part(lower, u, 1.0) + part(upper, v, 1.0) + log(half_length(l, r));
            gk15w(f, w, l, r, Some(pow(std::f64::consts::E, 0.5 * t)))?
        };
        let rounding = self.blur(l, r, u, v) * local.resabs;
        if rounding > local.abserr {
            (local.abserr, local.floor) = (rounding, true);
        }
        Ok(local)
    }

    /// dqc25s on [l, r].
    pub fn apply<E>(&self, f: &mut impl FnMut(f64) -> Result<f64, E>, l: f64, r: f64) -> Result<Local, E> {
        let (centre, half) = (middle(l, r), half_length(l, r));
        // `end` is that of the moments; the weight of the other one is a factor of the integrand
        let (end, other, fix, sign) = if l == self.a && self.lower.singular() {
            (&self.lower, &self.upper, self.b - centre, -1.0)
        } else if r == self.b && self.upper.singular() {
            (&self.upper, &self.lower, centre - self.a, 1.0)
        } else {
            return self.inner(f, l, r);
        };
        let factor = pow(half, end.exponent + 1.0);
        let whole = self.b - self.a;
        // if one of the powers isn't a normal number their product still can be one: then the other weight is taken relative
        // to its value at `end`, and both factors are multiplied in at once
        // (the moments, at most a few times the first one, are multiplied in before `factor`)
        let far = other.weight(whole);
        let plain = normal(factor) && normal(far) && normal(64.0 * far * end.r[0].abs().max(1.0)) || !whole.is_finite();
        let g = |x: f64, u: f64| {
            let distance = fix + sign * u;
            let v = f(x)? * other.weight(if plain { distance } else { distance / whole });
            Ok(if other.log { v * log(distance) } else { v })
        };
        let (low, high) = chebyshev(g, centre, half)?;
        let mut value = dot(&high, &end.r);
        let mut error = (value - dot(&low, &end.r)).abs();
        // the first moments are the largest
        let mut largest = end.r[0].abs();
        if end.log {
            let d = log(r - l);
            let more = dot(&high, &end.g);
            error = ((value - dot(&low, &end.r)) * d).abs() + (more - dot(&low, &end.g)).abs();
            value = value * d + more;
            largest = (end.r[0] * d).abs() + end.g[0].abs();
        }
        // near exponent -1 the moments are huge and can cancel: then the rounding errors are what counts
        let sum = largest * high.iter().map(|v| v.abs()).sum::<f64>();
        let rounding = f64::max(4.0 * f64::EPSILON, self.blur(l, r, r - self.a, self.b - l)) * sum;
        let floor = rounding > CANCELLED * value.abs() && rounding > error;
        if floor {
            error = rounding;
        }
        (value, error) = if plain {
            (value * factor, error * factor)
        } else {
            let t = (end.exponent + 1.0) * log(half) + other.exponent * log(whole);
            (times_exp(value, t), times_exp(error, t))
        };
        Ok(Local { value, abserr: error, resabs: 0.0, resasc: f64::MAX, points: 25, floor })
    }
}
