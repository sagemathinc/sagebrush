//! Kelvin and Struve functions, their integrals and zeros (engine/algo-cylinder-kelvin-struve), for
//! lib/_packs/cylinder_kelvin_struve.py.

use algohost::*;
use spf_kelvin_struve::*;

/// The functions of one number, by the number of a call: `ALL`'s order, then the integrals.
const ONE: [fn(f64) -> Value; 11] = [ber, bei, ker, kei, berp, beip, kerp, keip, itstruve0, it2struve0, itmodstruve0];
/// Those of an order and a number.
const TWO: [fn(f64, f64) -> Value; 2] = [struve, modstruve];

/// An element can take 4 ms, in WebAssembly more, so `stop` is asked before every 4th.
fn poll(i: usize) -> Result<(), i32> {
    if i % 4 == 0 && stop() { Err(STOPPED) } else { Ok(()) }
}

fn code(e: ZeroError) -> i32 {
    match e {
        ZeroError::Stopped => STOPPED,
        ZeroError::NoMemory => MEMORY,
        ZeroError::NotPositive => own(0),
        ZeroError::TooMany => own(1),
    }
}

/// The values, and the first element (its number, or -1) that is outside the pack's range: its value is NaN, and the
/// caller must not take it for one.
struct Outside(f64);

impl Outside {
    fn see(&mut self, i: usize, v: Value) -> f64 {
        if v.status == Status::OutOfRange && self.0 < 0.0 {
            self.0 = i as f64;
        }
        v.value
    }
}

/// One function over arrays.  Arrays: x for a function of one number; the orders and x for the other two, of the same
/// length, or one of them of length 1.  Numbers: which (0 to 10: `ONE`, 11 and 12: `TWO`).
/// Results: the values, [the first element outside the range, or -1].
pub const VALUES: Kernel = Kernel {
    name: "kelvin-struve",
    what: "a Kelvin or Struve function",
    // (one array of the values; the sums in balls take some kB at a time)
    need: |_, len| {
        let n = len.iter().fold(0.0, |a: f64, &b| a.max(b));
        Need { work: 8.0 * n + 65536.0, largest: 8.0 * n, results: 8.0 * n }
    },
    run: |call| {
        let [which] = call.numbers()?;
        let which = which as usize;
        let mut outside = Outside(-1.0);
        let a = call.f64s(0)?;
        let mut out = Vec::new();
        if let Some(f) = ONE.get(which) {
            out.try_reserve_exact(a.len()).map_err(|_| MEMORY)?;
            for (i, &x) in a.iter().enumerate() {
                poll(i)?;
                out.push(outside.see(i, f(x)));
            }
        } else {
            let f = TWO.get(which - ONE.len()).ok_or(HOST)?;
            let x = call.f64s(1)?;
            let n = a.len().max(x.len());
            if [a.len(), x.len()].iter().any(|&m| m != n && m != 1) {
                return Err(HOST);
            }
            out.try_reserve_exact(n).map_err(|_| MEMORY)?;
            let at = |v: &[f64], i: usize| if v.len() == 1 { v[0] } else { v[i] };
            for i in 0..n {
                poll(i)?;
                out.push(outside.see(i, f(at(&a, i), at(&x, i))));
            }
        }
        call.give_f64s(out)?;
        call.give_f64s(vec![outside.0])
    },
};

/// All eight Kelvin functions, at the cost of one.  Array: x.  Results: ber + i bei, ker + i kei and their derivatives,
/// each the real and the imaginary part by turns, [the first element outside the range, or -1].
pub const KELVIN: Kernel = Kernel {
    name: "kelvin",
    what: "the Kelvin functions",
    // (four arrays of two numbers an element)
    need: |_, len| {
        let n = len.first().copied().unwrap_or(0.0);
        Need { work: 64.0 * n + 65536.0, largest: 16.0 * n, results: 64.0 * n }
    },
    run: |call| {
        let xs = call.f64s(0)?;
        let mut outside = Outside(-1.0);
        let mut out: [Vec<f64>; 4] = Default::default();
        for o in &mut out {
            o.try_reserve_exact(2 * xs.len()).map_err(|_| MEMORY)?;
        }
        for (i, &x) in xs.iter().enumerate() {
            poll(i)?;
            let k = kelvin(x);
            for (o, pair) in out.iter_mut().zip([[k.ber, k.bei], [k.ker, k.kei], [k.berp, k.beip], [k.kerp, k.keip]]) {
                o.extend(pair.map(|v| outside.see(i, v)));
            }
        }
        for o in out {
            call.give_f64s(o)?;
        }
        call.give_f64s(vec![outside.0])
    },
};

/// The first positive zeros.  Numbers: which function (0 to 7, `ALL`; 8: each of them, eight results), how many.
pub const ZEROS: Kernel = Kernel {
    name: "kelvin-zeros",
    what: "the zeros of the Kelvin functions",
    need: |x, _| {
        let &[which, nt] = x else { return Need::default() };
        let all = if which == 8.0 { 64.0 * nt } else { 8.0 * nt };
        Need { work: all, largest: 8.0 * nt, results: all }
    },
    run: |call| {
        let [which, nt] = call.numbers()?;
        if which == 8.0 {
            for z in kelvin_zeros(nt as u64, &mut stop).map_err(code)? {
                call.give_f64s(z)?;
            }
            return Ok(());
        }
        let &f = ALL.get(which as usize).ok_or(HOST)?;
        call.give_f64s(zeros(f, nt as u64, &mut stop).map_err(code)?)
    },
};
