//! Derivatives and zeros of Bessel functions, spherical and Riccati-Bessel functions (engine/algo-bessel-bessel-deriv-zeros),
//! for lib/_packs/bessel_bessel_deriv_zeros.py.

use algohost::*;
use spf_bessel_deriv_zeros::{derivative_or_stop, hankel_derivative_or_stop, riccati, spherical_or_stop, zeros, Error, Function, Kind, Status, Value};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::OutOfMemory => MEMORY,
        Error::Argument => own(0),
        Error::TooLarge => own(1),
        Error::NoConvergence => own(2),
    }
}

fn kind(k: f64) -> Result<Kind, i32> {
    [Kind::J, Kind::Y, Kind::I, Kind::K].get(k as usize).copied().ok_or(HOST)
}

/// Why an element has no value: the first of the two numbers that an elementwise kernel gives, 0 if all have one.
const TOO_LARGE: f64 = 1.0;
const NO_DIGITS: f64 = 2.0;

fn refusal(v: Value) -> Option<f64> {
    match v.status {
        Status::TooLarge => Some(TOO_LARGE),
        Status::NoPrecision => Some(NO_DIGITS),
        _ => None,
    }
}

/// The error leaves no correct digit in a value of the size `scale`
fn lost(v: Value, scale: f64) -> bool {
    v.status == Status::Ok && v.error > scale * 2f64.powi(-30)
}

/// The k-th derivative, or why there is none.  A high derivative of a large order can be far smaller than the terms it is
/// the sum of, and then the double is noise.  Next to a zero it is small too, and right as an absolute number: there the
/// next derivative is not small.
fn checked(kind: Kind, nu: f64, x: f64, k: usize) -> Result<Result<f64, f64>, i32> {
    let v = derivative_or_stop(kind, nu, x, k, &stop).map_err(code)?;
    if let Some(why) = refusal(v) {
        return Ok(Err(why));
    }
    if lost(v, v.value.abs()) {
        let next = derivative_or_stop(kind, nu, x, k + 1, &stop).map_err(code)?;
        if !(next.error <= next.value.abs() / 2.0) || lost(v, v.value.abs().max((x * next.value).abs())) {
            return Ok(Err(NO_DIGITS));
        }
    }
    Ok(Ok(v.value))
}

/// The elements of arrays 0 (orders, float64) and 1 (arguments, float64, as many) through `f`: gives [0, 0] and the `parts` arrays of
/// values, or only [why, which] for the first element without a value.
fn each<const P: usize>(call: &mut Call, mut f: impl FnMut(f64, f64) -> Result<Result<[f64; P], f64>, i32>) -> Result<(), i32> {
    let (orders, xs) = (call.f64s(0)?, call.f64s(1)?);
    if orders.len() != xs.len() {
        return Err(HOST);
    }
    let mut out = [const { Vec::new() }; P];
    for part in &mut out {
        part.try_reserve_exact(xs.len()).map_err(|_| MEMORY)?;
    }
    for (i, (&nu, &x)) in orders.iter().zip(&xs).enumerate() {
        if stop() {
            return Err(STOPPED);
        }
        match f(nu, x)? {
            Ok(v) => out.iter_mut().zip(v).for_each(|(part, v)| part.push(v)),
            Err(why) => return call.give_f64s(vec![why, i as f64]),
        }
    }
    call.give_f64s(vec![0.0, 0.0])?;
    out.into_iter().try_for_each(|part| call.give_f64s(part))
}

// What `each` needs beside its arrays: its results, 8 bytes a value.
fn elementwise(n: f64, parts: f64, extra: f64) -> Need {
    Need { work: 8.0 * parts * n + extra, largest: 8.0 * n, results: 8.0 * parts * n + 16.0 }
}

/// Derivatives in x of J, Y, I, K, element by element.  Arrays: orders, arguments.  Numbers: 0 to 3 for J, Y, I, K, and k.
/// Results: those of `each`, one array of values.  NaN at an infinite argument, except for K, as SciPy.
pub const DERIVATIVE: Kernel = Kernel {
    name: "bessel-deriv-zeros-derivative",
    what: "a derivative of a Bessel function",
    // (the k + 2 binomial weights, float64, and for k + 1 <= 128 also as 16-byte integers)
    need: |x, len| {
        let (&[_, k], &[n, ..]) = (x, len) else { return Need::default() };
        elementwise(n, 1.0, 8.0 * (k + 2.0) + 16.0 * 129.0)
    },
    run: |call| {
        let [which, k] = call.numbers()?;
        let kind = kind(which)?;
        each(call, |nu, x| {
            if x.is_infinite() && kind != Kind::K {
                return Ok(Ok([f64::NAN]));
            }
            Ok(checked(kind, nu, x, k as usize)?.map(|v| [v]))
        })
    },
};

/// Derivatives of the Hankel functions H1, H2, element by element.  Arrays: orders, arguments.  Numbers: 1 for H2, and k.
/// Results: those of `each`, the real and the imaginary parts.  NaN at 0 and at infinity, as SciPy.
pub const HANKEL: Kernel = Kernel {
    name: "bessel-deriv-zeros-hankel",
    what: "a derivative of a Hankel function",
    // (as above; one derivative at a time)
    need: |x, len| {
        let (&[_, k], &[n, ..]) = (x, len) else { return Need::default() };
        elementwise(n, 2.0, 8.0 * (k + 2.0) + 16.0 * 129.0)
    },
    run: |call| {
        let [second, k] = call.numbers()?;
        let (second, k) = (second != 0.0, k as usize);
        each(call, |nu, x| {
            if x == 0.0 || x.is_infinite() {
                return Ok(Ok([f64::NAN; 2]));
            }
            if x > 0.0 {
                let (re, im) = (checked(Kind::J, nu, x, k)?, checked(Kind::Y, nu, x, k)?);
                return Ok(re.and_then(|re| im.map(|im| [re, if second { -im } else { im }])));
            }
            let h = hankel_derivative_or_stop(second, nu, x, k, &stop).map_err(code)?;
            let size = h.re.value.abs().max(h.im.value.abs());
            if let Some(why) = refusal(h.re).or(refusal(h.im)) {
                return Ok(Err(why));
            }
            Ok(if lost(h.re, size) || lost(h.im, size) { Err(NO_DIGITS) } else { Ok([h.re.value, h.im.value]) })
        })
    },
};

/// Spherical Bessel functions j, y, i, k (with the factor pi/2) or their first derivatives, element by element.  Arrays:
/// degrees (whole numbers >= 0, or NaN), arguments.  Numbers: 0 to 3 for j, y, i, k; 1 for the derivative.  Results: those of `each`, one
/// array of values.
pub const SPHERICAL: Kernel = Kernel {
    name: "bessel-deriv-zeros-spherical",
    what: "a spherical Bessel function",
    need: |_, len| elementwise(len.first().copied().unwrap_or(0.0), 1.0, 0.0),
    run: |call| {
        let [which, derivative] = call.numbers()?;
        let kind = kind(which)?;
        each(call, |n, x| {
            if !(n >= 0.0) {
                return Ok(Ok([f64::NAN]));
            }
            let v = spherical_or_stop(kind, n as u64, x, derivative != 0.0, &stop).map_err(code)?;
            Ok(refusal(v).map_or(Ok([v.value]), Err))
        })
    },
};

/// x j_k(x) or x y_k(x) for k = 0 to n, and the derivatives.  Numbers: 1 for y, n, x.  Results: the values, the derivatives.
pub const RICCATI: Kernel = Kernel {
    name: "bessel-deriv-zeros-riccati",
    what: "a list of Riccati-Bessel functions",
    // (two lists of `Value`, 24 bytes an entry, and the first result made from them: the first list is gone before the second result)
    need: |x, _| {
        let &[_, n, _] = x else { return Need::default() };
        Need { work: (48.0 + 8.0) * (n + 1.0), largest: 24.0 * (n + 1.0), results: 16.0 * (n + 1.0) }
    },
    run: |call| {
        let [second, n, x] = call.numbers()?;
        let (values, derivatives) = riccati(second != 0.0, n as usize, x, &stop).map_err(code)?;
        for list in [values, derivatives] {
            give_each(call, &list, |v| v.value)?;
        }
        Ok(())
    },
};

/// The first zeros of J, Y, J' or Y' for x > 0.  Numbers: 0 to 3 for these, the order >= 0, how many.  Result: the zeros.
pub const ZEROS: Kernel = Kernel {
    name: "bessel-deriv-zeros-zeros",
    what: "a list of zeros of a Bessel function",
    // (a list of `Zero`, 24 bytes each, and the result made from it)
    need: |x, _| {
        let &[_, _, count] = x else { return Need::default() };
        Need { work: 32.0 * count, largest: 24.0 * count, results: 8.0 * count }
    },
    run: |call| {
        let [function, nu, count] = call.numbers()?;
        let function = *[Function::J, Function::Y, Function::DJ, Function::DY].get(function as usize).ok_or(HOST)?;
        let list = zeros(function, nu, count as usize, &stop).map_err(code)?;
        give_each(call, &list, |z| z.x)
    },
};

/// The next result: a number of each item.
fn give_each<T>(call: &mut Call, list: &[T], f: impl Fn(&T) -> f64) -> Result<(), i32> {
    let mut out = Vec::new();
    out.try_reserve_exact(list.len()).map_err(|_| MEMORY)?;
    out.extend(list.iter().map(f));
    call.give_f64s(out)
}
