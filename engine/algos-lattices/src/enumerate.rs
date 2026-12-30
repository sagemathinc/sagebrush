//! Short and closest vectors and theta series of a positive definite integer form (engine/algo-lattices-enum), for
//! lib/_packs/lattices_enum.py.
//!
//! Every kernel's array 0 is text: whole numbers between blanks, as they may have any size.  First the form's matrix and
//! then the change of basis, n^2 numbers each, then the kernel's own.  Vectors come back as doubles where these hold all
//! of them, else as text: results [entries, n a vector], [values], both of them the one or the other.

use algohost::*;
use lattice_enum::{BigInt, Error, Form, Found, Host};

/// For the matrices: the search's own numbers have the size of the form's minors, n times as long as an entry.
fn need(numbers: &[f64], lengths: &[f64]) -> Need {
    let (n, text) = (numbers.first().copied().unwrap_or(0.0), lengths.first().copied().unwrap_or(0.0));
    // (an integer: 40 bytes and its digits; some ten matrices, and minors in a few)
    let digits = text / (n * n).max(1.0);
    let work = 1048576.0 + 8.0 * text + 16.0 * n * n * (64.0 + 2.0 * n * digits);
    Need { work, largest: work / 4.0, results: 65536.0 }
}

fn code(e: Error) -> i32 {
    match e {
        Error::Stopped => STOPPED,
        Error::Memory => STOPPED, // (`room` said no: the host explains it)
        Error::NotDefinite => own(0),
        Error::Sizes | Error::NotSymmetric | Error::NotUnimodular => HOST,
    }
}

/// The form of a call and the numbers after it.
fn form(call: &mut Call, n: usize) -> Result<(Form, Vec<BigInt>), i32> {
    let text = String::from_utf8(call.u8s(0)?).map_err(|_| HOST)?;
    let mut all = text.split_ascii_whitespace().map(str::parse).collect::<Result<Vec<BigInt>, _>>().map_err(|_| HOST)?;
    let square = n.checked_mul(n).filter(|s| all.len() >= 2 * s).ok_or(HOST)?;
    let rest = all.split_off(2 * square);
    Ok((Form::new(n, &all[..square], Some(&all[square..])).map_err(code)?, rest))
}

fn give(call: &mut Call, n: usize, found: Found) -> Result<(), i32> {
    let count = found.len();
    match found {
        Found::Doubles { vectors, values } => {
            call.give(Array::F64(vectors), &[count, n])?;
            call.give_f64s(values)
        }
        Found::Big { vectors, values } => {
            for v in [vectors, values] {
                let mut text = String::new();
                for x in v {
                    text.push_str(&x.to_string());
                    text.push(' ');
                }
                let bytes = text.into_bytes();
                let length = bytes.len();
                call.give(Array::U8(bytes), &[length])?;
            }
            Ok(())
        }
    }
}

fn run(call: &mut Call, search: impl FnOnce(&Form, &[BigInt], &mut Host) -> Result<Found, Error>) -> Result<(), i32> {
    let [n] = call.numbers()?;
    let n = n as usize;
    let (form, rest) = form(call, n)?;
    let base = need(&[n as f64], &[0.0]).work;
    let mut room = |bytes: usize| room(&Need { work: base + bytes as f64, largest: bytes as f64 / 2.0, results: 0.0 });
    let found = search(&form, &rest, &mut Host { stop: &mut stop, room: &mut room }).map_err(code)?;
    give(call, n, found)
}

/// Own numbers: low, high.
pub const SHORT: Kernel = Kernel {
    name: "enum-short",
    what: "short vectors",
    need,
    run: |call| {
        run(call, |f, r, h| match r {
            [low, high] => f.short(low, high, h),
            _ => Err(Error::Sizes),
        })
    },
};

pub const MINIMUM: Kernel =
    Kernel { name: "enum-minimum", what: "shortest vectors", need, run: |call| run(call, |f, _, h| f.minimum(h)) };

/// Own number: the value.
pub const REPRESENT: Kernel = Kernel {
    name: "enum-represent",
    what: "a vector of a given value",
    need,
    run: |call| {
        run(call, |f, r, h| match r {
            [value] => f.represent(value, h),
            _ => Err(Error::Sizes),
        })
    },
};

/// Own numbers: m, and the n of t, for the point t/m; the values come back times m^2.
pub const CLOSEST: Kernel = Kernel {
    name: "enum-closest",
    what: "closest vectors",
    need,
    run: |call| {
        run(call, |f, r, h| match r {
            [m, t @ ..] => f.closest(m, t, h),
            _ => Err(Error::Sizes),
        })
    },
};

/// Numbers: n and the bound.  Result: how many vectors have the value 0, 1, ..., bound.
pub const THETA: Kernel = Kernel {
    name: "enum-theta",
    what: "a theta series",
    need: |numbers, lengths| {
        let bytes = 8.0 * (numbers.get(1).copied().unwrap_or(0.0) + 1.0);
        let n = need(numbers, lengths);
        Need { work: n.work + 2.0 * bytes, largest: n.largest.max(bytes), results: bytes }
    },
    run: |call| {
        let [n, bound] = call.numbers()?;
        let (form, _) = form(call, n as usize)?;
        // (its memory is in `need`)
        let counts = form.theta(bound as usize, &mut Host { stop: &mut stop, room: &mut |_| true }).map_err(code)?;
        call.give_f64s(counts.into_iter().map(|c| c as f64).collect())
    },
};
