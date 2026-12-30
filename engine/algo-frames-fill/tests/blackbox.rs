//! Stored answers of pandas and zoo (tests/data). TT_FILL_CASES=file runs another file of make_pandas.py too.
use fill::*;

fn nums(s: &str) -> Vec<f64> {
    s.split(',').filter(|t| !t.is_empty()).map(|t| if t == "n" { f64::NAN } else { t.parse().unwrap() }).collect()
}

/// Runs a plan and compares. Linear answers of the references are not exactly rounded: 1e-12 of the largest value is allowed.
fn compare(line: &str, p: Plan, x: &str, codes: Option<&[i64]>, v: &[f64], want: &[f64]) {
    let missing: Vec<bool> = v.iter().map(|y| y.is_nan()).collect();
    let xf = nums(x);
    let xi: Vec<i64> = xf.iter().map(|q| *q as i64).collect();
    let g = codes.map(|codes| Groups { codes, count: 4 });
    let mut indexes = vec![Index::Position];
    if p.by_index {
        indexes = vec![Index::Float(&xf)];
        if xi.iter().zip(&xf).all(|(a, b)| *a as f64 == *b) {
            indexes.push(Index::Int(&xi));
        }
    }
    let scale = v.iter().filter(|y| !y.is_nan()).fold(0f64, |a, y| a.max(y.abs()));
    if want.is_empty() && !v.is_empty() {
        // pandas raised
        for index in indexes {
            assert!(matches!(fill_source(&missing, index, g, Copying::Previous, &p.rules, &mut || false), Err(FillError::DuplicateIndex(_))), "{line}");
            assert!(matches!(fill_linear(Values::Float(v), None, index, g, &p.rules, &mut || false), Err(FillError::DuplicateIndex(_))), "{line}");
        }
        return;
    }
    for index in indexes {
        let (got, eps) = match p.method {
            Method::Copy(c) => {
                let s = fill_source(&missing, index, g, c, &p.rules, &mut || false).unwrap();
                (s.iter().map(|r| if *r < 0 { f64::NAN } else { v[*r as usize] }).collect(), 0.0)
            }
            Method::Linear => (fill_linear(Values::Float(v), None, index, g, &p.rules, &mut || false).unwrap().values, 1e-12),
        };
        assert_eq!(got.len(), want.len(), "{line}");
        for (a, b) in got.iter().zip(want) {
            assert!((a.is_nan() && b.is_nan()) || (a - b).abs() <= eps * scale, "{line}\n got {got:?}\nwant {want:?}");
        }
    }
}

fn pandas(text: &str) -> usize {
    let mut n = 0;
    for line in text.lines().filter(|l| !l.starts_with('#')) {
        let f: Vec<&str> = line.split('|').collect();
        let (v, want) = (nums(f[6]), if f[7] == "E" { vec![] } else { nums(f[7]) });
        let codes: Vec<i64> = nums(f[5]).iter().map(|c| *c as i64).collect();
        let by_group = f[0].starts_with('g');
        let mut p = pandas_method(match f[0] {
            "gffill" => "ffill",
            "gbfill" => "bfill",
            "datetime" => "linear",
            m => m,
        })
        .unwrap();
        p.rules.limit = f[1].parse().ok();
        p.rules.direction = match f[2] {
            "forward" => Direction::Forward,
            "backward" => Direction::Backward,
            _ => Direction::Both,
        };
        p.rules.area = match f[3] {
            "inside" => Some(Area::Inside),
            "outside" => Some(Area::Outside),
            _ => None,
        };
        n += 1;
        if f[0] == "datetime" {
            let t: Vec<i64> = v.iter().map(|y| *y as i64).collect();
            let m: Vec<bool> = v.iter().map(|y| y.is_nan()).collect();
            let run = |r| fill_linear_int(&t, &m, Index::Position, None, &p.rules, r, &mut || false).unwrap();
            let (cut, down, near) = (run(Round::TowardZero), run(Round::Down), run(Round::NearestEven));
            for (i, w) in want.iter().enumerate() {
                assert_eq!(cut.state[i] == State::Missing, w.is_nan(), "{line}");
                if !w.is_nan() && cut.values[i] as f64 != *w {
                    // pandas truncates a double that may fall just short of an exact integer
                    let exact = cut.values[i] == down.values[i] && cut.values[i] == near.values[i];
                    assert!(exact && (cut.values[i] - *w as i64).abs() == 1, "{line} {cut:?}");
                    println!("pandas is one short: {line}");
                }
            }
            continue;
        }
        compare(line, p, if f[4] == "p" { "" } else { f[4] }, by_group.then_some(&codes[..]), &v, &want);
    }
    n
}

#[test]
fn pandas_stored() {
    assert_eq!(pandas(include_str!("data/pandas.txt")), 1800);
}

#[test]
fn pandas_more() {
    if let Ok(f) = std::env::var("TT_FILL_CASES") {
        println!("{} cases", pandas(&std::fs::read_to_string(f).unwrap()));
    }
}

#[test]
fn zoo_stored() {
    let mut n = 0;
    for line in include_str!("data/zoo.txt").lines().filter(|l| !l.starts_with('#')) {
        let f: Vec<&str> = line.split('|').collect();
        let mut p = match f[0] {
            "locf" => pandas_method("ffill").unwrap(),
            "nocb" => pandas_method("bfill").unwrap(),
            _ => {
                let mut p = pandas_method("index").unwrap();
                p.rules.direction = Direction::Both;
                if f[2] == "1" {
                    (p.rules.below, p.rules.above) = (End::Leave, End::Leave);
                }
                p
            }
        };
        p.rules.max_gap = f[1].parse().ok().map(MaxGap::Rows);
        compare(line, p, if f[3] == "p" { "" } else { f[3] }, None, &nums(f[4]), &nums(f[5]));
        n += 1;
    }
    assert_eq!(n, 600);
}
