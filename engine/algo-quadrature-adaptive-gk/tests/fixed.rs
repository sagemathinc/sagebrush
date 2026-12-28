//! Every output field at fixed values: tests/fixed.txt, written by check/gen_fixed.py. "call": SciPy 1.18.1's quad, bit for
//! bit (integrands of + - * / sqrt floor only); "rule", "epsilon": from the definitions, in 40 digits.
//! "exact": calls where the running sums lose digits, from check/replay.py: sums without rounding, the table in 40 digits.
use quad_adaptive_gk::*;

fn d(s: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(s, 16).unwrap())
}
fn f(name: &str, x: f64, p: f64, q: f64) -> f64 {
    match name {
        "root" => 1.0 / x.sqrt(),
        "third" => if x != p { 1.0 / (x - p).abs().sqrt() } else { 0.0 },
        "steep" => 1.0 / (x * x.sqrt()),
        "witch" => q / (p * p + x * x),
        "saw" => x * p - (x * p).floor() + q,
        // q x^(2^-p - 1): the integral over [0, 1] is q 2^p
        "roots" => { let (mut y, mut v) = (x, 1.0); for _ in 0..p as u32 { y = y.sqrt(); v *= y; } q / v }
        "heavy" => 1.0 / (x.sqrt() * (1.0 + x)),
        "cubic" => (x - p) * (x - q) * x,
        "one" => 1.0,
        "hole" => if x > p { f64::NAN } else { x },
        "burst" => if x == 0.5 { q } else { x * p - (x * p).floor() - 0.5 },
        "rough" => x + q * (x * p - (x * p).floor()),
        "spike" => if x == p { q } else { x },
        "rootspike" => if x == p { q } else { 1.0 / x.sqrt() },
        "wild" => if (x - q).abs() > 0.01 { 1.0 / (x - p) } else { 1e3 * x },
        "beyond" => if x > p { q } else { x },
        "step" => if x < p { 0.0 } else { q },
        "ramp" => if x > p { x - p } else { 0.0 },
        "ramp2" => if x > p { (x - p) * (x - p) } else { 0.0 },
        "peak" => q / (q * q + (x - p) * (x - p)),
        "hill1" => 1.0 + q / (q * q + (x - p) * (x - p)),
        "hillx" => x * x + 6.399367985206851 * q / (q * q + (x - p) * (x - p)),
        _ => panic!("{name}"),
    }
}
fn go() -> bool {
    false
}
fn same(x: f64, y: f64) -> bool {
    x.to_bits() == y.to_bits() || x.is_nan() && y.is_nan()
}
fn list<T>(s: &str, g: impl Fn(&str) -> T) -> Vec<T> {
    s.trim_matches(['[', ']']).split(',').filter(|t| !t.is_empty()).map(g).collect()
}
const DATA: &str = include_str!("fixed.txt");

#[test]
fn calls() {
    let mut n = 0;
    for l in DATA.lines().filter(|l| l.starts_with("call ")) {
        let part: Vec<Vec<&str>> = l[5..].split(" | ").map(|p| p.split_whitespace().collect()).collect();
        let (c, w, v) = (&part[0], &part[1], &part[2]);
        let (p, q, a, b) = (d(c[2]), d(c[3]), d(c[4]), d(c[5]));
        let o = Options { epsabs: d(c[6]), epsrel: d(c[7]), limit: c[8].parse().unwrap() };
        let pts: Vec<f64> = c[9..].iter().map(|s| d(s)).collect();
        let r = quad(|x| Ok::<_, ()>(f(c[1], x, p, q)), a, b, (c[0] == "r").then_some(&pts[..]), &o, &go).unwrap();
        assert!(same(r.value, d(w[0])) && same(r.abserr, d(w[1])), "{l}\n{r:?}");
        assert_eq!((r.neval, r.last(), r.status.code()), (w[2].parse().unwrap(), w[3].parse().unwrap(), w[4].parse().unwrap()), "{l}");
        assert!(w[5] == "-" || w[5] == (r.extrapolated as u8).to_string(), "{l}"); // ("-": the value is NaN)
        assert_eq!((r.nonfinite, r.ordered), (w[6].parse().unwrap(), w[7].parse().unwrap()), "{l}");
        for (got, want) in [(&r.alist, v[0]), (&r.blist, v[1]), (&r.rlist, v[2]), (&r.elist, v[3]), (&r.pts, v[6])] {
            let want = list(want, d);
            assert!(got.len() == want.len() && got.iter().zip(&want).all(|(x, y)| same(*x, *y)), "{l}\n{r:?}");
        }
        assert_eq!(r.iord[..r.ordered], list(v[4], |t| t.parse::<usize>().unwrap()), "{l}");
        assert_eq!(r.level, list(v[5], |t| t.parse::<u32>().unwrap()), "{l}");
        assert_eq!(r.ndin, list(v[7], |t| t == "1"), "{l}");
        assert!(r.iord.len() == r.last() && r.iord.iter().all(|i| *i < r.last()));
        n += 1;
    }
    assert_eq!(n, 72);
}

#[test]
fn exact_sums() {
    let mut n = 0;
    for l in DATA.lines().filter(|l| l.starts_with("exact ")) {
        let part: Vec<Vec<&str>> = l[6..].split(" | ").map(|p| p.split_whitespace().collect()).collect();
        let (c, w) = (&part[0], &part[1]);
        let (p, q, a, b) = (d(c[2]), d(c[3]), d(c[4]), d(c[5]));
        let o = Options { epsabs: d(c[6]), epsrel: d(c[7]), limit: c[8].parse().unwrap() };
        let pts: Vec<f64> = c[9..].iter().map(|s| d(s)).collect();
        let r = quad(|x| Ok::<_, ()>(f(c[1], x, p, q)), a, b, (c[0] == "r").then_some(&pts[..]), &o, &go).unwrap();
        let (value, abserr) = (d(w[0]), d(w[1]));
        assert_eq!((r.last(), r.status.code(), r.extrapolated as u8), (w[2].parse().unwrap(), w[3].parse().unwrap(), w[4].parse().unwrap()), "{l}\n{r:?}");
        let size: f64 = r.rlist.iter().map(|v| v.abs()).sum();
        assert!((r.value - value).abs() <= 1e-13 * size + 1e-17, "{l} {} {value}", r.value);
        assert!((r.abserr - abserr).abs() <= 1e-3 * abserr + 1e-13 * size, "{l} {} {abserr}", r.abserr);
        for (got, want) in [(&r.alist, part[2][0]), (&r.blist, part[2][1])] {
            let mut got = got.clone();
            got.sort_by(f64::total_cmp);
            assert_eq!(got, list(want, d), "{l}");
        }
        n += 1;
    }
    assert_eq!(n, 15);
}

#[test]
fn rules() {
    let mut n = 0;
    for l in DATA.lines().filter(|l| l.starts_with("rule ")) {
        let w: Vec<&str> = l.split_whitespace().collect();
        let v: Vec<f64> = w[2..].iter().map(|s| d(s)).collect();
        let g = |x| Ok::<_, ()>(f(w[1], x, v[0], v[1]));
        let (a, b, s, t) = (v[2], v[3], v[4], v[5]);
        let r = match (a.is_finite(), b.is_finite()) {
            (true, true) => gk21(g, s, t),
            (true, false) => gk15_infinite(g, Range::Above(a), s, t),
            (false, true) => gk15_infinite(g, Range::Below(b), s, t),
            _ => gk15_infinite(g, Range::Line, s, t),
        }
        .unwrap();
        for (x, y) in [(r.value, v[6]), (r.abserr, v[7]), (r.resabs, v[8]), (r.resasc, v[9])] {
            // (the error is a power 3/2 of a difference: it loses digits)
            assert!((x - y).abs() <= 1e-13 * v[8] + 1e-9 * y.abs() * f64::from(y == v[7]), "{l}: {r:?} {v:?}");
        }
        n += 1;
    }
    assert_eq!(n, 10);
}

#[test]
fn epsilon() {
    let mut e = Epsilon::new();
    assert!(e.is_empty());
    let (mut name, mut n) = ("", 0);
    for l in DATA.lines().filter(|l| l.starts_with("epsilon ")) {
        let w: Vec<&str> = l.split_whitespace().collect();
        if w[1] != name {
            (name, e, n) = (w[1], Epsilon::default(), 0);
        }
        let (value, error) = e.push(d(w[2]));
        n += 1;
        assert!(e.len() == n && !e.is_empty());
        assert!((value - d(w[3])).abs() <= 1e-11, "{l} {value}");
        if w[4] == "max" {
            assert_eq!(error, f64::MAX);
        } else {
            assert!((error - d(w[4])).abs() <= 1e-3 * d(w[4]) + 1e-13, "{l} {error} {}", d(w[4]));
        }
    }
    // DLMF, Table 3.9.1: t(0, 2), t(0, 4), t(0, 6), t(0, 8), t(0, 10)
    let mut e = Epsilon::new();
    let (mut s, mut got) = (0.0, vec![e.push(0.0).0]);
    for j in 1..=10 {
        s += (if j % 2 == 1 { 1.0 } else { -1.0 }) / f64::from(j * j);
        got.push(e.push(s).0);
    }
    for (k, t) in [(2, 0.800000000000), (4, 0.821826280624), (6, 0.822448450147), (8, 0.822466490960), (10, 0.822467017541)] {
        assert!((got[k] - t).abs() < 6e-13, "{k} {}", got[k]);
    }
}
