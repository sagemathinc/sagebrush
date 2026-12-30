//! Many integrals or series at once, with one call of the function for all of them (SPEC.md, "Many at once").

use crate::quad::{self, Tables};
use crate::{dequad, Complex, Error, Log, Options, Outcome, Polar, Signs, Stop, SumOptions};

/// f(x, i, y): x[j] is a point of the integral or series number i[j], y[j] is where the value goes.
type Blocks<'a, T> = dyn FnMut(&[f64], &[usize], &mut [T]) -> Result<(), Stop> + 'a;
/// One computation: its number, and f for it alone.
type One<'a, T, R> = dyn FnMut(usize, &mut dyn FnMut(&[f64], &mut [T]) -> Result<(), Stop>) -> Result<Outcome<R>, Error> + 'a;

/// What f gives.
trait Value: Copy {
    /// "not written yet"
    const NONE: Self;
}
impl Value for f64 {
    const NONE: f64 = f64::NAN;
}
impl Value for Complex {
    const NONE: Complex = Complex { re: f64::NAN, im: f64::NAN };
}
impl Value for Log {
    const NONE: Log = Log { ln_abs: f64::NAN, sign: f64::NAN };
}
impl Value for Polar {
    const NONE: Polar = Polar { ln_abs: f64::NAN, arg: f64::NAN };
}

/// Computations worked on side by side, at most.
const SIDE_BY_SIDE: usize = 256;

/// Bytes for each point asked for in a call: x twice while the lists are put together, or x, its number, y and the place where y is kept.
const fn point<T>() -> u64 {
    16 + 2 * std::mem::size_of::<T>() as u64
}
/// A computation with more values than this, or not done after so many calls, goes on alone: its blocks are long enough, and going through the values again costs more
/// than calls do.
const LONG: usize = 1 << 15;
const CALLS: usize = 64;

/// Runs `one(i, f)` for every i of `from..to`. Each starts from the beginning again whenever new values are there, and takes the old ones from a list. One that gets long, or
/// for which there is no room, takes the old ones once more and then asks f itself, to its end.
fn batch<T: Value, R: Copy>(from: usize, to: usize, f: &mut Blocks<T>, one: &mut One<T, R>, max_bytes: usize, out: &mut Vec<Outcome<R>>) -> Result<(), Error> {
    let n = to - from;
    let mut done: Vec<Option<Outcome<R>>> = vec![None; n];
    let mut known: Vec<Vec<T>> = vec![Vec::new(); n];
    for call in 0.. {
        // the values kept, and once more the longest list of them, as it is copied when it grows
        let lengths = known.iter().map(|k| k.len() as u64);
        let kept = std::mem::size_of::<T>() as u64 * (lengths.clone().sum::<u64>() + lengths.max().unwrap_or(0));
        let mut wanted: Vec<(usize, Vec<f64>)> = Vec::new();
        let mut points = 0u64;
        for i in 0..n {
            if done[i].is_some() {
                continue;
            }
            let mut at = 0;
            let mut new: Option<Vec<f64>> = None;
            let mut index: Vec<usize> = Vec::new();
            let values = &known[i];
            let r = one(from + i, &mut |p, v| {
                if let Some(old) = values.get(at..at + p.len()) {
                    v.copy_from_slice(old);
                    at += p.len();
                    return Ok(());
                }
                let more = points + p.len() as u64;
                // (asked before anything is stored)
                // (one alone has nobody to share a call with)
                if n > 1 && call < CALLS && at + p.len() <= LONG && index.is_empty() && kept + point::<T>() * more <= max_bytes as u64 {
                    points = more;
                    new = Some(p.to_vec());
                    return Err(Stop);
                }
                index.resize(p.len(), from + i);
                f(p, &index, v)
            });
            match (r, new) {
                (Err(Error::Stopped), Some(new)) => wanted.push((i, new)),
                (Ok(r), _) => {
                    done[i] = Some(r);
                    known[i] = Vec::new();
                }
                (Err(e), _) => return Err(e),
            }
        }
        if wanted.is_empty() {
            break;
        }
        let mut x: Vec<f64> = Vec::with_capacity(points as usize);
        for (_, new) in &wanted {
            x.extend_from_slice(new);
        }
        let wanted: Vec<(usize, usize)> = wanted.into_iter().map(|(i, new)| (i, new.len())).collect();
        let mut index: Vec<usize> = Vec::with_capacity(x.len());
        for &(i, count) in &wanted {
            index.resize(index.len() + count, from + i);
        }
        let mut y = vec![T::NONE; x.len()];
        f(&x, &index, &mut y).map_err(|Stop| Error::Stopped)?;
        let mut at = 0;
        for &(i, count) in &wanted {
            known[i].reserve_exact(count);
            known[i].extend_from_slice(&y[at..at + count]);
            at += count;
        }
    }
    out.extend(done.into_iter().flatten());
    Ok(())
}

/// Are the tables for all maps up to this level and the points of one integral within `max_bytes`? If not, each integral makes its own tables, as it would alone: those of
/// another map would use up its room.
fn shared(max_level: u32, max_bytes: usize) -> bool {
    max_bytes >= quad::room(max_level)
}

/// The tables for the next integral.
fn fresh(tables: &mut Tables, shared: bool) -> &mut Tables {
    if !shared {
        *tables = Tables::default();
    }
    tables
}

fn all<T: Value, R: Copy>(n: usize, f: &mut Blocks<T>, one: &mut One<T, R>, max_bytes: usize) -> Result<Vec<Outcome<R>>, Error> {
    let mut out = Vec::new();
    out.try_reserve_exact(n).map_err(|_| Error::Memory)?;
    for from in (0..n).step_by(SIDE_BY_SIDE) {
        batch(from, (from + SIDE_BY_SIDE).min(n), f, one, max_bytes, &mut out)?;
    }
    Ok(out)
}

/// The integrals number i from a[i] to b[i]. Each gets the bits that `tanhsinh_blocks` would give it alone, and those that are done are not
/// asked for any more. `max_bytes` holds for the points and values kept here, and again for the tables and points of one integral.
pub fn tanhsinh_many(f: &mut Blocks<f64>, a: &[f64], b: &[f64], options: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<Outcome<f64>>, Error> {
    if a.len() != b.len() {
        return Err(Error::Length);
    }
    let (mut tables, shared) = (Tables::default(), shared(options.max_level, options.max_bytes));
    let mut one = |i: usize, g: &mut dyn FnMut(&[f64], &mut [f64]) -> Result<(), Stop>| quad::real(g, a[i], b[i], options, fresh(&mut tables, shared), cancel);
    all(a.len(), f, &mut one, options.max_bytes)
}

/// The integral number i of an f with values T, which `into` makes dequad's.
#[allow(clippy::too_many_arguments)]
fn mapped<T: Value, S: dequad::Sample>(g: &mut dyn FnMut(&[f64], &mut [T]) -> Result<(), Stop>, into: &dyn Fn(T) -> S, a: f64, b: f64, options: &Options, tables: &mut Tables, cancel: &mut dyn FnMut() -> bool) -> Result<quad::Whole, Error> {
    let (mut x, mut y) = (Vec::new(), Vec::new());
    let mut h = |at: &[crate::At], out: &mut [S]| {
        x.clear();
        x.extend(at.iter().map(|p| p.x));
        y.clear();
        y.resize(x.len(), T::NONE);
        g(&x, &mut y)?;
        out.iter_mut().zip(&y).for_each(|(o, v)| *o = into(*v));
        Ok(())
    };
    quad::integral(&mut h, a, b, options, dequad::Reach::X, tables, cancel)
}

/// `tanhsinh_many` for complex values.
pub fn tanhsinh_many_complex(f: &mut Blocks<Complex>, a: &[f64], b: &[f64], options: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<Outcome<Complex>>, Error> {
    if a.len() != b.len() {
        return Err(Error::Length);
    }
    let (mut tables, shared) = (Tables::default(), shared(options.max_level, options.max_bytes));
    let mut one = |i: usize, g: &mut dyn FnMut(&[f64], &mut [Complex]) -> Result<(), Stop>| {
        let r = mapped(g, &|v| dequad::Complex { re: v.re, im: v.im }, a[i], b[i], options, fresh(&mut tables, shared), cancel)?;
        Ok(Outcome { value: Complex { re: r.value.re, im: r.value.im }, error: r.error, status: r.plain(options), evaluations: r.evaluations, level: r.level })
    };
    all(a.len(), f, &mut one, options.max_bytes)
}

/// `tanhsinh_many` for an f given by its logarithm, with any phase; value, error and tolerances are logarithms as in `tanhsinh_log`. An `arg` that is the f64 of a whole
/// multiple of pi is that multiple.
pub fn tanhsinh_many_log(f: &mut Blocks<Polar>, a: &[f64], b: &[f64], options: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<Outcome<Polar>>, Error> {
    if a.len() != b.len() {
        return Err(Error::Length);
    }
    let (atol, rtol) = (options.atol, options.rtol);
    let (options, shift) = quad::from_logs(options)?;
    let (mut tables, shared) = (Tables::default(), shared(options.max_level, options.max_bytes));
    let into = |v: Polar| {
        let half_turns = (v.arg / std::f64::consts::PI).round();
        let (im, re) = if v.arg == half_turns * std::f64::consts::PI { (0.0, if half_turns % 2.0 == 0.0 { 1.0 } else { -1.0 }) } else { v.arg.sin_cos() };
        quad::scaled(v.ln_abs - shift, re, im)
    };
    let mut one = |i: usize, g: &mut dyn FnMut(&[f64], &mut [Polar]) -> Result<(), Stop>| {
        let r = mapped(g, &into, a[i], b[i], &options, fresh(&mut tables, shared), cancel)?;
        let value = if r.value.re.is_nan() { Polar::NONE } else { Polar { ln_abs: r.ln_abs + shift, arg: r.unit.1.atan2(r.unit.0) } };
        let error = r.ln_error + shift;
        Ok(Outcome { value, error, status: r.status.told(error, atol.max(rtol + value.ln_abs)), evaluations: r.evaluations, level: r.level })
    };
    all(a.len(), f, &mut one, options.max_bytes)
}

/// The series number i from a[i] to b[i] with step[i]; as `tanhsinh_many`.
pub fn nsum_many(f: &mut Blocks<f64>, a: &[f64], b: &[f64], step: &[f64], signs: Signs, options: &SumOptions, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<Outcome<f64>>, Error> {
    if a.len() != b.len() || a.len() != step.len() {
        return Err(Error::Length);
    }
    let (mut tables, shared) = (Tables::default(), shared(crate::series::LEVEL, options.max_bytes));
    let mut one = |i: usize, g: &mut dyn FnMut(&[f64], &mut [f64]) -> Result<(), Stop>| crate::series::series(&mut |x, y| g(x, y), a[i], b[i], step[i], signs, options, fresh(&mut tables, shared), &mut || cancel());
    all(a.len(), f, &mut one, options.max_bytes)
}

/// `nsum_many` for terms given by their logarithms, as `nsum_log`.
pub fn nsum_many_log(f: &mut Blocks<Log>, a: &[f64], b: &[f64], step: &[f64], signs: Signs, options: &SumOptions, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<Outcome<Log>>, Error> {
    if a.len() != b.len() || a.len() != step.len() {
        return Err(Error::Length);
    }
    let (mut tables, shared) = (Tables::default(), shared(crate::series::LEVEL, options.max_bytes));
    let mut one = |i: usize, g: &mut dyn FnMut(&[f64], &mut [Log]) -> Result<(), Stop>| crate::series::in_logs(g, a[i], b[i], step[i], signs, options, fresh(&mut tables, shared), cancel);
    all(a.len(), f, &mut one, options.max_bytes)
}
