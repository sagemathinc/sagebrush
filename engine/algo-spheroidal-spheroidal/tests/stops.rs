// SPDX-License-Identifier: MIT OR Apache-2.0
//! Every long computation asks whether to stop, often enough, and a stop at any question ends it at once.
use spf_spheroidal::*;

/// The value, stopped at question k (0: never), and how many questions there were.
fn run(s: &mut Spheroidal, what: What, x: f64, k: u64) -> (Result<Value, Error>, u64) {
    let mut asked = 0;
    let v = s.value(what, x, &mut || { asked += 1; asked == k });
    (v, asked)
}

#[test]
fn stops() {
    use {Kind::*, What::*};
    for (kind, m, n, c, what, x, least) in [
        (Prolate, 0, 3000, 100.0, Characteristic, 0.0, 100),
        (Oblate, 0, 3000, 100.0, Angular, 0.7, 100),
        (Prolate, 0, 3000, 100.0, Radial1, 1.2, 100),
        (Oblate, 0, 3000, 100.0, Radial1, 0.0, 100),
        (Prolate, 0, 300, 100.0, Radial2, 1.5, 20),
        (Prolate, 0, 30, 300.0, Radial2, 1.05, 100),
        (Oblate, 0, 30, 300.0, Radial2, 0.05, 1000),
    ] {
        let new = || Spheroidal::new(kind, m, n, c).unwrap();
        let (fresh, all) = run(&mut new(), what, x, 0);
        assert!(fresh.is_ok() && all >= least, "{what:?} {kind:?}: {all} questions, not {least}");
        for k in [1, 2, all / 3, all / 2, all] {
            let mut s = new();
            assert_eq!(run(&mut s, what, x, k), (Err(Error::Cancelled), k), "{what:?} {kind:?} {k} of {all}");
            // the same mode can be used again
            assert_eq!(run(&mut s, what, x, 0).0, fresh, "{what:?} {kind:?} {k}");
        }
    }
}
