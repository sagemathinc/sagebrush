use quad_gauss_legendre::{rule, Error, Node, Rule, BLOCK, MAX_N};
use quad_gauss_legendre_check as check;

mod bits;

fn never() -> impl FnMut() -> bool {
    || false
}

/// Error of v in units in its last place; the true value is a + b.
fn ulps(v: f64, a: f64, b: f64) -> f64 {
    let ulp = f64::from_bits(v.abs().to_bits() + 1) - v.abs();
    ((v - a) - b).abs() / ulp
}

fn reference() -> Vec<(u64, u64, [f64; 8])> {
    let lines = include_str!("data.txt").lines().filter(|l| !l.starts_with('#'));
    lines
        .map(|l| {
            let f: Vec<&str> = l.split(' ').collect();
            let mut v = [0.0; 8];
            for (v, s) in v.iter_mut().zip(&f[2..]) {
                *v = f64::from_bits(u64::from_str_radix(s, 16).unwrap());
            }
            (f[0].parse().unwrap(), f[1].parse().unwrap(), v)
        })
        .collect()
}

#[test]
fn values_to_half_a_unit() {
    let data = reference();
    assert!(data.len() > 300);
    for (n, k, [c, cl, w, wl, t, tl, g, gl]) in data {
        let r = Rule::new(n).unwrap();
        let (p, q) = (r.node(k).unwrap(), r.node(n + 1 - k).unwrap());
        if 2 * k == n + 1 {
            assert!(p.x.to_bits() == 0 && p.gap == 1.0 && p == q);
        } else {
            assert!(ulps(-p.x, c, cl) <= 0.51, "x {n} {k}");
            assert!(ulps(p.gap, g, gl) <= 0.51, "gap {n} {k}");
            // (the angle minus pi and plus t: both exact in f64)
            let e = (((q.angle - std::f64::consts::PI) + t) - 1.224_646_799_147_353_2e-16) + tl;
            assert!(e.abs() <= 0.51 * f64::EPSILON * if q.angle >= 2.0 { 2.0 } else { 1.0 }, "angle on the right {n} {k}");
        }
        assert!(ulps(p.weight, w, wl) <= 0.51, "weight {n} {k}: {}", ulps(p.weight, w, wl));
        assert!(ulps(p.angle, t, tl) <= 0.51, "angle {n} {k}");
        assert!(q.x == -p.x && q.weight == p.weight && q.gap == p.gap);
    }
}

#[test]
fn closed_forms() {
    let r = rule(1, 16, &mut never()).unwrap();
    assert!(r.nodes == [0.0] && r.weights == [2.0]);
    let r = rule(2, 32, &mut never()).unwrap();
    assert!(r.nodes == [-(1.0f64 / 3.0).sqrt(), (1.0f64 / 3.0).sqrt()] && r.weights == [1.0, 1.0]);
    let r = rule(3, 48, &mut never()).unwrap();
    assert!(r.nodes == [-(0.6f64).sqrt(), 0.0, (0.6f64).sqrt()] && r.weights == [5.0 / 9.0, 8.0 / 9.0, 5.0 / 9.0]);
}

/// Every rule up to n = 600, with 100/101 among them, and some large ones: order, symmetry, all nodes by a second route, sums.
#[test]
fn whole_rules_pass_the_check() {
    for n in (1..=600).chain([1000, 1999, 2000, 4097, 30_000, 100_001, 1_000_000]) {
        let r = Rule::new(n).unwrap();
        let t = r.table(1, n, true, u64::MAX, &mut never()).unwrap();
        let seen = check::whole(&t.nodes, &t.weights).unwrap_or_else(|e| panic!("{n}: {e:?}"));
        assert!(seen.x <= 2.3e-16);
        check::ends(n, 1, &t.angles, &t.gaps).unwrap_or_else(|e| panic!("{n}: {e:?}"));
        let half = &t.weights[..(n as usize).div_ceil(2)];
        assert!(half[0] > 0.0 && half.windows(2).all(|w| w[0] < w[1]), "{n}");
        assert!(t.angles.windows(2).all(|w| w[0] < w[1]));
    }
}

#[test]
fn one_node_moved_is_refused() {
    for n in [2u64, 60, 101, 5000, 1_000_000] {
        let t = rule(n, u64::MAX, &mut never()).unwrap();
        for k in [1, n / 3 + 1, n / 2] {
            let (i, j) = (k as usize - 1, (n - k) as usize);
            let mut x = t.nodes.clone();
            x[i] += 1.0e-13;
            assert!(check::whole(&x, &t.weights).is_err());
            x[j] -= 1.0e-13;
            assert!(matches!(check::whole(&x, &t.weights), Err(check::Refusal::Node(..) | check::Refusal::Order(_))), "{n} {k}");
        }
    }
}

#[test]
fn ranges_of_the_largest_rules_pass_the_check() {
    for n in [10_000_000, 99_999_999, 999_999_999, 1_000_000_000] {
        let r = Rule::new(n).unwrap();
        for first in [1, 5000, n / 7, n / 3, n / 2 - 1000, n - 1999] {
            let t = r.table(first, first + 1999, true, 64_000, &mut never()).unwrap();
            check::nodes(n, first, &t.nodes, &t.weights).unwrap_or_else(|e| panic!("{n}: {e:?}"));
            check::ends(n, first, &t.angles, &t.gaps).unwrap_or_else(|e| panic!("{n}: {e:?}"));
        }
    }
}

fn same(a: f64, b: f64) -> bool {
    a.to_bits() == b.to_bits()
}

#[test]
fn every_way_gives_the_same_bits() {
    for n in [1u64, 2, 3, 8, 99, 100, 101, 102, 1000, 9001] {
        let r = Rule::new(n).unwrap();
        let one: Vec<Node> = (1..=n).map(|k| r.node(k).unwrap()).collect();
        for (first, last) in [(1, n), (1, n.div_ceil(2)), (n / 2 + 1, n), (n / 3 + 1, n - n / 4), (n, n), (n / 2 + 1, n / 2 + 1)] {
            let want = &one[first as usize - 1..last as usize];
            for ends in [false, true] {
                let t = r.table(first, last, ends, u64::MAX, &mut never()).unwrap();
                assert!(t.first == first && t.nodes.len() == want.len() && t.weights.len() == want.len());
                assert!(want.iter().zip(&t.nodes).all(|(p, x)| same(p.x, *x)) && want.iter().zip(&t.weights).all(|(p, w)| same(p.weight, *w)), "{n} {first} {last}");
                assert!(t.angles.len() == if ends { want.len() } else { 0 } && t.gaps.len() == t.angles.len());
                assert!(want.iter().zip(t.angles.iter().zip(&t.gaps)).all(|(p, (a, g))| same(p.angle, *a) && same(p.gap, *g)));
            }
            let (mut x, mut w) = (vec![9.0; want.len()], vec![9.0; want.len()]);
            r.fill(first, &mut x, &mut w, &mut never()).unwrap();
            assert!(want.iter().zip(x.iter().zip(&w)).all(|(p, (x, w))| same(p.x, *x) && same(p.weight, *w)));
            let mut seen = Vec::new();
            r.for_each(first, last, &mut never(), &mut |k, p| seen.push((k, p))).unwrap();
            assert!(seen.iter().map(|s| s.0).eq(first..=last) && seen.iter().map(|s| s.1).eq(want.iter().copied()));
        }
    }
}

/// Where the nodes next to the ends stop being different numbers.
#[test]
fn order_near_the_ends() {
    let run = |n: u64, count: u64| {
        let t = Rule::new(n).unwrap().table(1, count, true, u64::MAX, &mut never()).unwrap();
        assert!(t.angles.windows(2).all(|w| w[0] < w[1]) && t.gaps.windows(2).all(|w| w[0] < w[1]) && t.weights.windows(2).all(|w| w[0] < w[1]));
        assert!(t.nodes.windows(2).all(|w| w[0] <= w[1]));
        (t.nodes.windows(2).filter(|w| w[0] == w[1]).count(), t.nodes.iter().filter(|x| **x == -1.0).count())
    };
    for n in [2_000_000, 50_000_000, 200_000_000, 228_000_000] {
        assert_eq!(run(n, 200_000), (0, 0), "{n}");
    }
    assert_eq!(run(300_000_000, 200_000), (0, 1));
    assert_eq!(run(330_000_000, 200_000), (0, 1));
    assert_eq!(run(1_000_000_000, 200_000), (5, 3));
}

#[test]
fn errors() {
    assert_eq!(Rule::new(0).unwrap_err(), Error::Zero);
    assert_eq!(rule(0, 0, &mut never()).unwrap_err(), Error::Zero);
    assert_eq!(Rule::new(MAX_N + 1).unwrap_err(), Error::TooMany);
    assert_eq!(Rule::new(u64::MAX).unwrap_err(), Error::TooMany);
    for n in [7, 1000, MAX_N] {
        let r = Rule::new(n).unwrap();
        assert_eq!(r.n(), n);
        assert_eq!(r.node(0), Err(Error::Range));
        assert_eq!(r.node(n + 1), Err(Error::Range));
        assert_eq!(r.node(u64::MAX), Err(Error::Range));
        for (a, b) in [(0, 1), (0, 0), (2, 1), (1, n + 1), (n + 1, n + 1), (u64::MAX, u64::MAX), (1, u64::MAX), (u64::MAX, 1)] {
            assert_eq!(r.table(a, b, false, u64::MAX, &mut never()).unwrap_err(), Error::Range);
            assert_eq!(r.for_each(a, b, &mut never(), &mut |_, _| panic!()), Err(Error::Range));
        }
        let (mut x, mut w) = ([0.0; 5], [0.0; 5]);
        assert_eq!(r.fill(1, &mut x, &mut w[..4], &mut never()), Err(Error::Length));
        for first in [0, n - 3, n, n + 1, u64::MAX - 5, u64::MAX - 4, u64::MAX] {
            assert_eq!(r.fill(first, &mut x, &mut w, &mut never()), Err(Error::Range), "{n} {first}");
        }
        assert_eq!(r.fill(n - 4, &mut x, &mut w, &mut never()), Ok(()));
        for (first, good) in [(0, false), (1, true), (n + 1, true), (n + 2, false), (u64::MAX, false)] {
            assert_eq!(r.fill(first, &mut [], &mut [], &mut never()).is_ok(), good, "{n} {first}");
        }
    }
    assert!(Error::Memory(12).to_string().contains("12"));
}

#[test]
fn memory_is_charged_first() {
    let mut asked = 0;
    let r = Rule::new(MAX_N).unwrap();
    for (ends, each) in [(false, 16), (true, 32)] {
        assert_eq!(r.table(1, MAX_N, ends, each * MAX_N - 1, &mut || { asked += 1; false }).unwrap_err(), Error::Memory(each * MAX_N));
        assert_eq!(r.table(11, 20, ends, each * 10 - 1, &mut || { asked += 1; false }).unwrap_err(), Error::Memory(each * 10));
        let t = r.table(11, 20, ends, each * 10, &mut never()).unwrap();
        let held = [&t.nodes, &t.weights, &t.angles, &t.gaps].iter().map(|v| v.capacity() as u64 * 8).sum::<u64>();
        assert_eq!(held, each * 10);
    }
    assert_eq!(asked, 0);
}

/// `stop` is asked before the first node, then every BLOCK nodes, or before each node for n <= 100; a yes ends the work.
#[test]
fn stop_is_asked() {
    let expect = |n: u64, count: u64| if n <= 100 { count } else { count.div_ceil(BLOCK) };
    for (n, count) in [(1, 1), (100, 100), (101, 101), (4096, 4096), (4097, 4097), (30_000, 30_000), (MAX_N, 3 * BLOCK + 1)] {
        let r = Rule::new(n).unwrap();
        let len = count as usize;
        for ways in 0..4 {
            let go = |stop: &mut dyn FnMut() -> bool, nodes: &mut u64| match ways {
                0 => r.table(1, count, false, u64::MAX, stop).map(|t| *nodes = t.nodes.len() as u64),
                1 => r.table(1, count, true, u64::MAX, stop).map(|t| *nodes = t.nodes.len() as u64),
                2 => r.for_each(1, count, stop, &mut |_, _| *nodes += 1),
                _ => {
                    let (mut x, mut w) = (vec![7.0; len], vec![0.0; len]);
                    let e = r.fill(1, &mut x, &mut w, stop);
                    *nodes = x.iter().filter(|x| **x != 7.0).count() as u64;
                    e
                }
            };
            let (mut asked, mut done) = (0, 0);
            go(&mut || { asked += 1; false }, &mut done).unwrap();
            assert_eq!((asked, done), (expect(n, count), count), "{n} {ways}");
            for yes in [1, 2, expect(n, count)] {
                if yes > expect(n, count) {
                    continue;
                }
                let (mut asked, mut done) = (0, 0);
                assert_eq!(go(&mut || { asked += 1; asked == yes }, &mut done), Err(Error::Cancelled));
                assert_eq!(asked, yes);
                if ways >= 2 {
                    assert_eq!(done, (yes - 1) * if n <= 100 { 1 } else { BLOCK });
                }
            }
        }
    }
}

/// The same number on x86-64, x86-64 with all its extensions, and wasm32 (tools/wasmbits).
#[test]
fn the_same_bits_everywhere() {
    assert_eq!(format!("{:#018x}", bits::hash()), "0x939031bfd34e1a87");
}
