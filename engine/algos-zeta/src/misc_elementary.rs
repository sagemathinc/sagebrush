//! SciPy's elementary helper functions that keep their digits next to a cancellation (engine/algo-zeta-misc-elementary),
//! for lib/_packs/zeta_misc_elementary.py.

use algohost::*;
use misc_elementary as m;

/// How many values between two polls.  The slowest, Owen's T, takes under a microsecond, a degree function of an angle
/// near 1e308 a few.
const BLOCK: usize = 4096;

/// A function of one, two or three doubles.
enum F {
    One(fn(f64) -> f64),
    Two(fn(f64, f64) -> f64),
    Three(fn(f64, f64, f64) -> f64),
}

/// The functions by their number, in the order of FUNCTIONS in the Python file.
fn function(number: f64) -> Option<F> {
    use F::*;
    const TABLE: [F; 21] = [
        One(m::exprel),
        One(m::cosm1),
        One(m::round),
        One(m::gammasgn),
        One(m::sindg),
        One(m::cosdg),
        One(m::tandg),
        One(m::cotdg),
        Two(m::powm1),
        Two(m::boxcox),
        Two(m::boxcox1p),
        Two(m::inv_boxcox),
        Two(m::inv_boxcox1p),
        Two(m::huber),
        Two(m::pseudo_huber),
        Two(m::owens_t),
        Two(m::diric),
        Two(m::xlogy),
        Two(m::xlog1py),
        Three(m::radian),
        One(m::sinc),
    ];
    if !(0.0..TABLE.len() as f64).contains(&number) {
        return None;
    }
    TABLE.into_iter().nth(number as usize)
}

/// A function's values.  Arrays: its arguments, of n numbers each, or of one, which stands for n equal ones; one of them
/// at least has n.  Numbers: the function's, and n.  Result: n values.
pub const VALUES: Kernel = Kernel {
    name: "misc_elementary",
    what: "an elementary function",
    // The values take the place of the first argument that has n numbers, so a call makes no array of its own: what it
    // needs are its arguments, which the host counts, and room to copy out one of n numbers.
    need: |x, _| {
        let &[_, n] = x else { return Need::default() };
        Need { work: 0.0, largest: 0.0, results: 8.0 * n }
    },
    run: |call| {
        let [number, n] = call.numbers()?;
        let (f, n) = (function(number).ok_or(HOST)?, n as usize);
        let count = match f {
            F::One(_) => 1,
            F::Two(_) => 2,
            F::Three(_) => 3,
        };
        let mut a: Vec<Vec<f64>> = (0..count).map(|i| call.f64s(i)).collect::<Result<_, _>>()?;
        if a.iter().any(|v| v.len() != n && v.len() != 1) {
            return Err(HOST);
        }
        let to = a.iter().position(|v| v.len() == n).ok_or(HOST)?;
        for from in (0..n).step_by(BLOCK) {
            if stop() {
                return Err(STOPPED);
            }
            for i in from..n.min(from + BLOCK) {
                let x = |k: usize| if a[k].len() == 1 { a[k][0] } else { a[k][i] };
                let v = match f {
                    F::One(f) => f(x(0)),
                    F::Two(f) => f(x(0), x(1)),
                    F::Three(f) => f(x(0), x(1), x(2)),
                };
                a[to][i] = v;
            }
        }
        call.give(Array::F64(a.swap_remove(to)), &[n])
    },
};
