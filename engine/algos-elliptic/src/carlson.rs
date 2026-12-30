//! Carlson's elliptic integrals as scipy.special's ufuncs (engine/algo-elliptic-carlson), for lib/_packs/elliptic_carlson.py.

use algohost::*;
use sf_carlson::{scipy as sp, Error, C64};

const NAN: f64 = f64::NAN;

/// The function's number is its place here: how many arguments it has.
const ARGUMENTS: [usize; 7] = [2, 3, 3, 3, 4, 2, 2];
const RC: usize = 0;
const RD: usize = 1;
const RF: usize = 2;
const RG: usize = 3;
const RJ: usize = 4;
const F: usize = 5;

fn real(which: usize, a: &[f64; 4]) -> f64 {
    let [x, y, z, p] = *a;
    match which {
        RC => sp::elliprc(x, y),
        RD => sp::elliprd(x, y, z),
        RF => sp::elliprf(x, y, z),
        RG => sp::elliprg(x, y, z),
        RJ => sp::elliprj(x, y, z, p),
        F => sp::ellipkinc(x, y),
        _ => sp::ellipeinc(x, y),
    }
}

/// A complex value as SciPy gives it at zeros, infinities and on the cut, or None where SciPy has a value and the pack
/// has not.
fn complex(which: usize, a: &[C64]) -> Option<C64> {
    let nan = C64::new(NAN, NAN);
    let zero = |c: &C64| c.re == 0.0 && c.im == 0.0;
    let both = |c: &C64| c.re.is_infinite() && c.im.is_infinite();
    let on_cut = |c: &C64| c.im == 0.0 && c.re < 0.0;
    if a.iter().any(|c| c.re.is_nan() || c.im.is_nan()) {
        return Some(nan);
    }
    // the arguments that may not be on the cut: without y of RC and p of RJ
    let plain = match which {
        RC => 1,
        _ => 3,
    };
    let zeros = a[..3.min(a.len())].iter().filter(|c| zero(c)).count();
    if which == RG && zeros == 2 {
        // sqrt(z)/2, on the cut too: its side is the sign of the imaginary zero
        if let Some(z) = a.iter().find(|c| on_cut(c)) {
            return Some(C64::new(0.0, (z.re.abs().sqrt() / 2.0).copysign(z.im)));
        }
        if let Some(z) = a.iter().find(|c| both(c)) {
            return Some(C64::new(f64::INFINITY, z.im));
        }
    }
    if a[..plain].iter().any(on_cut) {
        // (SciPy has RG's limit from one side if one of the others is 0, and no value otherwise)
        return if which == RG && zeros == 1 && a.iter().all(|c| c.re.is_finite() && c.im.is_finite()) { None } else { Some(nan) };
    }
    if a.iter().any(|c| c.re.is_infinite() || c.im.is_infinite()) {
        // the limits (SciPy has nan where both parts of an argument that may not be on the cut are infinite)
        let inf = Some(C64::new(f64::INFINITY, 0.0));
        return match which {
            _ if a[..plain].iter().any(both) => Some(nan),
            RG => inf,
            RC if zero(&a[1]) => Some(nan),
            RD if zero(&a[2]) => inf,
            RJ if zeros >= 2 && !zero(&a[3]) => inf,
            _ => Some(C64::new(0.0, 0.0)),
        };
    }
    if which == RJ && zero(&a[3]) {
        return Some(nan);
    }
    let r = match which {
        RC => sf_carlson::rc_c(a[0], a[1]),
        RD => sf_carlson::rd_c(a[0], a[1], a[2]),
        RF => sf_carlson::rf_c(a[0], a[1], a[2]),
        RG => sf_carlson::rg_c(a[0], a[1], a[2]),
        _ => sf_carlson::rj_c(a[0], a[1], a[2], a[3]),
    };
    match r {
        Ok(v) => Some(v.value),
        Err(Error::TwoZeros) => Some(C64::new(f64::INFINITY, 0.0)),
        Err(Error::Pole) => Some(if which == RD { C64::new(f64::INFINITY, 0.0) } else { nan }),
        // (RJ outside Carlson's conditions, where SciPy has nan too)
        Err(_) if which == RJ => Some(nan),
        Err(_) => None,
    }
}

/// One function at every element.  Arrays: its arguments, float64, each of all elements or of one for all; after these,
/// for complex ones, their imaginary parts.  Numbers: the function (`ARGUMENTS`), 1 for complex, the elements.
/// Results: the values (complex: real, then imaginary parts), and the place of the first element without a value that
/// SciPy has (else -1), where the call ends.
pub const CARLSON: Kernel = Kernel {
    name: "carlson",
    what: "An elliptic integral",
    // the values beside the arguments; the numbers of one element's ball arithmetic (measured: under 0.3 MB)
    need: |x, _| {
        let &[_, complex, n] = x else { return Need::default() };
        let values = 8.0 * n * (1.0 + complex);
        Need { work: values + 1048576.0, largest: (8.0 * n).max(65536.0), results: values + 8.0 }
    },
    run: |call| {
        let [which, is_complex, n] = call.numbers()?;
        let (which, is_complex, n) = (which as usize, is_complex != 0.0, n as usize);
        let count = *ARGUMENTS.get(which).ok_or(HOST)?;
        if is_complex && which >= F {
            return Err(HOST);
        }
        let parts = if is_complex { 2 } else { 1 };
        let mut args = Vec::with_capacity(parts * count);
        for i in 0..parts * count {
            let a = call.f64s(i)?;
            if a.len() != n && a.len() != 1 {
                return Err(HOST);
            }
            args.push(a);
        }
        let (mut out, mut imag) = (Vec::new(), Vec::new());
        out.try_reserve_exact(n).map_err(|_| MEMORY)?;
        if is_complex {
            imag.try_reserve_exact(n).map_err(|_| MEMORY)?;
        }
        let mut refused = -1.0;
        // (an element takes some microseconds, or in ball arithmetic a millisecond, at the ends of the range a few hundred)
        let between = if is_complex || which >= F { 1 } else { 64 };
        for i in 0..n {
            if i % between == 0 && stop() {
                return Err(STOPPED);
            }
            let mut x = [0.0; 8];
            for (x, a) in x.iter_mut().zip(&args) {
                *x = if a.len() == 1 { a[0] } else { a[i] };
            }
            if is_complex {
                let z: [C64; 4] = std::array::from_fn(|j| if j < count { C64::new(x[j], x[count + j]) } else { C64::new(0.0, 0.0) });
                let Some(v) = complex(which, &z[..count]) else {
                    refused = i as f64;
                    out.resize(n, NAN);
                    imag.resize(n, NAN);
                    break;
                };
                out.push(v.re);
                imag.push(v.im);
            } else {
                out.push(real(which, &[x[0], x[1], x[2], x[3]]));
            }
        }
        call.give_f64s(out)?;
        if is_complex {
            call.give_f64s(imag)?;
        }
        call.give_f64s(vec![refused])
    },
};
