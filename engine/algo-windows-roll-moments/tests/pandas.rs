//! Black-box results of pandas 3.1.0 (tests/pandas.txt, made by tools/make_reference.py)
mod common;
use common::never;
use roll_moments::*;

fn numbers(s: &str) -> Vec<f64> {
    s.split_whitespace().map(|v| v.parse().unwrap()).collect()
}
fn list(s: &str) -> Vec<usize> {
    s.split(',').map(|v| v.parse().unwrap()).collect()
}
fn closed(s: &str) -> Closed {
    match s {
        "right" => Closed::Right,
        "left" => Closed::Left,
        "both" => Closed::Both,
        "neither" => Closed::Neither,
        _ => panic!("{s}"),
    }
}

#[test]
fn cases() {
    let mut seen = std::collections::BTreeMap::<String, usize>::new();
    let mut worst = 0.0f64;
    for line in include_str!("pandas.txt").lines().filter(|l| !l.starts_with('#')) {
        let f: Vec<&str> = line.split(" | ").collect();
        let [win, stat, mp, x, y, want] = f[..] else { panic!("{line}") };
        let (x, want) = (numbers(x), numbers(want));
        let o = Options::new(mp.parse().unwrap());
        let w: Vec<&str> = win.split(' ').collect();
        let c = &mut never();
        let n = x.len();
        *seen.entry(format!("{} {}", w[0], stat.split(' ').next().unwrap())).or_default() += 1;
        let ddof = || stat.split(' ').nth(1).unwrap().parse::<usize>().unwrap();
        let b = match w[0] {
            "fixed" => Bounds::fixed(n, w[1].parse().unwrap(), w[2] == "1", closed(w[3]), w[4].parse().unwrap(), c).unwrap(),
            "expanding" => Bounds::expanding(n, 1, c).unwrap(),
            "time" => {
                let t: Vec<i64> = list(w[4]).iter().map(|v| *v as i64).collect();
                Bounds::time(&t, w[1].parse().unwrap(), w[2] == "1", closed(w[3]), 1, c).unwrap()
            }
            "bounds" => Bounds { start: list(w[1]), end: list(w[2]) },
            "grouped" => {
                let k = w[1].parse().unwrap();
                let g: Vec<_> = list(w[2]).into_iter().map(|m| (m, Bounds::fixed(m, k, false, Closed::Right, 1, c).unwrap())).collect();
                Bounds::grouped(&g).unwrap()
            }
            "weights" => {
                // (pandas' weighted sum of no values is NaN also with min_periods = 0)
                let o = Options::new(o.min_periods.max(1));
                let s = if stat == "sum" { WeightedStat::Sum } else { WeightedStat::Mean };
                compare(line, &weighted(&x, &numbers(y), w[1].parse().unwrap(), 1, s, &o, c).unwrap(), &want, &mut worst);
                continue;
            }
            _ => panic!("{line}"),
        };
        let out = match stat.split(' ').next().unwrap() {
            "cov" => rolling_pair(&x, &numbers(y), &b.start, &b.end, PairStat::Cov { ddof: ddof() }, &o, c),
            "corr" => rolling_pair(&x, &numbers(y), &b.start, &b.end, PairStat::Corr, &o, c),
            s => {
                let s = match s {
                    "count" => Stat::Count,
                    "sum" => Stat::Sum,
                    "mean" => Stat::Mean,
                    "var" => Stat::Var { ddof: ddof() },
                    "std" => Stat::Std { ddof: ddof() },
                    "sem" => Stat::Sem { ddof: ddof() },
                    "skew" => Stat::Skew { unbiased: true },
                    "kurt" => Stat::Kurt { unbiased: true },
                    _ => panic!("{s}"),
                };
                rolling(&x, &b.start, &b.end, s, &o, c)
            }
        };
        compare(line, &out.unwrap(), &want, &mut worst);
    }
    println!("{} cases, largest relative difference {worst:e}: {seen:?}", seen.values().sum::<usize>());
    assert!(seen.values().sum::<usize>() >= 200);
}

fn compare(line: &str, got: &[f64], want: &[f64], worst: &mut f64) {
    assert_eq!(got.len(), want.len(), "{line}");
    for (g, w) in got.iter().zip(want) {
        assert_eq!(g.is_nan(), w.is_nan(), "{line}\n{got:?}");
        if !g.is_nan() {
            let d = (g - w).abs() / w.abs().max(1.0);
            assert!(d < 1e-11, "{line}\n{got:?}");
            *worst = worst.max(d);
        }
    }
}
