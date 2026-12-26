//! The two rules. Adapted from QUADPACK's dqk21 and dqk15i; the order of all operations is that of
//! SciPy 1.18.1's scipy/integrate/__quadpack.c, so that sums round in the same way.
use crate::table::*;
use crate::Range;

/// One application of a rule on one interval.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Local {
    /// Kronrod's value
    pub value: f64,
    /// the estimate of its error
    pub abserr: f64,
    /// the integral of |f| by the same rule
    pub resabs: f64,
    /// the integral of |f - mean of f| by the same rule
    pub resasc: f64,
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

fn finish(half: f64, resk: f64, resg: f64, resabs: f64, resasc: f64) -> Local {
    let (resabs, resasc) = (resabs * half.abs(), resasc * half.abs());
    let mut abserr = ((resk - resg) * half).abs();
    if resasc != 0.0 && abserr != 0.0 {
        abserr = resasc * f64::min(1.0, sagebrush_glibm::pow(200.0 * abserr / resasc, 1.5));
    }
    if resabs > f64::MIN_POSITIVE / (50.0 * f64::EPSILON) {
        abserr = f64::max(f64::EPSILON * 50.0 * resabs, abserr);
    }
    Local { value: resk * half, abserr, resabs, resasc }
}

/// f at all nodes of a rule, in the order in which QUADPACK calls it: `f(nodes, values)`.
pub(crate) fn gk21<E>(f: &mut impl FnMut(&[f64], &mut [f64]) -> Result<(), E>, a: f64, b: f64) -> Result<Local, E> {
    let (centre, half) = (middle(a, b), half_length(a, b));
    // the Gauss nodes first, then the others
    const ORDER: [usize; 10] = [1, 3, 5, 7, 9, 0, 2, 4, 6, 8];
    let (mut x, mut y) = ([centre; 21], [0.0; 21]);
    for (pair, j) in x[1..].chunks_exact_mut(2).zip(ORDER) {
        let d = half * X21[j];
        (pair[0], pair[1]) = (centre - d, centre + d);
    }
    f(&x, &mut y)?;
    let fc = y[0];
    let (mut v1, mut v2) = ([0.0; 10], [0.0; 10]);
    let mut resg = 0.0;
    let mut resk = W21[10] * fc;
    let mut resabs = resk.abs();
    for (pair, j) in y[1..].chunks_exact(2).zip(ORDER) {
        let (f1, f2) = (pair[0], pair[1]);
        (v1[j], v2[j]) = (f1, f2);
        if j % 2 == 1 {
            resg += G21[j / 2] * (f1 + f2);
        }
        resk += W21[j] * (f1 + f2);
        resabs += W21[j] * (f1.abs() + f2.abs());
    }
    let mean = resk * 0.5;
    let mut resasc = W21[10] * (fc - mean).abs();
    for j in 0..10 {
        resasc += W21[j] * ((v1[j] - mean).abs() + (v2[j] - mean).abs());
    }
    Ok(finish(half, resk, resg, resabs, resasc))
}

/// The 15-point rule in t on [a, b], a part of [0, 1], after x = c + (1 - t)/t or x = c - (1 - t)/t.
pub(crate) fn gk15i<E>(f: &mut impl FnMut(&[f64], &mut [f64]) -> Result<(), E>, range: Range, a: f64, b: f64) -> Result<Local, E> {
    let (bound, sign, both) = match range {
        Range::Above(c) => (c, 1.0, false),
        Range::Below(c) => (c, -1.0, false),
        Range::Line => (0.0, 1.0, true),
    };
    let (centre, half) = (middle(a, b), half_length(a, b));
    let mut t = [centre; 15];
    for (pair, node) in t[1..].chunks_exact_mut(2).zip(X15) {
        let d = half * node;
        (pair[0], pair[1]) = (centre - d, centre + d);
    }
    let place = |t: f64| bound + sign * (1.0 - t) / t;
    let (mut x, mut y, mut g) = ([0.0; 30], [0.0; 30], [0.0; 15]);
    if both {
        // the centre and its mirror image, then for each pair of nodes both, and both images
        x[0] = place(centre);
        x[1] = -x[0];
        for (at, pair) in x[2..].chunks_exact_mut(4).zip(t[1..].chunks_exact(2)) {
            let (p, q) = (place(pair[0]), place(pair[1]));
            at.copy_from_slice(&[p, q, -p, -q]);
        }
        f(&x, &mut y)?;
        g[0] = y[0] + y[1];
        for (g, at) in g[1..].chunks_exact_mut(2).zip(y[2..].chunks_exact(4)) {
            (g[0], g[1]) = (at[0] + at[2], at[1] + at[3]);
        }
    } else {
        for (x, t) in x.iter_mut().zip(t) {
            *x = place(t);
        }
        f(&x[..15], &mut g)?;
    }
    for (g, t) in g.iter_mut().zip(t) {
        *g = *g / t / t;
    }
    let fc = g[0];
    let (mut v1, mut v2) = ([0.0; 7], [0.0; 7]);
    let mut resg = G15[3] * fc;
    let mut resk = W15[7] * fc;
    let mut resabs = resk.abs();
    for j in 0..7 {
        let (f1, f2) = (g[2 * j + 1], g[2 * j + 2]);
        (v1[j], v2[j]) = (f1, f2);
        if j % 2 == 1 {
            resg += G15[j / 2] * (f1 + f2);
        }
        resk += W15[j] * (f1 + f2);
        resabs += W15[j] * (f1.abs() + f2.abs());
    }
    let mean = resk * 0.5;
    let mut resasc = W15[7] * (fc - mean).abs();
    for j in 0..7 {
        resasc += W15[j] * ((v1[j] - mean).abs() + (v2[j] - mean).abs());
    }
    Ok(finish(half, resk, resg, resabs, resasc))
}
