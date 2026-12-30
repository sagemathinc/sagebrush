//! All roots of a polynomial with floating-point coefficients, with a proved inclusion disc, a backward error and a
//! condition number for each. See SPEC.md.
#![allow(clippy::needless_range_loop)]

mod cert;
mod core_chase;
mod dd;
mod dense;
mod exact;
mod front;
mod refine;
/// The shared double-word module, copied unchanged (PROVENANCE.md has its hash). Only `two_product` is used.
#[path = "shared/dd.rs"]
#[allow(dead_code)]
mod shared_dd;
mod types;

pub use front::{matlab_roots, numpy_polyroots, numpy_roots, poly_from_roots, r_polyroot};
pub use types::{Cancel, Error, Method, Options, Roots, C64};

use cert::Discs;
use dd::{cexp, ldexp, Poly};
use refine::{long_run, polygon_starts, refine, sweeps, State};

/// The largest degree of `Method::Dense`: above it the n x n matrix of complex numbers is larger than an address space.
pub const MAX_DENSE: usize = (isize::MAX as usize / core::mem::size_of::<C64>()).isqrt();
/// Up to this degree `Method::Auto` uses the dense method: LAPACK's own switch, so the order is NumPy's.
pub const DENSE_LIMIT: usize = 75;

/// Roots of coeffs[0] x^N + ... + coeffs[N].
pub fn roots_real(coeffs: &[f64], opts: Options, cancel: Cancel) -> Result<Roots, Error> {
    if let Some(index) = coeffs.iter().position(|c| !c.is_finite()) {
        return Err(Error::NonFinite { index });
    }
    let (i, j) = span(coeffs, |c| *c != 0.0);
    limit(i, j, opts)?;
    let low: Vec<C64> = coeffs[i..j].iter().rev().map(|&c| C64::new(c, 0.0)).collect();
    let most = long_run(low.len());
    solve(low, coeffs.len() - j, opts, most, cancel)
}

/// Roots of coeffs[0] x^N + ... + coeffs[N], complex coefficients. If all are real, the same as [`roots_real`].
pub fn roots_complex(coeffs: &[C64], opts: Options, cancel: Cancel) -> Result<Roots, Error> {
    if let Some(index) = coeffs.iter().position(|c| !c.is_finite()) {
        return Err(Error::NonFinite { index });
    }
    let (i, j) = span(coeffs, |c| !c.is_zero());
    limit(i, j, opts)?;
    // (-0.0 imaginary parts become 0.0)
    let low: Vec<C64> = coeffs[i..j].iter().rev().map(|&c| C64::new(c.re, c.im + 0.0)).collect();
    let most = long_run(low.len());
    solve(low, coeffs.len() - j, opts, most, cancel)
}

/// The range from the first to the last element that is not zero.
fn span<T>(v: &[T], nz: impl Fn(&T) -> bool) -> (usize, usize) {
    match (v.iter().position(&nz), v.iter().rposition(&nz)) {
        (Some(i), Some(j)) => (i, j + 1),
        _ => (v.len(), v.len()),
    }
}
fn limit(i: usize, j: usize, opts: Options) -> Result<(), Error> {
    let degree = (j - i).saturating_sub(1);
    if opts.method == Method::Dense && degree > MAX_DENSE {
        return Err(Error::TooLarge { degree, limit: MAX_DENSE });
    }
    Ok(())
}

/// Eigenvalues or polygon points for `low` (degree >= 1), and the method that gave them.
fn starts(low: &[C64], opts: Options, cancel: Cancel) -> Result<(Vec<C64>, Method), Error> {
    let n = low.len() - 1;
    let dense = match opts.method {
        Method::Auto => n <= DENSE_LIMIT,
        Method::Dense => true,
        Method::Structured => false,
        Method::Polygon => return Ok((polygon_starts(low)?, Method::Polygon)),
    };
    let r = if dense {
        let high: Vec<C64> = low.iter().rev().copied().collect();
        dense::companion_eigenvalues(&high, cancel).map(|z| (z, Method::Dense))
    } else {
        structured(low, cancel).map(|z| (z, Method::Structured))
    };
    match r {
        Ok((Some(z), m)) => Ok((z, m)),
        Ok((None, _)) if !opts.polish => Err(Error::NoConvergence),
        Err(Error::NoConvergence) if !opts.polish => Err(Error::NoConvergence),
        Ok((None, _)) | Err(Error::NoConvergence) => Ok((polygon_starts(low)?, Method::Polygon)),
        Err(e) => Err(e),
    }
}

/// The rotator QR on the monic polynomial as it is (so its backward error is small in the plain 2-norm), or, if that is
/// out of range or fails, after x = sigma y with sigma^n = |a_0/a_n|.
fn structured(low: &[C64], cancel: Cancel) -> Result<Option<Vec<C64>>, Error> {
    let n = low.len() - 1;
    let lead = low[n];
    let real = low.iter().all(|c| c.im == 0.0);
    let a: Vec<C64> =
        low[..n].iter().map(|&c| if real { C64::new(c.re / lead.re, 0.0) } else { c.div(lead) }).collect();
    let run = |a: &[C64]| {
        if real {
            core_chase::real_roots(&a.iter().map(|c| c.re).collect::<Vec<_>>(), cancel)
        } else {
            core_chase::complex_roots(a, cancel)
        }
    };
    let fits = |z: &[C64]| z.iter().all(|c| c.is_finite() && !c.is_zero());
    // Entries of the triangular factor, and so the shifts, are known to u |a| only: far above 1/u the sweeps do not settle.
    let small = |a: &[C64]| a.iter().all(|c| c.is_finite() && c.abs1() < 1e18);
    if small(&a) && a[0].abs1() > 1e-60 {
        match run(&a) {
            Ok(Some(z)) if fits(&z) => return Ok(Some(z)),
            Ok(_) | Err(Error::NoConvergence) => {}
            Err(e) => return Err(e),
        }
    }
    let ln = |c: C64| {
        let e = cexp(c);
        (C64::new(ldexp(c.re, -e), ldexp(c.im, -e)).abs().ln(), e as f64 * core::f64::consts::LN_2)
    };
    let (la, l0) = (ln(lead), ln(low[0]));
    let ls = ((l0.0 - la.0) + (l0.1 - la.1)) / n as f64;
    // a_k/a_n sigma^(k-n): the phase from a scaled division, the size by logarithms
    let ea = cexp(lead);
    let l1 = C64::new(ldexp(lead.re, -ea), ldexp(lead.im, -ea));
    let a: Vec<C64> = (0..n)
        .map(|k| {
            if low[k].is_zero() {
                return C64::ZERO;
            }
            let (l, e) = (ln(low[k]), cexp(low[k]));
            let m = ((l.0 - la.0) + (l.1 - la.1) - ls * (n - k) as f64).exp();
            let q = C64::new(ldexp(low[k].re, -e), ldexp(low[k].im, -e)).div(l1);
            q.scale(m / q.abs())
        })
        .collect();
    if !small(&a) {
        return Ok(None);
    }
    let s = ls.exp();
    Ok(run(&a)?.and_then(|z| {
        let z: Vec<C64> = z.into_iter().map(|c| c.scale(s)).collect();
        fits(&z).then_some(z)
    }))
}

/// `most`: the limit of sweeps from disturbed or polygon starting values.
fn solve(low: Vec<C64>, zeros: usize, opts: Options, most: usize, cancel: Cancel) -> Result<Roots, Error> {
    types::poll(cancel)?;
    if low.is_empty() {
        return Ok(Roots {
            roots: vec![],
            radius: vec![],
            cluster: vec![],
            multiplicity: vec![],
            backward_error: vec![],
            condition: vec![],
            set_backward_error: 0.0,
            degree: None,
            converged: true,
            method: opts.method,
            polished: opts.polish,
        });
    }
    let n = low.len() - 1;
    let p = Poly::new(&low);
    let (mut found, mut converged) = (None, true);
    let (mut z, mut method) = (Vec::new(), opts.method);
    if n > 0 {
        let (start, m) = starts(&low, opts, cancel)?;
        method = m;
        let (s, d) = if opts.polish {
            polish(&p, &low, start, m, most, cancel)?
        } else {
            let s = State::new(start);
            let d = cert::discs(&p, &s.z, &s.exact, cancel)?;
            (s, d)
        };
        converged = !opts.polish || accepted(&p, &s, &d);
        // (no negative zeros in the output)
        z = s.z.iter().map(|c| C64::new(c.re + 0.0, c.im + 0.0)).collect();
        found = Some(d);
    }
    let good = z.len();
    let d = match found {
        Some(d) => d,
        None => cert::discs(&p, &[], &[], cancel)?,
    };
    z.resize(n + zeros, C64::ZERO);
    let mut radius = d.radius;
    let (mut cluster, mut size) = (d.cluster, d.size);
    if zeros > 0 {
        radius.resize(n + zeros, 0.0);
        (cluster, size) = cert::components(&z, &radius, cancel)?;
    }
    let mut eta = Vec::with_capacity(z.len());
    let mut kappa = Vec::with_capacity(z.len());
    for i in 0..z.len() {
        if i >= good {
            eta.push(0.0);
            kappa.push(0.0);
        } else if let Some(v) = &d.val[i] {
            eta.push(v.eta());
            kappa.push(v.kappa(z[i]));
        } else {
            // a proved multiple root
            eta.push(0.0);
            kappa.push(f64::INFINITY);
        }
    }
    Ok(Roots {
        multiplicity: cluster.iter().map(|&c| size[c]).collect(),
        roots: z,
        radius,
        cluster,
        backward_error: eta,
        condition: kappa,
        set_backward_error: d.beta,
        degree: Some(n + zeros),
        converged,
        method,
        polished: opts.polish,
    })
}

/// Every value is a backward stable root (or below the normal numbers, with a radius of that size).
fn accepted(p: &Poly, s: &State, d: &Discs) -> bool {
    let tol = 8.0 * (p.deg() as f64 + 1.0) * (f64::EPSILON / 2.0);
    s.z.iter().zip(&d.val).zip(&d.radius).all(|((z, v), &r)| {
        let tiny = z.abs() < f64::MIN_POSITIVE && r < f64::MIN_POSITIVE;
        v.as_ref().is_none_or(|v| z.is_finite() && (tiny || v.eta() <= tol))
    })
}

/// Above this radius/|root| the other starting values are tried too, and the best answer is kept.
const COARSE: f64 = 1e-9;
/// Largest radius/|root|, the values, their discs.
type Found = (f64, State, Discs);

/// The best accepted answer; if there is none, the best of the others (the discs are proved for any values).
fn polish(
    p: &Poly,
    low: &[C64],
    start: Vec<C64>,
    m: Method,
    most: usize,
    cancel: Cancel,
) -> Result<(State, Discs), Error> {
    let free = |z: Vec<C64>| -> Result<Found, Error> {
        // without the real structure, which is put back afterwards
        let mut s = State::new(z);
        sweeps(p, &mut s, most, cancel)?;
        let mut s = if p.real { State::symmetrize(s.z, cancel)? } else { s };
        let (q, d) = refine(p, &mut s, cancel)?;
        Ok((q, s, d))
    };
    let (mut best, mut rest): (Option<Found>, Option<Found>) = (None, None);
    let mut take = |c: Found| -> bool {
        let slot = if accepted(p, &c.1, &c.2) { &mut best } else { &mut rest };
        if c.1.z.iter().all(|z| z.is_finite()) && !slot.as_ref().is_some_and(|b| b.0 <= c.0) {
            *slot = Some(c);
        }
        best.as_ref().is_some_and(|b| b.0 <= COARSE)
    };
    let mut good = false;
    if m != Method::Polygon {
        let mut s = if p.real { State::adjacent(start) } else { State::new(start) };
        let (q, d) = refine(p, &mut s, cancel)?;
        // values that did not settle leave the axis or their conjugate
        let mut z = s.z.clone();
        for (i, (c, v)) in z.iter_mut().zip(&d.val).enumerate() {
            let t = 0.02 + 0.05 * ((i * 7 % 11) as f64 / 11.0);
            if v.as_ref().is_some_and(|v| v.eta() > f64::EPSILON * (p.deg() as f64 + 1.0)) {
                *c = *c * C64::new(1.0 + 0.3 * t, t);
            }
        }
        // (if the second start isn't good either, the polygon is tried too: SPEC.md §3 step 6)
        good = take((q, s, d)) || take(free(z)?);
    }
    let mut huge = false;
    if !good {
        let first = polygon_starts(low);
        // (the polygon gives moduli up to a factor of 2n, and the starts are kept below e^709 = 0.46 MAX)
        huge = first.as_ref().is_ok_and(|z| z.iter().any(|c| c.re.hypot(c.im) > f64::MAX / (5.0 * z.len() as f64)));
        match first {
            Ok(z) => _ = take(free(z)?),
            // (a root too large: only if nothing else has worked)
            Err(e) if best.is_none() => return Err(e),
            Err(_) => {}
        }
    }
    if best.is_none() && huge {
        return Err(Error::RootOverflow);
    }
    best.or(rest).map(|b| (b.1, b.2)).ok_or(Error::NoConvergence)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Only the dense matrix has a largest degree, that of the address space.
    #[test]
    fn fixed_limits() {
        let o = |method| Options { method, polish: true };
        assert!(MAX_DENSE as u128 * MAX_DENSE as u128 * 16 <= isize::MAX as u128);
        assert!((MAX_DENSE as u128 + 1).pow(2) * 16 > isize::MAX as u128);
        assert_eq!(limit(3, MAX_DENSE + 4, o(Method::Dense)), Ok(()));
        assert_eq!(limit(3, MAX_DENSE + 5, o(Method::Dense)), Err(Error::TooLarge { degree: MAX_DENSE + 1, limit: MAX_DENSE }));
        for m in [Method::Auto, Method::Structured, Method::Polygon] {
            assert_eq!(limit(0, usize::MAX, o(m)), Ok(()));
        }
    }

    /// (x+1)^n, coefficients rounded
    fn binomial(n: usize) -> Vec<C64> {
        let mut c = vec![1.0f64];
        for k in 0..n {
            c.push(c[k] * (n - k) as f64 / (k + 1) as f64);
        }
        c.into_iter().map(|x| C64::new(x, 0.0)).collect()
    }

    /// The limit 8 (n+1) u on eta: for x^2 - 2, 24 u = 2.7e-15; a value off by a relative e has eta e.
    #[test]
    fn fixed_acceptance() {
        let p = Poly::new(&[C64::new(-2.0, 0.0), C64::ZERO, C64::ONE]);
        let r = 2f64.sqrt();
        for (e, good) in [(0.0, true), (2.4e-15, true), (3.0e-15, false), (1e-12, false)] {
            let s = State::new(vec![C64::new(r * (1.0 + e), 0.0), C64::new(-r, 0.0)]);
            let d = cert::discs(&p, &s.z, &s.exact, None).unwrap();
            assert_eq!(accepted(&p, &s, &d), good, "{e:e}");
        }
    }
    /// Stopped too early, the values come back with `converged` false, and their discs hold the roots all the same:
    /// compared with the small proved discs of the full run, component by component.
    #[test]
    fn unconverged_values_keep_true_discs() {
        let mut seen = 0;
        for n in [150, 200, 250, 290] {
            let c = binomial(n);
            let o = Options { method: Method::Polygon, polish: true };
            let full = solve(c.clone(), 0, o, long_run(n), None).unwrap();
            assert!(full.converged && full.multiplicity.iter().all(|&m| m == 1));
            for most in [0, 2, 10, 30] {
                let r = solve(c.clone(), 0, o, most, None).unwrap();
                assert_eq!(r.roots.len(), n);
                assert!(r.roots.iter().all(|z| z.is_finite()));
                seen += usize::from(!r.converged);
                let mut held = vec![0; n];
                for (z, d) in full.roots.iter().zip(&full.radius) {
                    let k = (0..n).find(|&k| (*z - r.roots[k]).abs() <= r.radius[k] + d + 1e-15 * z.abs());
                    held[r.cluster[k.expect("a root outside every disc")]] += 1;
                }
                for i in 0..n {
                    assert_eq!(held[r.cluster[i]], r.multiplicity[i], "n {n}, {most} sweeps, component of {i}");
                }
            }
        }
        assert!(seen >= 8, "{seen}");
    }
}
