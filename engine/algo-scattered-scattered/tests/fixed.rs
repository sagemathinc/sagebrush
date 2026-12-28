//! Fixed numbers for every public function and output field, with each option that changes them.
//! The constants in `fixed_values` come from tools/fixed.py: the definitions of SPEC.md in rational arithmetic, the gradients in 50 digits, with no
//! code from src/; linear, nearest and cubic were compared with SciPy 1.18.1 there. Numbers written out in this file are by hand.
mod fixed_values;
use fixed_values::*;
use scattered::*;

const GO: Stop = &|| false;

fn near(a: &[f64], b: &[f64], tol: f64) {
    assert_eq!(a.len(), b.len());
    for (i, (x, y)) in a.iter().zip(b).enumerate() {
        assert!((x - y).abs() <= tol * y.abs().max(1.0) || x.is_nan() && y.is_nan(), "{i}: {x} {y}");
    }
}

fn opt(rescale: bool) -> Options {
    Options { rescale, ..Options::default() }
}

fn within(tol: f64, rule: Rule) -> Outside {
    Outside { rule, tol }
}

/// The cells as sets, sorted; each of them positive or negative as the documentation of `cells` says, `neighbours` as they follow from the cells.
fn cells<const K: usize>(c: &[[usize; K]], nb: &[[Option<usize>; K]], volume: impl Fn(&[usize; K]) -> f64) -> Vec<[usize; K]> {
    for (k, (c0, n)) in c.iter().zip(nb).enumerate() {
        assert!(volume(c0) > 0.0);
        for i in 0..K {
            let across = c.iter().enumerate().position(|(j, d)| j != k && (0..K).all(|t| t == i || d.contains(&c0[t])));
            assert_eq!(n[i], across);
        }
    }
    let mut s: Vec<[usize; K]> = c.iter().map(|c| { let mut c = *c; c.sort_unstable(); c }).collect();
    s.sort_unstable();
    s
}

fn plane(rescale: bool) -> Interp2 {
    Interp2::new(&P2, V2.as_flattened(), 2, &opt(rescale), GO).unwrap()
}

fn known() -> Vec<f64> {
    (0..9).flat_map(|i| [[0, 0], [0, 1], [1, 0], [1, 1]].map(|[j, x]| ((7 * i + 3 * j + 5 * x) % 11 - 5) as f64 / 8.0)).collect()
}

#[test]
fn the_plane() {
    for (rescale, c, linear, natural, weights, rims) in [
        (false, CELLS_2, LINEAR_2, NATURAL_2, WEIGHTS_2, [RIM_LINEAR_2, RIM_NATURAL_2, RIM_KNOWN_2]),
        (true, CELLS_2_RESCALED, LINEAR_2_RESCALED, NATURAL_2_RESCALED, WEIGHTS_2_RESCALED, [RIM_LINEAR_2_RESCALED, RIM_NATURAL_2_RESCALED, RIM_KNOWN_2_RESCALED]),
    ] {
        let f = plane(rescale);
        let area = |c: &[usize; 3]| {
            let [a, b, c] = c.map(|i| P2[i]);
            (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        };
        assert_eq!(cells(&f.cells(), &f.neighbours(), area), c);
        near(&f.linear(&Q2, &OUT_NAN, GO).unwrap(), &linear, 1e-14);
        near(&f.natural(&Q2, &OUT_NAN, GO).unwrap(), &natural, 1e-14);
        for (got, want) in f.natural_weights(&Q2, GO).unwrap().iter().zip(&weights) {
            assert_eq!(got.len(), want.iter().filter(|x| **x != 0.0).count());
            got.iter().for_each(|&(i, w)| assert!((w - want[i]).abs() < 3e-15 && want[i] != 0.0));
        }
        // just beyond the hull
        let g = f.with_gradients(&known()).unwrap();
        for rule in [Rule::Fill(9.0), Rule::Nearest] {
            let o = within(0.01, rule);
            near(&f.linear(&R2, &o, GO).unwrap(), &rims[0], 1e-13);
            near(&f.natural(&R2, &o, GO).unwrap(), &rims[1], 1e-13);
            near(&f.cubic(&g, &R2, &o, GO).unwrap(), &rims[2], 1e-13);
        }
        assert_eq!(f.linear(&R2, &within(0.001, Rule::Fill(9.0)), GO).unwrap(), [9.0; 4]);
        assert_eq!(f.locate(&R2, GO).unwrap(), [None; 2]);
        // the cells of the queries: those with a vertex of each positive weight
        for (q, k) in Q2.iter().zip(f.locate(&Q2, GO).unwrap()) {
            let t = f.cells()[k.unwrap()].map(|i| P2[i]);
            for i in 0..3 {
                let (a, b) = (t[i], t[(i + 1) % 3]);
                assert!((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0.0);
            }
        }
        assert_eq!(f.representatives(), (0..9).collect::<Vec<_>>());
    }
}

#[test]
fn gradients_and_the_cubic() {
    for (rescale, sets, with) in [
        (false, [(0.0, 400, None, GRADIENTS_END_2, CUBIC_END_2), (1e-6, 400, Some(SWEEPS_E6_2), GRADIENTS_E6_2, CUBIC_E6_2),
            (1e-3, 400, Some(SWEEPS_E3_2), GRADIENTS_E3_2, CUBIC_E3_2), (1e-6, 3, Some(SWEEPS_THREE_2), GRADIENTS_THREE_2, CUBIC_THREE_2)], KNOWN_2),
        (true, [(0.0, 400, None, GRADIENTS_END_2_RESCALED, CUBIC_END_2_RESCALED), (1e-6, 400, Some(SWEEPS_E6_2_RESCALED), GRADIENTS_E6_2_RESCALED, CUBIC_E6_2_RESCALED),
            (1e-3, 400, Some(SWEEPS_E3_2_RESCALED), GRADIENTS_E3_2_RESCALED, CUBIC_E3_2_RESCALED), (1e-6, 3, Some(SWEEPS_THREE_2_RESCALED), GRADIENTS_THREE_2_RESCALED, CUBIC_THREE_2_RESCALED)], KNOWN_2_RESCALED),
    ] {
        let f = plane(rescale);
        for (tol, most, sweeps, g, c) in sets {
            let got = f.gradients(tol, most, GO).unwrap();
            assert_eq!(got.converged, most == 400);
            assert!(sweeps.is_none_or(|s| s == [got.sweeps; 2]), "{} {sweeps:?}", got.sweeps);
            near(&f.gradient_values(&got), &g, 1e-13);
            near(&f.cubic(&got, &Q2, &OUT_NAN, GO).unwrap(), &c, 1e-13);
        }
        let g = f.with_gradients(&known()).unwrap();
        assert!(g.converged && g.sweeps == 0);
        near(&f.gradient_values(&g), &known(), 1e-15);
        near(&f.cubic(&g, &Q2, &OUT_NAN, GO).unwrap(), &with, 1e-14);
    }
    // `sweeps` is that of the slowest column: a constant one needs a single sweep
    let v: Vec<f64> = V2.iter().flat_map(|v| [v[0], 1.0]).collect();
    let f = Interp2::new(&P2, &v, 2, &opt(false), GO).unwrap();
    assert_eq!(f.gradients(1e-6, 400, GO).unwrap().sweeps, SWEEPS_E6_2[0]);
    let e = |tol| f.gradients(tol, 400, GO).unwrap_err();
    assert!(matches!((e(-1.0), e(f64::NAN)), (Error::Option(_), Error::Option(_))));
}

#[test]
fn space() {
    for (rescale, c, linear, rim, nearest) in [(false, CELLS_3.to_vec(), LINEAR_3, RIM_LINEAR_3, NEAREST_3), (true, CELLS_3_RESCALED.to_vec(), LINEAR_3_RESCALED, RIM_LINEAR_3_RESCALED, NEAREST_3_RESCALED)] {
        let f = Interp3::new(&P3, V3.as_flattened(), 1, &opt(rescale), GO).unwrap();
        let volume = |c: &[usize; 4]| {
            let p = c.map(|i| P3[i]);
            let [a, b, c]: [[f64; 3]; 3] = std::array::from_fn(|i| std::array::from_fn(|x| p[i + 1][x] - p[0][x]));
            -(a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]))
        };
        assert_eq!(cells(&f.cells(), &f.neighbours(), volume), c);
        near(&f.linear(&Q3, &OUT_NAN, GO).unwrap(), &linear, 1e-14);
        near(&f.linear(&R3, &within(0.01, Rule::Nearest), GO).unwrap(), &rim, 1e-13);
        assert_eq!(f.linear(&R3, &OUT_NAN, GO).unwrap()[0].to_bits(), f64::NAN.to_bits());
        assert!(f.locate(&Q3, GO).unwrap().iter().all(|c| c.is_some()) && f.locate(&R3, GO).unwrap() == [None]);
        let n = Nearest3::new(&P3, V3.as_flattened(), 1, &opt(rescale), GO).unwrap();
        assert_eq!(n.indices(&Q3, GO).unwrap(), nearest.map(Some));
        assert_eq!(n.eval(&Q3, GO).unwrap(), nearest.map(|i| V3[i][0]));
    }
}

#[test]
fn nearest_in_the_plane_and_beyond_the_hull() {
    for (rescale, want) in [(false, NEAREST_2), (true, NEAREST_2_RESCALED)] {
        let n = Nearest2::new(&P2, V2.as_flattened(), 2, &opt(rescale), GO).unwrap();
        assert_eq!(n.indices(&Q2, GO).unwrap(), want.map(Some));
        assert_eq!(n.eval(&Q2, GO).unwrap(), want.map(|i| V2[i]).as_flattened());
        // the same rule for a query beyond the hull. (6, 17): to (4.9, 27) and (1.9, 14) it is 101.21 and 25.81 (squares); over the ranges
        // 4.9 and 40.9: 0.110 and 0.706
        let i = if rescale { 6 } else { 4 };
        let (f, o) = (plane(rescale), within(0.0, Rule::Nearest));
        let g = f.with_gradients(&[0.0; 36]).unwrap();
        for r in [f.linear(&[[6.0, 17.0]], &o, GO), f.natural(&[[6.0, 17.0]], &o, GO), f.cubic(&g, &[[6.0, 17.0]], &o, GO)] {
            assert_eq!(r.unwrap(), V2[i]);
        }
    }
    // equally near: the smallest index, whatever the place in the tree
    let mut p = vec![[1.0, 0.0], [0.0, 1.0], [-1.0, 0.0], [0.0, -1.0]];
    for _ in 0..4 {
        let n = Nearest2::new(&p, &[1.0, 2.0, 3.0, 4.0], 1, &opt(false), GO).unwrap();
        assert_eq!((n.indices(&[[0.0, 0.0]], GO).unwrap(), n.eval(&[[0.0, 0.0]], GO).unwrap()), (vec![Some(0)], vec![1.0]));
        p.rotate_left(1);
    }
}

#[test]
fn exponents_far_apart() {
    let f = Interp2::new(&PW, VW.as_flattened(), 1, &opt(false), GO).unwrap();
    let mut c = f.cells();
    c.iter_mut().for_each(|c| c.sort_unstable());
    c.sort_unstable();
    assert_eq!(c, CELLS_W);
    near(&f.linear(&QW, &OUT_NAN, GO).unwrap(), &LINEAR_W, 1e-14);
    near(&f.natural(&QW, &OUT_NAN, GO).unwrap(), &NATURAL_W, 1e-14);
    for (got, want) in f.natural_weights(&QW, GO).unwrap().iter().zip(&WEIGHTS_W) {
        got.iter().for_each(|&(i, w)| assert!((w - want[i]).abs() <= 3e-15 * want[i]));
    }
    let g = f.with_gradients(&[0.0; 10]).unwrap();
    near(&f.cubic(&g, &QW, &OUT_NAN, GO).unwrap(), &FLAT_W, 1e-13);
}

#[test]
fn where_plain_doubles_are_not_enough() {
    let f = Interp2::new(&PT, VT.as_flattened(), 1, &opt(false), GO).unwrap();
    near(&f.linear(&QT, &OUT_NAN, GO).unwrap(), &LINEAR_T, 1e-13);
    let f = Interp2::new(&PN, &[0.0; 5], 1, &opt(false), GO).unwrap();
    let w = f.natural_weights(&[QN], GO).unwrap().remove(0);
    assert_eq!(w.len(), 4); // (the circles of the second point's cells don't contain it)
    w.iter().for_each(|&(i, w)| assert!((w - WEIGHTS_N[i]).abs() < 3e-15, "{i}: {w}"));
}

#[test]
fn converged_stops_at_26_decades() {
    // a rectangle of 1 by s: longest over shortest edge (SPEC.md, section 6)
    for (s, want) in [(9e25, true), (1.1e26, false)] {
        let f = Interp2::new(&[[0.0, 0.0], [1.0, 0.0], [0.0, s], [1.0, s]], &[1.0, 2.0, 4.0, 3.0], 1, &opt(false), GO).unwrap();
        assert_eq!(f.gradients(1e-6, 400, GO).unwrap().converged, want, "{s}");
    }
}

#[test]
fn options_and_limits() {
    let d = Options::default();
    assert_eq!((d.duplicates, d.rescale, d.max_cells, d.at_once, d.max_results), (Duplicates::First, false, 536_870_912, false, usize::MAX));
    assert_eq!(SCIPY_TOL, 2.220446049250313e-14);
    assert!(OUT_NAN.tol == 0.0 && matches!(OUT_NAN.rule, Rule::Fill(x) if x.is_nan()));
    // the tolerance may be 0 to 0.01
    let f = plane(false);
    assert!(f.linear(&Q2, &within(0.01, Rule::Nearest), GO).is_ok());
    assert!(matches!(f.linear(&Q2, &within(0.0101, Rule::Nearest), GO), Err(Error::Option(_))));
    // a square and its centre, (1, 1), three times: values 1, 5 and 6 at that point
    let p = [[0.0, 0.0], [2.0, 0.0], [0.0, 2.0], [2.0, 2.0], [1.0, 1.0], [1.0, 1.0], [1.0, 1.0]];
    let v = [0.0, 0.0, 0.0, 0.0, 1.0, 5.0, 6.0];
    for (duplicates, want) in [(Duplicates::First, 1.0), (Duplicates::Mean, 4.0)] {
        let o = Options { duplicates, ..Options::default() };
        let (f, n) = (Interp2::new(&p, &v, 1, &o, GO).unwrap(), Nearest2::new(&p, &v, 1, &o, GO).unwrap());
        // half way from the centre to a side: half the value
        assert_eq!(f.linear(&[[1.0, 1.0], [1.0, 0.5]], &OUT_NAN, GO).unwrap(), [want, want / 2.0]);
        assert_eq!((n.eval(&[[1.1, 1.0]], GO).unwrap(), n.indices(&[[1.1, 1.0]], GO).unwrap()), (vec![want], vec![Some(4)]));
        assert_eq!(f.representatives(), [0, 1, 2, 3, 4, 4, 4]);
        assert!(f.cells().iter().all(|c| c.contains(&4)) && f.cells().len() == 4);
    }
    let o = Options { duplicates: Duplicates::Refuse, ..Options::default() };
    assert_eq!(Interp2::new(&p, &v, 1, &o, GO).unwrap_err(), Error::Duplicate(4, 5));
    // numbers that a call may return: 2 columns, or 2 for each natural neighbour (4 + 4 + 3 + 4 of the first four queries are 30)
    let f = |max_results| Interp2::new(&P2, V2.as_flattened(), 2, &Options { max_results, ..Options::default() }, GO).unwrap();
    let count = 2 * WEIGHTS_2.as_flattened().iter().filter(|x| **x != 0.0).count();
    assert!(f(8).linear(&Q2, &OUT_NAN, GO).is_ok() && f(count).natural_weights(&Q2, GO).is_ok());
    assert_eq!(f(7).linear(&Q2, &OUT_NAN, GO).unwrap_err(), Error::TooLarge);
    assert_eq!(f(count - 1).natural_weights(&Q2, GO).unwrap_err(), Error::TooLarge);
}

#[test]
fn errors_in_words() {
    for (e, s) in [
        (Error::Empty, "no data points"), (Error::Length, "different number of values and points"), (Error::NonFinite(3), "data point 3 is not finite"),
        (Error::Duplicate(1, 4), "data points 1 and 4 coincide"), (Error::Degenerate { rank: 1 }, "the data points span only 1 dimension(s)"),
        (Error::TooLarge, "the triangulation or the result is too large"), (Error::Memory, "out of memory"), (Error::Option("so"), "so"), (Error::Interrupted, "interrupted"), (Error::Internal("so"), "internal error: so"),
    ] {
        assert_eq!(e.to_string(), s);
    }
}

#[test]
fn every_call_with_work_can_be_stopped() {
    let on: Stop = &|| true;
    let (f, g3) = (plane(false), Interp3::new(&P3, V3.as_flattened(), 1, &opt(false), GO).unwrap());
    let g = f.with_gradients(&known()).unwrap();
    let (n2, n3) = (Nearest2::new(&P2, V2.as_flattened(), 2, &opt(false), GO).unwrap(), Nearest3::new(&P3, V3.as_flattened(), 1, &opt(false), GO).unwrap());
    let all = [
        Interp2::new(&P2, V2.as_flattened(), 2, &opt(false), on).err(), Interp3::new(&P3, V3.as_flattened(), 1, &opt(false), on).err(),
        Nearest2::new(&P2, V2.as_flattened(), 2, &opt(false), on).err(), Nearest3::new(&P3, V3.as_flattened(), 1, &opt(false), on).err(),
        f.linear(&Q2, &OUT_NAN, on).err(), f.natural(&Q2, &OUT_NAN, on).err(), f.cubic(&g, &Q2, &OUT_NAN, on).err(), f.gradients(1e-6, 400, on).err(),
        f.locate(&Q2, on).err(), f.natural_weights(&Q2, on).err(), g3.linear(&Q3, &OUT_NAN, on).err(), g3.locate(&Q3, on).err(),
        n2.indices(&Q2, on).err(), n2.eval(&Q2, on).err(), n3.indices(&Q3, on).err(), n3.eval(&Q3, on).err(),
    ];
    assert!(all.iter().all(|e| *e == Some(Error::Interrupted)), "{all:?}");
}
