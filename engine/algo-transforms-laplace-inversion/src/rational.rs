//! Inverse transform of rational F by partial fractions in double-double arithmetic. See SPEC.md, method 7.

use crate::dd::{Cdd, Dd, DD_EPS};
use crate::{c64, split_delay, Error, Inversion, Options, Status, C64};

/// One pole with the coefficients A_1..A_m of 1/(s-p)..1/(s-p)^m.
#[derive(Debug, Clone, PartialEq)]
pub struct Pole {
    pub location: C64,
    pub multiplicity: usize,
    pub coefficients: Vec<C64>,
}

/// A rational transform in partial fractions.
#[derive(Debug, Clone)]
pub struct Rational {
    pub poles: Vec<Pole>,
    /// Coefficients of the polynomial part: entry k multiplies s^k, the k-th derivative of the delta at 0.
    pub impulses: Vec<C64>,
    /// Two distinct poles are closer than 1e-3 times the largest modulus of a pole.
    pub clustered: bool,
    parts: Parts,
    /// First order effect of what the rounded poles leave of the given denominator.
    correction: Option<Parts>,
}

/// Partial fractions in x = s / 2^e: f(t) = 2^out sum c_ij (2^e t)^(j-1)/(j-1)! exp(q_i 2^e t).
#[derive(Debug, Clone)]
struct Parts {
    e: i64,
    out: i64,
    terms: Vec<Term>,
}
#[derive(Debug, Clone)]
struct Term {
    q: Cdd,
    c: Vec<Cdd>,
    /// error of each c, first order
    err: Vec<f64>,
}

/// Poles are scaled to |q| <= 1, so a product of `degree` differences of them is at least 2^-degree of what it could be; below
/// about 2^-963 a double-double loses its second half.
const MAX_DEGREE: usize = 960;

/// The caller's request to stop, asked for about every 10 ms of arithmetic.
struct Stop<'a> {
    cancel: Option<&'a dyn Fn() -> bool>,
    work: usize,
}

impl Stop<'_> {
    /// Counts `n` complex operations.
    fn after(&mut self, n: usize) -> Result<(), Error> {
        self.work += n;
        if self.work < 1 << 16 {
            return Ok(());
        }
        self.work = 0;
        match self.cancel {
            Some(c) if c() => Err(Error::Cancelled),
            _ => Ok(()),
        }
    }
}

/// x 2^e without a spurious overflow in between.
fn ldexp(mut x: f64, mut e: i64) -> f64 {
    while e > 1000 && x != 0.0 && x.is_finite() {
        x *= 2f64.powi(1000);
        e -= 1000;
    }
    while e < -1000 && x != 0.0 {
        x *= 2f64.powi(-1000);
        e += 1000;
    }
    if x == 0.0 || !x.is_finite() {
        return x;
    }
    x * 2f64.powi(e as i32)
}
fn ldexp_dd(z: Cdd, e: i64) -> Cdd {
    let f = |d: Dd| Dd { hi: ldexp(d.hi, e), lo: ldexp(d.lo, e) };
    Cdd { re: f(z.re), im: f(z.im) }
}
fn ldexp_c(z: C64, e: i64) -> C64 {
    c64(ldexp(z.re, e), ldexp(z.im, e))
}
/// The e with 2^(e-1) <= |x| < 2^e, up to rounding of the logarithm; None for 0.
fn exponent(x: f64) -> Option<i64> {
    if x == 0.0 {
        None
    } else {
        Some(x.log2().floor() as i64 + 1)
    }
}
fn big(z: C64) -> f64 {
    z.re.abs().max(z.im.abs())
}

/// Coefficients c_k 2^(ke) / 2^top with the largest near 1; also top.
fn scaled(c: &[C64], e: i64) -> (Vec<Cdd>, i64) {
    let top = c.iter().enumerate().filter_map(|(k, &z)| exponent(big(z)).map(|x| x + k as i64 * e)).max().unwrap_or(0);
    (c.iter().enumerate().map(|(k, &z)| ldexp_dd(Cdd::from(z), k as i64 * e - top)).collect(), top)
}

/// Below about 1e-290 doubles lose digits, and then dd numbers lose their second half: each operation may be off by about
/// 1e-300. In units of DD_EPS, so that it can stand among the sizes from which errors are computed.
const UNDERFLOW: f64 = 1e-300 / DD_EPS;

/// The first m Taylor coefficients of a polynomial at q, and the same with absolute values (and what may have underflowed).
fn taylor(p: &[Cdd], q: Cdd, m: usize, stop: &mut Stop) -> Result<(Vec<Cdd>, Vec<f64>), Error> {
    let (mut t, mut a) = (vec![Cdd::ZERO; m], vec![0.0; m]);
    let r = q.abs();
    for &c in p.iter().rev() {
        stop.after(m)?;
        for k in (1..m).rev() {
            t[k] = t[k] * q + t[k - 1];
            a[k] = a[k] * r + a[k - 1];
        }
        t[0] = t[0] * q + c;
        a[0] = a[0] * r + c.abs() + UNDERFLOW;
    }
    Ok((t, a))
}

/// Principal parts of p(x) / prod (x - q_i)^(m_i).
fn principal_parts(p: &[Cdd], poles: &[(Cdd, usize)], stop: &mut Stop) -> Result<Vec<Term>, Error> {
    let degree: usize = poles.iter().map(|x| x.1).sum();
    let unit = 8.0 * (p.len() + 2 * degree) as f64 * DD_EPS;
    let mut out = Vec::with_capacity(poles.len());
    for (i, &(q, m)) in poles.iter().enumerate() {
        let (mut g, mut a) = taylor(p, q, m, stop)?;
        for (j, &(r, mj)) in poles.iter().enumerate() {
            if j == i {
                continue;
            }
            let d = q - r;
            let da = d.abs();
            for _ in 0..mj {
                stop.after(m)?;
                // divide by d + x
                for k in 0..m {
                    if k > 0 {
                        g[k] = g[k] - g[k - 1];
                        a[k] += a[k - 1];
                    }
                    g[k] = g[k] / d;
                    a[k] = a[k] / da + UNDERFLOW;
                }
            }
        }
        // A_j is the Taylor coefficient of x^(m-j)
        g.reverse();
        a.reverse();
        out.push(Term { q, c: g, err: a.iter().map(|x| x * unit).collect() });
    }
    Ok(out)
}

/// prod (x - q_i)^(m_i), ascending, monic.
fn expand(poles: &[(Cdd, usize)], stop: &mut Stop) -> Result<Vec<Cdd>, Error> {
    let mut d = vec![Cdd::ONE];
    for &(q, m) in poles {
        for _ in 0..m {
            stop.after(d.len())?;
            d.push(Cdd::ZERO);
            for k in (0..d.len()).rev() {
                let below = if k > 0 { d[k - 1] } else { Cdd::ZERO };
                d[k] = below - d[k] * q;
            }
        }
    }
    Ok(d)
}

/// Quotient of p by the monic d.
fn quotient(p: &[Cdd], d: &[Cdd], stop: &mut Stop) -> Result<Vec<Cdd>, Error> {
    let n = d.len() - 1;
    if p.len() <= n {
        return Ok(Vec::new());
    }
    let mut r = p.to_vec();
    let mut q = vec![Cdd::ZERO; p.len() - n];
    for k in (0..q.len()).rev() {
        stop.after(d.len())?;
        q[k] = r[k + n];
        for (j, &dj) in d.iter().enumerate() {
            r[k + j] = r[k + j] - q[k] * dj;
        }
    }
    Ok(q)
}

fn multiply(a: &[Cdd], b: &[Cdd], stop: &mut Stop) -> Result<Vec<Cdd>, Error> {
    let mut out = vec![Cdd::ZERO; a.len() + b.len() - 1];
    for (i, &x) in a.iter().enumerate() {
        stop.after(b.len())?;
        for (j, &y) in b.iter().enumerate() {
            out[i + j] = out[i + j] + x * y;
        }
    }
    Ok(out)
}

fn trimmed(c: &[C64]) -> &[C64] {
    let n = c.iter().rposition(|z| *z != C64::ZERO).map_or(0, |k| k + 1);
    &c[..n]
}

fn check_coefficients(c: &[C64]) -> Result<&[C64], Error> {
    if c.iter().any(|z| !z.is_finite()) {
        return Err(Error::BadParameter("coefficients must be finite"));
    }
    Ok(trimmed(c))
}

impl Parts {
    /// The value and its error estimate.
    fn eval(&self, t: f64) -> (Cdd, f64) {
        let tau = ldexp(t, self.e);
        let (mut s, mut err) = (Cdd::ZERO, 0.0);
        let mut size = 0.0;
        for term in &self.terms {
            let m = term.c.len();
            // t^(j-1) e^(qt) = (t u)^(j-1) u^(m-j), u = e^(qt/(m-1)): no needless 0 * inf
            let split = (m - 1).max(1) as f64;
            let arg = term.q.scale(Dd::new(tau));
            let u = Cdd { re: arg.re / Dd::new(split), im: arg.im / Dd::new(split) }.exp();
            // relative error of e^(qt); past 1e15 the angle is only a double
            let wobble = if arg.im.hi.abs() > 1e15 * split { 1.0 } else { DD_EPS * (32.0 * m as f64 + 8.0 * arg.abs()) };
            let mut tail = vec![Cdd::ONE; m + 1];
            for k in 1..=m {
                tail[k] = tail[k - 1] * u;
            }
            let (mut p, mut ln_factorial) = (Cdd::ONE, 0.0);
            for j in 1..=m {
                let factor = p * tail[if m == 1 { 1 } else { m - j }];
                let v = term.c[j - 1] * factor;
                s = s + v;
                size += v.abs();
                err += factor.abs() * term.err[j - 1] + v.abs() * wobble;
                // digits lost to underflow in u, its power and p; where one of them is 0, the true size stands for the error
                let c = term.c[j - 1].abs();
                let least = u.abs().min(tail[if m == 1 { 1 } else { m - j }].abs()).min(p.abs());
                if least == 0.0 {
                    let log = (j - 1) as f64 * tau.ln() - ln_factorial + arg.re.hi;
                    err += c * log.exp();
                } else {
                    err += v.abs() * (1e-322 * m as f64 / least);
                }
                err += c * 1e-322;
                ln_factorial += (j as f64).ln();
                p = p * u.scale(Dd::new(tau) / Dd::new(j as f64));
            }
        }
        err += 8.0 * DD_EPS * self.terms.len() as f64 * size;
        (ldexp_dd(s, self.out), ldexp(err, self.out))
    }
}

/// Values from which `aberth` starts: their radii come from the upper convex hull of (k, ln |d_k|).
fn starts(d: &[Cdd]) -> Vec<Cdd> {
    let n = d.len() - 1;
    let logs: Vec<f64> = d.iter().map(|z| z.abs().ln()).collect();
    let mut hull: Vec<usize> = Vec::new();
    for k in 0..=n {
        if logs[k] == f64::NEG_INFINITY {
            continue;
        }
        while hull.len() >= 2 {
            let (a, b) = (hull[hull.len() - 2], hull[hull.len() - 1]);
            if (logs[b] - logs[a]) * (k - a) as f64 <= (logs[k] - logs[a]) * (b - a) as f64 {
                hull.pop();
            } else {
                break;
            }
        }
        hull.push(k);
    }
    let mut z = Vec::with_capacity(n);
    for w in hull.windows(2) {
        let (a, b) = (w[0], w[1]);
        let r = ((logs[a] - logs[b]) / (b - a) as f64).exp();
        for k in 0..b - a {
            let angle = 2.0 * std::f64::consts::PI * k as f64 / (b - a) as f64 + 0.7 + a as f64;
            z.push(Cdd::from(c64(r * angle.cos(), r * angle.sin())));
        }
    }
    z
}

/// Roots of the monic polynomial d (d[0] != 0), all at once: Aberth's iteration in double-double arithmetic.
/// `near`: values to start from, near the roots and all different; else the iteration chooses its own.
fn aberth(d: &[Cdd], near: Option<Vec<Cdd>>, stop: &mut Stop) -> Result<Vec<Cdd>, Error> {
    let n = d.len() - 1;
    let mut z = near.unwrap_or_else(|| starts(d));
    let mut done = vec![false; n];
    for _ in 0..600 {
        for i in 0..n {
            if done[i] {
                continue;
            }
            let (v, a) = taylor(d, z[i], 2, stop)?;
            if v[0].abs() <= 4.0 * n as f64 * DD_EPS * a[0] {
                done[i] = true;
                continue;
            }
            stop.after(n)?;
            let mut sum = Cdd::ZERO;
            for (j, &zj) in z.iter().enumerate() {
                if j != i {
                    let r = Cdd::ONE / (z[i] - zj);
                    if r.is_finite() {
                        sum = sum + r;
                    }
                }
            }
            let step = Cdd::ONE / (v[1] / v[0] - sum);
            if step.is_finite() {
                z[i] = z[i] - step;
                if step.abs() <= DD_EPS * z[i].abs() {
                    done[i] = true;
                }
            } else {
                // a stationary point: move off it
                z[i] = z[i] * Cdd::from(c64(1.01, 0.013));
            }
        }
        if done.iter().all(|&x| x) {
            break;
        }
    }
    Ok(z)
}

/// Replaces groups of computed roots by one multiple root where d has one to working precision.
fn merge(d: &[Cdd], z: &[Cdd], stop: &mut Stop) -> Result<Vec<(Cdd, usize)>, Error> {
    let n = z.len();
    let mut free = vec![true; n];
    let mut out: Vec<(Cdd, usize)> = Vec::new();
    let mut r = 1.0;
    while r > 1e-17 {
        // single linkage at relative distance r
        let mut seen = free.iter().map(|f| !f).collect::<Vec<bool>>();
        let mut any = false;
        for i in 0..n {
            if seen[i] {
                continue;
            }
            let mut group = vec![i];
            seen[i] = true;
            let mut head = 0;
            while head < group.len() {
                stop.after(n)?;
                let a = z[group[head]];
                for j in 0..n {
                    if !seen[j] && (a - z[j]).abs() <= r * a.abs().max(z[j].abs()) {
                        seen[j] = true;
                        group.push(j);
                    }
                }
                head += 1;
            }
            let m = group.len();
            if m < 2 {
                continue;
            }
            any = true;
            let mut c = group.iter().fold(Cdd::ZERO, |s, &j| s + z[j]).scale(Dd::ONE / Dd::new(m as f64));
            // an m-fold root is a simple root of the derivative of order m-1
            for _ in 0..4 {
                let (v, _) = taylor(d, c, m + 1, stop)?;
                let step = (v[m - 1] / v[m]).scale(Dd::ONE / Dd::new(m as f64));
                if step.is_finite() {
                    c = c - step;
                }
            }
            let (v, a) = taylor(d, c, m, stop)?;
            if v.iter().zip(&a).all(|(v, a)| v.abs() <= 16.0 * n as f64 * DD_EPS * a) {
                for &j in &group {
                    free[j] = false;
                }
                out.push((c, m));
            }
        }
        if !any {
            break; // no two are that near, so none are nearer
        }
        r *= 0.5;
    }
    out.extend((0..n).filter(|&i| free[i]).map(|i| (z[i], 1)));
    Ok(out)
}

impl Rational {
    /// `F(s) = (num[0] + num[1] s + ...) / (lead prod (s - p)^m)`, with poles and multiplicities taken as exact.
    /// The multiplicities add up to at most 960 (`TooLarge` above).
    pub fn from_poles(num: &[C64], lead: C64, poles: &[(C64, usize)]) -> Result<Rational, Error> {
        Rational::from_poles_until(num, lead, poles, None)
    }

    /// `from_poles`, with `cancel` asked about every 10 ms: true gives `Error::Cancelled`.
    pub fn from_poles_until(num: &[C64], lead: C64, poles: &[(C64, usize)], cancel: Option<&dyn Fn() -> bool>) -> Result<Rational, Error> {
        let mut stop = Stop { cancel, work: 0 };
        let num = check_coefficients(num)?;
        if !lead.is_finite() || lead == C64::ZERO {
            return Err(Error::BadParameter("the leading coefficient must be finite and not 0"));
        }
        if poles.len() > MAX_DEGREE || poles.iter().try_fold(0usize, |n, p| n.checked_add(p.1)).is_none_or(|n| n > MAX_DEGREE) {
            return Err(Error::TooLarge("degree"));
        }
        if poles.iter().any(|p| !p.0.is_finite() || p.1 == 0) {
            return Err(Error::BadParameter("poles must be finite, multiplicities at least 1"));
        }
        for (i, p) in poles.iter().enumerate() {
            if poles[..i].iter().any(|q| q.0 == p.0) {
                return Err(Error::BadParameter("a pole is listed twice"));
            }
        }
        let e = poles.iter().filter_map(|p| exponent(big(p.0))).max().unwrap_or(0);
        let q: Vec<(Cdd, usize)> = poles.iter().map(|&(p, m)| (ldexp_dd(Cdd::from(p), -e), m)).collect();
        for (a, b) in poles.iter().zip(&q) {
            // a scaled pole that underflows would be another pole
            if ldexp_c(b.0.to_c64(), e) != a.0 {
                return Err(Error::BadParameter("the poles are too badly scaled"));
            }
        }
        Rational::build(num, lead, q, e, None, &mut stop)
    }

    /// `F(s) = (num[0] + num[1] s + ...) / (den[0] + den[1] s + ...)`; the denominator has degree at most 960.
    pub fn from_coefficients(num: &[C64], den: &[C64]) -> Result<Rational, Error> {
        Rational::from_coefficients_until(num, den, None)
    }

    /// `from_coefficients`, with `cancel` asked about every 10 ms: true gives `Error::Cancelled`.
    pub fn from_coefficients_until(num: &[C64], den: &[C64], cancel: Option<&dyn Fn() -> bool>) -> Result<Rational, Error> {
        Rational::with_starts(num, den, None, cancel)
    }

    /// `from_coefficients_until` for a denominator whose roots are known roughly, each as often as it occurs, as from its companion matrix:
    /// the iteration starts there and needs fewer steps. The same arithmetic, stopping rule and checks; where values can't be used
    /// (too few, equal, not finite) or do not lead to the roots, it starts from its own.
    pub fn from_coefficients_near(num: &[C64], den: &[C64], near: &[C64], cancel: Option<&dyn Fn() -> bool>) -> Result<Rational, Error> {
        match Rational::with_starts(num, den, Some(near), cancel) {
            Err(Error::RootsNotConverged) => Rational::with_starts(num, den, None, cancel),
            r => r,
        }
    }

    fn with_starts(num: &[C64], den: &[C64], near: Option<&[C64]>, cancel: Option<&dyn Fn() -> bool>) -> Result<Rational, Error> {
        let mut stop = Stop { cancel, work: 0 };
        let num = check_coefficients(num)?;
        let den = check_coefficients(den)?;
        let Some(&lead) = den.last() else {
            return Err(Error::BadParameter("the denominator is 0"));
        };
        let n = den.len() - 1;
        if n > MAX_DEGREE {
            return Err(Error::TooLarge("degree"));
        }
        // all roots are below 2 max |d_(n-k)/d_n|^(1/k) (Fujiwara); 2^e is about this maximum
        let l = big(lead).log2();
        let e = (0..n)
            .filter(|&k| den[k] != C64::ZERO)
            .map(|k| (big(den[k]).log2() - l) / (n - k) as f64)
            .fold(f64::NEG_INFINITY, f64::max);
        let e = if e.is_finite() { e.ceil() as i64 } else { 0 };
        let le = exponent(big(lead)).unwrap_or(0);
        let head = ldexp_dd(Cdd::from(lead), -le);
        let mut d = Vec::with_capacity(n + 1);
        for (k, &c) in den.iter().enumerate() {
            let v = ldexp_dd(Cdd::from(c), (k as i64 - n as i64) * e - le) / head;
            if c != C64::ZERO && v.abs() < 1e-250 {
                return Err(Error::BadParameter("the denominator is too badly scaled"));
            }
            d.push(v);
        }
        d[n] = Cdd::ONE;
        let zeros = d.iter().position(|c| *c != Cdd::ZERO).unwrap_or(0);
        let mut q = Vec::new();
        if n > zeros {
            let near = near.map(|z| z.iter().filter(|z| **z != C64::ZERO).map(|&z| ldexp_dd(Cdd::from(z), -e)).collect::<Vec<Cdd>>());
            let near = near.filter(|z| z.len() == n - zeros && z.iter().enumerate().all(|(i, a)| a.is_finite() && !z[..i].contains(a)));
            q = merge(&d[zeros..], &aberth(&d[zeros..], near, &mut stop)?, &mut stop)?;
        }
        if den.iter().all(|c| c.im == 0.0) {
            // rounding dust on real roots of a real polynomial
            for p in q.iter_mut().filter(|p| p.0.im.abs().hi <= 1e-27 * p.0.re.abs().hi) {
                p.0.im = Dd::ZERO;
            }
        }
        if zeros > 0 {
            q.push((Cdd::ZERO, zeros));
        }
        if q.iter().any(|p| !p.0.is_finite()) {
            return Err(Error::RootsNotConverged);
        }
        // 2^e can be far above the largest root; x^256 would underflow at all of them
        let down = q.iter().filter_map(|p| exponent(p.0.abs())).max().unwrap_or(0);
        for p in q.iter_mut() {
            p.0 = ldexp_dd(p.0, -down);
        }
        for (k, c) in d.iter_mut().enumerate() {
            *c = ldexp_dd(*c, (k as i64 - n as i64) * down);
        }
        if q.iter().any(|p| !p.0.is_finite()) || d.iter().any(|c| !c.is_finite()) {
            return Err(Error::BadParameter("the denominator is too badly scaled"));
        }
        Rational::build(num, lead, q, e + down, Some(d), &mut stop)
    }

    fn build(num: &[C64], lead: C64, q: Vec<(Cdd, usize)>, e: i64, den: Option<Vec<Cdd>>, stop: &mut Stop) -> Result<Rational, Error> {
        let degree: usize = q.iter().map(|p| p.1).sum();
        let (mut p, top) = scaled(num, e);
        let le = exponent(big(lead)).unwrap_or(0);
        let head = ldexp_dd(Cdd::from(lead), -le);
        for c in p.iter_mut() {
            *c = *c / head;
        }
        // F = 2^shift p(x) / prod (x - q)^m, x = s/2^e
        let shift = top - le - degree as i64 * e;
        let product = expand(&q, stop)?;
        let mut correction = None;
        if let Some(d) = &den {
            let rest: Vec<Cdd> = d.iter().zip(&product).map(|(&a, &b)| a - b).collect();
            // the size of the coefficients of prod (x + |q|)^m
            let roots: Vec<(Cdd, usize)> = q.iter().map(|x| (Cdd::from(c64(-x.0.abs(), 0.0)), x.1)).collect();
            let size = expand(&roots, stop)?;
            if rest.iter().zip(&size).any(|(r, s)| r.abs() > 1e-12 * s.abs() || !r.is_finite()) {
                return Err(Error::RootsNotConverged);
            }
            if !p.is_empty() && rest.iter().any(|r| *r != Cdd::ZERO) {
                let twice: Vec<(Cdd, usize)> = q.iter().map(|x| (x.0, 2 * x.1)).collect();
                let c = Parts { e, out: shift + e, terms: principal_parts(&multiply(&p, &rest, stop)?, &twice, stop)? };
                correction = Some(c);
            }
        }
        let impulses: Vec<C64> = quotient(&p, den.as_ref().unwrap_or(&product), stop)?
            .iter()
            .enumerate()
            .map(|(k, &c)| ldexp_c(c.to_c64(), shift - k as i64 * e))
            .collect();
        let parts = Parts { e, out: shift + e, terms: principal_parts(&p, &q, stop)? };
        let finite = |x: &Parts| x.terms.iter().all(|t| t.c.iter().all(|c| c.is_finite()) && t.err.iter().all(|c| c.is_finite()));
        let poles: Vec<Pole> = parts
            .terms
            .iter()
            .map(|t| Pole {
                location: ldexp_c(t.q.to_c64(), e),
                multiplicity: t.c.len(),
                coefficients: t.c.iter().enumerate().map(|(j, c)| ldexp_c(c.to_c64(), shift + (j as i64 + 1) * e)).collect(),
            })
            .collect();
        if !finite(&parts)
            || !correction.as_ref().is_none_or(finite)
            || impulses.iter().any(|c| !c.is_finite())
            || poles.iter().any(|p| !p.location.is_finite() || p.coefficients.iter().any(|c| !c.is_finite()))
        {
            return Err(Error::TooLarge("partial fraction coefficients overflow"));
        }
        let largest = q.iter().map(|p| p.0.abs()).fold(0.0, f64::max);
        let clustered = q.iter().enumerate().any(|(i, a)| q[..i].iter().any(|b| (a.0 - b.0).abs() < 1e-3 * largest));
        Ok(Rational { poles, impulses, clustered, parts, correction })
    }

    /// f(t) for t > 0, without the impulses at 0, and an error estimate.
    pub fn eval(&self, t: f64) -> (C64, f64) {
        if !(t >= 0.0 && t.is_finite()) {
            return (c64(f64::NAN, 0.0), f64::INFINITY);
        }
        let (v, mut e) = self.parts.eval(t);
        if let Some(c) = &self.correction {
            let (w, r) = c.eval(t);
            e += w.abs() + r;
        }
        let v = v.to_c64();
        e += f64::EPSILON * v.abs();
        if !v.is_finite() || e.is_nan() {
            return (v, f64::INFINITY);
        }
        (v, e)
    }

    /// F(s) from the partial fractions.
    pub fn transform(&self, s: C64) -> C64 {
        let mut sum = C64::ZERO;
        for p in &self.poles {
            let r = (s - p.location).recip();
            sum += p.coefficients.iter().rev().fold(C64::ZERO, |acc, &a| (acc + a) * r);
        }
        sum + self.impulses.iter().rev().fold(C64::ZERO, |acc, &a| acc * s + a)
    }

    /// `eval` at many times. Of `opts` the delay, the tolerances and the cancel check are used.
    pub fn inversion(&self, times: &[f64], opts: &Options) -> Result<Inversion, Error> {
        opts.validate(times)?;
        let mut out = Inversion::blank(times.len());
        let (ts, at) = split_delay(times, opts, &mut out);
        for (&t, &i) in ts.iter().zip(&at) {
            opts.check_cancel()?;
            let (v, e) = self.eval(t);
            out.set(i, v, e, opts, None);
            if out.status[i] == Status::Unverified {
                out.status[i] = Status::Converged; // all poles are known here
            }
        }
        Ok(out)
    }
}
