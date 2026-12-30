//! Associated Legendre functions and spherical harmonics (engine/algo-legendre-legendre), for
//! lib/_packs/legendre_legendre.py.  What SciPy's functions give outside the pack's domain (a negative degree, NaN) is
//! settled here, for single points and arrays alike.

use algohost::*;
use spf_legendre::{self as pack, Branch, Error, Harmonic, Norm, Stop, C};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::Memory => MEMORY,
        Error::TooLarge => own(0),
        // (the Python side asks for none of these)
        Error::Degree | Error::Order | Error::Domain | Error::Undefined | Error::NotCovered => HOST,
    }
}

// the kinds of function, the first number of a call
const PLAIN: f64 = 0.0; // legendre_p
const ASSOCIATED: f64 = 1.0; // assoc_legendre_p
const SPHERICAL: f64 = 2.0; // sph_legendre_p
const HARMONIC: f64 = 3.0; // sph_harm_y
const FERRERS: f64 = 4.0; // lpmv

const NAN3: [f64; 3] = [f64::NAN; 3];

/// The same number everywhere.
fn constant(c: f64) -> Harmonic {
    Harmonic { y: (c, c), grad: [(c, c); 2], hess: [(c, c); 3] }
}

/// Order m != 0 of assoc_legendre_p(branch_cut=3) at x < -1, on the cut: SciPy says NaN, since the sign of an odd order is open.
fn on_the_cut(kind: f64, cut3: bool, x: f64) -> bool {
    kind == ASSOCIATED && cut3 && x < -1.0
}

/// A function of one variable at a point, with two derivatives.  Below degree 0: x for legendre_p, else 0.  At NaN and
/// infinite angles the constant function of degree 0 keeps its value.
fn value(kind: f64, norm: bool, n: i64, m: i64, x: f64, cut3: bool, stop: Stop) -> Result<[f64; 3], Error> {
    if kind == PLAIN {
        return match n {
            i64::MIN..=-1 | 1 => Ok([x, 1.0, 0.0]),
            0 => Ok([1.0, 0.0, 0.0]),
            _ => pack::p(Branch::Auto, n, 0, x, Norm::None, stop),
        };
    }
    if n < 0 || m.unsigned_abs() > n as u64 {
        return Ok([0.0; 3]);
    }
    if m != 0 && on_the_cut(kind, cut3, x) {
        return Ok(NAN3);
    }
    let x = if n == 0 { 0.5 } else { x };
    if kind == SPHERICAL { pack::sph_legendre_p(n, m, x, stop) } else { pack::assoc_legendre_p(n, m, x, cut3, norm, stop) }
}

/// sph_harm_y at a point.
fn harmonic(n: i64, m: i64, theta: f64, phi: f64, stop: Stop) -> Result<Harmonic, Error> {
    if n >= 0 && !phi.is_finite() {
        return Ok(constant(f64::NAN));
    }
    if n < 0 || m.unsigned_abs() > n as u64 {
        return Ok(constant(0.0));
    }
    pack::sph_harm_y(n, m, if n == 0 { 0.5 } else { theta }, phi, stop)
}

/// The results' arrays for `entries` numbers of a function: one array with the derivatives on its first axis, or Y's values,
/// gradients and Hessians, each a last axis (two last axes) of complex numbers.
struct Out {
    entries: usize,
    parts: Vec<Vec<f64>>,
}

/// How many doubles each of them has for one entry.
fn parts(kind: f64, derivatives: usize) -> Vec<usize> {
    if kind == HARMONIC { [2, 4, 8].into_iter().take(derivatives + 1).collect() } else { vec![derivatives + 1] }
}

impl Out {
    fn new(kind: f64, derivatives: usize, entries: usize) -> Result<Out, i32> {
        let mut all = Vec::new();
        for s in parts(kind, derivatives) {
            let mut v = Vec::new();
            v.try_reserve_exact(entries.checked_mul(s).ok_or(MEMORY)?).map_err(|_| MEMORY)?;
            v.resize(entries * s, 0.0);
            all.push(v);
        }
        Ok(Out { entries, parts: all })
    }
    fn put(&mut self, i: usize, f: [f64; 3]) {
        for (row, v) in self.parts[0].chunks_exact_mut(self.entries).zip(f) {
            row[i] = v;
        }
    }
    fn put_harmonic(&mut self, i: usize, h: &Harmonic) {
        let [tt, tp, pp] = h.hess;
        let all: [&[C]; 3] = [&[h.y], &h.grad, &[tt, tp, tp, pp]];
        for (part, z) in self.parts.iter_mut().zip(all) {
            let w = 2 * z.len();
            for (to, c) in part[i * w..(i + 1) * w].chunks_exact_mut(2).zip(z) {
                to.copy_from_slice(&[c.0, c.1]);
            }
        }
    }
    fn give(self, call: &mut Call) -> Result<(), i32> {
        self.parts.into_iter().try_for_each(|v| call.give_f64s(v))
    }
}

/// What the results take: `entries` numbers of a function.
fn results(kind: f64, derivatives: f64, entries: f64) -> (f64, f64) {
    let sizes = parts(kind, derivatives as usize);
    let bytes = |s: &usize| 8.0 * *s as f64 * entries;
    (sizes.iter().map(bytes).sum(), sizes.iter().map(bytes).fold(0.0, f64::max))
}

/// A function at points.  Arrays: degrees, orders, arguments (Y: theta), and Y's phi, or 1 where assoc_legendre_p has
/// branch_cut=3, or None.  Numbers: the kind, 1 for norm=True, the derivatives (0 to 2).  Results, flat: the derivatives, a row
/// each; Y's value, gradient and Hessian, complex, a point's together.
pub const POINTS: Kernel = Kernel {
    name: "legendre-points",
    what: "Legendre functions",
    // (a value takes no array of its own)
    need: |x, len| {
        let (&[kind, _, derivatives], &[_, _, points, _]) = (x, len) else { return Need::default() };
        let (all, largest) = results(kind, derivatives, points);
        Need { work: all, largest, results: all }
    },
    run: |call| {
        let [kind, norm, derivatives] = call.numbers()?;
        let (n, m, x, other) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?, call.f64s_or_none(3)?);
        if n.len() != x.len() || m.len() != x.len() || other.as_ref().is_some_and(|o| o.len() != x.len()) || (kind == HARMONIC && other.is_none()) {
            return Err(HOST);
        }
        let mut out = Out::new(kind, derivatives as usize, x.len())?;
        for (i, &x) in x.iter().enumerate() {
            // (a function of low degree makes no check of its own)
            if i & 0x3ff == 0x3ff && stop() {
                return Err(STOPPED);
            }
            let other = other.as_ref().map_or(0.0, |o| o[i]);
            if kind == HARMONIC {
                out.put_harmonic(i, &harmonic(n[i] as i64, m[i] as i64, x, other, &mut stop).map_err(code)?);
            } else if kind == FERRERS {
                out.put(i, [pack::lpmv(m[i], n[i], x, &mut stop).map_err(code)?; 3]);
            } else {
                out.put(i, value(kind, norm != 0.0, n[i] as i64, m[i] as i64, x, other != 0.0, &mut stop).map_err(code)?);
            }
        }
        out.give(call)
    },
};

/// All degrees 0 to n and orders 0, 1, ..., m, -m, ..., -1 at points.  Arrays: the arguments, and phi, or 1 for branch_cut=3, or
/// None, as above.  Numbers: the kind (0 to 3), 1 for norm=True, the derivatives, n, m (0 for legendre_p_all).  Results, flat, as above: a
/// function is a degree, an order and a point, the point running first.
pub const TABLE: Kernel = Kernel {
    name: "legendre-table",
    what: "Legendre functions of all degrees and orders",
    // The pack's table of one point, 3 doubles an entry (Y: 12); order 0 once more, where the others are NaN; four columns of
    // numbers of 24 bytes, a fourth being made while three are used; Y's factors e^(i m phi), 48 bytes an order.
    need: |x, len| {
        let (&[kind, _, derivatives, n, m], &[points, _]) = (x, len) else { return Need::default() };
        let entries = (n + 1.0) * (2.0 * m + 1.0);
        let (all, largest) = results(kind, derivatives, entries * points);
        let table = if kind == HARMONIC { 96.0 } else { 24.0 } * entries;
        Need {
            work: all + table + 120.0 * (n + 1.0) + 48.0 * (n.min(m) + 1.0),
            largest: largest.max(table).max(48.0 * (n + 1.0)),
            results: all,
        }
    },
    run: |call| {
        let [kind, norm, derivatives, n, m] = call.numbers()?;
        let (x, other) = (call.f64s(0)?, call.f64s_or_none(1)?);
        if other.as_ref().is_some_and(|o| o.len() != x.len()) || (kind == HARMONIC && other.is_none()) {
            return Err(HOST);
        }
        let norm = norm != 0.0;
        let (points, width) = (x.len(), 2 * m as usize + 1);
        let entries = (n as usize + 1).checked_mul(width).ok_or(MEMORY)?;
        let mut out = Out::new(kind, derivatives as usize, entries.checked_mul(points).ok_or(MEMORY)?)?;
        let (n, m) = (n as i64, m as i64);
        // the order, and whether an entry's function is 0 everywhere
        let order = |e: usize| {
            let (j, k) = ((e / width) as i64, (e % width) as i64);
            let k = if k > m { k - width as i64 } else { k };
            (j, k, k.abs() > j)
        };
        for (i, &x) in x.iter().enumerate() {
            let other = other.as_ref().map_or(0.0, |o| o[i]);
            let poll = |e: usize| if e & 0xffff == 0 && stop() { Err(STOPPED) } else { Ok(()) };
            if kind == HARMONIC {
                let t = pack::sph_harm_y_all(n, m, x, other, &mut stop).map_err(code)?;
                for (e, h) in t.as_slice().iter().enumerate() {
                    poll(e)?;
                    let (j, k, zero) = order(e);
                    // (an angle that isn't finite: degree 0 and what is 0 don't depend on theta)
                    if !x.is_finite() && (j == 0 || zero) {
                        out.put_harmonic(e * points + i, &harmonic(j, k, x, other, &mut stop).map_err(code)?);
                    } else {
                        out.put_harmonic(e * points + i, h);
                    }
                }
                continue;
            }
            let cut3 = other != 0.0;
            let t = match kind {
                PLAIN => pack::p_all(Branch::Auto, n, 0, x, Norm::None, &mut stop),
                SPHERICAL => pack::sph_legendre_p_all(n, m, x, &mut stop),
                _ => pack::assoc_legendre_p_all(n, m, x, cut3, norm, &mut stop),
            }
            .map_err(code)?;
            let apart = !x.is_finite() || on_the_cut(kind, cut3, x);
            for (e, f) in t.as_slice().iter().enumerate() {
                poll(e)?;
                let (j, k, zero) = order(e);
                let special = apart && (j == 0 || zero || (k != 0 && on_the_cut(kind, cut3, x)) || (kind == PLAIN && j == 1));
                let f = if special { value(kind, norm, j, k, x, cut3, &mut stop).map_err(code)? } else { *f };
                out.put(e * points + i, f);
            }
        }
        out.give(call)
    },
};

/// Q_j^k for all orders k = 0 to m and degrees j = 0 to n at points (lqmn, lqn).  Array: the points.  Numbers: m, n.  Results,
/// flat: the values and the first derivatives, by order, degree and point.
pub const SECOND: Kernel = Kernel {
    name: "legendre-second",
    what: "Legendre functions of the second kind",
    // (the pack's array of one point, 3 doubles an entry, and order 0 as pairs of numbers of 24 bytes)
    need: |x, len| {
        let (&[m, n], &[points]) = (x, len) else { return Need::default() };
        let entries = (m + 1.0) * (n + 1.0);
        let one = 8.0 * entries * points;
        Need { work: 2.0 * one + 24.0 * entries + 48.0 * (n + 1.0), largest: one.max(24.0 * entries).max(48.0 * (n + 1.0)), results: 2.0 * one }
    },
    run: |call| {
        let [m, n] = call.numbers()?;
        let x = call.f64s(0)?;
        let entries = (m as usize + 1).checked_mul(n as usize + 1).and_then(|e| e.checked_mul(x.len())).ok_or(MEMORY)?;
        let (mut q, mut dq) = (Out::new(PLAIN, 0, entries)?, Out::new(PLAIN, 0, entries)?);
        for (i, &p) in x.iter().enumerate() {
            let all = pack::q_all(Branch::Auto, m as i64, n as i64, p, &mut stop).map_err(code)?;
            for (e, f) in all.iter().enumerate() {
                if e & 0xffff == 0 && stop() {
                    return Err(STOPPED);
                }
                q.parts[0][e * x.len() + i] = f[0];
                dq.parts[0][e * x.len() + i] = f[1];
            }
        }
        q.give(call)?;
        dq.give(call)
    },
};

/// The orders 0 to n of degree n at points of [-1, 1] (MATLAB's legendre).  Array: the points.  Numbers: n, the normalization (0
/// none, 1 "sch", 2 "norm").  Result: a row for each point.
pub const COLUMN: Kernel = Kernel {
    name: "legendre-column",
    what: "Legendre functions of all orders",
    // (the powers of (1 - x^2)^(1/2), numbers of 24 bytes, and the values of one point)
    need: |x, len| {
        let (&[n, _], &[points]) = (x, len) else { return Need::default() };
        let all = 8.0 * (n + 1.0) * points;
        Need { work: all + 32.0 * (n + 1.0), largest: all.max(24.0 * (n + 1.0)), results: all }
    },
    run: |call| {
        let [n, norm] = call.numbers()?;
        let x = call.f64s(0)?;
        let norm = *[Norm::None, Norm::Schmidt, Norm::FullNoPhase].get(norm as usize).ok_or(HOST)?;
        let width = n as usize + 1;
        let mut out = Out::new(PLAIN, 0, width.checked_mul(x.len()).ok_or(MEMORY)?)?;
        for (&x, row) in x.iter().zip(out.parts[0].chunks_exact_mut(width)) {
            row.copy_from_slice(&pack::legendre(n as i64, x, norm, &mut stop).map_err(code)?);
        }
        call.give(Array::F64(out.parts.swap_remove(0)), &[x.len(), width])
    },
};
