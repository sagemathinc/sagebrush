//! The coefficients of the two implicit-explicit pairs, from the papers named in PROVENANCE.md, against the order conditions of additive
//! Runge-Kutta methods: one for each tree and each way to give the explicit or the implicit matrix to its edges.
use nu_ode_exponential::{ark436, ars443, ImexTableau};

struct Pair {
    a: [Vec<Vec<f64>>; 2],
    c: [Vec<f64>; 2],
}

impl Pair {
    fn new(t: &ImexTableau) -> Pair {
        let n = t.c.len();
        let square = |a: &[Vec<f64>]| (0..n).map(|i| (0..n).map(|j| a[i].get(j).copied().unwrap_or(0.0)).collect()).collect::<Vec<Vec<f64>>>();
        let a = [square(&t.ae), square(&t.ai)];
        let c = [0, 1].map(|x| a[x].iter().map(|row| row.iter().sum()).collect());
        Pair { a, c }
    }

    fn times(&self, x: usize, v: &[f64]) -> Vec<f64> {
        self.a[x].iter().map(|row| row.iter().zip(v).map(|(a, b)| a * b).sum()).collect()
    }

    /// The largest miss of the conditions of each order from 1 to 4 for the weights b.
    fn misses(&self, b: &[f64]) -> [f64; 4] {
        let by = |u: &[f64], v: &[f64]| u.iter().zip(v).map(|(a, b)| a * b).collect::<Vec<f64>>();
        let sum = |v: &[f64], want: f64| (by(b, v).iter().sum::<f64>() - want).abs();
        let mut most = [sum(&vec![1.0; b.len()], 1.0), 0.0, 0.0, 0.0];
        for x in 0..2 {
            let c = &self.c;
            most[1] = f64::max(most[1], sum(&c[x], 1.0 / 2.0));
            for y in 0..2 {
                most[2] = most[2].max(sum(&by(&c[x], &c[y]), 1.0 / 3.0)).max(sum(&self.times(x, &c[y]), 1.0 / 6.0));
                for z in 0..2 {
                    let four = [
                        sum(&by(&by(&c[x], &c[y]), &c[z]), 1.0 / 4.0),
                        sum(&by(&c[x], &self.times(y, &c[z])), 1.0 / 8.0),
                        sum(&self.times(x, &by(&c[y], &c[z])), 1.0 / 12.0),
                        sum(&self.times(x, &self.times(y, &c[z])), 1.0 / 24.0),
                    ];
                    most[3] = four.into_iter().fold(most[3], f64::max);
                }
            }
        }
        most
    }
}

#[test]
fn the_pairs_have_their_orders() {
    for (t, order) in [(ars443(), 3), (ark436(), 4)] {
        let p = Pair::new(&t);
        for x in 0..2 {
            assert!(p.c[x].iter().zip(&t.c).all(|(a, b)| (a - b).abs() < 1e-14));
        }
        // the weights of the explicit part, and those of the implicit one, its last row
        let (one, two) = (p.misses(&t.b), p.misses(t.ai.last().unwrap()));
        let miss: Vec<f64> = one.iter().zip(two).map(|(a, b)| a.max(b)).collect();
        println!("{miss:?}");
        assert!(miss[..order].iter().all(|&m| m < 1e-14));
        // the weights of the estimate have one order less, and no more
        if let Some(b) = &t.bhat {
            let miss = p.misses(b);
            println!("{miss:?}");
            assert!(miss[..order - 1].iter().all(|&m| m < 1e-14) && miss[order - 1] > 1e-4);
        } else {
            assert!(miss[order] > 1e-3);
        }
    }
}
