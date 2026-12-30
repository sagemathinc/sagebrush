//! Results of every kind through check/.
mod common;
use common::*;

#[test]
fn mini_batches() {
    let (mut r, n) = (Rng(1), rounds(12_000));
    let (mut clear, mut stops, mut replaced) = ([0; 3], [0; 3], 0);
    for round in 0..n {
        let m = random_mini(&mut r, round % 10 == 0);
        let f = m.run();
        clear[m.check(&f).unwrap_or_else(|e| panic!("round {round}: {e}\n{m:?}\n{f:?}")) as usize] += 1;
        stops[f.stop as usize] += 1;
        replaced += (f.replaced > 0) as usize;
    }
    println!("mini-batch: {clear:?} of {n} clear, possible, open; {replaced} replaced a centre; stops (batches, tolerance, no improvement) {stops:?}");
    assert!(clear[0] > n * 3 / 4 && clear[2] < n / 50 && replaced > n / 5 && stops.iter().all(|s| *s > n / 24));
}

#[test]
fn bisections() {
    let (mut r, n) = (Rng(2), rounds(12_000));
    let (mut clear, mut stops, mut fewer, mut later, mut other) = ([0; 3], [0; 4], 0, 0, 0);
    for round in 0..n {
        let b = random_bi(&mut r, round % 10 == 0);
        let f = b.run();
        clear[b.check(&f).unwrap_or_else(|e| panic!("round {round}: {e}\n{b:?}\n{f:?}")) as usize] += 1;
        f.splits.iter().for_each(|s| stops[s.stop as usize] += 1);
        fewer += (f.sizes.len() < b.k) as usize;
        later += f.splits.iter().any(|s| s.trial > 0) as usize;
        let (down, near) = f.tree.predict(&b.x, b.n, &mut { GO }).unwrap();
        assert_eq!(down, f.labels, "round {round}: the points of the fit");
        // others too
        let far = r.matrix(2, 10, b.d);
        let c = bi_result(&f);
        for (y, m, down, near) in [(&b.x, b.n, down, near), { let (a, b) = f.tree.predict(&far, 10, &mut { GO }).unwrap(); (&far, 10, a, b) }] {
            let y = kmeans_variants_check::Problem { x: y, n: m, d: b.d, w: None };
            kmeans_variants_check::check_predict(&c.nodes, &c.node_centers, &y, &down, &near).unwrap_or_else(|e| panic!("round {round}: {e}"));
            other += (down != near) as usize;
        }
    }
    println!("bisecting: {clear:?} of {n} clear, possible, open; {fewer} ended with fewer clusters; {later} kept a later trial; {other} predictions differ from the nearest leaf; stops {stops:?}");
    assert!(clear[0] > n * 3 / 4 && clear[2] < n / 50 && fewer > n / 24 && later > n / 24 && other > n / 24 && stops[..3].iter().all(|s| *s > n / 24));
}

#[test]
fn directions() {
    let (mut r, n) = (Rng(3), rounds(12_000));
    let (mut clear, mut stops) = ([0; 3], [0; 4]);
    for round in 0..n {
        let b = random_ball(&mut r, round % 10 == 0);
        let f = b.run();
        clear[b.check(&f).unwrap_or_else(|e| panic!("round {round}: {e}\n{b:?}\n{f:?}")) as usize] += 1;
        stops[f.stop as usize] += 1;
    }
    println!("spherical: {clear:?} of {n} clear, possible, open; stops {stops:?}");
    assert!(clear[0] > n / 2 && clear[2] < n / 50 && stops[..3].iter().all(|s| *s > n / 40));
}
