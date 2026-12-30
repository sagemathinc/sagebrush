//! Classical orthogonal polynomials (engine/algo-polynomials-orthopoly), for lib/_packs/polynomials_orthopoly.py.

use algohost::*;
use spf_orthopoly::{eval, precision_max, real_precision_max, stopped, stopping, with_stop, Error, Evaluator, Family, Poly};

/// The families by their numbers, those of `_FAMILIES` in the Python file.
fn family(k: f64, p: f64, q: f64) -> Result<Family, i32> {
    use Family::*;
    Ok(match k as u32 {
        0 => Legendre,
        1 => ShLegendre,
        2 => ChebyshevT,
        3 => ChebyshevU,
        4 => ChebyshevC,
        5 => ChebyshevS,
        6 => ShChebyshevT,
        7 => ShChebyshevU,
        8 => Jacobi { a: p, b: q },
        9 => ShJacobi { p, q },
        10 => Gegenbauer { l: p },
        11 => Laguerre,
        12 => GenLaguerre { a: p },
        13 => Hermite,
        14 => HermiteNorm,
        _ => return Err(HOST),
    })
}

/// What a call needs for its degrees, the largest `n` in size: how the balls and the tables of steps come to their sizes.
/// `other`: a degree is negative or not whole; `p`, `q`: then the largest parameters.
///
/// - Balls: numbers of at most P bits, P the pack's largest precision.  At most 20 are alive at once (the recurrence, or a series'
///   terms and sums), and a function of one (pi, exp, log, a quotient) takes up to 16 times its size beside them: 40 P/8.
/// - An `Evaluator`'s table: 6 numbers a step, up to degree 65536; a copy for the mirrored polynomial; and once more, to be sure.  Of a degree
///   that isn't whole: up to 2000 steps.
/// - 2 MB: the constants the ball crate keeps (Bernoulli numbers, pi, log 2 to 4000 bits), and all that has a fixed size.
fn working(k: f64, n: f64, other: bool, p: f64, q: f64) -> (f64, f64) {
    // (Chebyshev's, by doubling, at any degree)
    let whole = if (2.0..8.0).contains(&k) { 0 } else { n.min(9007199254740992.0) as u64 };
    let bits = precision_max(whole).max(if other { real_precision_max(n, p, q) } else { 0 }) as f64;
    let table = 48.0 * (whole as f64).clamp(2000.0, 65536.0);
    (40.0 * bits / 8.0 + 3.0 * table + 2e6, table.max(bits))
}

/// The points taken together: those of one degree and parameters among them share the recurrence's coefficients.
const CHUNK: usize = 65536;

/// A value at one point; None: not covered, for the reason in `why`.
struct At<'a> {
    whole: bool,
    monic: bool,
    why: &'a mut &'static str,
}

impl At<'_> {
    /// The value there is without the pack: what SciPy says for degree 0, and for whole degrees below 0.
    fn known(&self, f: &Family, n: f64, x: f64) -> Option<f64> {
        use Family::*;
        let legendre = matches!(f, Legendre | ShLegendre);
        if self.monic {
            return None;
        }
        // P_n(1) = 1 whatever n is, and P_0 = P_-1 = 1, P_0^(a,b) = 1 whatever x is
        if legendre && (x == 1.0 || n == 0.0 || n == -1.0) || n == 0.0 && matches!(f, Jacobi { .. }) {
            return Some(1.0);
        }
        let given = match *f {
            Gegenbauer { l: a } | GenLaguerre { a } => !a.is_nan() && !x.is_nan(),
            ShJacobi { p, q } if n == 0.0 => return (!p.is_nan() && !q.is_nan()).then_some(1.0),
            _ => !x.is_nan(),
        };
        if n == 0.0 && given {
            return Some(if matches!(f, ChebyshevC) { 2.0 } else { 1.0 });
        }
        let zero = self.whole && n < 0.0 && matches!(f, Gegenbauer { .. } | Laguerre | GenLaguerre { .. });
        (zero && given).then_some(0.0)
    }

    /// SciPy's zero of an odd polynomial at x = 0 or -0, by the slope there; the pack has no sign for it.
    fn zero(&self, f: &Family, n: f64, x: f64) -> f64 {
        use Family::*;
        let slope = match f {
            ChebyshevT | ChebyshevU | ChebyshevC | ChebyshevS | Hermite | HermiteNorm if self.whole && n > 0.0 && n % 2.0 == 1.0 => 2.0 - n % 4.0,
            Legendre if self.whole && n == 1.0 => 1.0,
            Gegenbauer { .. } if n == 1.0 => 1.0,
            _ => return 0.0,
        };
        if self.monic {
            0.0
        } else {
            slope * x
        }
    }

    fn real(&mut self, r: Result<f64, Error>) -> Option<f64> {
        match r {
            Ok(v) => Some(v),
            Err(Error::NotCovered(w)) => {
                *self.why = w;
                None
            }
            Err(_) => Some(f64::NAN),
        }
    }

    /// At x + iy.  SciPy has values at every degree; the pack has the polynomials alone.
    fn complex(&mut self, f: &Family, e: &Evaluator, n: f64, x: f64, y: f64) -> Option<(f64, f64)> {
        use Family::*;
        const NO: &str = "a complex value of a degree that is negative or not whole";
        if y == 0.0 {
            return match e.eval(x) {
                Err(Error::ComplexValue) => {
                    *self.why = NO;
                    None
                }
                r => self.real(r).map(|v| (v, 0.0)),
            };
        }
        // (as for a real x: P_-n = P_(n-1), T_-n = T_n, U_-n = -U_(n-2))
        let (m, sign) = match f {
            _ if n >= 0.0 => (n, 1.0),
            Legendre | ShLegendre => (-1.0 - n, 1.0),
            ChebyshevT | ChebyshevC | ShChebyshevT => (-n, 1.0),
            ChebyshevU | ChebyshevS | ShChebyshevU if n == -1.0 => return Some((0.0, 0.0)),
            ChebyshevU | ChebyshevS | ShChebyshevU => (-2.0 - n, -1.0),
            _ => (n, 1.0),
        };
        let r = if m == n { e.eval_complex((x, y)) } else { spf_orthopoly::eval_complex(f, m, (x, y)) };
        match r {
            Ok((u, v)) => Some((sign * u, sign * v)),
            Err(Error::Degree) => {
                *self.why = NO;
                None
            }
            Err(Error::NotCovered(w)) => {
                *self.why = w;
                None
            }
            Err(_) => Some((f64::NAN, f64::NAN)),
        }
    }
}

/// The families' functions, by broadcast columns.  Arrays: the degrees, two parameters (each one number for all rows, or one a row),
/// x, and its imaginary part or None.  Numbers: the family, 1 for whole degrees (SciPy's loop for integers), 1 for the monic polynomial (of one
/// degree and parameters, those of an orthogonal family), the largest finite degree in size, 1 if one is negative or not whole, the
/// largest finite parameters in size.  Results: the values, their imaginary parts (empty for a real x), [0, or 1 + the row for which there is no
/// value], the reason.
pub const EVAL: Kernel = Kernel {
    name: "orthopoly",
    what: "An orthogonal polynomial",
    // two results of the rows, a chunk's order, and the above
    need: |x, len| {
        let (&[k, _, _, n, other, p, q], &[_, _, _, rows, imaginary]) = (x, len) else { return Need::default() };
        let (work, largest) = working(k, n, other != 0.0, p, q);
        let results = 8.0 * (rows + imaginary) + 1024.0;
        Need { work: results + 4.0 * CHUNK as f64 + work, largest: largest.max(8.0 * rows), results }
    },
    run: |call| {
        let [k, whole, monic, _, _, _, _] = call.numbers()?;
        let (n, p, q, x, y) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?, call.f64s(3)?, call.f64s_or_none(4)?);
        let rows = x.len();
        if [&n, &p, &q].iter().any(|v| v.len() != 1 && v.len() != rows) || y.as_ref().is_some_and(|y| y.len() != rows) {
            return Err(HOST);
        }
        let at = |v: &[f64], i: usize| if v.len() == 1 { v[0] } else { v[i] };
        let key = |i: usize| [at(&n, i).to_bits(), at(&p, i).to_bits(), at(&q, i).to_bits()];
        let one = n.len() == 1 && p.len() == 1 && q.len() == 1;
        family(k, 0.0, 0.0)?;
        let mut out = vec![0.0; rows];
        let mut imaginary = vec![0.0; if y.is_some() { rows } else { 0 }];
        let (mut bad, mut why) = (usize::MAX, "");
        let mut a = At { whole: whole != 0.0, monic: monic != 0.0, why: &mut why };
        let mut held: Option<([u64; 3], Result<Evaluator, Error>)> = None;
        let mut order: Vec<u32> = Vec::with_capacity(if one { 0 } else { CHUNK.min(rows) });
        with_stop(stop, || {
            for start in (0..rows).step_by(CHUNK) {
                let size = CHUNK.min(rows - start);
                order.clear();
                if !one {
                    order.extend(0..size as u32);
                    order.sort_unstable_by_key(|&i| (key(start + i as usize), i));
                }
                let row = |j: usize| start + if one { j } else { order[j] as usize };
                for j in 0..size {
                    if j % 64 == 0 && stopping() {
                        return;
                    }
                    let i = row(j);
                    let (n, p, q, x) = (at(&n, i), at(&p, i), at(&q, i), x[i]);
                    let Ok(f) = family(k, p, q) else { return };
                    let im = y.as_ref().map_or(0.0, |y| y[i]);
                    if im == 0.0 {
                        if let Some(v) = a.known(&f, n, x) {
                            out[i] = v;
                            continue;
                        }
                    }
                    let id = key(i);
                    let same = held.as_ref().is_some_and(|h| h.0 == id);
                    let more = y.is_some() || a.monic || same || j + 1 < size && key(row(j + 1)) == id;
                    let got = if !more {
                        // (one point: no table)
                        let r = eval(&f, n, x);
                        a.real(r).map(|v| (v, 0.0))
                    } else {
                        if !same {
                            drop(held.take()); // (given back before the next is made)
                            let made = if a.monic { Poly::new(f, n as u64, true).map(Poly::evaluator) } else { Evaluator::of_degree(&f, n) };
                            held = Some((id, made));
                        }
                        match held.as_ref().map(|h| &h.1) {
                            Some(Ok(e)) if y.is_some() => a.complex(&f, e, n, x, im),
                            Some(Ok(e)) => {
                                let r = e.eval(x);
                                a.real(r).map(|v| (v, 0.0))
                            }
                            Some(Err(_)) if x.is_nan() || im.is_nan() => Some((f64::NAN, f64::NAN)),
                            Some(Err(e)) => a.real(Err(*e)).map(|v| (v, v)),
                            None => return,
                        }
                    };
                    if stopped() {
                        return;
                    }
                    let Some((u, v)) = got else {
                        bad = i;
                        return;
                    };
                    out[i] = if u == 0.0 && x == 0.0 && im == 0.0 { a.zero(&f, n, x) } else { u };
                    if y.is_some() {
                        imaginary[i] = v;
                    }
                }
            }
        })
        .ok_or(STOPPED)?;
        call.give_f64s(out)?;
        call.give_f64s(imaginary)?;
        call.give_u32s(vec![bad.wrapping_add(1)])?;
        call.give(Array::U8(why.as_bytes().to_vec()), &[why.len()])
    },
};

/// The data of a polynomial, SciPy's `orthopoly1d`.  No arrays.  Numbers: the family, 1 for the monic one, its degree, 0, two parameters.  Results:
/// the coefficients, highest power first, and [the square root of the integral of w p^2]; or the pack's error Parameter (0), or that it
/// has no value (1).
pub const DATA: Kernel = Kernel {
    name: "orthopoly-data",
    what: "The coefficients of an orthogonal polynomial",
    // the coefficients and a copy as their list grows
    need: |x, _| {
        let &[k, _, n, ..] = x else { return Need::default() };
        let (work, largest) = working(k, n, false, 0.0, 0.0);
        let results = 8.0 * (n + 2.0);
        Need { work: 4.0 * results + work, largest: largest.max(2.0 * results), results }
    },
    run: |call| {
        let [k, monic, n, _, p, q] = call.numbers()?;
        let f = family(k, p, q)?;
        let made = with_stop(stop, || {
            let p = Poly::new(f, n as u64, monic != 0.0)?;
            Ok((p.coeffs()?, p.normcoef()?))
        });
        match made.ok_or(STOPPED)? {
            Ok((c, h)) => {
                call.give_f64s(c)?;
                call.give_f64s(vec![h])
            }
            Err(Error::Parameter) => Err(own(0)),
            Err(_) => Err(own(1)),
        }
    },
};
