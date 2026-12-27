//! Random calls with awkward values, shapes and options: no panic, and what is returned has the right form.
//! KMEANS_FUZZ sets the number of calls (default 200 000).
mod common;
use common::*;
use kmeans::*;

const VALUES: [f64; 20] = [
    0.0, -0.0, 1.0, -1.0, 3.0, 0.1, 5e-324, -5e-324, 2.2250738585072014e-308, 1e-200, -1e-160, 1e-30, 1e15, 1e160, -1e200, f64::MAX, f64::MIN, f64::NAN, f64::INFINITY, f64::NEG_INFINITY,
];

#[test]
fn awkward() {
    let count = std::env::var("KMEANS_FUZZ").ok().and_then(|s| s.parse().ok()).unwrap_or(200_000);
    let mut r = Rng(77);
    let (mut fits, mut seeds) = (0, 0);
    for round in 0..count {
        let some = [4, 17, 17, 20][r.below(4)]; // how much of the table: only the last calls get NaN and infinities
        let plain = r.below(3) == 0;
        let value = |r: &mut Rng| if plain { r.unit() * 4.0 - 2.0 } else { VALUES[r.below(some)] };
        let list = |r: &mut Rng, n: usize| (0..n).map(|_| value(r)).collect::<Vec<f64>>();
        let (n, d, k) = (r.below(9), [0, 1, 1, 2, 3, 8, 9, 65, 130][r.below(9)], r.below(6));
        let off = |r: &mut Rng, m: usize| if r.below(40) == 0 { m + 1 } else { m };
        let m = off(&mut r, n * d);
        let x = list(&mut r, m);
        let narrow: Vec<f32> = x.iter().map(|x| *x as f32).collect();
        // a CSR matrix, sometimes with nonsense in it
        let (mut starts, mut indices, mut entries) = (vec![0], vec![], vec![]);
        for _ in 0..n {
            for f in 0..d as u32 {
                if r.below(3) == 0 {
                    indices.push(f);
                    entries.push(value(&mut r));
                }
            }
            starts.push(entries.len());
        }
        if r.below(10) == 0 && !indices.is_empty() {
            let i = r.below(indices.len());
            indices[i] = [0, 1, u32::MAX][r.below(3)];
        }
        if r.below(20) == 0 {
            let i = r.below(starts.len());
            starts[i] = [0, 1, usize::MAX][r.below(3)];
        }
        let points = match r.below(4) {
            0 => Points::Dense { values: Values::F64(&x), rows: n, columns: d },
            1 => Points::Dense { values: Values::F32(&narrow), rows: n, columns: if r.below(50) == 0 { usize::MAX } else { d } },
            _ => Points::Csr { starts: &starts, indices: &indices, values: Values::F64(&entries), columns: d },
        };
        let m = off(&mut r, n);
        let weights: Option<Vec<f64>> = (r.below(2) == 0).then(|| (0..m).map(|_| { let w = value(&mut r); if r.below(50) == 0 { w } else { w.abs() } }).collect());
        let m = off(&mut r, k * d);
        let init = list(&mut r, m);
        let o = Options {
            algorithm: if r.below(2) == 0 { Algorithm::Lloyd } else { Algorithm::Elkan },
            max_iter: [0, 1, 2, 30, 30, 30, 30, 30][r.below(8)],
            tol: if r.below(3) == 0 { value(&mut r) } else { 0.0 },
            center_columns: r.below(2) == 0,
            stop_on_equal_labels: r.below(2) == 0,
        };
        if let Ok(f) = kmeans(&points, weights.as_deref(), &init, k, &o, &mut { GO }) {
            fits += 1;
            assert!(f.labels.len() == n && f.labels.iter().all(|l| (*l as usize) < k), "{round}");
            assert!(f.centers.len() == k * d && f.centers.iter().all(|c| c.is_finite()), "{round} {f:?}");
            assert!(f.inertia >= 0.0 && (1..=o.max_iter).contains(&f.iterations), "{round} {f:?}");
        }
        let trials = r.below(4);
        let m = off(&mut r, k.saturating_sub(1) * trials);
        let draws: Vec<f64> = (0..m).map(|_| if r.below(60) == 0 { value(&mut r) } else { r.unit() }).collect();
        if let Ok(rows) = plus_plus(&points, weights.as_deref(), k, trials, r.unit(), &draws, &mut { GO }) {
            seeds += 1;
            assert!(rows.len() == k && rows.iter().all(|i| *i < n), "{round}");
        }
    }
    println!("{count} calls of each: {fits} fits and {seeds} seedings were admitted");
    assert!(fits > count / 20 && seeds > count / 20);
}
