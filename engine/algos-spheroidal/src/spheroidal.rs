//! Spheroidal wave functions (engine/algo-spheroidal-spheroidal), for lib/_packs/spheroidal_spheroidal.py.

use algohost::*;
use spf_spheroidal::{need, Error, Kind, Spheroidal, What};

const FUNCTIONS: [What; 4] = [What::Characteristic, What::Angular, What::Radial1, What::Radial2];

/// One function at many (m, n, c, x).  Arrays: m, n, c, x (None for the characteristic value) and characteristic values
/// to check (or None), of one length; places with the same m, n, c side by side share their work.  Numbers: the function
/// (0 characteristic value, 1 angular, 2 and 3 radial of the first and second kind), 1 for oblate, the largest n and |c|,
/// the smallest x that is at least 1.1 (for the second kind's memory; or more than 2), the levels of precision allowed.
/// Results: the values, the slopes, and [how many places are done]: fewer than all if the next one needs more levels (the
/// caller asks again with more, so that each call knows its memory before it starts).  NaN where a characteristic value
/// is not the mode's, or x is outside the function's interval.
pub const VALUES: Kernel = Kernel {
    name: "spheroidal",
    what: "Spheroidal wave functions",
    // (one mode at a time, by engine/algo-spheroidal-spheroidal/src/memory.rs, which has the derivation; the results)
    need: |x, len| {
        let (&[what, oblate, n, c, low, levels], &[places, ..]) = (x, len) else { return Need::default() };
        let Some(&what) = FUNCTIONS.get(what as usize) else { return Need::default() };
        let one = need(what, oblate == 1.0, n, c, low, levels as usize);
        Need { work: one.all + 16.0 * places + 64.0, largest: one.largest.max(8.0 * places), results: 16.0 * places + 8.0 }
    },
    run: |call| {
        let [what, oblate, _, _, _, levels] = call.numbers()?;
        let what = *FUNCTIONS.get(what as usize).ok_or(HOST)?;
        let kind = if oblate == 1.0 { Kind::Oblate } else { Kind::Prolate };
        let (m, n, c, x, cv) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?, call.f64s_or_none(3)?, call.f64s_or_none(4)?);
        let places = m.len();
        if [&n, &c].into_iter().chain(&x).chain(&cv).any(|a| a.len() != places) {
            return Err(HOST);
        }
        let (mut values, mut slopes) = (vec![f64::NAN; places], vec![f64::NAN; places]);
        let mut mode: Option<Spheroidal> = None;
        let mut done = 0;
        while done < places {
            let i = done;
            // (a mode of few rows asks the host by itself only now and then)
            if stop() {
                return Err(STOPPED);
            }
            if i == 0 || (m[i], n[i], c[i].to_bits()) != (m[i - 1], n[i - 1], c[i - 1].to_bits()) {
                mode = None;
            }
            let s = match &mut mode {
                Some(s) => s,
                None => {
                    let mut s = Spheroidal::new(kind, m[i] as i64, n[i] as i64, c[i]).map_err(|_| HOST)?;
                    s.set_levels(levels as usize);
                    mode.insert(s)
                }
            };
            let checked = cv.as_ref().map_or(Ok(()), |cv| s.accepts(cv[i], &mut stop));
            match checked.and_then(|_| s.value(what, x.as_ref().map_or(0.0, |x| x[i]), &mut stop)) {
                Ok(v) => (values[i], slopes[i]) = (v.value, v.derivative),
                Err(Error::Cancelled) => return Err(STOPPED),
                Err(Error::NoConvergence) => break,
                Err(Error::NotCharacteristic | Error::Domain) => {}
                Err(Error::Modes | Error::TooLarge) => return Err(HOST),
            }
            done += 1;
        }
        call.give_f64s(values)?;
        call.give_f64s(slopes)?;
        call.give_f64s(vec![done as f64])
    },
};
