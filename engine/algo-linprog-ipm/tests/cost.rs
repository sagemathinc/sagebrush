//! `cost` and `full_memory`.

use sagebrush_lp_ipm::*;

const INF: f64 = f64::INFINITY;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        self.0 >> 33
    }
    fn below(&mut self, n: usize) -> usize {
        self.next() as usize % n
    }
    fn unit(&mut self) -> f64 {
        self.next() as f64 / 2f64.powi(31)
    }
}

fn dense(a: &[Vec<f64>], c: Vec<f64>, rl: Vec<f64>, ru: Vec<f64>, l: Vec<f64>, u: Vec<f64>) -> Lp {
    let (m, n) = (rl.len(), c.len());
    let mut p = Lp { m, n, ptr: vec![0], c, rl, ru, l, u, ..Lp::default() };
    for j in 0..n {
        for (i, row) in a.iter().enumerate() {
            if row[j] != 0.0 {
                p.row.push(i);
                p.val.push(row[j]);
            }
        }
        p.ptr.push(p.row.len());
    }
    p
}

#[test]
fn memory_is_enough_and_not_much_more() {
    let mut g = Rng(3);
    for t in 0..150 {
        let (m, n) = (1 + g.below(if t % 10 == 0 { 700 } else { 90 }), 1 + g.below(300));
        let mut p = Lp { m, n, ptr: vec![0], ..Lp::default() };
        let mut ax = vec![0.0; m];
        for j in 0..n {
            // (every ninth column of some programs is full: kept apart from the factor)
            let k = if t % 3 == 0 && j % 9 == 0 { m } else { 1 + g.below(4.min(m)) };
            let mut rows: Vec<usize> = (0..k).map(|i| if k == m { i } else { g.below(m) }).collect();
            rows.sort_unstable();
            rows.dedup();
            for i in rows {
                p.row.push(i);
                p.val.push(g.unit() - 0.5);
                ax[i] += p.val[p.val.len() - 1];
            }
            p.ptr.push(p.row.len());
            p.c.push(g.unit());
        }
        (p.l, p.u) = (vec![0.0; n], vec![INF; n]);
        (p.rl, p.ru) = (ax.clone(), ax.iter().map(|v| v + if t % 2 == 0 { 0.0 } else { 1.0 }).collect());
        let (enough, _) = cost(&p, &|| false).expect("a size");
        assert!(enough <= full_memory(m), "{enough} {}", full_memory(m));
        assert!(solve(&p, &Options { memory: enough, ..Options::default() }, &|| false).is_ok(), "{t}");
        // (it counts the auxiliary programs too, so it can be above what this one needs)
        if solve(&p, &Options { memory: enough / 2, ..Options::default() }, &|| false).is_ok() {
            assert!(enough < 4_000_000, "{enough}");
        }
    }
    let p = dense(&[vec![1.0]], vec![1.0], vec![1.0], vec![1.0], vec![0.0], vec![INF]);
    assert_eq!(cost(&p, &|| true), Err(Error::Cancelled));
    assert!(full_memory(1 << 30) > 1 << 40 || usize::BITS == 32);
}

/// Half the sum of the squares of the factor's columns: m (m + 1) (2 m + 1) / 12 for a full one, m / 2 for a diagonal one; and more with a column kept apart.
#[test]
fn work_is_that_of_the_factor() {
    let zero = |k: usize| vec![0.0; k];
    let program = |a: &[Vec<f64>]| dense(a, vec![1.0; a[0].len()], vec![1.0; a.len()], vec![INF; a.len()], zero(a[0].len()), vec![INF; a[0].len()]);
    let work = |a: &[Vec<f64>]| cost(&program(a), &|| false).expect("a cost").1;
    for m in [1usize, 7, 40] {
        let full: Vec<Vec<f64>> = (0..m).map(|i| (0..2 * m).map(|j| 1.0 + (i * j) as f64).collect()).collect();
        assert_eq!(work(&full), (m * (m + 1) * (2 * m + 1)) as f64 / 12.0);
        let diagonal: Vec<Vec<f64>> = (0..m).map(|i| (0..m).map(|j| f64::from(u8::from(i == j))).collect()).collect();
        assert_eq!(work(&diagonal), m as f64 / 2.0);
    }
    // 900 rows with an entry each, and one full column: apart, it costs passes over the factor, not the full factor's 1.2e8
    let mut p = Lp { m: 900, n: 901, ptr: (0..=900).collect(), row: (0..900).chain(0..900).collect(), val: vec![1.0; 1800], ..Lp::default() };
    p.ptr.push(1800);
    (p.c, p.rl, p.ru, p.l, p.u) = (vec![1.0; 901], vec![1.0; 900], vec![INF; 900], zero(901), vec![INF; 901]);
    let one = cost(&p, &|| false).expect("a cost").1;
    assert!(one > 450.0 && one < 1e6, "{one}");
}
