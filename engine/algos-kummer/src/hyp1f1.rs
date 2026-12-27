//! Confluent hypergeometric functions (engine/algo-kummer-hyp1f1), for lib/_packs/kummer_hyp1f1.py.

use algohost::*;
use spf_hyp1f1::*;

/// (value, imaginary part, 0 or why there is none)
type Point = (f64, f64, u8);

fn state(status: Status, limited: bool) -> Result<u8, i32> {
    match status {
        Status::Stopped => Err(STOPPED),
        Status::Inaccurate | Status::Failed => Ok(if limited { 1 } else { 2 }),
        _ => Ok(0),
    }
}

/// One point.  A refusal that larger limits don't cure is tried in the pack's other setting too: a run in one can be refused
/// where the other is not (its SPEC.md, "Result").
fn point(o: &Options, f: &dyn Fn(&Options) -> Result<Point, i32>) -> Result<Point, i32> {
    let r = f(o)?;
    if r.2 == 2 { f(&Options { scaled: true, ..*o }) } else { Ok(r) }
}

/// 0F1(b; z), M(a, b, z) or U(a, b, z), element by element.  Arrays: a (None for 0F1), b, Re z, Im z or None, each of n
/// numbers or of one for all.  Numbers: which (0 0F1, 1 M, 2 U, for a real z), max_steps and max_bits of the pack's Options.
/// Results: the values, their imaginary parts if z has them, and for each (uint8) 0 or why there is no value: 1 the limits
/// were too low, 2 the arithmetic can't.
pub const HYP1F1: Kernel = Kernel {
    name: "hyp1f1",
    what: "Confluent hypergeometric functions",
    // The results: 17 bytes an element.  Beside them one point's arithmetic at a time, whose numbers have at most B bits:
    // max_bits + 64, a recurrence's long balls (B / 4 < 750 max_steps^(1/2), since m steps of 2 m bits are held to
    // 3000 max_steps), sums of doubles of 2300 bits, an exact sum's of 160 bits a term (max_steps / 2000 terms, at least
    // 100), or log Gamma's.  A loop holds up to 8 complex enclosures and their temporaries, a product or quotient some
    // 4 operands more: fewer than 100 numbers.  The engine keeps pi, log 2 and the Bernoulli numbers for 4096 bits: below 1 MB.
    need: |x, len| {
        let &[_, max_steps, max_bits] = x else { return Need::default() };
        let n = len.iter().fold(0.0, |a: f64, &b| a.max(b));
        let bits = max_bits.max(3000.0 * max_steps.sqrt()).max(160.0 * (max_steps / 2000.0).max(100.0)) + 4096.0;
        Need { work: 17.0 * n + 100.0 * bits / 8.0 + 2e6, largest: (8.0 * n).max(bits / 4.0), results: 17.0 * n }
    },
    run: |call| {
        let [which, max_steps, max_bits] = call.numbers()?;
        let (a, b, x, y) = (call.f64s_or_none(0)?, call.f64s(1)?, call.f64s(2)?, call.f64s_or_none(3)?);
        let lengths = [a.as_ref().map(Vec::len), Some(b.len()), Some(x.len()), y.as_ref().map(Vec::len)];
        let n = if lengths.contains(&Some(0)) { 0 } else { lengths.iter().flatten().fold(1, |m, &l| m.max(l)) };
        if lengths.iter().flatten().any(|&l| l != 1 && l != n) || a.is_none() != (which == 0.0) || y.is_some() && which == 2.0 {
            return Err(HOST);
        }
        let at = |v: &[f64], i: usize| if v.len() == 1 { v[0] } else { v[i] };
        let o = Options { max_steps: max_steps as u64, max_bits: max_bits as u64, scaled: false, stop: Some(stop) };
        let (mut re, mut im, mut why) = (room(n)?, room(if y.is_some() { n } else { 0 })?, room(n)?);
        for i in 0..n {
            // (most points take a few microseconds; within one that takes long the pack asks)
            if i % 1024 == 1023 && stop() {
                return Err(STOPPED);
            }
            let (a, b, x) = (a.as_ref().map_or(0.0, |a| at(a, i)), at(&b, i), at(&x, i));
            let real = |e: Eval| Ok((e.value, 0.0, state(e.status, e.limited)?));
            let complex = |e: EvalC| Ok((e.re, e.im, state(e.status, e.limited)?));
            let (v, w, k) = match &y {
                None if which == 0.0 => point(&o, &|o| real(hyp0f1_with(b, x, o)))?,
                None if which == 1.0 => point(&o, &|o| real(hyp1f1_with(a, b, x, o)))?,
                None => point(&o, &|o| real(hyperu_with(a, b, x, o)))?,
                Some(y) if which == 0.0 => point(&o, &|o| complex(hyp0f1_c_with(b, x, at(y, i), o)))?,
                Some(y) => point(&o, &|o| complex(hyp1f1_c_with(a, b, x, at(y, i), o)))?,
            };
            re.push(v);
            if y.is_some() {
                im.push(w);
            }
            why.push(k);
        }
        call.give_f64s(re)?;
        if y.is_some() {
            call.give_f64s(im)?;
        }
        call.give(Array::U8(why), &[n])
    },
};

/// An empty list with room for n numbers.
fn room<T>(n: usize) -> Result<Vec<T>, i32> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| MEMORY)?;
    Ok(v)
}
