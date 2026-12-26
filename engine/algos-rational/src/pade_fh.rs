//! Rational approximation (engine/algo-rational-pade-fh): SciPy's `pade`, the robust Pade approximant and Floater-Hormann
//! interpolation, for lib/_packs/rational_pade_fh.py.  Complex numbers come and go as pairs of doubles.

use algohost::*;
use pade_fh::{Error, FhOptions, FloaterHormann, PadeOptions, Repeated, Scale, Status, Steps, C64};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::Singular(_) => own(0),
        Error::NonFinite(_) => own(1),
        Error::Range => own(2),
        Error::BadDegree { .. } | Error::Empty => own(3),
        Error::BadTolerance => own(4),
        Error::TooLarge => own(5),
        Error::NoConvergence => own(6),
        // (the Python file has checked the lengths and taken out equal nodes)
        Error::Shape | Error::TooFewCoefficients { .. } | Error::RepeatedNode(_) => HOST,
    }
}

fn complex(v: Vec<f64>) -> Vec<C64> {
    v.chunks_exact(2).map(|c| C64::new(c[0], c[1])).collect()
}

/// The next result, complex numbers in rows of `columns`.
fn give_complex(call: &mut Call, v: Vec<C64>, rows: usize, columns: usize) -> Result<(), i32> {
    let mut pairs = Vec::with_capacity(2 * v.len());
    pairs.extend(v.iter().flat_map(|c| [c.re, c.im]));
    drop(v);
    call.give(Array::F64(pairs), &[rows, 2 * columns])
}

/// SciPy's `pade`.  Array: the n + m + 1 coefficients.  Numbers: m (the DENOMINATOR's degree), 1 if they are complex.
/// Results: p and q, ascending, and [rcond].
pub const PADE: Kernel = Kernel {
    name: "pade",
    what: "A Pade approximation",
    // (two m x m matrices; of m numbers: the right-hand side, q, which grows by doubling, a row, sums and the pivots; the
    // coefficients once more as pairs, p, and p and q once more as results)
    need: |x, len| {
        let (&[m, pairs], &[c]) = (x, len) else { return Need::default() };
        let (size, k) = (8.0 * (1.0 + pairs), c / (1.0 + pairs));
        Need { work: size * (2.0 * m * m + 8.0 * m + 3.0 * k + 8.0), largest: size * (m * m).max(2.0 * m + 2.0).max(k), results: size * (k + 1.0) + 8.0 }
    },
    run: |call| {
        let [m, pairs] = call.numbers()?;
        let c = call.f64s(0)?;
        let rcond = if pairs == 0.0 {
            let r = pade_fh::pade_plain(&c, m as usize, None, &stop).map_err(code)?;
            call.give_f64s(r.p)?;
            call.give_f64s(r.q)?;
            r.rcond
        } else {
            let r = pade_fh::pade_plain_complex(&complex(c), m as usize, None, &stop).map_err(code)?;
            let (n, k) = (r.p.len(), r.q.len());
            give_complex(call, r.p, 1, n)?;
            give_complex(call, r.q, 1, k)?;
            r.rcond
        };
        call.give_f64s(vec![rcond])
    },
};

/// The robust approximant.  Array: the m + n + 1 coefficients.  Numbers: m (the NUMERATOR's degree), n, tol, 1 for the published
/// algorithm alone, 1 if the coefficients are complex.  Results: a and b, ascending, and [status (0 fits, 1 misses, 2 negligible),
/// defect, matched, residual].
pub const ROBUST: Kernel = Kernel {
    name: "padeapprox",
    what: "A robust Pade approximation",
    // (the n x (n + 1) matrix and the copy that is made orthogonal; and copies of the coefficients in the variables tried,
    // with weights and convex hulls: some 40 lists of at most 32 bytes a number at once)
    need: |x, len| {
        let (&[_, n, _, _, pairs], &[c]) = (x, len) else { return Need::default() };
        let (size, k) = (8.0 * (1.0 + pairs), c / (1.0 + pairs));
        Need { work: 2.0 * size * n * (n + 1.0) + 1300.0 * k + 4096.0, largest: (size * n * (n + 1.0)).max(64.0 * k + 128.0), results: size * (k + 1.0) + 32.0 }
    },
    run: |call| {
        let [m, n, tol, paper, pairs] = call.numbers()?;
        let c = call.f64s(0)?;
        let options = PadeOptions { tol, scale: Scale::None, steps: if paper != 0.0 { Steps::Paper } else { Steps::Guarded } };
        let (m, n) = (m as usize, n as usize);
        macro_rules! told {
            ($r:expr) => {{
                let status = match $r.status {
                    Status::Fits => 0.0,
                    Status::Misses => 1.0,
                    Status::Negligible => 2.0,
                };
                vec![status, $r.defect as f64, $r.matched as f64, $r.residual]
            }};
        }
        let told = if pairs == 0.0 {
            let r = pade_fh::pade(&c, m, n, &options, &stop).map_err(code)?;
            let told = told!(r);
            call.give_f64s(r.a)?;
            call.give_f64s(r.b)?;
            told
        } else {
            let r = pade_fh::pade_complex(&complex(c), m, n, &options, &stop).map_err(code)?;
            let (told, i, j) = (told!(r), r.a.len(), r.b.len());
            give_complex(call, r.a, 1, i)?;
            give_complex(call, r.b, 1, j)?;
            told
        };
        call.give_f64s(told)
    },
};

/// (The nodes come sorted and different, without the rows that aren't finite.)
fn options(d: f64) -> FhOptions {
    FhOptions { d: d as usize, repeated: Repeated::Error, ..Default::default() }
}

/// What building an interpolant takes, for n nodes and c columns: three lists of indices; the nodes; the values, and once more when
/// they are scaled; the columns that are constant, a list that doubles; the weights with exponents, which grow by doubling, the
/// same for the sizes they are made of (complex), and the weights.
fn built(n: f64, c: f64, complex: bool) -> f64 {
    if complex { 200.0 * n + 48.0 * n * c + 160.0 * c } else { 88.0 * n + 16.0 * n * c + 96.0 * c }
}

/// The weights of a Floater-Hormann interpolant.  Array: the nodes.  Numbers: d, 1 if they are complex.
/// Results: w and [E]; the weights are w 2^E.
pub const WEIGHTS: Kernel = Kernel {
    name: "fh_weights",
    what: "Floater-Hormann weights",
    need: |x, len| {
        let (&[_, pairs], &[x]) = (x, len) else { return Need::default() };
        let n = x / (1.0 + pairs);
        Need { work: built(n, 0.0, pairs != 0.0) + 8.0 * x * 2.0, largest: 48.0 * n.max(8.0), results: 8.0 * x + 8.0 }
    },
    run: |call| {
        let [d, pairs] = call.numbers()?;
        let x = call.f64s(0)?;
        let e = if pairs == 0.0 {
            let f = FloaterHormann::<f64>::new(&x, &[], 0, &options(d), &stop).map_err(code)?;
            call.give_f64s(f.weights().to_vec())?;
            f.weights_exponent()
        } else {
            let f = FloaterHormann::<C64>::new(&complex(x), &[], 0, &options(d), &stop).map_err(code)?;
            let w = f.weights().to_vec();
            let n = w.len();
            give_complex(call, w, 1, n)?;
            f.weights_exponent()
        };
        call.give_f64s(vec![e as f64])
    },
};

/// The columns whose tables of divided differences are in memory at once (TOGETHER in the pack's fh.rs).
fn group(n: f64, d: f64, c: f64) -> f64 {
    c.min((16777216.0 / (n * (d + 2.0))).floor().max(2.0) + 1.0)
}

/// The values of a Floater-Hormann interpolant.  Arrays: the nodes, the values (a row a node), the points.  Numbers: d, the
/// columns, the kind (0 all real, 1 complex points on real nodes with real values, 2 all complex), 1 if a point is outside
/// the nodes.  Result: a row a point (complex: pairs).
pub const VALUES: Kernel = Kernel {
    name: "fh_values",
    what: "Floater-Hormann interpolation",
    // (above; real: the values, a list or two of n terms and some of c numbers, outside the nodes the tables, and
    // the columns' values once more when they are taken in groups; complex: the pairs, and the interpolant made complex)
    need: |x, len| {
        let (&[d, c, kind, outside], &[x, y, z]) = (x, len) else { return Need::default() };
        if kind == 0.0 {
            let g = group(x, d, c);
            let tables = if outside != 0.0 { g * (8.0 * x * (d + 2.0) + 24.0 * d + 400.0) } else { 0.0 };
            let parts = if outside != 0.0 && g < c { 48.0 * x * g + 16.0 * x + 8.0 * z * c } else { 0.0 };
            return Need {
                work: built(x, c, false) + 8.0 * z * c + 24.0 * x + 200.0 * c + tables + parts,
                largest: (8.0 * x * (d + 2.0)).max(8.0 * z * c).max(8.0 * y).max(if parts > 0.0 { 16.0 * x * g } else { 0.0 }).max(32.0 * x).max(64.0 * c),
                results: 8.0 * z * c,
            };
        }
        let (n, p) = if kind == 1.0 { (x, z / 2.0) } else { (x / 2.0, z / 2.0) };
        let copies = if kind == 1.0 { built(n, c, false) + 48.0 * n + 32.0 * n * c + 48.0 * c } else { built(n, c, true) + 16.0 * n };
        Need { work: copies + 16.0 * n + 16.0 * p + 32.0 * p * c + 200.0 * c, largest: 16.0 * (n * c).max(p * c).max(4.0 * n).max(4.0 * c), results: 16.0 * p * c }
    },
    run: |call| {
        let [d, columns, kind, _] = call.numbers()?;
        let (x, y, z) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?);
        let c = columns as usize;
        if kind == 2.0 {
            let (x, y) = (complex(x), complex(y));
            let f = FloaterHormann::<C64>::new(&x, &y, c, &options(d), &stop).map_err(code)?;
            drop((x, y));
            let z = complex(z);
            let v = f.eval(&z, &stop).map_err(code)?;
            return give_complex(call, v, z.len(), c);
        }
        let f = FloaterHormann::<f64>::new(&x, &y, c, &options(d), &stop).map_err(code)?;
        drop((x, y));
        if kind == 0.0 {
            let v = f.eval(&z, &stop).map_err(code)?;
            return call.give(Array::F64(v), &[z.len(), c]);
        }
        let z = complex(z);
        let g = f.to_complex();
        drop(f);
        let v = g.eval(&z, &stop).map_err(code)?;
        give_complex(call, v, z.len(), c)
    },
};
