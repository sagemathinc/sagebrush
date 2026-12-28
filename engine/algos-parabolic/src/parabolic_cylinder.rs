//! Parabolic cylinder functions (engine/algo-parabolic-parabolic-cylinder), for lib/_packs/parabolic_parabolic_cylinder.py.

use algohost::*;
use spf_parabolic_cylinder::*;

/// What a direct value takes beside its results: 52 kB at most in 15 s of calls at orders to 10^15 and any argument, and
/// 90 kB of constants that are kept; the arithmetic has 128 bits there, or a few hundred, whatever the input.
const VALUE: f64 = 524288.0;

/// Whether a pair can't be given.  (Every NaN that isn't refused is SciPy's too, or the function's: a NaN argument, an
/// infinite order, the derivative of W at infinity.)
fn refused(p: &Pair, order: f64, x: f64) -> bool {
    [p.f.status, p.d.status].iter().any(|s| match s {
        Status::Ok | Status::Overflow | Status::Underflow => false,
        Status::Domain => order.is_finite() && x.is_finite(),
        Status::Inaccurate | Status::Failed => true,
    })
}

/// D_v(x), V_v(x) or W(a, x) and its derivative in x, one pair an element.  Arrays: the orders and the arguments (float64,
/// of one length, or one of a single number, which serves all).  Numbers: 0 D, 1 V, 2 W.  Results: the values, the
/// derivatives, [the first element that is refused, or -1].
pub const PAIRS: Kernel = Kernel {
    name: "parabolic-cylinder",
    what: "Parabolic cylinder functions",
    // (the results are made here, one number each an element; no other array)
    need: |_, len| {
        let &[v, x, ..] = len else { return Need::default() };
        let n = v.max(x);
        Need { work: 16.0 * n + VALUE, largest: 8.0 * n, results: 16.0 * n }
    },
    run: |call| {
        let [which] = call.numbers()?;
        let one = *[pcfd as fn(f64, f64) -> Pair, pcfvv, pcfw].get(which as usize).ok_or(HOST)?;
        let (v, x) = (call.f64s(0)?, call.f64s(1)?);
        let n = if v.len() == 1 { x.len() } else { v.len() };
        if x.len() != n && x.len() != 1 {
            return Err(HOST);
        }
        let (mut f, mut d) = (room(n)?, room(n)?);
        let (mut bad, mut work) = (-1.0, 0);
        for i in 0..n {
            let (v, x) = (v[if v.len() == 1 { 0 } else { i }], x[if x.len() == 1 { 0 } else { i }]);
            // (a term is a microsecond or more in balls; an element without terms a few nanoseconds)
            if (work > 500 || i % 256 == 0) && stop() {
                return Err(STOPPED);
            }
            if work > 500 {
                work = 0;
            }
            let p = one(v, x);
            work += p.steps;
            if refused(&p, v, x) {
                bad = i as f64;
                break;
            }
            f[i] = p.f.value;
            d[i] = p.d.value;
        }
        call.give_f64s(f)?;
        call.give_f64s(d)?;
        call.give_f64s(vec![bad])
    },
};

/// D or V at the orders v - trunc(v), one further from 0 each time.  Numbers: 0 D, 1 V; v; the orders less one; x.
/// Results: the values, the derivatives, [the first order's number that is refused, or -1].
pub const SEQUENCE: Kernel = Kernel {
    name: "parabolic-cylinder-seq",
    what: "A sequence of parabolic cylinder functions",
    need: |x, _| {
        let &[_, _, n, _] = x else { return Need::default() };
        Need { work: 16.0 * (n + 1.0) + VALUE, largest: 8.0 * (n + 1.0), results: 16.0 * (n + 1.0) }
    },
    run: |call| {
        let [which, v, n, x] = call.numbers()?;
        let n = n as usize;
        let (mut f, mut d) = (room(n + 1)?, room(n + 1)?);
        let mut bad = -1.0;
        let mut put = |i: usize, p: &Pair| {
            if refused(p, v, x) {
                bad = i as f64;
            }
            f[i] = p.f.value;
            d[i] = p.d.value;
        };
        let o = Options::default();
        (if which == 0.0 { pcfd_seq_into(v, n, x, &o, &mut put, &mut stop) } else { pcfvv_seq_into(v, n, x, &o, &mut put, &mut stop) }).map_err(halt)?;
        call.give_f64s(f)?;
        call.give_f64s(d)?;
        call.give_f64s(vec![bad])
    },
};

/// D_0(z), ..., D_n(z) for complex z.  Numbers: n, and the parts of z.  Results: the values and the derivatives, a row of
/// two parts an order, and [the first order that is refused, or -1].  Error 0: z is out of range.
pub const COMPLEX: Kernel = Kernel {
    name: "parabolic-cylinder-complex",
    what: "Parabolic cylinder functions of complex argument",
    // The arithmetic's bits P are doubled from 128 until the recurrence's loss leaves 60 of them, so P < 2 (loss + 60) + 128.
    // The loss is at most that of the same recurrence with all signs positive, log2 of He_n(i |z|) / He_n(z): by the
    // generating function at t = sqrt n, He_n(i r) < sqrt(n!) e^(r sqrt n) n^(1/4) or so, that is 1.45 r sqrt n bits, and
    // for r > 2 sqrt n no more than at 2 sqrt n.  The numbers held at once: about 22 of P bits (measured); 64 are counted.
    need: |x, _| {
        let &[n, re, im] = x else { return Need::default() };
        let loss = 1.45 * (re.hypot(im) * n.sqrt()).min(2.0 * n);
        Need { work: 32.0 * (n + 1.0) + VALUE + 8.0 * (2.0 * (loss + 400.0)), largest: 16.0 * (n + 1.0), results: 32.0 * (n + 1.0) }
    },
    run: |call| {
        let [n, re, im] = call.numbers()?;
        let n = n as usize;
        let (mut f, mut d) = (room(2 * (n + 1))?, room(2 * (n + 1))?);
        let mut bad = -1.0;
        let mut put = |k: usize, p: &CPair| {
            if [p.f.status, p.d.status].iter().any(|s| !matches!(s, Status::Ok | Status::Overflow | Status::Underflow)) {
                bad = k as f64;
            }
            f[2 * k..2 * k + 2].copy_from_slice(&[p.f.re, p.f.im]);
            d[2 * k..2 * k + 2].copy_from_slice(&[p.d.re, p.d.im]);
        };
        pcfd_int_c_into(n, re, im, &mut put, &mut stop).map_err(halt)?;
        call.give(Array::F64(f), &[n + 1, 2])?;
        call.give(Array::F64(d), &[n + 1, 2])?;
        call.give_f64s(vec![bad])
    },
};

fn halt(h: Halt) -> i32 {
    match h {
        Halt::Stopped => STOPPED,
        Halt::Range => own(0),
    }
}

/// n zeros, or no memory
fn room(n: usize) -> Result<Vec<f64>, i32> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| MEMORY)?;
    v.resize(n, 0.0);
    Ok(v)
}
