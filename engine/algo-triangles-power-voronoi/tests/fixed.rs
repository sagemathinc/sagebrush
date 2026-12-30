//! Fixed numbers.  tests/fixed.txt has inputs with their right outputs, calculated by check/fixed.py in exact fractions with
//! another method and none of this pack's code.  The other numbers here are explained where they stand.

use sagebrush_power_voronoi::*;
use std::fmt::Debug;
use std::str::FromStr;

fn never() -> impl FnMut() -> bool {
    || false
}

struct Case<T> {
    name: &'static str,
    p: Vec<[T; 2]>,
    w: Option<Vec<T>>,
    win: Window<T>,
    status: Vec<Status>,
    /// per site: area, centroid, moment
    measures: Vec<Option<[T; 4]>>,
    cells: Vec<Vec<([T; 2], Side)>>,
    pairs: Vec<(usize, usize)>,
}

fn cases<T: Clone>(mode: &str, num: impl Fn(&str) -> T) -> Vec<Case<T>> {
    let int = |s: &str| s.parse::<usize>().unwrap();
    let mut r = Vec::new();
    for block in include_str!("fixed.txt").split("case ").skip(1) {
        let mut it = block.split_ascii_whitespace();
        let mut next = || it.next().unwrap();
        let name = next();
        if next() != mode {
            continue;
        }
        let (n, m, weighted, is_box) = (int(next()), int(next()), next() == "1", next() == "1");
        let (mut p, mut w) = (Vec::new(), Vec::new());
        for _ in 0..n {
            p.push([num(next()), num(next())]);
            if weighted {
                w.push(num(next()));
            }
        }
        let v: Vec<[T; 2]> = (0..m).map(|_| [num(next()), num(next())]).collect();
        let win = if is_box { Window::Box { min: v[0].clone(), max: v[1].clone() } } else { Window::Polygon(v) };
        let (mut status, mut measures, mut cells) = (Vec::new(), Vec::new(), Vec::new());
        for _ in 0..n {
            let s = next();
            status.push(match s {
                "Cell" => Status::Cell,
                "Hidden" => Status::Hidden,
                "Outside" => Status::Outside,
                _ => Status::Duplicate(int(s.strip_prefix("Duplicate:").unwrap())),
            });
            let k = int(next());
            measures.push((k > 0).then(|| [0; 4].map(|_| num(next()))));
            let side = |s: &str| if let Some(e) = s.strip_prefix('w') { Side::Window(int(e)) } else { Side::Site(int(&s[1..])) };
            cells.push((0..k).map(|_| ([num(next()), num(next())], side(next()))).collect());
        }
        assert_eq!(next(), "pairs");
        let pairs = (0..int(next())).map(|_| (int(next()), int(next()))).collect();
        r.push(Case { name, p, w: weighted.then_some(w), win, status, measures, cells, pairs });
    }
    r
}

/// Everything but the measures and `stats`, exactly.
fn same<T: PartialEq + Debug + Clone>(c: &Case<T>, d: &Diagram<T>) {
    let n = c.p.len();
    assert_eq!(d.status, c.status, "{}", c.name);
    assert_eq!(d.neighbours, c.pairs, "{}", c.name);
    assert_eq!((d.starts.len(), d.starts[0], d.measures.len()), (n + 1, 0, n));
    assert_eq!((d.vertices.len(), d.sides.len()), (d.starts[n], d.starts[n]));
    for (i, right) in c.cells.iter().enumerate() {
        assert_eq!(d.starts[i + 1] - d.starts[i], right.len());
        let v: Vec<_> = right.iter().map(|t| t.0.clone()).collect();
        let s: Vec<_> = right.iter().map(|t| t.1).collect();
        assert_eq!((d.cell(i), d.cell_sides(i)), (&v[..], &s[..]), "{} cell {i}", c.name);
        assert_eq!(d.measures[i].is_some(), c.measures[i].is_some());
    }
    for i in [n, usize::MAX] {
        assert!(d.cell(i).is_empty() && d.cell_sides(i).is_empty());
    }
}

fn exact(c: &Case<BigRational>, d: &Diagram<BigRational>) {
    same(c, d);
    for (m, r) in d.measures.iter().zip(&c.measures) {
        if let (Some(m), Some([a, x, y, s])) = (m, r) {
            assert_eq!((&m.area, &m.centroid[0], &m.centroid[1], &m.second_moment), (a, x, y, s), "{}", c.name);
        }
    }
    assert_eq!(d.stats.exact_values, 0); // counted in f64 mode only
}

fn rational(s: &str) -> BigRational {
    let (n, d) = s.split_once('/').unwrap_or((s, "1"));
    BigRational::new(BigInt::from_str(n).unwrap(), BigInt::from_str(d).unwrap())
}

#[test]
fn fixed_f64() {
    let all = cases("f64", |s| s.parse::<f64>().unwrap());
    assert_eq!(all.len(), 13);
    for c in all {
        let d = power_diagram(&c.p, c.w.as_deref(), &c.win, &mut never()).unwrap();
        same(&c, &d);
        let big = match &c.win {
            Window::Box { min, max } => [*min, *max].concat(),
            Window::Polygon(v) => v.concat(),
        }
        .iter()
        .fold(0.0, |a: f64, b| a.max(b.abs()));
        // the bounds of SPEC.md, section 3, and half an ulp for the rounding of the number in the file
        let near = |a: f64, b: f64, more: f64| a == b || (a - b).abs() <= 1.5 * f64::EPSILON * b.abs() + more;
        for (m, r) in d.measures.iter().zip(&c.measures) {
            if let (Some(m), Some([a, x, y, s])) = (m, r) {
                assert!(near(m.area, *a, 0.0) && near(m.second_moment, *s, 0.0), "{}: {m:?} {r:?}", c.name);
                let t = big * 2f64.powi(-99);
                assert!(near(m.centroid[0], *x, t) && near(m.centroid[1], *y, t), "{}: {m:?} {r:?}", c.name);
            }
        }
        let (new, e) = lloyd_step(&c.p, c.w.as_deref(), &c.win, &mut never()).unwrap();
        assert_eq!(e, d);
        for i in 0..c.p.len() {
            assert_eq!(new[i], d.measures[i].as_ref().map_or(c.p[i], |m| m.centroid));
        }
    }
}

#[test]
fn fixed_integers() {
    let all = cases("i64", rational);
    assert_eq!(all.len(), 10);
    let int = |r: &BigRational| r.to_string().parse::<i64>().unwrap();
    let two = |t: &[BigRational; 2]| [int(&t[0]), int(&t[1])];
    for r in &all {
        let p: Vec<_> = r.p.iter().map(two).collect();
        let w: Option<Vec<_>> = r.w.as_ref().map(|w| w.iter().map(int).collect());
        let win = match &r.win {
            Window::Box { min, max } => Window::Box { min: two(min), max: two(max) },
            Window::Polygon(v) => Window::Polygon(v.iter().map(two).collect()),
        };
        exact(r, &power_diagram_i64(&p, w.as_deref(), &win, &mut never()).unwrap());
        // the same numbers as rationals
        exact(r, &power_diagram_rational(&r.p, r.w.as_deref(), &r.win, &mut never()).unwrap());
    }
}

#[test]
fn fixed_rationals() {
    let all = cases("rat", rational);
    assert_eq!(all.len(), 3);
    for c in all {
        exact(&c, &power_diagram_rational(&c.p, c.w.as_deref(), &c.win, &mut never()).unwrap());
    }
}

/// `stats` counts work.  A site alone in a triangle needs no exact sign and no big integer; four sites on a circle need an
/// exact sign.  In the case `plain` the vertices with a coordinate 0 are the ones that need big integers (a double-word number
/// is not rounded near 0); its 29 signs are the program's own count, held fixed.
#[test]
fn work_counts() {
    let win = Window::Polygon(vec![[-1.0, -1.5], [3.0, -1.0], [0.5, 4.0]]);
    let stats = |p: &[[f64; 2]]| power_diagram(p, None, &win, &mut never()).unwrap().stats;
    assert_eq!(stats(&[[0.3, 0.4]]), Stats { exact_signs: 0, exact_values: 0 });
    let s = stats(&[[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]);
    assert!(s.exact_signs > 0 && s.exact_values == 0, "{s:?}");
    let c = cases("f64", |s| s.parse::<f64>().unwrap()).into_iter().find(|c| c.name == "plain").unwrap();
    let d = power_diagram(&c.p, None, &c.win, &mut never()).unwrap();
    let zero = c.cells.iter().flatten().filter(|t| t.0.contains(&0.0)).count() as u64;
    assert_eq!((zero, d.stats), (11, Stats { exact_signs: 29, exact_values: zero }));
}

/// Data that can't be scaled into f64 without loss: all numbers come from big integers, so `exact_values` is the number of
/// vertices and cells.  The windows are far from 1, and 3e-300, 5e-324 and 1e-310 lose bits when they are scaled by the window.
#[test]
fn work_counts_with_rounded_approximations() {
    let count = |p: &[[f64; 2]], w: Option<&[f64]>, win: &Window<f64>| {
        let d = power_diagram(p, w, win, &mut never()).unwrap();
        (d.vertices.len(), d.measures.iter().flatten().count(), d.stats.exact_values)
    };
    let s = 2f64.powi(300);
    let square = Window::Box { min: [0.0, 0.0], max: [s, s] };
    assert_eq!(count(&[[3e-300, 1.0]], None, &square), (4, 1, 5));
    assert_eq!(count(&[[0.25 * s, 5e-324], [0.75 * s, 5e-324]], None, &square), (8, 2, 10));
    assert_eq!(count(&[[0.25 * s, 0.5 * s], [0.75 * s, 0.5 * s]], Some(&[1e-310, 0.0]), &square), (8, 2, 10));
    let triangle = Window::Polygon(vec![[-s, -s], [s, -s], [0.0, s]]);
    assert_eq!(count(&[[-3e-300, 1.0]], None, &triangle), (3, 1, 4));
    let c = cases("f64", |s| s.parse::<f64>().unwrap()).into_iter().find(|c| c.name == "exponents-far").unwrap();
    assert_eq!(count(&c.p, c.w.as_deref(), &c.win), (18, 4, 22));
}

#[test]
fn every_function_can_be_cancelled() {
    let unit = Window::Box { min: [0.0, 0.0], max: [1.0, 1.0] };
    let p = [[0.1, 0.2], [0.8, 0.7]];
    assert_eq!(power_diagram(&p, None, &unit, &mut || true).unwrap_err(), Error::Cancelled);
    assert_eq!(lloyd_step(&p, None, &unit, &mut || true).unwrap_err(), Error::Cancelled);
    let unit = Window::Box { min: [0, 0], max: [9, 9] };
    assert_eq!(power_diagram_i64(&[[1, 2]], None, &unit, &mut || true).unwrap_err(), Error::Cancelled);
    let r = |t: i64| BigRational::from(BigInt::from(t));
    let unit = Window::Box { min: [r(0), r(0)], max: [r(9), r(9)] };
    assert_eq!(power_diagram_rational(&[[r(1), r(2)]], None, &unit, &mut || true).unwrap_err(), Error::Cancelled);
}

/// The limits on counts, and which error comes first when an input has several faults (SPEC.md, section 2).
#[test]
fn limits_and_the_order_of_errors() {
    let nan = f64::NAN;
    let (good, bad) = (Window::Box { min: [0.0, 0.0], max: [1.0, 1.0] }, Window::Box { min: [1.0, 1.0], max: [0.0, 0.0] });
    let not_finite = Window::Box { min: [nan, 0.0], max: [1.0, 1.0] };
    let run = |p: &[[f64; 2]], w: Option<&[f64]>, v: &Window<f64>| power_diagram(p, w, v, &mut never()).unwrap_err();
    assert_eq!(run(&[[0.0; 2]; 2], Some(&[nan]), &not_finite), Error::LengthMismatch);
    // (more than 2^20 window vertices are no longer refused)
    assert_eq!(run(&[], None, &Window::Polygon(vec![[nan, 0.0]; (1 << 20) + 1])), Error::NotFinite);
    assert_eq!(run(&[[nan, 0.0]], None, &bad), Error::NotFinite);
    assert_eq!(run(&[[0.0, 0.0]], Some(&[nan]), &bad), Error::NotFinite);
    assert_eq!(run(&[[nan, 0.0]], Some(&[]), &good), Error::LengthMismatch);
    // rational data: the first fault in the order sites, window, weights; the shape of the window last
    let r = |t: i64| BigRational::from(BigInt::from(t));
    let none = || BigRational::new_raw(BigInt::from(1), BigInt::from(0));
    let long = || BigRational::from(BigInt::from(1) << 9000usize);
    let run = |x: BigRational, y: BigRational, w: BigRational, a: BigRational| {
        power_diagram_rational(&[[x, y]], Some(&[w]), &Window::Box { min: [a, r(1)], max: [r(1), r(0)] }, &mut never()).unwrap_err()
    };
    assert_eq!(run(none(), long(), r(0), r(0)), Error::NotFinite);
    assert_eq!(run(long(), none(), r(0), r(0)), Error::NotFinite);
    assert_eq!(run(r(0), r(0), long(), none()), Error::NotFinite);
    assert_eq!(run(r(0), r(0), none(), long()), Error::NotFinite);
    assert_eq!(run(r(0), r(0), long(), r(0)), Error::BadWindow);
    assert_eq!(run(r(0), r(0), r(0), r(0)), Error::BadWindow);
}

/// Numbers of any length, on both sides of the 4096 and 8192 bits that once were the most.
#[test]
fn long_rational_data() {
    let two = |k: usize| BigRational::from(BigInt::from(1) << k);
    let one = || two(0);
    let run = |x: BigRational, w: BigRational, a: BigRational| {
        let win = Window::Box { min: [-one(), -one()], max: [a, one()] };
        power_diagram_rational(&[[x, one()]], Some(&[w]), &win, &mut never()).map(|d| d.status)
    };
    let cell = Ok(vec![Status::Cell]);
    // 2^k has k + 1 bits
    assert_eq!(run(two(4095), one(), one()), cell);
    assert_eq!(run(two(4096), one(), one()), cell);
    assert_eq!(run(one(), one(), two(4095)), cell);
    assert_eq!(run(one(), one(), two(4096)), cell);
    assert_eq!(run(one(), two(8191), one()), cell);
    assert_eq!(run(one(), two(8192), one()), cell);
    assert_eq!(run(one() / two(4095), one(), one()), cell);
    assert_eq!(run(one() / two(4096), one(), one()), cell);
    // over the common denominator: 2^2050 over 2^2045 and 2^2046; a weight 2^4101 over 2^4090 and 2^4092
    assert_eq!(run(one() / two(2045), one(), two(2050)), cell);
    assert_eq!(run(one() / two(2046), one(), two(2050)), cell);
    assert_eq!(run(one() / two(2045), two(4101), one()), cell);
    assert_eq!(run(one() / two(2046), two(4101), one()), cell);
}

#[test]
fn error_texts() {
    let all = [Error::NotFinite, Error::LengthMismatch, Error::BadWindow, Error::Flat, Error::TooLarge("x"), Error::Cancelled, Error::Internal("y")];
    let right = [
        "the input has a NaN or an infinity",
        "there must be one weight per site",
        "the window is not a convex polygon with nonzero area",
        "the sites lie on one line",
        "too large: x",
        "cancelled",
        "internal error: y",
    ];
    for (e, r) in all.iter().zip(right) {
        assert_eq!(e.to_string(), r);
    }
}
