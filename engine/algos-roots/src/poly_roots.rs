//! The roots of a polynomial (engine/algo-roots-poly-roots), for lib/_packs/roots_poly_roots.py.

use algohost::*;
use polyroots::{roots_complex, roots_real, Error, Options, C64};

/// Complex numbers of their real and imaginary parts.
fn complex(re: Vec<f64>, im: Vec<f64>) -> Result<Vec<C64>, i32> {
    if re.len() != im.len() {
        return Err(HOST);
    }
    Ok(re.into_iter().zip(im).map(|(x, y)| C64::new(x, y)).collect())
}

/// The roots in the order of the rough values `like`: each of these in turn takes the nearest root that is left.  A part that is 0
/// gets the sign it has there.
fn arranged(mut roots: Vec<C64>, like: &[C64]) -> Vec<C64> {
    let signed = |x: f64, y: f64| if x == 0.0 { x.copysign(y) } else { x };
    let taken = |w: &C64| {
        let far = |z: &C64| (z.re - w.re).hypot(z.im - w.im);
        let nearest = roots.iter().enumerate().min_by(|a, b| far(a.1).total_cmp(&far(b.1)))?.0;
        let z = roots.remove(nearest);
        Some(C64::new(signed(z.re, w.re), signed(z.im, w.im)))
    };
    like.iter().filter_map(taken).collect()
}

/// All roots.  Arrays: the real parts of the coefficients, highest power first; their imaginary parts, or None; the real and the
/// imaginary parts of as many rough values as there are roots, whose order the roots get, or None twice.  Results: the
/// roots' real parts, their imaginary parts.
pub const ROOTS: Kernel = Kernel {
    name: "poly_roots",
    what: "The roots of a polynomial",
    // (for n coefficients, in bytes each, at the last refinement: the coefficients as complex numbers 16; the polynomial, scaled and
    // not, 64; the best answer of each of two kinds so far, its values 21 and its discs with p at each value 116: 274; the
    // values refined now, their best and their last state and its discs 179; the discs they had 116; the clusters'
    // lists 36; the new discs, with their nodes, products and lists, 241.  In all 926.  The eigenvalues before and the result after
    // take less.  Whatever n is: the matrix of a cluster of 100 roots, 160 kB, and its Taylor coefficients, 24 kB)
    need: |_, len| {
        let &[n, ..] = len else { return Need::default() };
        Need { work: 950.0 * n + 200_000.0, largest: (80.0 * n).max(160_000.0), results: 16.0 * n }
    },
    run: |call| {
        let re = call.f64s(0)?;
        let cancel: Option<&dyn Fn() -> bool> = Some(&stop);
        let found = match call.f64s_or_none(1)? {
            Some(im) => roots_complex(&complex(re, im)?, Options::default(), cancel),
            None => roots_real(&re, Options::default(), cancel),
        };
        let found = found.map_err(|e| match e {
            Error::Cancelled => STOPPED,
            Error::NonFinite { .. } => own(0),
            Error::RootOverflow => own(1),
            Error::NoConvergence => own(2),
            Error::TooLarge { .. } => HOST, // (only for a method that isn't asked for here)
        })?;
        if !found.converged {
            return Err(own(2));
        }
        let mut roots = found.roots;
        if let (Some(x), Some(y)) = (call.f64s_or_none(2)?, call.f64s_or_none(3)?) {
            if x.len() != roots.len() {
                return Err(HOST);
            }
            roots = arranged(roots, &complex(x, y)?);
        }
        call.give_f64s(roots.iter().map(|z| z.re).collect())?;
        call.give_f64s(roots.iter().map(|z| z.im).collect())
    },
};
