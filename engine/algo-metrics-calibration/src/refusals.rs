//! Memory that is refused, tried at every allocation: `with_room` asks here first, and the k-th request is refused for each k in turn.
use crate::*;
use std::cell::Cell;

thread_local! {
    /// Requests so far, and the one to refuse.
    static STATE: Cell<(usize, usize)> = const { Cell::new((0, usize::MAX)) };
}

pub(crate) fn ask() -> Result<(), Error> {
    let (n, refuse) = STATE.get();
    STATE.set((n + 1, refuse));
    if n == refuse { Err(Error::OutOfMemory) } else { Ok(()) }
}

/// Runs a call without a refusal, then with each of its requests refused. Returns the number of requests.
fn all(name: &str, call: &dyn Fn(Cancel) -> Result<(), Error>) -> usize {
    let run = |refuse| {
        STATE.set((0, refuse));
        let r = call(&mut || false);
        let n = STATE.get().0;
        STATE.set((0, usize::MAX));
        (r, n)
    };
    let (r, n) = run(usize::MAX);
    assert_eq!(r, Ok(()), "{name}");
    for k in 0..n {
        assert_eq!(run(k), (Err(Error::OutOfMemory), k + 1), "{name}: request {k} of {n}");
    }
    n
}

#[test]
fn every_allocation_can_be_refused() {
    // More than one piece, so that merging needs memory too.
    let n = 40_000;
    let x: Vec<f64> = (0..n).map(|i| (i * 7919 % n) as f64 / n as f64).collect();
    let yes: Vec<bool> = (0..n).map(|i| (i * 7919 % n) * 3 > i).collect();
    let y: Vec<f64> = yes.iter().map(|&y| y as u8 as f64).collect();
    let two: Vec<usize> = yes.iter().map(|&y| y as usize).collect();
    let label: Vec<usize> = (0..n / 4).map(|i| i % 3).collect();
    let auto = IsotonicParams { direction: Direction::Auto, outside: Outside::Clip, ..Default::default() };
    let r = default_range();
    let no = &mut || false;
    let s = Sigmoid::fit(&x, &yes, None, no).unwrap();
    let i = Isotonic::fit(&x, &y, None, &auto, no).unwrap();
    let t = Temperature::fit(&x, 1, &two, None, Kind::Probabilities, r, no).unwrap();
    let o = OneVsRest::fit(&x, 4, &label, None, Method::Isotonic, no).unwrap();
    // The number of requests of each call. With given logits the fit of a temperature needs no memory.
    let found = [
        all("Sigmoid::fit", &|c| Sigmoid::fit(&x, &yes, None, c).map(|_| ())),
        all("Sigmoid::predict", &|c| s.predict(&x, c).map(|_| ())),
        all("Isotonic::fit", &|c| Isotonic::fit(&x, &y, None, &auto, c).map(|_| ())),
        all("Isotonic::predict", &|c| i.predict(&x, c).map(|_| ())),
        all("isotonic_regression", &|c| isotonic_regression(&y, None, true, c).map(|_| ())),
        all("increases", &|c| increases(&x, &y, c).map(|_| ())),
        all("Temperature::fit, logits", &|c| Temperature::fit(&x, 4, &label, None, Kind::Logits, r, c).map(|_| ())),
        all("Temperature::fit, scores", &|c| Temperature::fit(&x, 1, &two, None, Kind::Scores, r, c).map(|_| ())),
        all("Temperature::fit, probabilities", &|c| Temperature::fit(&x, 4, &label, None, Kind::Probabilities, r, c).map(|_| ())),
        all("Temperature::predict", &|c| t.predict(&x, 4, Kind::Logits, c).map(|_| ())),
        all("OneVsRest::fit, sigmoid", &|c| OneVsRest::fit(&x, 4, &label, None, Method::Sigmoid, c).map(|_| ())),
        all("OneVsRest::fit, isotonic", &|c| OneVsRest::fit(&x, 4, &label, None, Method::Isotonic, c).map(|_| ())),
        all("OneVsRest::predict", &|c| o.predict(&x, c).map(|_| ())),
        all("calibration_curve, uniform", &|c| calibration_curve(&x, &yes, Bins::Uniform(9), Convention::ScikitLearn, c).map(|_| ())),
        all("calibration_curve, quantile", &|c| calibration_curve(&x, &yes, Bins::Quantile(9), Convention::Exact, c).map(|_| ())),
    ];
    assert_eq!(found, [1, 1, 12, 1, 2, 6, 0, 1, 1, 1, 12, 25, 1, 3, 5]);
}

/// No other allocation: outside the tests the source has none of the calls that allocate without asking.
#[test]
fn nothing_else_allocates() {
    let files = [
        ("curve", include_str!("curve.rs")),
        ("isotonic", include_str!("isotonic.rs")),
        ("multi", include_str!("multi.rs")),
        ("sigmoid", include_str!("sigmoid.rs")),
        ("temperature", include_str!("temperature.rs")),
        ("util", include_str!("util.rs")),
    ];
    for (name, text) in files {
        let code = text.split("#[cfg(test)]\nmod tests").next().unwrap();
        for word in ["vec![", "collect", "with_capacity", "to_vec", "to_owned", "Box::new", "String", "format!", ".sort_by(", ".sort()"] {
            assert!(!code.contains(word), "{name}: {word}");
        }
    }
}
