//! Hundreds of ordinary problems of many kinds, everything checked. The seeds are split so that tests run side by side.
mod common;
use aaa::{Options, C64, Scalar};
use common::*;

fn real(kind: usize, g: &mut Rng) -> (Vec<f64>, Vec<f64>, Options) {
    let m = 2 + g.below(70);
    let mut o = Options::default();
    let mut x: Vec<f64> = (0..m).map(|_| g.sym()).collect();
    if g.below(3) == 0 {
        x = line(-1.0, 1.0, m);
    }
    if g.below(4) == 0 {
        o.clean_up = None;
    }
    let s = 1.0 + 3.0 * g.unit();
    let f: Vec<f64> = match kind {
        0 => x.iter().map(|x| (s * x).tan()).collect(),
        1 => x.iter().map(|x| x.abs()).collect(),
        2 => x.iter().map(|x| (s * x).exp() * (1.0 + 1e-13 * g.sym())).collect(),
        3 => x.iter().map(|x| 1.0 / (1.0 + 25.0 * x * x) + 1e-6 * g.sym()).collect(),
        4 => x.iter().map(|_| g.sym()).collect(),
        5 => x.iter().map(|_| g.below(4) as f64 - 1.0).collect(),
        6 => {
            o.tol = 0.0;
            x.iter().map(|x| (3.0 * x).cos()).collect()
        }
        7 => {
            x = (0..m).map(|i| 10f64.powf(-12.0 * i as f64 / m as f64)).collect();
            x.iter().map(|x| x.sqrt()).collect()
        }
        // one odd value; a step; a hat
        8 => (0..m).map(|i| if i == m / 2 { 1.0 } else { 0.0 }).collect(),
        9 => x.iter().map(|x| if *x < 0.3 { 0.0 } else { 1.0 }).collect(),
        _ => x.iter().map(|x| (x - 0.2).max(0.0)).collect(),
    };
    o.mmax = 1 + g.below(24);
    (x, f, o)
}

fn run(seed: u64, count: usize) {
    let mut g = Rng(seed);
    for it in 0..count {
        let kind = it % 14;
        let tag = format!("seed {seed} it {it} kind {kind}");
        if kind < 11 {
            let (x, f, o) = real(kind, &mut g);
            everything(&x, &f, o, &tag);
        } else {
            let m = 2 + g.below(70);
            let z: Vec<C64> = (0..m).map(|i| if kind == 11 { polar(1.0, 6.283 * i as f64 / m as f64) } else { C64::new(g.sym(), g.sym()) }).collect();
            let f: Vec<C64> = z
                .iter()
                .map(|z| match kind {
                    11 => clog(C64::new(1.05, 0.0) - *z),
                    12 => cexp(z.scale(2.0)).div(*z - C64::new(0.1, 1.2)),
                    _ => C64::new(g.sym(), g.sym()),
                })
                .collect();
            let o = Options { mmax: 1 + g.below(24), ..Options::default() };
            everything(&z, &f, o, &tag);
        }
    }
}

#[test]
fn seeds_1() {
    run(1, 170);
}
#[test]
fn seeds_2() {
    run(2, 170);
}
#[test]
fn seeds_3() {
    run(3, 170);
}
#[test]
fn seeds_4() {
    run(4, 170);
}

#[test]
fn long_columns_of_equal_terms() {
    // 40000 samples: the sums over them must not drift
    let m = 40000;
    let x = line(0.0, 1.0, m);
    let f: Vec<f64> = x.iter().map(|x| 0.1 + 1.0 / (x + 0.1)).collect();
    let fit = checked(&x, &f, Options::default(), "long");
    assert!(fit.converged && fit.support.len() == 2, "{}", fit.support.len());
    let p = fit.r.poles(&aaa::never).unwrap();
    assert!((p.list[0].value.re + 0.1).abs() < 1e-14, "{p:?}");
}

#[test]
fn many_support_points() {
    let x = line(-1.0, 1.0, 1001);
    let f: Vec<f64> = x.iter().map(|x| (40.0 * x).sin() + x.abs()).collect();
    let (fit, ..) = everything(&x, &f, Options::default(), "many");
    assert!(fit.support.len() > 30);
}
