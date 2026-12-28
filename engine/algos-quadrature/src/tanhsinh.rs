//! The kernels over quad-tanhsinh (engine/algo-quadrature-tanhsinh): many integrals, and many sums of series, at once.
//! lib/_packs/quadrature_tanhsinh.py calls them.
use algohost::{callback, own, stop, Call, Kernel, Need, HOST, MEMORY, STOPPED};
use quad_tanhsinh::{Complex, Error, Log, Options, Outcome, Polar, Signs, Status, Stop, SumOptions};

/// `ended`: the caller's function raised, or the host asked to stop.  (Otherwise `Stopped` says that there was no room for the points of a call.)
fn code(e: Error, ended: bool) -> i32 {
    match e {
        Error::Stopped if !ended => MEMORY,
        Error::Stopped | Error::Cancelled => STOPPED,
        Error::Memory => MEMORY,
        Error::Length => HOST,
        Error::Option(_) => own(0),
    }
}

fn number(s: Status) -> f64 {
    match s {
        Status::Converged => 0.0,
        Status::AllZero => 1.0,
        Status::Limit => 2.0,
        Status::Slow => 3.0,
        Status::Roundoff => 4.0,
        Status::Ends => 5.0,
        Status::Mismatch => 6.0,
        Status::Overflow => 7.0,
        Status::NotFinite(_) => 8.0,
        Status::Invalid => 9.0,
        Status::Spacing => 10.0,
    }
}

/// What the packs' `max_bytes` is for the tables of integrals up to a level, and once more for the values kept of many: no less than for level 10, so that many are asked
/// for together.
fn bytes(level: u32) -> usize {
    quad_tanhsinh::room(level.max(10))
}

/// The points of an integral that f is asked for at once, up to a level (as in `quad_tanhsinh::room`).
fn points(level: u32) -> f64 {
    14.0 * f64::from(level).exp2() + 4.0
}

/// What a call for `n` integrals or series needs whose f is asked for at most `block` points of one of them at once:
/// - `bytes(level)` for the tables and points, and if there is more than one as much for the values and points kept, and 2/3 of it for what is made of
///   those points here: two numbers a point for f, and two that it gives, of which there are at most `bytes`/32, or /48 where f gives two;
/// - the block in the pack and here: place (24), x (8), y (16), logarithms or numbers of the integral (16), two numbers for f and two from it (32), each three times while a list grows;
/// - an outcome (56) and six numbers of results for each.
fn need(n: f64, level: u32, block: f64) -> Need {
    let most = bytes(level) as f64;
    let kept = if n > 1.0 { most } else { 0.0 };
    Need {
        work: 1.05 * (most + kept * 5.0 / 3.0) + 288.0 * block + 104.0 * n + 65536.0,
        largest: most.max(48.0 * block).max(56.0 * n),
        results: (48.0 * n).max(32.0 * block).max(kept * 2.0 / 3.0),
    }
}

/// The caller's function.
#[derive(Default)]
struct Asked {
    input: Vec<f64>,
    both: Vec<f64>,
    ended: bool,
}

impl Asked {
    /// Its values at the points x of the integrals or series `of`: `out` has one number for each, or two (first all first ones).
    fn ask(&mut self, x: &[f64], of: &[usize], out: &mut [f64]) -> Result<(), Stop> {
        self.input.clear();
        self.input.extend_from_slice(x);
        self.input.extend(of.iter().map(|i| *i as f64));
        self.ended = callback(0, &self.input, 2, out).is_none();
        if self.ended { Err(Stop) } else { Ok(()) }
    }

    fn pairs<T>(&mut self, x: &[f64], of: &[usize], y: &mut [T], pair: fn(f64, f64) -> T) -> Result<(), Stop> {
        let mut both = std::mem::take(&mut self.both);
        both.clear();
        both.resize(2 * x.len(), f64::NAN);
        self.ask(x, of, &mut both)?;
        let (p, q) = both.split_at(x.len());
        y.iter_mut().zip(p.iter().zip(q)).for_each(|(y, (p, q))| *y = pair(*p, *q));
        self.both = both;
        Ok(())
    }
}

/// The results: the values (`parts` rows), the errors, and for each its status, evaluations and level.
fn give<T: Copy>(call: &mut Call, r: Vec<Outcome<T>>, parts: &[fn(T) -> f64]) -> Result<(), i32> {
    let n = r.len();
    let values = parts.iter().flat_map(|part| r.iter().map(|o| part(o.value))).collect();
    call.give(algohost::Array::F64(values), &[parts.len(), n])?;
    call.give_f64s(r.iter().map(|o| o.error).collect())?;
    let known: [fn(&Outcome<T>) -> f64; 3] = [|o| number(o.status), |o| o.evaluations as f64, |o| f64::from(o.level)];
    call.give(algohost::Array::F64(known.iter().flat_map(|k| r.iter().map(k)).collect()), &[3, n])
}

/// Integrals.  Arrays: the limits a and b.  Numbers: atol, rtol (their logarithms for kind 2), the least and the greatest level, the kind: 0 real, 1 complex, 2 f given by ln |f|
/// and its phase.  Function: of two rows, the points and the numbers of their integrals; gives f there, for kinds 1 and 2 first all real parts (ln |f|), then all
/// imaginary parts (phases).
/// Results: the values (a row, or two), the errors (kind 2: logarithms), and three rows: status (`number`), evaluations, level.
pub const TANHSINH: Kernel = Kernel {
    name: "tanhsinh",
    what: "An integral",
    need: |x, len| {
        let (&[_, _, _, level, _], &[n, ..]) = (x, len) else { return Need::default() };
        need(n, level as u32, points(level as u32))
    },
    run: |call| {
        let [atol, rtol, min_level, max_level, kind] = call.numbers()?;
        let (a, b) = (call.f64s(0)?, call.f64s(1)?);
        let (min_level, max_level) = (min_level as u32, max_level as u32);
        let o = Options { atol, rtol, min_level, max_level, max_bytes: bytes(max_level), ..Options::default() };
        let mut f = Asked::default();
        match kind as u32 {
            0 => {
                let r = quad_tanhsinh::tanhsinh_many(&mut |x, of, y| f.ask(x, of, y), &a, &b, &o, &mut stop).map_err(|e| code(e, f.ended))?;
                give(call, r, &[|v| v])
            }
            1 => {
                let r = quad_tanhsinh::tanhsinh_many_complex(&mut |x, of, y| f.pairs(x, of, y, |re, im| Complex { re, im }), &a, &b, &o, &mut stop).map_err(|e| code(e, f.ended))?;
                give(call, r, &[|v| v.re, |v| v.im])
            }
            2 => {
                let r = quad_tanhsinh::tanhsinh_many_log(&mut |x, of, y| f.pairs(x, of, y, |ln_abs, arg| Polar { ln_abs, arg }), &a, &b, &o, &mut stop).map_err(|e| code(e, f.ended))?;
                give(call, r, &[|v| v.ln_abs, |v| v.arg])
            }
            _ => Err(HOST),
        }
    },
};

/// Sums f(a) + f(a + step) + ... as far as b.  Arrays: a, b, step.  Numbers: atol, rtol, max_terms, 1 if f gives logarithms (of terms that are not negative; then
/// the tolerances, sums and errors are logarithms too), and the most terms that one series has, or more.
/// Function and results: as above, one row of values; the level is 0.
pub const NSUM: Kernel = Kernel {
    name: "nsum",
    what: "A sum of a series",
    need: |x, len| {
        let (&[_, _, max_terms, _, terms], &[n, ..]) = (x, len) else { return Need::default() };
        // (2^16 terms at once, or the points of the integral for the rest)
        need(n, 10, (terms.min(max_terms) + 64.0).min(65536.0).max(points(10)))
    },
    run: |call| {
        let [atol, rtol, max_terms, logs, _] = call.numbers()?;
        let (a, b, step) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?);
        let o = SumOptions { atol, rtol, max_terms: max_terms as u64, max_bytes: bytes(10) };
        let mut f = Asked::default();
        if logs == 0.0 {
            let r = quad_tanhsinh::nsum_many(&mut |x, of, y| f.ask(x, of, y), &a, &b, &step, Signs::Plain, &o, &mut stop).map_err(|e| code(e, f.ended))?;
            return give(call, r, &[|v| v]);
        }
        let mut y = Vec::new();
        let mut logarithms = |x: &[f64], of: &[usize], out: &mut [Log]| {
            y.clear();
            y.resize(x.len(), f64::NAN);
            f.ask(x, of, &mut y)?;
            out.iter_mut().zip(&y).for_each(|(o, ln)| *o = Log { ln_abs: *ln, sign: 1.0 });
            Ok(())
        };
        let r = quad_tanhsinh::nsum_many_log(&mut logarithms, &a, &b, &step, Signs::Plain, &o, &mut stop).map_err(|e| code(e, f.ended))?;
        give(call, r, &[|v| v.ln_abs])
    },
};
