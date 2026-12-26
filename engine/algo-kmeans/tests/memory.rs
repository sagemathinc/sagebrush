//! The bytes SPEC.md, Section 11, promises, counted as the peak of the resident memory (Linux only). One test, so that nothing else runs in this process.
mod common;
use common::*;
use kmeans::*;

fn status(key: &str) -> Option<f64> {
    let s = std::fs::read_to_string("/proc/self/status").ok()?;
    s.lines().find(|l| l.starts_with(key))?.split_whitespace().nth(1)?.parse::<f64>().ok().map(|k| k * 1024.0)
}

/// The most memory `f` had beyond what was there before.
fn peak(f: impl FnOnce()) -> Option<f64> {
    std::fs::write("/proc/self/clear_refs", "5").ok()?; // the peak so far is forgotten
    let before = status("VmRSS")?;
    let t = std::time::Instant::now();
    f();
    println!("{:.2} s", t.elapsed().as_secs_f64());
    Some(status("VmHWM")? - before)
}

#[test]
fn bytes() {
    // Arrays of 40 MB: below 32 MB the allocator can keep what is given back, and it would count as there before.
    let n = 5_000_000;
    let once = Options { max_iter: size(1, 2) as u32, tol: 0.0, ..Options::default() };
    let bits: Vec<f64> = (0..n).map(|i| (i % 2) as f64).collect();
    let ones = vec![1.0; n];
    let all: Vec<f64> = (0..n).map(|i| i as f64).collect();
    let wide: Vec<f64> = (0..10_000_000).map(|i| 1.0 + (i % 1013) as f64).collect();
    let d = 5_000_000;
    let fit = |x: &[f64], d: usize, init: &[f64], o: &Options| { kmeans(&dense(x, x.len() / d, d), None, init, init.len() / d, o, &mut { GO }).unwrap(); };
    let labels = 8.0 * n as f64;
    let relocation = 24.0 * n as f64;
    // as many clusters as points, all but one empty: here the terms in k count
    let m = size(35_000, 100_000);
    let few = &all[..m];
    let far: Vec<f64> = (0..m).map(|j| if j == 0 { -1.0 } else { -1e9 - j as f64 }).collect();
    let mut cases: Vec<(&str, Option<f64>, f64)> = vec![
        ("k = n, all but one empty", peak(|| fit(few, 1, &far, &Options { max_iter: 1, ..once })), (8.0 + 32.0 + 24.0 + 16.0 + 36.0) * m as f64),
        ("no empty cluster", peak(|| fit(&all, 1, &[0.0, 9.0], &once)), labels),
        ("one empty, all distances different", peak(|| fit(&all, 1, &[0.0, -9.0], &once)), labels + relocation),
        ("one empty, all distances equal", peak(|| fit(&bits, 1, &[0.5, 100.0], &once)), labels + relocation),
        ("one empty, equal points", peak(|| fit(&ones, 1, &[0.0, 100.0], &once)), labels + relocation),
    ];
    cases.push(("one row of columns", peak(|| fit(&wide, d, &wide[..d], &once)), 32.0 * d as f64));
    // the copy of the two rows, and the means
    cases.push(("column means", peak(|| fit(&wide, d, &wide[..d], &Options { center_columns: true, ..once })), (32.0 + 8.0 + 16.0) * d as f64));
    cases.push(("seeding, two rows", peak(|| { plus_plus(&dense(&wide, 2, d), None, 2, 1, 0.5, &[0.5], &mut { GO }).unwrap(); }), 8.0 * d as f64));
    cases.push(("seeding", peak(|| { plus_plus(&dense(&all, n, 1), None, 2, 1, 0.5, &[0.5], &mut { GO }).unwrap(); }), 24.0 * n as f64));
    for (name, seen, most) in cases {
        let Some(seen) = seen else { return println!("no /proc here: not measured") };
        println!("{name}: {:.1} MB, at most {:.1} promised", seen / 1e6, most / 1e6);
        assert!(seen <= most + 5e5, "{name}: {seen} bytes, {most} promised");
        assert!(seen >= 0.5 * most, "{name}: {seen} bytes; the promise of {most} is too large to test anything");
    }
}
