//! Partial fractions (engine/algo-transforms-laplace-inversion), for
//! lib/_packs/transforms_laplace_inversion.py.
//!
//! Complex numbers go in and out as pairs of float64 (re, im), an array of them as one of twice the length.

use algohost::*;
use quad_laplace_inversion::{c64, Error, Pole, Rational, C64};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::TimeZero { .. } => own(0),
        Error::BadTime { .. } => own(1),
        Error::BadParameter(_) => own(2),
        Error::TooLarge(_) => own(3),
        Error::NonFiniteTransform { .. } => own(4),
        Error::NonFiniteFunction { .. } => own(5),
        Error::RootsNotConverged => own(6),
    }
}

fn pairs(v: &[f64]) -> Result<Vec<C64>, i32> {
    if v.len() % 2 != 0 {
        return Err(HOST);
    }
    Ok(v.chunks_exact(2).map(|z| c64(z[0], z[1])).collect())
}

/// num(s)/den(s) in partial fractions, both by ascending powers; the denominator by its coefficients or by its poles.
/// `near`: with the coefficients, rough values of all its roots.
fn rational(num: &[C64], den: &[C64], multiplicities: Option<Vec<u32>>, lead: C64, near: Option<&[C64]>) -> Result<Rational, i32> {
    match multiplicities {
        None if near.is_some() => Rational::from_coefficients_near(num, den, near.unwrap_or_default(), Some(&stop)),
        None => Rational::from_coefficients_until(num, den, Some(&stop)),
        Some(m) if m.len() == den.len() => {
            let poles: Vec<(C64, usize)> = den.iter().zip(&m).map(|(&p, &m)| (p, m as usize)).collect();
            Rational::from_poles_until(num, lead, &poles, Some(&stop))
        }
        Some(_) => return Err(HOST),
    }
    .map_err(code)
}

/// What `rational` takes, for a numerator of b coefficients and a denominator of degree d.  A complex number is 16 bytes, in double-doubles 32.
/// Of the numerator: itself twice (16 b, 32 b), its product with what the poles leave of the denominator (32 (b + d)), the division's rest and
/// quotient (64 b), the polynomial part (16 b).  Of the denominator: 48 d for it; its roots' iteration 32 d + 13 d; the poles found (40 bytes
/// each, three times that while the vector grows, for two copies) 240 d, their groups 60 d; three polynomials with those roots, each grown one by
/// one, 288 d; the poles twice more, 80 d; partial fractions 32 + 8 bytes a coefficient and 64 a pole, and 16 of the heap for each of two arrays, for the
/// answer (136 d) and, with double multiplicity, for its error (176 d); the poles as doubles, 64 d.  The rough roots, as they came
/// (16 d) and in double-doubles (32 d); `tidy` and `places`, 24 d.
fn partial_fractions(b: f64, d: f64) -> f64 {
    160.0 * b + 1272.0 * (d + 1.0) + 4096.0
}

/// The parts of a number that rounding in double-double arithmetic has left of 0.
fn clean(z: &mut C64) {
    let size = 1e-27 * z.abs();
    for x in [&mut z.re, &mut z.im] {
        if x.abs() <= size {
            *x = 0.0;
        }
    }
}

/// Of a function with real coefficients: its poles come in conjugate pairs, here to the last bit, or are real, and so are their
/// coefficients.  A real pole is the one nearest to its own conjugate, whatever rounding has left of an imaginary part.  False if the poles don't
/// pair.
fn tidy(poles: &mut [Pole]) -> bool {
    let nearest = |p: &Pole| {
        let far = |q: &Pole| (q.location.re - p.location.re).hypot(q.location.im + p.location.im);
        (0..poles.len()).min_by(|&i, &j| far(&poles[i]).total_cmp(&far(&poles[j]))).unwrap_or(0)
    };
    let partner: Vec<usize> = poles.iter().map(nearest).collect();
    for (i, &j) in partner.iter().enumerate() {
        if partner[j] != i || poles[i].multiplicity != poles[j].multiplicity {
            return false;
        }
        if i == j {
            poles[i].location.im = 0.0;
            poles[i].coefficients.iter_mut().for_each(|c| c.im = 0.0);
        } else if i < j {
            let (a, b) = poles.split_at_mut(j);
            let (up, down) = if a[i].location.im > 0.0 { (&a[i], &mut b[0]) } else { (&b[0], &mut a[i]) };
            down.location = up.location.conj();
            down.coefficients.iter_mut().zip(&up.coefficients).for_each(|(x, y)| *x = y.conj());
        }
    }
    true
}

/// For each rough root the number of its pole: the nearest one that hasn't all its roots yet.
fn places(poles: &[Pole], near: &[C64]) -> Vec<u32> {
    let mut left: Vec<usize> = poles.iter().map(|p| p.multiplicity).collect();
    let place = |z: &C64| {
        let far = |i: &usize| (poles[*i].location.re - z.re).hypot(poles[*i].location.im - z.im);
        let i = (0..poles.len()).filter(|&i| left[i] > 0).min_by(|i, j| far(i).total_cmp(&far(j))).unwrap_or(0);
        left[i] = left[i].saturating_sub(1);
        i as u32
    };
    near.iter().map(place).collect()
}

/// Partial fractions.  Arrays: the numerator; the denominator, or its poles, each once; None, or their multiplicities; None, or with the coefficients
/// rough values of all its roots; all by ascending powers and in pairs.  Numbers: with poles the denominator's leading coefficient, a pair;
/// the degree of the denominator.  Results: the poles in pairs, their multiplicities, the coefficients of 1/(s - p), ..., 1/(s - p)^m pole by
/// pole, the polynomial part, and for each rough root the number of its pole.
pub const FRACTIONS: Kernel = Kernel {
    name: "partial-fractions",
    what: "A partial fraction expansion",
    need: |x, len| {
        let (&[_, _, d], &[b, _, _, _]) = (x, len) else { return Need::default() };
        let b = b / 2.0;
        // the results are made beside what they are copied from
        let results = 16.0 * b + 40.0 * d;
        Need { work: partial_fractions(b, d) + results, largest: (32.0 * (b + d + 1.0)).max(96.0 * (d + 1.0)), results }
    },
    run: |call| {
        let [re, im, _] = call.numbers()?;
        let (num, den, m) = (pairs(&call.f64s(0)?)?, pairs(&call.f64s(1)?)?, call.u32s_or_none(2)?);
        let near = call.f64s_or_none(3)?.map(|v| pairs(&v)).transpose()?;
        let real = m.is_none() && num.iter().chain(&den).all(|z| z.im == 0.0);
        let mut r = rational(&num, &den, m, c64(re, im), near.as_deref())?;
        r.poles.iter_mut().for_each(|p| {
            clean(&mut p.location);
            p.coefficients.iter_mut().for_each(clean);
        });
        if real && !tidy(&mut r.poles) {
            return Err(code(Error::RootsNotConverged));
        }
        let place = near.map_or_else(Vec::new, |z| places(&r.poles, &z));
        let flat = |v: &mut dyn Iterator<Item = C64>, n: usize| {
            let mut out = Vec::with_capacity(2 * n);
            v.for_each(|z| out.extend([z.re, z.im]));
            out
        };
        let (n, total) = (r.poles.len(), r.poles.iter().map(|p| p.multiplicity).sum::<usize>());
        call.give(Array::F64(flat(&mut r.poles.iter().map(|p| p.location), n)), &[n, 2])?;
        call.give(Array::U32(r.poles.iter().map(|p| p.multiplicity as u32).collect()), &[n])?;
        call.give(Array::F64(flat(&mut r.poles.iter().flat_map(|p| p.coefficients.iter().copied()), total)), &[total, 2])?;
        call.give(Array::F64(flat(&mut r.impulses.iter().copied(), r.impulses.len())), &[r.impulses.len(), 2])?;
        let n = place.len();
        call.give(Array::U32(place), &[n])
    },
};
