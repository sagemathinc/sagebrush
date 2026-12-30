//! Fixed numbers for every public function and output field. Those in values.txt, and the literals marked (R), come from rational arithmetic
//! (check/make_values.py, or the rules of check/check.py), which shares nothing with src/. The others can be read off by hand.
use gridded::matlab::{self, Extrapolation, GriddedInterpolant, Queries};
use gridded::*;
use std::cell::Cell;

fn no() -> bool { false }
fn axes(name: &str) -> [Vec<f64>; 2] {
    if name == "u" { [vec![0., 1., 1.5, 3., 4., 6., 6.5], vec![-1., 0., 0.5, 2., 3., 3.5, 5., 6.]] }
    else { [(0..7).map(|i| 0.5 * i as f64).collect(), (0..8).map(|j| 2.0 * j as f64 - 1.0).collect()] }
}
/// The two data sets of the table.
fn value(s: usize, i: i64, j: i64) -> f64 {
    if s == 0 { ((7 * i * i + 3 * j + 5 * i * j + i * j * j) % 11 - 4) as f64 } else { ((i + 2 * j * j + 3 * i * j) % 7) as f64 * 0.5 }
}
fn data(order: Order) -> Vec<f64> {
    match order {
        Order::C => (0..112).map(|k| value(k % 2, (k / 16) as i64, (k / 2 % 8) as i64)).collect(),
        Order::F => (0..112).map(|k| value(k / 56, (k % 7) as i64, (k / 7 % 8) as i64)).collect(),
    }
}
fn method(s: &str) -> Method {
    match s {
        "linear" => Method::Linear, "convolution" => Method::Convolution, "spline" => Method::Spline, "quintic" => Method::Quintic, "pchip" => Method::Pchip, "makima" => Method::Makima,
        "nearest" => Method::Step(Step::Nearest), "nearestdown" => Method::Step(Step::NearestDown), "next" => Method::Step(Step::Next), "previous" => Method::Step(Step::Previous), s => panic!("{s}"),
    }
}
fn close(got: f64, want: f64, tol: f64) -> bool { (got.is_nan() && want.is_nan()) || (got - want).abs() <= tol * want.abs().max(1.0) }
fn one(x: &[f64], y: &[f64], m: Method) -> Interpolant { Interpolant::new(Grid::new(&[x], y, 1, Order::C, &no).unwrap(), m, NanV::Propagate, &no).unwrap() }
fn d1(f: &Interpolant, q: f64, nu: usize) -> f64 { f.eval(Points::Rows(&[q]), &[nu], &[Outside::Extrapolate], &no).unwrap()[0] }

#[test]
fn table() {
    let mut f = Vec::new();
    for m in ["linear", "nearest", "nearestdown", "next", "previous", "convolution", "spline", "quintic", "pchip", "makima"] {
        for a in ["u", "e"] {
            if (m, a) == ("convolution", "u") { continue; }
            let x = axes(a);
            let g = [Order::C, Order::F].map(|o| Interpolant::new(Grid::new(&[&x[0], &x[1]], &data(o), 2, o, &no).unwrap(), method(m), NanV::Error, &no).unwrap());
            assert_eq!(g[0].method(), method(m));
            f.push((m, a, g));
        }
    }
    let mut lines = 0;
    for l in include_str!("values.txt").lines().filter(|l| !l.starts_with("end")) {
        let w: Vec<&str> = l.split(' ').collect();
        let n = |i: usize| w[i].parse::<f64>().unwrap();
        let g = &f.iter().find(|f| (f.0, f.1) == (w[0], w[1])).unwrap().2;
        let o = [if w[2] == "clamp" { Outside::Clamp } else { Outside::Extrapolate }];
        let nu = [n(3) as usize, n(4) as usize];
        let (q, want) = ([n(5), n(6)], [n(7), n(8)]);
        for v in [
            g[0].eval(Points::Rows(&q), &nu, &o, &no), g[1].eval(Points::Columns(&[&q[..1], &q[1..]]), &nu, &o, &no),
            g[0].eval_grid(&[&q[..1], &q[1..]], &nu, &o, &no), g[1].eval_grid(&[&q[..1], &q[1..]], &nu, &o, &no),
        ] {
            let v = v.unwrap();
            assert!(v.len() == 2 && v.iter().zip(want).all(|(v, w)| close(*v, w, 3e-13)), "{l}: {v:?}");
        }
        if let Method::Step(how) = g[0].method() {
            let x = axes(w[1]);
            let i = step_indices(&[&x[0], &x[1]], Points::Rows(&q), how, &o, Order::F, &no).unwrap()[0];
            assert!(i.map_or(want[0].is_nan(), |i| data(Order::F)[i] == want[0]), "{l}: {i:?}");
        }
        lines += 1;
    }
    assert_eq!(lines, 837);
}

#[test]
fn end_pieces() {
    // (the last lines: third derivatives of small data on a line of 2^40 a step. They need the pairs, and all of the elimination that `beyond.rs` does)
    let mut lines = 0;
    for l in include_str!("values.txt").lines().filter(|l| l.starts_with("end")) {
        let w: Vec<&str> = l.split(' ').collect();
        let v: Vec<f64> = w[3..].iter().map(|v| v.parse().unwrap()).collect();
        let n: usize = w[2].parse().unwrap();
        let (q, nu, want) = (v[2 * n], v[2 * n + 1] as usize, v[2 * n + 2]);
        let got = d1(&one(&v[..n], &v[n..2 * n], method(w[1])), q, nu);
        assert!(close(got, want, if v[n].abs() > 1e9 { 1e-14 } else { 1e-13 }), "{l}: {got}");
        lines += 1;
    }
    assert_eq!(lines, 172);
}

#[test]
fn grid_fields() {
    let g = Grid::new(&[&[3., 2., 0.], &[1., 5.]], &[0.; 12], 2, Order::C, &no).unwrap();
    assert_eq!((g.dims(), g.trailing(), g.axis(0), g.axis(1), g.axis(2)), (2, 2, Some(&[0., 2., 3.][..]), Some(&[1., 5.][..]), None));
    let f = Interpolant::new(g, Method::Linear, NanV::Error, &no).unwrap();
    assert_eq!((f.grid().dims(), f.grid().trailing(), f.method()), (2, 2, Method::Linear));
    // outside: strictly beyond an end; a NaN isn't; the axis given decreasing
    let q = [0., 1., -0.1, 1., 3., 5., 3., 5.1, f64::NAN, 1., f64::NAN, 9., 1., 0.9];
    assert_eq!(f.is_outside(Points::Rows(&q), &no).unwrap(), [false, true, false, true, false, true, true]);
    assert_eq!((MAX_LEN, MAX_AXES), (isize::MAX as usize / 8, 65_536));
    // the value refused is named by the caller's index, whatever the orders: axis 0 decreasing, point (3, 5), set 1
    let mut v = [0.; 12];
    for (o, i) in [(Order::C, 3), (Order::F, 9)] {
        v[i] = f64::NAN;
        let g = Grid::new(&[&[3., 2., 0.], &[1., 5.]], &v, 2, o, &no).unwrap();
        assert_eq!(Interpolant::new(g, Method::Linear, NanV::Error, &no).err(), Some(Error::BadValue(i)));
        v[i] = 0.;
    }
}

#[test]
fn step_index_values() {
    // rows 0..2 at 0, 1, 2; columns 0..3 at 0, 10, 20, 30, given decreasing. Ties, both orders, all modes
    let (x, y) = ([0., 1., 2.], [30., 20., 10., 0.]);
    let q = [0.5, 15., 1.2, 2., 2.5, 30., -1., 0.];
    let i = |s, o: &[Outside], order| step_indices(&[&x, &y], Points::Rows(&q), s, o, order, &no).unwrap();
    use Outside::*;
    assert_eq!(i(Step::Nearest, &[Clamp], Order::C), [Some(5), Some(7), Some(8), Some(3)]);
    assert_eq!(i(Step::NearestDown, &[Clamp], Order::C), [Some(2), Some(7), Some(8), Some(3)]);
    assert_eq!(i(Step::Next, &[Extrapolate], Order::C), [Some(5), Some(10), None, Some(3)]);
    assert_eq!(i(Step::Previous, &[Extrapolate], Order::F), [Some(6), Some(10), Some(2), None]);
    assert_eq!(i(Step::Nearest, &[Nan, Clamp], Order::F), [Some(4), Some(10), None, None]);
    assert_eq!(i(Step::Nearest, &[Constant(1.), Clamp], Order::F), [Some(4), Some(10), None, None]);
    assert_eq!(step_indices(&[&x, &y], Points::Rows(&q), Step::Nearest, &[Error], Order::C, &no), Err(gridded::Error::Outside(2, 0)));
    // an axis with one point: it is the value before what lies beyond it and after what lies before it
    let p = |s| step_indices(&[&[1.]], Points::Rows(&[0., 1., 2.]), s, &[Extrapolate], Order::C, &no).unwrap();
    assert_eq!((p(Step::Next), p(Step::Previous), p(Step::Nearest)), (vec![Some(0), Some(0), None], vec![None, Some(0), Some(0)], vec![Some(0); 3]));
}

#[test]
fn matlab_values() {
    // The table's grid with equal steps: the first set, V(y, x) for interp2. Points (1.45, 6), (0.7, 3.5) and one beyond: (3.4, 14)
    use matlab::Method::*;
    let [a, b] = axes("e");
    let v = &data(Order::F)[..56];
    let (qa, qb) = ([1.45, 0.7, 3.4], [6.0, 3.5, 14.0]);
    let table = |m: &str, mode: &str, q: usize| -> f64 {
        let head = format!("{m} e {mode} 0 0 {:?} {:?} ", qa[q], qb[q]);
        include_str!("values.txt").lines().find_map(|l| l.strip_prefix(&head)).unwrap().split(' ').next().unwrap().parse().unwrap()
    };
    for (m, name) in [(Linear, "linear"), (Nearest, "nearest"), (Cubic, "convolution"), (Makima, "makima"), (Spline, "spline")] {
        let on = matches!(m, Makima | Spline);
        let want = [table(name, "extrap", 0), table(name, "extrap", 1), if on { table(name, "extrap", 2) } else { f64::NAN }];
        let ok = |r: matlab::Values, w: [f64; 3]| assert!(!r.switched && r.v.len() == 3 && r.v.iter().zip(w).all(|(v, w)| close(*v, w, 3e-13)), "{m:?} {r:?} {w:?}");
        ok(matlab::interpn(&[&a, &b], v, 1, Queries::Points(&[&qa, &qb]), m, None, &no).unwrap(), want);
        ok(matlab::interp2(&b, &a, v, &qb, &qa, false, m, None, &no).unwrap(), want);
        ok(matlab::interp2(&b, &a, v, &qb, &qa, false, m, Some(-7.5), &no).unwrap(), [want[0], want[1], -7.5]);
        // two pages, the second the first plus 1, half way between them; makima is not linear in the page's data but keeps a constant step
        let w: Vec<f64> = v.iter().copied().chain(v.iter().map(|v| v + 1.0)).chain(v.iter().map(|v| v + 2.0)).collect();
        let z = [0., 1., 2.];
        let up = if m == Nearest { 1.0 } else { 0.5 };
        ok(matlab::interp3([&b, &a, &z], &w, [&qb, &qa, &[0.5; 3]], false, m, None, &no).unwrap(), want.map(|w| w + up));
        // a grid of queries, the first argument's index fastest: (qa_0, qb_0) and (qa_1, qb_1) on the diagonal
        let g = matlab::interpn(&[&a, &b], v, 1, Queries::Grid(&[&qa, &qb]), m, None, &no).unwrap().v;
        ok(matlab::Values { v: vec![g[0], g[4], g[8]], switched: false }, want);
        let f = GriddedInterpolant::new(&[&a, &b], v, 1, m, None, &no).unwrap();
        let own = f.call(Queries::Points(&[&qa, &qb]), &no).unwrap();
        assert!((0..3).all(|i| close(own[i], table(name, "extrap", i), 3e-13)) && !f.switched(), "{m:?} {own:?}");
        let f = GriddedInterpolant::new(&[&a, &b], v, 1, m, Some(Extrapolation::By(Spline)), &no).unwrap();
        let s = f.call(Queries::Points(&[&qa, &qb]), &no).unwrap();
        assert!(close(s[0], want[0], 3e-13) && close(s[2], table("spline", "extrap", 2), 3e-13), "{m:?} {s:?}");
    }
    // ties go up; the 1-D methods, between and beyond
    let x = [0., 1., 2., 3.];
    let y = [1., 2., 4., 8.];
    let r = |m, q: &[f64]| GriddedInterpolant::new(&[&x], &y, 1, m, None, &no).unwrap().call(Queries::Points(&[q]), &no).unwrap();
    assert_eq!(r(Nearest, &[0.5, 1.49, -1., 9.]), [2., 2., 1., 8.]);
    assert_eq!(r(Next, &[0.5, 1., -1.]), [2., 2., 1.]);
    assert_eq!(r(Previous, &[0.5, 1., 9.]), [1., 2., 8.]);
    assert!(r(Next, &[9.])[0].is_nan() && r(Previous, &[-1.])[0].is_nan());
    // pchip at 1.5: secants 1, 2, 4, slopes 4/3 and 8/3: 3 - 1/6
    assert!(close(r(Pchip, &[1.5])[0], 17. / 6., 1e-15));
    assert_eq!(matlab::refine(3, 2).unwrap(), [1., 1.25, 1.5, 1.75, 2., 2.25, 2.5, 2.75, 3.]);
}

#[test]
fn scipy_values() {
    use scipy::Method::*;
    let [a, b] = axes("u");
    for (m, name) in [(Linear, "linear"), (Nearest, "nearestdown"), (Slinear, "linear"), (Cubic, "spline"), (Quintic, "quintic"), (Pchip, "pchip")] {
        let f = scipy::RegularGrid::new(&[&a, &b], &data(Order::C), 2, m, &no).unwrap();
        assert_eq!((f.interpolant().method(), f.interpolant().grid().trailing()), (method(name), 2));
        for l in include_str!("values.txt").lines().filter(|l| l.starts_with(&format!("{name} u extrap "))) {
            let w: Vec<f64> = l.split(' ').skip(3).map(|v| v.parse().unwrap()).collect();
            let nu = if w[0] + w[1] == 0.0 { vec![] } else { vec![w[0] as usize, w[1] as usize] };
            if !nu.is_empty() && m == Linear { continue; }
            let v = f.call(&w[2..4], false, None, &nu, &no).unwrap();
            assert!(close(v[0], w[4], 3e-13) && close(v[1], w[5], 3e-13), "{m:?} {l} {v:?}");
            let out = w[2] < 0. || w[2] > 6.5 || w[3] < -1. || w[3] > 6.;
            assert_eq!(f.call(&w[2..4], false, Some(-9.), &nu, &no).unwrap(), if out { vec![-9.; 2] } else { v });
            assert_eq!(f.call(&w[2..4], true, None, &nu, &no).is_err(), out);
        }
    }
}

#[test]
fn errors_in_words() {
    let all = [
        (Error::TooFew(1), "axis 1 has too few points for the method"), (Error::Length, "sizes don't agree"), (Error::NotFinite(2, 3), "point 3 of axis 2 isn't finite"),
        (Error::Unsorted(2, 3), "axis 2 isn't strictly increasing or decreasing at point 3"), (Error::Span(4), "the steps or the extent of axis 4 are out of range"),
        (Error::Spacing(4), "an end step of axis 4 is too large beside its neighbour for a not-a-knot spline"), (Error::Unequal(5), "axis 5 isn't equally spaced"),
        (Error::BadValue(6), "data value 6 isn't allowed"), (Error::Outside(7, 8), "query 7 is outside the grid in axis 8"), (Error::Overflow, "overflow"),
        (Error::TooLarge, "too many numbers"), (Error::Method, "not available for this method or number of dimensions"), (Error::Cancelled, "cancelled"),
    ];
    for (e, s) in all { assert_eq!(e.to_string(), s); }
}

#[test]
fn numbers_out_of_range_on_the_way() {
    // equal values beside a fraction (q - x)/h that is infinite: still the value
    let far = |y: [f64; 2]| d1(&one(&[0.0, 1e-300], &y, Method::Linear), 1e300, 0);
    assert_eq!((far([5.0, 5.0]), far([5.0, 6.0])), (5.0, f64::INFINITY));
    // q - x overflows, the fraction (-1.7 - 0.5)/0.5 doesn't
    assert!((d1(&one(&[0.5e308, 1e308], &[0.0, 1.0], Method::Linear), -1.7e308, 0) + 4.4).abs() < 1e-14);
    // y_1 - y_0 overflows, the value doesn't: -1.7e308 + 3.4e308 / 4
    let f = one(&[0.0, 1.0], &[-1.7e308, 1.7e308], Method::Linear);
    assert!((d1(&f, 0.25, 0) / -0.85e308 - 1.0).abs() < 1e-15 && (d1(&f, 0.875, 0) / 1.275e308 - 1.0).abs() < 1e-15);
    // a slope is formed in the scaled unit of the axis: it can be infinite where 1e300 is right (SPEC.md, "Overflow"); never a wrong finite number
    let f = one(&[0.0, 1.0, 1e12], &[0.0, 1e300, 0.0], Method::Linear);
    assert_eq!((d1(&f, 0.5, 1), d1(&f, 0.5, 0)), (f64::INFINITY, 5e299));
    // products below 2^-969 aren't exact, and all of a tiny value can be lost: 6.42e-308 (R), SPEC.md, "Method"
    assert_eq!(d1(&one(&[0.0, 2.4e-181, 4.9e-91, 1.0], &[0.0, 0.0, -3.4e-191, -1.3e155], Method::Spline), -4.2e-192, 0), 0.0);
}

#[test]
fn a_parabola_has_no_third_derivative() {
    // 3 points: exactly 0, not a rounding error, in either piece and beyond
    for y in [[0.1, 0.7, 0.3], [1.3, -0.7, 0.9], [0.3, 0.2, 7.7]] {
        for x in [[0.0, 0.3, 1.0], [0.0, 0.7, 1.1]] {
            let f = one(&x, &y, Method::Spline);
            for q in [-1.0, 0.1, 0.6, 1.05, 2.0] { assert_eq!(d1(&f, q, 3), 0.0, "{x:?} {y:?} {q}"); }
        }
    }
}

#[test]
fn beyond_steps_too_different_for_pairs() {
    // one step 2^210 times the others, where the 1-D pack is asked: the cubic x (x-1) (x-2) / X^3 to 60 digits, X = 2^210, and its mirror image
    let far = 2f64.powi(210);
    let (l, r) = (one(&[0.0, 1.0, 2.0, far], &[0.0, 0.0, 0.0, 1.0], Method::Spline), one(&[-far, -2.0, -1.0, 0.0], &[-1.0, 0.0, 0.0, 0.0], Method::Spline));
    for (q, want) in [(-1.0, -6.0 * 2f64.powi(-630)), (-3.0, -60.0 * 2f64.powi(-630)), (-far / 2.0, -0.125), (-2.0 * far, -8.0)] {
        assert!((d1(&l, q, 0) / want - 1.0).abs() < 1e-13, "{q:e} {:e} {want:e}", d1(&l, q, 0));
        assert!((d1(&r, -q, 0) / -want - 1.0).abs() < 1e-13, "{q:e} {:e} {want:e}", d1(&r, -q, 0));
    }
}

#[test]
fn beside_a_huge_value() {
    // the base point of a sum is the one of largest weight, so 1e18 with a small weight leaves the others their digits (R)
    let f = one(&[0., 1., 2., 3., 4., 5.], &[1e18, 3., 1., 4., 1., 5.], Method::Convolution);
    assert!((d1(&f, 2.0 - 2f64.powi(-30), 0) / 0.5663191309440337 - 1.0).abs() < 1e-15, "{:?}", d1(&f, 2.0 - 2f64.powi(-30), 0));
    // a derivative that doesn't depend on the huge value is wrong by some 2^-53 of it in the unit of h^2; the value isn't (SPEC.md, "To know")
    let x: Vec<f64> = (0..11).map(|i| i as f64 / 10.0).collect();
    let y: Vec<f64> = (0..11).map(|i| if i == 5 { 1e18 } else { (i * i) as f64 }).collect();
    let f = one(&x, &y, Method::Spline);
    assert!((d1(&f, 0.1, 2) - 200.0).abs() < 1e4, "{}", d1(&f, 0.1, 2));
    assert_eq!(d1(&f, 0.1, 0), 1.0);
}

#[test]
fn nan_read_with_weight_zero() {
    // SPEC.md, proof 5: a derivative reads its whole piece, also at a grid point and where a weight is 0; a value at a grid point doesn't
    let nan = f64::NAN;
    let l = one(&[0., 1., 2.], &[0., nan, 1.], Method::Linear);
    assert!(d1(&l, 0.5, 2).is_nan() && d1(&l, 0.0, 0) == 0.0);
    let c = one(&[0., 1., 2., 3., 4.], &[0., 1., nan, 3., 4.], Method::Convolution);
    assert!(d1(&c, 2.0, 1).is_nan() && d1(&c, 3.0, 0) == 3.0);
    let s = one(&[0., 1., 2., 3., 4., 5.], &[0., 1., 2., 3., 4., nan], Method::Spline);
    assert!(d1(&s, 1.0, 2).is_nan() && d1(&s, 1.0, 0) == 1.0);
    // but a derivative along an axis with one point is 0 and reads nothing
    assert_eq!(d1(&one(&[1.], &[nan], Method::Linear), 1.0, 1), 0.0);
}

#[test]
fn quintic_norm_between_the_limits() {
    // norms of the inverse collocation matrix (R): 1.23e9 is accepted, 1.53e10 is over 2^33 = 8.6e9, though constant data come back exactly
    let powers = |r: f64| (0..8).map(|i| r.powi(i)).collect::<Vec<f64>>();
    let new = |x: &[f64]| Interpolant::new(Grid::new(&[x], &vec![1.0; x.len()], 1, Order::C, &no).unwrap(), Method::Quintic, NanV::Error, &no).map(|_| ());
    assert_eq!((new(&powers(5.0)), new(&powers(6.0))), (Ok(()), Err(Error::Spacing(0))));
}

#[test]
fn limits_and_cancel() {
    let x: Vec<f64> = (0..320).map(f64::from).collect();
    // every function that takes `cancel` stops at the first question
    let (yes, x, q) = (|| true, &x[..8], Points::Rows(&[1.5]));
    let g = || Grid::new(&[x], x, 1, Order::C, &no).unwrap();
    let s = Some(Error::Cancelled);
    assert_eq!(Grid::new(&[x], x, 1, Order::C, &yes).err(), s);
    assert_eq!(step_indices(&[x], q, Step::Next, &[Outside::Nan], Order::C, &yes).err(), s);
    for m in ["linear", "nearest", "convolution", "spline", "quintic", "pchip", "makima"] {
        assert_eq!(Interpolant::new(g(), method(m), NanV::Error, &yes).err(), s);
        let f = Interpolant::new(g(), method(m), NanV::Error, &no).unwrap();
        assert_eq!((f.eval(q, &[], &[Outside::Nan], &yes).err(), f.eval_grid(&[&[1.5]], &[], &[Outside::Nan], &yes).err(), f.is_outside(q, &yes).err()), (s, s, s));
    }
    let p = Queries::Points(&[&[1.5]]);
    assert_eq!(matlab::interpn(&[x], x, 1, p, matlab::Method::Linear, None, &yes).err(), s);
    let f = GriddedInterpolant::new(&[x], x, 1, matlab::Method::Linear, None, &no).unwrap();
    assert_eq!((f.call(p, &yes).err(), GriddedInterpolant::new(&[x], x, 1, matlab::Method::Linear, None, &yes).err()), (s, s));
    let f = scipy::RegularGrid::new(&[x], x, 1, scipy::Method::Cubic, &no).unwrap();
    assert_eq!((f.call(&[1.5], true, None, &[], &yes).err(), scipy::RegularGrid::new(&[x], x, 1, scipy::Method::Cubic, &yes).err()), (s, s));
    // and long work is asked about on the way
    let left = Cell::new(3);
    let later = || { left.set(left.get() - 1); left.get() < 0 };
    let f = Interpolant::new(g(), Method::Spline, NanV::Error, &no).unwrap();
    assert_eq!(f.eval(Points::Rows(&vec![1.5; 1 << 20]), &[], &[Outside::Error], &later).err(), s);
}
