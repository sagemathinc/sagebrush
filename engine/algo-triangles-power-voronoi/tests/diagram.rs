use sagebrush_power_voronoi::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_mul(5u64.pow(27)).wrapping_add(1);
        let x = self.0;
        (x ^ (x >> 31)).wrapping_mul(3u64.pow(40)) ^ (x >> 17)
    }
    fn below(&mut self, n: u64) -> i64 {
        (self.next() % n) as i64
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / 9007199254740992.0
    }
}

/// A positive rational as f64, to a few units in the last place.
fn round(r: &BigRational) -> f64 {
    let top = |v: &BigInt| -> (f64, i32) {
        let e = v.bits().saturating_sub(64);
        let d = (v >> e as usize).to_u64_digits().1;
        (d[0] as f64, e as i32)
    };
    let ((n, a), (d, b)) = (top(r.numer()), top(r.denom()));
    n / d * 2f64.powi(a - b)
}

fn never() -> impl FnMut() -> bool {
    || false
}

fn bx<T>(a: T, b: T, c: T, d: T) -> Window<T> {
    Window::Box { min: [a, b], max: [c, d] }
}

fn q(n: i64, d: i64) -> BigRational {
    BigRational::new(BigInt::from(n), BigInt::from(d))
}

/// The certificate of SPEC.md, section 6, for integer data (all numbers rational).
/// `b`: the window [b0, b2] x [b1, b3].  (`Hidden` against `Outside` is not looked at.)
fn certify(p: &[[i64; 2]], w: &[i64], d: &Diagram<BigRational>, b: [i64; 4]) {
    let r = |t: i64| q(t, 1);
    let pow = |x: &[BigRational; 2], i: usize| {
        let (a, b) = (&x[0] - r(p[i][0]), &x[1] - r(p[i][1]));
        &a * &a + &b * &b - r(w[i])
    };
    let cross = |a: &[BigRational; 2], b: &[BigRational; 2], c: &[BigRational; 2]| {
        (&b[0] - &a[0]) * (&c[1] - &a[1]) - (&b[1] - &a[1]) * (&c[0] - &a[0])
    };
    let area = if p.is_empty() { r(0) } else { (r(b[2]) - r(b[0])) * (r(b[3]) - r(b[1])) };
    let mut total = r(0);
    let mut dir = Vec::new();
    for i in 0..p.len() {
        let (v, s) = (d.cell(i), d.cell_sides(i));
        assert_eq!(v.len(), s.len());
        assert_eq!(d.status[i] == Status::Cell, !v.is_empty());
        assert_eq!(d.measures[i].is_some(), !v.is_empty());
        let best = (0..p.len()).filter(|&j| p[j] == p[i]).min_by_key(|&j| (std::cmp::Reverse(w[j]), j)).unwrap();
        assert_eq!(matches!(d.status[i], Status::Duplicate(_)), best != i);
        assert!(best == i || d.status[i] == Status::Duplicate(best));
        if v.is_empty() {
            continue;
        }
        assert!(v.iter().skip(1).all(|x| *x > v[0]));
        for k in 0..v.len() {
            let n = (k + 1) % v.len();
            assert!(cross(&v[(k + v.len() - 1) % v.len()], &v[k], &v[n]) > r(0));
            let me = pow(&v[k], i);
            assert!((0..p.len()).all(|j| pow(&v[k], j) >= me));
            // the sides of the box: y = b1, x = b2, y = b3, x = b0
            let on = (0..4).find(|&e| [&v[k], &v[n]].iter().all(|x| x[(e + 1) % 2] == r(b[[1, 2, 3, 0][e]])));
            assert_eq!(on, if let Side::Window(e) = s[k] { Some(e) } else { None });
            if let Side::Site(j) = s[k] {
                assert!(pow(&v[k], j) == me && pow(&v[n], j) == pow(&v[n], i));
                dir.push((i, j));
            }
        }
        total += &d.measures[i].as_ref().unwrap().area;
    }
    assert_eq!(total, area);
    let mut up: Vec<_> = dir.iter().copied().filter(|t| t.0 < t.1).collect();
    up.sort();
    assert_eq!(up, d.neighbours);
    assert_eq!(dir.len(), 2 * up.len());
    assert!(dir.iter().all(|&(i, j)| dir.contains(&(j, i))));
}

#[test]
fn small_integers_certified() {
    let mut r = Rng(5);
    let mut hidden = 0;
    for round in 0..3000 {
        let n = r.below(14) as usize;
        let k = 1 + r.below(5);
        let p: Vec<[i64; 2]> = (0..n).map(|_| [r.below(2 * k as u64 + 1) - k, r.below(2 * k as u64 + 1) - k]).collect();
        let w: Vec<i64> = match round % 3 {
            0 => vec![0; n],
            1 => (0..n).map(|_| r.below(7)).collect(),
            _ => p.iter().map(|t| t[0] * t[0] + t[1] * t[1] - r.below(2)).collect(), // flat lifted points
        };
        let win = bx(-k, -k, k, k + 1);
        let d = power_diagram_i64(&p, (round % 3 != 0).then_some(&w[..]), &win, &mut never()).unwrap();
        hidden += d.status.iter().filter(|s| **s == Status::Hidden).count();
        certify(&p, &w, &d, [-k, -k, k, k + 1]);
    }
    assert!(hidden > 1000);
}

#[test]
fn a_grid_has_no_diagonal_neighbours() {
    let p: Vec<[f64; 2]> = (0..400).map(|i| [(i % 20) as f64, (i / 20) as f64]).collect();
    let d = power_diagram(&p, None, &bx(-0.5, -0.5, 19.5, 19.5), &mut never()).unwrap();
    assert_eq!(d.neighbours.len(), 2 * 20 * 19);
    for i in 0..400 {
        assert_eq!(d.cell(i).len(), 4);
        let m = d.measures[i].as_ref().unwrap();
        assert_eq!((m.area, m.centroid), (1.0, p[i]));
        assert_eq!(m.second_moment, 1.0 / 6.0);
    }
}

#[test]
fn the_order_of_the_sites_does_not_matter() {
    let mut r = Rng(9);
    for round in 0..200 {
        let n = 2 + r.below(60) as usize;
        let p: Vec<[f64; 2]> = (0..n).map(|_| if round % 2 == 0 { [r.unit(), r.unit()] } else { [r.below(6) as f64 * 0.1, r.below(6) as f64 * 0.1] }).collect();
        let w: Vec<f64> = (0..n).map(|_| r.unit() * 0.05).collect();
        let win = bx(0.0, 0.0, 1.0, 0.7);
        let a = power_diagram(&p, Some(&w), &win, &mut never()).unwrap();
        let rev = |v: &[_]| v.iter().rev().copied().collect::<Vec<_>>();
        let b = power_diagram(&rev(&p), Some(&w.iter().rev().copied().collect::<Vec<_>>()), &win, &mut never()).unwrap();
        for i in 0..n {
            let j = n - 1 - i;
            if matches!(a.status[i], Status::Duplicate(_)) {
                continue;
            }
            assert_eq!(a.status[i], b.status[j]);
            assert_eq!(a.cell(i), b.cell(j));
        }
    }
}

#[test]
fn equal_positions() {
    let p = [[0.0, 0.0], [1.0, 0.0], [0.0, -0.0], [1.0, 0.0]];
    let win = bx(-1.0, -1.0, 2.0, 1.0);
    let d = power_diagram(&p, None, &win, &mut never()).unwrap();
    assert_eq!(d.status, [Status::Cell, Status::Cell, Status::Duplicate(0), Status::Duplicate(1)]);
    let d = power_diagram(&p, Some(&[0.0, 1.0, 0.25, 1.0]), &win, &mut never()).unwrap();
    assert_eq!(d.status, [Status::Duplicate(2), Status::Cell, Status::Cell, Status::Duplicate(1)]);
    assert_eq!(d.neighbours, [(1, 2)]);
    // a hidden winner
    let p = [[0.0, 0.0], [0.0, 0.0], [1.0, 0.0]];
    let d = power_diagram(&p, Some(&[-9.0, -8.0, 9.0]), &bx(-90.0, -1.0, 90.0, 1.0), &mut never()).unwrap();
    assert_eq!(d.status, [Status::Duplicate(1), Status::Cell, Status::Cell]);
    let p = [[0.0, 0.0], [0.0, 0.0], [1.0, 0.0], [-1.0, 0.0]];
    let d = power_diagram(&p, Some(&[-9.0, -8.0, 9.0, 9.0]), &bx(-90.0, -1.0, 90.0, 1.0), &mut never()).unwrap();
    assert_eq!(d.status, [Status::Duplicate(1), Status::Hidden, Status::Cell, Status::Cell]);
}

#[test]
fn a_bisector_on_the_window_boundary() {
    // the bisector of the two sites is the window's right side
    let d = power_diagram_i64(&[[0, 0], [2, 0]], None, &bx(-1, -1, 1, 1), &mut never()).unwrap();
    assert_eq!(d.status, [Status::Cell, Status::Outside]);
    assert_eq!(d.cell_sides(0), [Side::Window(0), Side::Window(1), Side::Window(2), Side::Window(3)]);
    assert!(d.neighbours.is_empty());
}

#[test]
fn window_forms() {
    let one = |w: &Window<i64>| power_diagram_i64(&[[0, 0]], None, w, &mut never());
    let poly = |v: &[[i64; 2]]| one(&Window::Polygon(v.to_vec()));
    let sides = |d: Diagram<BigRational>| d.sides;
    let sq = [[0, 0], [4, 0], [4, 4], [0, 4]];
    use Side::Window as S;
    assert_eq!(sides(poly(&sq).unwrap()), [S(0), S(1), S(2), S(3)]);
    let rev: Vec<_> = sq.iter().rev().copied().collect(); // (0,4) (4,4) (4,0) (0,0): the bottom joins 2 and 3
    assert_eq!(sides(poly(&rev).unwrap()), [S(2), S(1), S(0), S(3)]);
    // repeated and straight vertices
    let v = [[0, 0], [0, 0], [2, 0], [2, 0], [4, 0], [4, 4], [0, 4], [0, 0]];
    let d = poly(&v).unwrap();
    assert_eq!(d.sides, [S(1), S(4), S(5), S(6)]);
    assert_eq!(d.measures[0].as_ref().unwrap().area, q(16, 1));
    let cw: Vec<_> = v.iter().rev().copied().collect(); // the bottom, from the left: sides 6 = (0,0)(0,0), 5 = (2,0)(0,0), ...
    assert_eq!(poly(&cw).unwrap().sides, [S(5), S(2), S(1), S(0)]);
    let bad: [&[[i64; 2]]; 9] = [
        &[],
        &[[0, 0], [1, 0]],
        &[[0, 0], [1, 0], [2, 0]],
        &[[0, 0], [0, 0], [0, 0], [0, 0]],
        &[[0, 0], [4, 0], [1, 1], [0, 4]],                   // a dent
        &[[0, 0], [4, 0], [0, 4], [4, 4]],                   // crossed
        &[[0, 0], [6, 0], [4, 0], [4, 4]],                   // back along a side
        &[[0, 0], [4, 0], [4, 4], [0, 4], [0, 0], [4, 0], [4, 4], [0, 4]], // twice around
        &[[0, 3], [2, -3], [-3, 1], [3, 1], [-2, -3]],       // a star: all turns the same way
    ];
    for v in bad {
        assert_eq!(poly(v).unwrap_err(), Error::BadWindow, "{v:?}");
        let r: Vec<_> = v.iter().rev().copied().collect();
        assert_eq!(poly(&r).unwrap_err(), Error::BadWindow, "{v:?} reversed");
    }
    assert_eq!(one(&bx(0, 0, 0, 5)).unwrap_err(), Error::BadWindow);
    assert_eq!(one(&bx(5, 0, 0, 5)).unwrap_err(), Error::BadWindow);
}

#[test]
fn errors() {
    let win = bx(0.0, 0.0, 1.0, 1.0);
    let run = |p: &[[f64; 2]], w: Option<&[f64]>, v: &Window<f64>| power_diagram(p, w, v, &mut never()).map(|_| ());
    for t in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert_eq!(run(&[[0.0, t]], None, &win), Err(Error::NotFinite));
        assert_eq!(run(&[[0.0, 0.0]], Some(&[t]), &win), Err(Error::NotFinite));
        assert_eq!(run(&[], None, &bx(0.0, 0.0, 1.0, t)), Err(Error::NotFinite));
        assert_eq!(run(&[], None, &Window::Polygon(vec![[0.0, t]])), Err(Error::NotFinite));
    }
    assert_eq!(run(&[[0.0, 0.0]], Some(&[]), &win), Err(Error::LengthMismatch));
    assert_eq!(run(&[], Some(&[1.0]), &win), Err(Error::LengthMismatch));
    assert_eq!(run(&[[0.0, 0.0]], None, &Window::Polygon(vec![[0.0, 0.0]; 5])), Err(Error::BadWindow));
    assert_eq!(run(&[], None, &win), Ok(()));
    let zero = BigRational::new_raw(BigInt::from(1), BigInt::from(0));
    let w = bx(q(0, 1), q(0, 1), q(1, 1), q(1, 1));
    let r = |p: BigRational, w: &Window<BigRational>| power_diagram_rational(&[[p, q(0, 1)]], None, w, &mut never()).map(|_| ());
    assert_eq!(r(zero.clone(), &w), Err(Error::NotFinite));
    assert_eq!(r(q(1, 2), &bx(q(0, 1), q(0, 1), zero.clone(), q(1, 1))), Err(Error::NotFinite));
    assert_eq!(r(q(1, 2), &Window::Polygon(vec![[zero, q(0, 1)]])), Err(Error::NotFinite));
    let tiny = BigRational::new(BigInt::from(1), BigInt::from(1) << 5000usize);
    assert_eq!(r(tiny, &w), Ok(()));
    // negative denominators, unreduced
    assert_eq!(r(BigRational::new_raw(BigInt::from(-2), BigInt::from(-4)), &w), Ok(()));
}

#[test]
fn cancelling() {
    let mut r = Rng(3);
    let p: Vec<[f64; 2]> = (0..3000).map(|_| [r.unit(), r.unit()]).collect();
    let w: Vec<f64> = p.iter().map(|_| r.unit() * 1e-4).collect();
    let win = bx(0.0, 0.0, 1.0, 1.0);
    let mut total = 0u32;
    power_diagram(&p, Some(&w), &win, &mut || {
        total += 1;
        false
    })
    .unwrap();
    assert!(total > 20);
    for stop in 1..=total {
        let mut k = 0;
        let e = power_diagram(&p, Some(&w), &win, &mut || {
            k += 1;
            k == stop
        });
        assert_eq!(e.unwrap_err(), Error::Cancelled);
        assert_eq!(k, stop); // nobody asks again
    }
}

#[test]
fn any_bits_are_safe() {
    let mut r = Rng(17);
    let (mut good, mut cells) = (0, 0);
    for _ in 0..6000 {
        let f = |r: &mut Rng| match r.below(4) {
            0 => [0.0, -0.0, 1.0, 5e-324, f64::MAX, f64::MIN, f64::MIN_POSITIVE, 1e300][r.below(8) as usize],
            _ => {
                let x = f64::from_bits(r.next());
                if x.is_finite() { x } else { 2.0 }
            }
        };
        let n = r.below(8) as usize;
        let p: Vec<[f64; 2]> = (0..n).map(|_| [f(&mut r), f(&mut r)]).collect();
        let w: Vec<f64> = (0..n).map(|_| f(&mut r)).collect();
        let (a, b, c, d) = (f(&mut r), f(&mut r), f(&mut r), f(&mut r));
        let win = if r.below(4) == 0 { Window::Polygon((0..3).map(|_| [f(&mut r), f(&mut r)]).collect()) } else { bx(a.min(b), c.min(d), a.max(b), c.max(d)) };
        match power_diagram(&p, r.next().is_multiple_of(2).then_some(&w[..]), &win, &mut never()) {
            Ok(t) => {
                good += 1;
                cells += t.measures.iter().flatten().count();
                assert!(n == 0 || t.measures.iter().flatten().count() > 0); // the cells cover the window
                assert!(t.vertices.iter().flatten().all(|x| x.is_finite()));
                assert!(t.measures.iter().flatten().all(|m| !m.area.is_nan() && !m.second_moment.is_nan() && m.centroid.iter().all(|c| c.is_finite())));
            }
            Err(e) => assert_eq!(e, Error::BadWindow),
        }
    }
    assert!(good > 4000 && cells > 5000, "{good} {cells}");
}

#[test]
fn extreme_integers() {
    let m = [i64::MIN, i64::MAX];
    let p = [[m[0], m[0]], [m[1], m[1]], [m[0], m[1]], [0, 0], [0, 0]];
    let w = [m[1], m[0], 0, m[0], m[1]];
    let d = power_diagram_i64(&p, Some(&w), &bx(m[0], m[0], m[1], m[1]), &mut never()).unwrap();
    certify(&p, &w, &d, [m[0], m[0], m[1], m[1]]);
    // the largest numbers of the 256-bit path
    let t = (1i64 << 60) - 1;
    let p = [[-t, -t], [t, t], [t, -t], [-t, t], [0, 1], [t, t - 1]];
    let w = [i64::MAX, i64::MIN, i64::MAX, i64::MIN, 0, 1];
    let d = power_diagram_i64(&p, Some(&w), &bx(-t, -t, t, t), &mut never()).unwrap();
    certify(&p, &w, &d, [-t, -t, t, t]);
}

#[test]
fn scaling_by_a_power_of_two_changes_nothing() {
    let mut r = Rng(21);
    for _ in 0..60 {
        let n = 1 + r.below(30) as usize;
        let p: Vec<[f64; 2]> = (0..n).map(|_| [r.unit(), r.unit() - 0.5]).collect();
        let w: Vec<f64> = (0..n).map(|_| r.unit() * 0.1).collect();
        let a = power_diagram(&p, Some(&w), &bx(0.25, -0.5, 1.0, 0.5), &mut never()).unwrap();
        for e in [-400i32, -200, 200, 500] {
            let s = 2f64.powi(e);
            let p2: Vec<_> = p.iter().map(|t| [t[0] * s, t[1] * s]).collect();
            let w2: Vec<_> = w.iter().map(|t| t * s * s).collect();
            let b = power_diagram(&p2, Some(&w2), &bx(0.25 * s, -0.5 * s, s, 0.5 * s), &mut never()).unwrap();
            assert_eq!((&a.sides, &a.status, &a.neighbours), (&b.sides, &b.status, &b.neighbours));
            assert!(a.vertices.iter().zip(&b.vertices).all(|(u, v)| u[0] * s == v[0] && u[1] * s == v[1]));
        }
    }
}

#[test]
fn a_centre_with_very_many_neighbours() {
    // sites nearly on a circle around a site: its cell has about as many sides as there are sites
    let n = 20000;
    let mut p: Vec<[f64; 2]> = (0..n).map(|k| (k as f64 * std::f64::consts::TAU / n as f64).sin_cos()).map(|(s, c)| [c, s]).collect();
    p.push([0.0, 0.0]);
    let d = power_diagram(&p, None, &bx(-2.0, -2.0, 2.0, 2.0), &mut never()).unwrap();
    assert!(d.cell(n).len() > n / 2);
    let sum: f64 = d.measures.iter().flatten().map(|m| m.area).sum();
    assert!((sum - 16.0).abs() < 1e-12 * 16.0);
    assert!((d.measures[n].as_ref().unwrap().area - std::f64::consts::FRAC_PI_4).abs() < 1e-7);
}

#[test]
fn a_window_with_many_sides() {
    let m = 3000;
    let win: Vec<[f64; 2]> = (0..m).map(|k| (k as f64 * std::f64::consts::TAU / m as f64).sin_cos()).map(|(s, c)| [c, s]).collect();
    let mut r = Rng(8);
    let p: Vec<[f64; 2]> = (0..2000).map(|_| [2.2 * r.unit() - 1.1, 2.2 * r.unit() - 1.1]).collect();
    let d = power_diagram(&p, None, &Window::Polygon(win.clone()), &mut never()).unwrap();
    let area: f64 = (0..m).map(|k| (win[k][0] * win[(k + 1) % m][1] - win[k][1] * win[(k + 1) % m][0]) / 2.0).sum();
    let sum: f64 = d.measures.iter().flatten().map(|m| m.area).sum();
    assert!((sum - area).abs() < 1e-12);
    let mut seen: Vec<usize> = d.sides.iter().filter_map(|s| if let Side::Window(e) = s { Some(*e) } else { None }).collect();
    seen.sort();
    seen.dedup();
    assert_eq!(seen.len(), m);
}

#[test]
fn lloyd() {
    let mut r = Rng(4);
    let mut p: Vec<[f64; 2]> = (0..300).map(|_| [r.unit(), r.unit()]).collect();
    p.push(p[0]); // has no cell, stays
    let win = bx(0.0, 0.0, 1.0, 1.0);
    let mut last = f64::INFINITY;
    for _ in 0..20 {
        let (new, d) = lloyd_step(&p, None, &win, &mut never()).unwrap();
        for i in 0..p.len() {
            assert_eq!(new[i], d.measures[i].as_ref().map_or(p[i], |m| m.centroid));
        }
        let energy: f64 = d.measures.iter().flatten().map(|m| m.second_moment).sum();
        assert!(energy < last);
        last = energy;
        p = new;
    }
}

#[test]
fn one_far_site_does_not_force_exact_arithmetic() {
    let mut r = Rng(6);
    let mut p: Vec<[f64; 2]> = (0..2000).map(|_| [r.unit(), r.unit()]).collect();
    let win = bx(0.0, 0.0, 1.0, 1.0);
    let a = power_diagram(&p, None, &win, &mut never()).unwrap();
    p.push([1e300, 1e-300]);
    let b = power_diagram(&p, None, &win, &mut never()).unwrap();
    assert_eq!((&a.vertices, &a.sides, &a.measures[..]), (&b.vertices, &b.sides, &b.measures[..2000]));
    assert_eq!(b.status[2000], Status::Outside);
    assert!(b.stats.exact_signs < 5000, "{:?}", b.stats);
}

#[test]
fn a_rational_cell_of_large_degree() {
    // (its measures have more than 2^20 bits, once the most)
    let n = 1500;
    let mut p: Vec<[i64; 2]> = (0..n).map(|k| (k as f64 * std::f64::consts::TAU / n as f64).sin_cos()).map(|(s, c)| [(c * 1e17) as i64, (s * 1e17) as i64]).collect();
    p.push([0, 0]);
    let t = 200_000_000_000_000_000;
    let d = power_diagram_i64(&p, None, &bx(-t, -t, t, t), &mut never()).unwrap();
    let m = d.measures[n].as_ref().unwrap();
    assert!(m.second_moment.denom().bits() > 1 << 17, "{}", m.second_moment.denom().bits());
    let f = |t: &[i64; 2]| [t[0] as f64, t[1] as f64];
    let e = power_diagram(&p.iter().map(f).collect::<Vec<_>>(), None, &bx(-t as f64, -t as f64, t as f64, t as f64), &mut never()).unwrap();
    // (the coordinates above 2^53 were rounded)
    let (a, b) = (round(&m.area), e.measures[n].as_ref().unwrap().area);
    assert!((a - b).abs() < 1e-13 * b, "{a} {b}");
}

#[test]
fn rational_and_f64_modes_agree() {
    let mut r = Rng(12);
    for _ in 0..100 {
        let n = 1 + r.below(12) as usize;
        let p: Vec<[i64; 2]> = (0..n).map(|_| [r.below(99), r.below(99)]).collect();
        let w: Vec<i64> = (0..n).map(|_| r.below(500)).collect();
        let e = power_diagram_i64(&p, Some(&w), &bx(0, 0, 99, 77), &mut never()).unwrap();
        // the same data divided by 7 (weights by 49)
        let s: Vec<_> = p.iter().map(|t| [q(t[0], 7), q(t[1], 7)]).collect();
        let v: Vec<_> = w.iter().map(|t| q(*t, 49)).collect();
        let g = power_diagram_rational(&s, Some(&v), &bx(q(0, 1), q(0, 1), q(99, 7), q(11, 1)), &mut never()).unwrap();
        assert_eq!((&e.sides, &e.status, &e.neighbours), (&g.sides, &g.status, &g.neighbours));
        for (a, b) in e.measures.iter().flatten().zip(g.measures.iter().flatten()) {
            assert_eq!(a.area, &b.area * BigInt::from(49));
            assert_eq!(a.second_moment, &b.second_moment * BigInt::from(2401));
            assert_eq!(a.centroid[0], &b.centroid[0] * BigInt::from(7));
        }
        let f = |t: &[i64; 2]| [t[0] as f64, t[1] as f64];
        let d = power_diagram(&p.iter().map(f).collect::<Vec<_>>(), Some(&w.iter().map(|t| *t as f64).collect::<Vec<_>>()), &bx(0.0, 0.0, 99.0, 77.0), &mut never()).unwrap();
        assert_eq!((&e.sides, &e.status, &e.neighbours), (&d.sides, &d.status, &d.neighbours));
    }
}

fn big(r: &mut Rng, bits: usize) -> BigInt {
    (0..bits / 32).fold(BigInt::from(0), |a, _| (a << 32usize) + BigInt::from(r.below(1 << 32)))
}

/// Rationals in [0, 1) with denominator 2^bits.
fn fine(r: &mut Rng, bits: usize) -> BigRational {
    BigRational::new(big(r, bits), BigInt::from(1) << bits)
}

/// How often `run` asks.
fn questions<T>(run: impl FnOnce(&mut dyn FnMut() -> bool) -> T) -> (usize, T) {
    let mut k = 0;
    let t = run(&mut || {
        k += 1;
        false
    });
    (k, t)
}

#[test]
fn a_rational_box_is_not_compared_by_continued_fractions() {
    // quotients of Fibonacci numbers have long common continued fractions; `<` on them recurses as deep
    let fib = |k: usize| {
        let (mut a, mut b) = (BigInt::from(1), BigInt::from(1));
        for _ in 1..k {
            (a, b) = (b.clone(), a + b);
        }
        BigRational::new(a, b) // F(k) / F(k + 1)
    };
    let run = move |k: usize, flip: bool, turned: bool| {
        let (mut a, mut b) = (fib(k), fib(k + 2));
        if flip {
            (a, b) = (b, a);
        }
        let win = if turned { bx(q(0, 1), a, q(1, 1), b) } else { bx(a, q(0, 1), b, q(1, 1)) };
        power_diagram_rational(&[[q(0, 1), q(0, 1)]], None, &win, &mut never()).map(|d| d.sides.len())
    };
    let small = std::thread::Builder::new().stack_size(256 << 10);
    small
        .spawn(move || {
            for turned in [false, true] {
                assert_eq!(run(2900, false, turned), Ok(4)); // (even k: increasing)
                assert_eq!(run(2900, true, turned), Err(Error::BadWindow));
                for k in [8000, 20000] {
                    assert_eq!(run(k, false, turned), Ok(4));
                }
            }
        })
        .unwrap()
        .join()
        .unwrap();
}

#[test]
fn an_inverted_box_is_refused_in_all_modes() {
    for (a, b, c, d) in [(1, 0, 0, 1), (0, 1, 1, 0), (1, 1, 0, 0), (0, 0, 0, 1), (0, 0, 1, 0)] {
        let f = |t: i64| t as f64;
        assert_eq!(power_diagram(&[], None, &bx(f(a), f(b), f(c), f(d)), &mut never()).unwrap_err(), Error::BadWindow);
        let far = |t: i64| t as f64 * 1e300; // scaled
        assert_eq!(power_diagram(&[], None, &bx(far(a), far(b), far(c), far(d)), &mut never()).unwrap_err(), Error::BadWindow);
        assert_eq!(power_diagram_i64(&[], None, &bx(a, b, c, d), &mut never()).unwrap_err(), Error::BadWindow);
        let r = |t| q(t, 3);
        assert_eq!(power_diagram_rational(&[], None, &bx(r(a), r(b), r(c), r(d)), &mut never()).unwrap_err(), Error::BadWindow);
    }
}

#[test]
fn cancel_is_asked_by_the_size_of_the_numbers() {
    let mut r = Rng(31);
    let win = bx(q(0, 1), q(0, 1), q(1, 1), q(1, 1));
    // ordinary cells with long numbers: several questions for each cell
    let p: Vec<[BigRational; 2]> = (0..12).map(|_| [fine(&mut r, 4000), fine(&mut r, 4000)]).collect();
    let (k, d) = questions(|c| power_diagram_rational(&p, None, &win, c));
    let d = d.unwrap();
    assert!(k > 2 * d.vertices.len(), "{k} questions, {} vertices", d.vertices.len());
    // and it stops there: from any question on
    for stop in [1, 2, k / 4, k / 2, k - 1, k] {
        let mut t = 0;
        let e = power_diagram_rational(&p, None, &win, &mut || {
            t += 1;
            t >= stop
        });
        assert_eq!((e.unwrap_err(), t), (Error::Cancelled, stop));
    }
    // exact signs alone, in the triangulation: cocircular sites with long numbers, all cells outside the window
    let s = fine(&mut r, 4000);
    let grid: Vec<[BigRational; 2]> = (0..64).map(|i| [&s * q(i % 8 + 9, 32), &s * q(i / 8 + 9, 32)]).collect();
    let far = bx(q(-3, 1), q(-3, 1), q(-2, 1), q(-2, 1));
    let (k, d) = questions(|c| power_diagram_rational(&grid, None, &far, c));
    let signs = d.unwrap().stats.exact_signs as usize;
    assert!(signs > 300 && k > signs / 40, "{k} questions, {signs} exact signs");
    // f64 with exponents all over
    let p: Vec<[f64; 2]> = (0..300).map(|_| [0, 0].map(|_| r.unit() * 2f64.powi(r.below(2000) as i32 - 1000))).collect();
    let (k, d) = questions(|c| power_diagram(&p, None, &bx(0.0, 0.0, 1.0, 1.0), c));
    let signs = d.unwrap().stats.exact_signs as usize;
    assert!(signs > 1000 && k > signs / 100, "{k} questions, {signs} exact signs");
}

#[test]
fn cancel_is_asked_while_reading_and_inside_one_cell() {
    // refused right after the input was read
    let n = 100_000;
    let bad = [[0, 0], [4, 0], [1, 1], [0, 4]];
    let (k, e) = questions(|c| power_diagram_i64(&vec![[1, 2]; n], None, &Window::Polygon(bad.to_vec()), c));
    assert!(e == Err(Error::BadWindow) && k > 50, "{k}");
    let f = bad.map(|t| t.map(|x| x as f64)).to_vec();
    let (k, e) = questions(|c| power_diagram(&vec![[1.0, 2.0]; n], None, &Window::Polygon(f), c));
    assert!(e == Err(Error::BadWindow) && k > 50, "{k}");
    let f = bad.map(|t| t.map(|x| q(x, 1))).to_vec();
    let (k, e) = questions(|c| power_diagram_rational(&vec![[q(1, 2), q(1, 3)]; n], None, &Window::Polygon(f), c).map(|_| ()));
    assert!(e == Err(Error::BadWindow) && k > 50, "{k}");
    // one cell with very many sides
    let m = 50_000;
    let win: Vec<[f64; 2]> = (0..m).map(|k| (k as f64 * std::f64::consts::TAU / m as f64).sin_cos()).map(|(s, c)| [c, s]).collect();
    let (k, d) = questions(|c| power_diagram(&[[0.1, 0.2]], None, &Window::Polygon(win), c));
    assert!(d.unwrap().vertices.len() == m && k > 80, "{k}");
}
