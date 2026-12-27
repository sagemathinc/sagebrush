//! Expressions: values, enclosures, first and second derivatives of every
//! operation against 50-digit values (tests/fixtures.rs).
mod common;
mod fixtures;
use fixtures::*;
use nu_opt_global_direct::*;

fn one(name: &str) -> Tape {
    let mut t = Tape::new(1);
    let x = t.var(0);
    let r = match name {
        "powf" => t.powf(x, 2.25),
        "powfneg" => t.powf(x, -0.7),
        "sqrt" => t.sqrt(x),
        "exp" => t.exp(x),
        "log" => t.log(x),
        "sin" => t.sin(x),
        "cos" => t.cos(x),
        "abs" => t.abs(x),
        "neg" => t.neg(x),
        "mul" => {
            let (a, b) = (t.sin(x), t.exp(x));
            t.mul(a, b)
        }
        "negexp" => {
            let a = t.exp(x);
            t.neg(a)
        }
        "nest" => {
            let a = t.exp(x);
            let a = t.mul(x, a);
            t.sin(a)
        }
        "div" => {
            let (a, b, two) = (t.sin(x), t.cos(x), t.constant(2.0));
            let b = t.add(two, b);
            t.div(a, b)
        }
        "sub" => {
            let (a, b) = (t.exp(x), t.powi(x, 3));
            t.sub(a, b)
        }
        "chain" => {
            let a = t.mul(x, x);
            let a = t.sin(a);
            let a = t.exp(a);
            let o = t.constant(1.0);
            let a = t.add(o, a);
            t.log(a)
        }
        p => t.powi(x, p[4..].parse().unwrap()),
    };
    t.finish(r);
    t
}

#[test]
fn values_and_derivatives_of_every_operation() {
    for &(name, x, v, d1, d2) in SLOPES {
        let t = one(name);
        let near = |a: f64, b: f64| (a - b).abs() <= 1e-13 * (1.0 + b.abs());
        assert!(near(t.eval(&[x]), v), "{name}");
        let p = [Iv::point(x)];
        let e = t.enclose(&p).unwrap();
        assert!(e.defined && e.lipschitz && e.smooth);
        for (got, want) in [(e.range, v), (t.gradient(&p).unwrap()[0], d1), (t.curvatures(&p).unwrap()[0], d2)] {
            let pad = 3e-16 * want.abs(); // the fixture is rounded
            assert!(got.lo - pad <= want && want <= got.hi + pad, "{name} {x}: {got:?} {want}");
            assert!(got.width() <= 1e-12 * (1.0 + want.abs()), "{name} {x}: {got:?}");
        }
        // over an interval around x, x is inside
        let q = [Iv { lo: x - 0.1, hi: x + 0.1 }];
        assert!(t.enclose(&q).unwrap().range.contains(v));
        assert!(t.gradient(&q).unwrap()[0].contains(d1) && t.curvatures(&q).unwrap()[0].contains(d2), "{name}");
    }
}

#[test]
fn domains() {
    let i = |lo, hi| [Iv { lo, hi }];
    let flags = |n: &str, x: [Iv; 1]| one(n).enclose(&x).map(|e| (e.defined, e.lipschitz, e.smooth));
    for n in ["log", "sqrt", "powfneg"] {
        assert_eq!(flags(n, i(-2.0, -1.0)), None);
        assert_eq!(flags(n, i(-1.0, 1.0)), Some((false, false, false)));
        assert!(one(n).eval(&[-1.0]).is_nan() && one(n).gradient(&i(-1.0, 1.0)).is_none() && one(n).curvatures(&i(-1.0, 1.0)).is_none());
    }
    assert!(one("log").eval(&[0.0]).is_nan() && one("powfneg").eval(&[0.0]).is_nan() && one("powi-1").eval(&[0.0]).is_nan());
    assert_eq!((one("sqrt").eval(&[0.0]), one("powf").eval(&[0.0])), (0.0, 0.0));
    assert_eq!(flags("sqrt", i(0.0, 1.0)), Some((true, false, false)));
    assert_eq!(flags("powf", i(0.0, 1.0)), Some((true, false, false)));
    assert_eq!(flags("powi-1", i(0.0, 1.0)), Some((false, false, false)));
    assert_eq!(flags("abs", i(-1.0, 1.0)), Some((true, true, false)));
    assert_eq!(one("abs").gradient(&i(-1.0, 1.0)).unwrap()[0], Iv { lo: -1.0, hi: 1.0 });
    assert_eq!(one("abs").curvatures(&i(-1.0, 1.0)), None);
    // x/x is undefined at 0 even though its simplification is not
    let mut t = Tape::new(1);
    let x = t.var(0);
    let q = t.div(x, x);
    t.finish(q);
    assert!(t.eval(&[0.0]).is_nan());
    assert_eq!(t.enclose(&i(0.0, 0.0)), None);
    for x in [i(0.0, 1.0), i(-1.0, 1.0), i(-1.0, 0.0)] {
        let e = t.enclose(&x).unwrap();
        assert!(!e.defined && !e.lipschitz && !e.smooth && t.gradient(&x).is_none());
    }
    assert!(t.enclose(&i(0.5, 1.0)).unwrap().smooth);
    // x - x is 0
    let mut t = Tape::new(1);
    let x = t.var(0);
    let q = t.sub(x, x);
    t.finish(q);
    assert_eq!(t.enclose(&i(-5.0, 7.0)).unwrap().range, Iv::ZERO);
    assert_eq!(t.gradient(&i(-5.0, 7.0)).unwrap()[0], Iv::ZERO);
    assert_eq!(t.curvatures(&i(-5.0, 7.0)).unwrap()[0], Iv::ZERO);
}

#[test]
fn the_nine_functions_as_tapes() {
    for p in common::problems() {
        let t = common::tape_of(p.name);
        assert!(!t.is_empty() && t.len() == t.ops().len() && t.nvars() == p.lo.len());
        let x: Vec<f64> = p.lo.iter().zip(&p.hi).enumerate().map(|(i, (l, h))| l + (h - l) * (0.21 + 0.13 * i as f64)).collect();
        let (a, b) = ((p.f)(&x), t.eval(&x));
        assert!((a - b).abs() <= 1e-12 * (1.0 + a.abs()), "{}", p.name);
        let thin: Vec<Iv> = x.iter().map(|&v| Iv::point(v)).collect();
        assert!(t.enclose(&thin).unwrap().range.width() < 1e-9 * (1.0 + a.abs()));
        // gradient against differences
        let g = t.gradient(&thin).unwrap();
        for i in 0..x.len() {
            let h = 1e-5 * (p.hi[i] - p.lo[i]);
            let at = |s: f64| {
                let mut y = x.clone();
                y[i] += s * h;
                (p.f)(&y)
            };
            let d = (at(1.0) - at(-1.0)) / (2.0 * h);
            assert!((g[i].mid() - d).abs() <= 1e-4 * (1.0 + d.abs()), "{} {i}", p.name);
        }
    }
}

#[test]
fn mistakes_are_values() {
    let mut a = Tape::new(1);
    let x = a.var(0);
    let y = a.exp(x);
    let mut b = Tape::new(1);
    let r = b.sin(y); // a node b does not have
    b.finish(r);
    assert!(matches!(b.check(), Err(Error::BadTape(_))) && b.eval(&[1.0]).is_nan() && b.enclose(&[Iv::ONE]).is_none());
    assert_eq!(a.check(), Err(Error::BadTape("no result set")));
    let build = |f: &dyn Fn(&mut Tape) -> Node| {
        let mut t = Tape::new(1);
        let n = f(&mut t);
        t.finish(n);
        t.check().is_err()
    };
    assert!(build(&|t| t.var(1)));
    assert!(build(&|t| t.constant(f64::NAN)));
    assert!(build(&|t| t.enclosed(Iv::ALL)));
    assert!(build(&|t| t.decimal("a")));
    assert!(build(&|t| {
        let x = t.var(0);
        t.powf(x, f64::INFINITY)
    }));
    assert!(!build(&|t| t.enclosed(Iv::pi())));
    a.finish(y);
    assert!(a.check().is_ok() && a.eval(&[1.0, 2.0]).is_nan() && a.enclose(&[]).is_none());
}
