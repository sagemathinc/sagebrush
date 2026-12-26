//! Phi(a, b; x) and its logarithm in doubles: which method, and how the parts are put together (SPEC.md, section 4).

use crate::dd::{ldexp, ln_gamma, Dd, PI};
use crate::quad::{prefactor, raised, saddle, saddle_and_p, Contour, Prefactor};
use crate::series::series;
use crate::{arguments, ball, Error};

/// Relative error allowed to the rule and to sums left out.
const TOL: f64 = 1.0 / (1u64 << 57) as f64;
/// The largest s0 for a contour: beyond it the bound (6), a small difference of parts of the size sqrt(s0) that is
/// formed in doubles, would be lost in rounding.
const S0_MAX: f64 = (1u128 << 80) as f64;

/// Phi = e^f c.
struct Value {
    f: Dd,
    c: Dd,
    /// an estimate of the absolute error of f
    err: f64,
}

/// What a method is chosen by.
struct Plan {
    s0: f64,
    p: f64,
    lx: Option<Dd>,
    lax: f64,
    quad: bool,
}

fn plan(a: f64, b: f64, x: f64) -> Plan {
    let lx = if x > 0.0 { Some(Dd::from(x).ln()) } else { None };
    let lax = if a > 0.0 && x > 0.0 { a.ln() + x.ln() } else { f64::NEG_INFINITY };
    let (s0, p) = saddle_and_p(a, b, x);
    let quad = a > 0.0 && x > 0.0 && (a <= 5.0 || s0 >= 2.0 * a * a) && p > 0.004;
    Plan { s0, p, lx, lax, quad }
}

/// One integral; b >= 1.
fn one(a: f64, b: Dd, x: f64, pl: &Plan, tol: f64, cancel: &mut dyn FnMut() -> bool) -> Result<Value, Error> {
    let (s0, _) = saddle(a, b.hi, pl.lax);
    if s0 > S0_MAX {
        return Err(Error::Limit);
    }
    let Prefactor { f0: mut f, contour: k, mut err, .. } = prefactor(a, b, pl.lx, s0);
    if err > 2f64.powi(-60) && b.lo == 0.0 {
        // large parts that cancel: the prefactor from balls
        [f, _, _] = ball::saddle_value(a, b.hi, x, s0).ok_or(Error::Limit)?;
        err = 2f64.powi(-90) * f.hi.abs().max(1.0);
    }
    let i = k.integral(tol, cancel)?;
    Ok(Value { f, c: Dd::from(s0 * i) / crate::dd::dd(PI[0], PI[1]), err })
}

/// Phi by integrals.
fn by_quadrature(a: f64, b: f64, x: f64, pl: &Plan, tol: f64, cancel: &mut dyn FnMut() -> bool) -> Result<Value, Error> {
    if b >= 1.0 {
        return one(a, Dd::from(b), x, pl, tol, cancel);
    }
    // Phi(b) = b Phi(b + 1) + a x Phi(a + b + 1)
    let part = |b: Dd, w: Dd, cancel: &mut dyn FnMut() -> bool| {
        let v = one(a, b, x, pl, tol, cancel)?;
        Ok(Value { f: v.f + w, ..v })
    };
    let u = if b > 0.0 { Some(part(raised(0.0, b), Dd::from(b).ln(), cancel)?) } else { None };
    let v = if a > 0.0 {
        Some(part(raised(a, b), Dd::from(a).ln() + pl.lx.unwrap_or(Dd::from(x)), cancel)?)
    } else {
        None
    };
    match (u, v) {
        (Some(u), Some(v)) => {
            // (by both parts: from 2^63 on the leading ones can tie while the logarithms differ by hundreds)
            let (u, v) = if (u.f.hi, u.f.lo) >= (v.f.hi, v.f.lo) { (u, v) } else { (v, u) };
            let d = v.f - u.f;
            let c = if d.hi < -200.0 {
                u.c
            } else {
                let (m, k) = d.exp_split();
                u.c + v.c * m.scale(k)
            };
            Ok(Value { f: u.f, c, err: u.err + v.err })
        }
        (Some(u), None) | (None, Some(u)) => Ok(u),
        (None, None) => Err(Error::Limit),
    }
}

/// Phi = e^L (1 + r): (L, r, an estimate of the error of L).
fn by_series(
    a: f64,
    b: f64,
    x: f64,
    pl: &Plan,
    tol: f64,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<(Dd, Dd, f64), Error> {
    if a == 0.0 {
        // e^x/Gamma(b)
        let g = ln_gamma(Dd::from(b));
        return Ok((Dd::from(x) - g, Dd::from(0.0), 2f64.powi(-96) * (x + b + 1.0 + g.hi.abs())));
    }
    if pl.p > 2f64.powi(24) {
        return Err(Error::Limit);
    }
    let (l, r, m) = series(a, b, pl.lx, pl.p, tol, cancel)?;
    Ok((l, r, m * 2f64.powi(-96)))
}

/// log Phi by the contour in double-double with f0, P and rho from balls, and an estimate of its error; b >= 1.
fn precise(a: f64, b: f64, x: f64, pl: &Plan, cancel: &mut dyn FnMut() -> bool) -> Result<(Dd, f64), Error> {
    if pl.s0 > S0_MAX {
        return Err(Error::Limit);
    }
    let [f, p, rho] = ball::saddle_value(a, b, x, pl.s0).ok_or(Error::Limit)?;
    let k = Contour { a, b, s0: pl.s0, p: p.hi, rho: rho.hi };
    let (i, err) = k.integral_dd(p, rho, cancel)?;
    let c = i * Dd::from(pl.s0) / crate::dd::dd(PI[0], PI[1]);
    let l = c.ln();
    Ok((f + l, err + 2f64.powi(-98) * (1.0 + f.hi.abs() + l.hi.abs())))
}

fn zero(a: f64, b: f64, x: f64) -> bool {
    b == 0.0 && (a == 0.0 || x == 0.0)
}

/// Phi(a, b; x) = sum_(k>=0) x^k/(k! Gamma(a k + b)) for a, b, x >= 0, as a double. Values above the doubles give
/// infinity, values below them 0.
pub fn wright_bessel(a: f64, b: f64, x: f64, cancel: &mut dyn FnMut() -> bool) -> Result<f64, Error> {
    let (a, b, x) = arguments(a, b, x)?;
    if zero(a, b, x) {
        return Ok(0.0);
    }
    let pl = plan(a, b, x);
    // far outside the doubles? Phi is about e^f where the contour is used, and never much more (SPEC.md, section 4)
    // (in units of 2^12, so that nothing overflows)
    let u = 1.0 / 4096.0;
    let bl = b * u * pl.s0.ln();
    let (f, size) = (pl.s0 * u + pl.p * u - bl, pl.s0 * u + pl.p * u + bl.abs());
    if f < -2.0 - 1e-10 * size {
        return Ok(0.0);
    }
    if (pl.quad || pl.p > 1e6) && f > 2.0 + 1e-10 * size {
        return Ok(f64::INFINITY);
    }
    if pl.quad && pl.p.min(pl.s0) > 2f64.powi(55) {
        // Laplace's estimate is off by less than 2^-57 here, and the contour's nodes would drown in rounding further out
        if let Some(l) = ball::laplace(a, b, x, pl.s0) {
            return Ok(exp(l, Dd::from(1.0)));
        }
    }
    let v = if pl.quad {
        by_quadrature(a, b, x, &pl, TOL, cancel)
    } else {
        by_series(a, b, x, &pl, TOL, cancel).map(|(f, r, err)| Value { f, c: r + Dd::from(1.0), err })
    };
    let v = match v {
        Ok(v) if v.err <= 2f64.powi(-60) || v.f.hi < -3000.0 => v,
        Ok(_) | Err(Error::Limit) => return ball::wright_bessel_f64(a, b, x, cancel),
        Err(e) => return Err(e),
    };
    Ok(exp(v.f, v.c))
}

/// e^f c as a double, for a moderate c.
fn exp(f: Dd, c: Dd) -> f64 {
    if f.hi > 3000.0 {
        return f64::INFINITY;
    }
    if f.hi < -3000.0 {
        return 0.0;
    }
    let (m, k) = f.exp_split();
    ldexp((m * c).hi, k)
}

/// log Phi(a, b; x); -infinity where Phi = 0 (b = 0 together with a = 0 or x = 0).
pub fn log_wright_bessel(a: f64, b: f64, x: f64, cancel: &mut dyn FnMut() -> bool) -> Result<f64, Error> {
    let (a, b, x) = arguments(a, b, x)?;
    if zero(a, b, x) {
        return Ok(f64::NEG_INFINITY);
    }
    if x == 0.0 && (b == 1.0 || b == 2.0) {
        return Ok(0.0); // log 1
    }
    let pl = plan(a, b, x);
    if (pl.quad && pl.s0 > S0_MAX) || pl.p > 2f64.powi(24) {
        if let Some(v) = ball::laplace(a, b, x, pl.s0) {
            // what the estimate is off by: SPEC.md, section 4
            let v = v.hi;
            let enough = if pl.s0 < 1e6 {
                2f64.powi(64)
            } else if pl.p > 2f64.powi(24) {
                2f64.powi(60) / pl.p.min(pl.s0)
            } else {
                2f64.powi(60)
            };
            if v.is_infinite() || v.abs() > enough {
                return Ok(v);
            }
        }
    }
    if pl.quad {
        match by_quadrature(a, b, x, &pl, TOL, cancel) {
            Ok(v) => {
                let l = v.f + v.c.ln();
                if l.hi.abs() >= 1.0 && v.err <= 2f64.powi(-58) * l.hi.abs() {
                    return Ok(l.hi);
                }
            }
            Err(Error::Limit) => {}
            Err(e) => return Err(e),
        }
        if b >= 1.0 && pl.p > 100.0 {
            match precise(a, b, x, &pl, cancel) {
                Ok((l, err)) if err <= 2f64.powi(-58) * l.hi.abs() => return Ok(l.hi),
                Ok(_) | Err(Error::Limit) => {}
                Err(e) => return Err(e),
            }
        }
    }
    match by_series(a, b, x, &pl, 2f64.powi(-100), cancel) {
        Ok((l, r, err)) => {
            if l.hi.is_infinite() {
                return Ok(l.hi); // below -1.8e308
            }
            let v = l + r.ln_1p();
            if err.max(2f64.powi(-94) * r.hi.min(1.0)) <= 2f64.powi(-58) * v.hi.abs() {
                return Ok(v.hi);
            }
        }
        Err(Error::Limit) => {}
        Err(e) => return Err(e),
    }
    ball::log_wright_bessel_f64(a, b, x, cancel)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The two double-double methods for log Phi differ by less than their estimates of error.
    #[test]
    fn precise_agrees_with_the_series() {
        let never = &mut || false;
        let mut worst = 0.0f64;
        for a in [0.01, 0.3, 1.0, 3.0, 5.0, 12.0] {
            for b in [1.0, 5.5, 300.0, 1e4] {
                for p in [0.1, 3.0, 40.0, 1e3, 1e4] {
                    let s: f64 = b + a * p;
                    if a > 5.0 && s < 2.0 * a * a {
                        continue;
                    }
                    let x = (p.ln() + a * s.ln()).exp();
                    let pl = plan(a, b, x);
                    let (l, r, e1) = by_series(a, b, x, &pl, 1e-32, never).unwrap();
                    let (v, e2) = precise(a, b, x, &pl, never).unwrap();
                    let d = (l + r.ln_1p() - v).hi.abs() / (e1 + e2);
                    worst = worst.max(d);
                }
            }
        }
        println!("largest difference as a part of the two estimates of error: {worst:.3}");
        assert!(worst < 1.0, "{worst}");
    }

    /// The double-double contour is within its estimate of error for P to 10^23, where 1 taken from a number next to it
    /// would cost P 2^-106 (round 2). 42 digits from check/reference.py with DPS = 85.
    #[test]
    fn precise_error_for_large_p() {
        let mut worst = 0.0f64;
        for (a, b, x, t) in [
            (0.5, 1132773317.7964108, 1610693566732154.5, "-2.99893820210262618032345291519842116130906e-8"),
            (0.5, 29665060854229.16, 1.2037917603845531e+22, "9.71912787928998028690912226830325079721932e-6"),
            (1.0, 17991568461467.406, 9.000467654254903e+28, "5.96361568172687561756724436233170271462435e-6"),
            (0.25302394851724974, 102860685226728.56, 1.6105035476698167e+19, "1.28338814905781307620847647760206902430514e-4"),
            (3.0, 200000.0, 7.692273235973873e+24, "-9.18938698176211915477743084019065719194124e-1"),
            (1.0, 2000000000000000.0, 1.458824383313231e+33, "-3.71018155342595419936317904650387105189774e0"),
            (0.01, 3e+17, 1.7636309267345514e+19, "2.62441548161548882078953024308991748774294e+2"),
            (4.5, 3e+16, 2.4489885637448304e+98, "-4.40326328268900130129832147997967973917378e0"),
            (1.0, 1e+22, 7.27954309677654e+46, "-1.01327459002959118129124360027523518097912e+7"),
        ] {
            let pl = plan(a, b, x);
            let (v, err) = precise(a, b, x, &pl, &mut || false).unwrap();
            let (m, e) = t.split_once('e').unwrap();
            let digits: sagebrush_bigint::BigInt = m.replace('.', "").parse().unwrap();
            let shift = m.len() as i64 - m.find('.').unwrap() as i64 - 1 - e.parse::<i64>().unwrap();
            let ten = sagebrush_ball::Ball::from_int(&sagebrush_bigint::BigInt::from(10).pow(shift as u32));
            let t = sagebrush_ball::Ball::from_int(&digits).div(&ten, 300).unwrap();
            let f = |x| sagebrush_ball::Ball::from_f64_exact(x).unwrap();
            let d = f(v.hi).add(&f(v.lo), 300).sub(&t, 300).to_f64_approx().abs();
            println!("{a} {b:e}: error 2^{:.1}, estimate 2^{:.1}", d.log2(), err.log2());
            worst = worst.max(d / err);
            // the bound of SPEC.md, section 6
            assert!(err <= 2f64.powi(-98) * (8.0 + pl.s0.ln() + v.hi.abs()), "{a} {b}: {err:e}");
        }
        assert!(worst < 1.0, "{worst}");
    }

    /// Laplace's estimate differs from log Phi by less than 0.2/min(P, s0).
    #[test]
    fn second_term_of_far() {
        let mut worst = 0.0f64;
        for a in [0.01, 0.3, 1.0, 3.0, 10.0, 100.0, 3000.0] {
            for b in [0.0, 0.7, 5.0, 300.0, 1e5] {
                for p in [1e3, 1e4, 1e5, 1e7, 1e9, 1e11] {
                    let s: f64 = b + a * p;
                    let x = (p.ln() + a * s.ln()).exp();
                    if s < 1000.0 || !x.is_finite() || (a > 100.0 && p < 2.0 * a) {
                        continue;
                    }
                    let pl = plan(a, b, x);
                    let l = if p < 1e6 {
                        let (l, r, _) = by_series(a, b, x, &pl, 1e-20, &mut || false).unwrap();
                        l + r.ln_1p()
                    } else if b >= 1.0 {
                        precise(a, b, x, &pl, &mut || false).unwrap().0
                    } else {
                        continue;
                    };
                    let d = (l - ball::laplace(a, b, x, pl.s0).unwrap()).hi.abs() * pl.p.min(pl.s0);
                    worst = worst.max(d);
                }
            }
        }
        assert!(worst < 0.2 && worst > 0.1, "{worst}");
        println!("largest min(P, s0) |difference|: {worst}");
    }
}
