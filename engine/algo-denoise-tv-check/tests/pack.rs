//! The pack's answers through the checker, and wrong answers it has to refuse.
use tv::*;
use tv_check as check;

const ALL: usize = usize::MAX;
const GO: Cancel = &|| false;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        // xorshift, Marsaglia 2003; the seed changes the start value of the paper
        let mut z = self.0 ^ 88172645463325252;
        z ^= z << 13;
        z ^= z >> 7;
        z ^= z << 17;
        self.0 = z ^ 88172645463325252;
        z
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    /// One of several kinds of data.
    fn sample(&mut self, kind: u64, k: usize) -> f64 {
        match kind {
            0 => self.below(4) as f64,
            1 => self.below(21) as f64 - 10.0,
            2 => self.unit() * 2.0 - 1.0,
            3 => (k / 7 % 3) as f64 * 5.0 + self.unit(),
            4 => k as f64 * 0.25,
            5 => (self.unit() - 0.5) * [1e-9, 1.0, 1e6][self.below(3) as usize],
            _ => if k & 1 == 0 { 1.0 } else { -1.0 },
        }
    }
    fn penalty(&mut self) -> f64 {
        [0.0, 0.25, 1.0, 3.0, 0.1, 20.0, 0.7][self.below(7) as usize]
    }
}

fn pairs(l: &Line) -> Vec<(usize, i128)> {
    l.pieces.iter().map(|p| (p.end, p.num)).collect()
}

#[test]
fn lines() {
    let mut r = Rng(1);
    let (mut seen, mut skipped) = (0, 0);
    for run in 0..6000 {
        let n = 1 + r.below(if run % 50 == 0 { 2000 } else { 40 }) as usize;
        let kind = r.below(7);
        let y: Vec<f64> = (0..n).map(|k| r.sample(kind, k)).collect();
        let same = r.penalty();
        let l: Vec<f64> = if run % 2 == 0 { vec![same; n - 1] } else { (1..n).map(|_| r.penalty()).collect() };
        let penalty = if run % 2 == 0 { Penalty::Same(same) } else { Penalty::Each(&l) };
        let Ok(a) = line(&y, penalty, Method::String, Step::Exact, ALL, GO) else {
            // long, with samples from 1e-13 to 1e6: more than 127 bits
            assert!(n > 500 && kind == 5);
            skipped += 1;
            continue;
        };
        let b = line(&y, penalty, Method::Condat, Step::Exact, ALL, GO).unwrap();
        assert_eq!(a, b, "{y:?} {l:?}");
        assert_eq!(a, line(&y, penalty, Method::String, Step::Fit, ALL, GO).unwrap());
        assert_eq!(a.moved, 0.0);
        check::line(&y, &l, &pairs(&a), a.exponent).unwrap();
        let (x, mut start) = (a.values(ALL, GO).unwrap(), 0);
        assert_eq!(x.len(), n);
        for p in &a.pieces {
            assert!(check::nearest(x[start], p.num, (p.end - start) as u64, a.exponent));
            start = p.end;
        }
        seen += a.pieces.len();
    }
    assert!(seen > 40000 && skipped < 20, "{seen} {skipped}");
}

/// Data rounded to a step: the answer is exact for the rounded data, and the two are as close as said.
#[test]
fn steps() {
    let mut r = Rng(2);
    for run in 0..1500 {
        let n = 2 + r.below(60) as usize;
        let y: Vec<f64> = (0..n).map(|_| r.unit() * 8.0 - 4.0).collect();
        let l: Vec<f64> = (1..n).map(|_| r.unit() * [0.1, 1.0, 5.0][run % 3]).collect();
        let e = -(r.below(12) as i32);
        let to = |v: &f64| (v * 2f64.powi(-e) + 0.5).floor() * 2f64.powi(e);
        let (y2, l2): (Vec<f64>, Vec<f64>) = (y.iter().map(to).collect(), l.iter().map(to).collect());
        let a = line(&y, Penalty::Each(&l), Method::String, Step::Power(e), ALL, GO).unwrap();
        check::line(&y2, &l2, &pairs(&a), e).unwrap();
        let exact = line(&y, Penalty::Each(&l), Method::String, Step::Exact, ALL, GO).unwrap();
        let far = a.values(ALL, GO).unwrap().iter().zip(exact.values(ALL, GO).unwrap()).map(|(p, q)| (p - q).abs()).fold(0.0, f64::max);
        assert!(far <= a.moved + 1e-14, "{far} {}", a.moved);
        assert!(a.moved <= 1.5 * 2f64.powi(e) * 1.0001);
        let g = grid(&y, [1, 1, n], Near::Faces, GridPenalty::Same(l[0]), Step::Power(e), ALL, GO).unwrap();
        let h = grid(&y, [1, 1, n], Near::Faces, GridPenalty::Same(l[0]), Step::Exact, ALL, GO).unwrap();
        let far = g.values(ALL, GO).unwrap().iter().zip(h.values(ALL, GO).unwrap()).map(|(p, q)| (p - q).abs()).fold(0.0, f64::max);
        assert!(far <= g.moved + 1e-14);
    }
}

fn joins(p: &Path) -> Vec<(u128, u64, usize)> {
    p.joins.iter().map(|j| (j.num, j.den, j.pieces)).collect()
}

#[test]
fn paths() {
    let mut r = Rng(3);
    let mut seen = 0;
    for run in 0..2500 {
        let n = 1 + r.below(if run % 50 == 0 { 120 } else { 24 }) as usize;
        let kind = r.below(7);
        let y: Vec<f64> = (0..n).map(|k| r.sample(kind, k)).collect();
        let p = path(&y, Step::Exact, ALL, GO).unwrap();
        check::path(&y, p.start, &joins(&p), &p.joined, p.exponent).unwrap_or_else(|e| panic!("{e}: {y:?} {p:?}"));
        seen += p.joins.len();
        for (i, j) in p.joins.iter().enumerate() {
            assert!(check::nearest(p.penalty(i).unwrap(), j.num as i128, j.den, p.exponent));
        }
        // the solver sees the same number of pieces between the joins
        for i in 0..p.joins.len() {
            let (a, b) = (p.penalty(i).unwrap(), p.penalty(i + 1).unwrap_or(f64::MAX));
            let l = if b == f64::MAX { a * 2.0 } else { 0.5 * (a + b) };
            if a < l && l < b {
                let x = line(&y, Penalty::Same(l), Method::Condat, Step::Fit, ALL, GO).unwrap();
                assert_eq!(x.pieces.len(), p.joins[i].pieces);
            }
        }
    }
    assert!(seen > 15000, "{seen}");
}

/// Penalties by edge number for `check::graph`.
fn spread(dims: [usize; 3], corners: bool, count: usize, l: &[f64]) -> Vec<f64> {
    let n = dims.iter().product::<usize>();
    let mut v = vec![0.0; count * n];
    for (d, i, _) in check::edges(dims, corners) {
        v[d * n + i] = l[if l.len() == 1 { 0 } else if l.len() == count { d } else { d * n + i }];
    }
    v
}
fn numbered(dims: [usize; 3], corners: bool) -> Vec<(usize, usize, usize)> {
    let n = dims.iter().product::<usize>();
    check::edges(dims, corners).into_iter().map(|(d, i, j)| (d * n + i, i, j)).collect()
}

#[test]
fn grids() {
    let mut r = Rng(4);
    let (mut seen, mut long, mut none) = (0, 0, 0);
    for run in 0..3000 {
        let big = if run % 100 == 0 { 40 } else { 7 };
        let near = if run % 3 == 0 { Near::Corners } else { Near::Faces };
        let planes = if run % 3 == 1 { 1 + r.below(4) as usize } else { 1 };
        let dims = [planes, 1 + r.below(big) as usize, 1 + r.below(big) as usize];
        let n = dims.iter().product::<usize>();
        let count = if near == Near::Corners { 4 } else if planes > 1 { 3 } else { 2 };
        let kind = r.below(7);
        let scale = [1.0, 1.0, 1.0 / 3.0][r.below(3) as usize];
        let y: Vec<f64> = (0..n).map(|k| r.sample(kind, k) * scale).collect();
        let mut l: Vec<f64> = match r.below(3) {
            0 => vec![r.penalty()],
            1 => (0..count).map(|_| r.penalty()).collect(),
            _ => (0..count * n).map(|_| r.penalty()).collect(),
        };
        none += l.iter().all(|v| *v == 0.0) as u32;
        let all = spread(dims, near == Near::Corners, count, &l);
        if l.len() == count * n && n > 1 {
            // places without an edge aren't read
            for (e, v) in l.iter_mut().enumerate() {
                if !numbered(dims, near == Near::Corners).iter().any(|x| x.0 == e) && n < 60 {
                    *v = f64::NAN;
                }
            }
        }
        let p = match l.len() {
            1 => GridPenalty::Same(l[0]),
            k if k == count => GridPenalty::Directions(&l),
            _ => GridPenalty::Each(&l),
        };
        let g = grid(&y, dims, near, p, Step::Exact, ALL, GO).unwrap_or_else(|e| panic!("{e} {dims:?} {near:?} {l:?}"));
        check::graph(&y, &numbered(dims, near == Near::Corners), &all, &g.region, &g.num, &g.size, &g.flow, g.exponent)
            .unwrap_or_else(|e| panic!("{e}: {dims:?} {near:?} {y:?} {l:?} {g:?}"));
        seen += g.num.len();
        long += (g.exponent < -50) as u32;
        for (i, x) in g.values(ALL, GO).unwrap().iter().enumerate() {
            let r = g.region[i] as usize;
            assert!(check::nearest(*x, g.num[r], g.size[r] as u64, g.exponent));
        }
    }
    // none: grids where every penalty is 0
    assert!(seen > 20000 && long > 500 && none > 100, "{seen} {long} {none}");
}

/// A grid of one row, one column or one pile is a line.
#[test]
fn grid_is_line() {
    let mut r = Rng(5);
    let mut skipped = 0;
    for run in 0..800 {
        let n = 2 + r.below(if run % 40 == 0 { 3000 } else { 60 }) as usize;
        let kind = r.below(7);
        let y: Vec<f64> = (0..n).map(|k| r.sample(kind, k)).collect();
        let l: Vec<f64> = (1..n).map(|_| r.penalty()).collect();
        // a few long ones need more than 127 bits
        let Ok(x) = line(&y, Penalty::Each(&l), Method::String, Step::Exact, ALL, GO) else {
            skipped += 1;
            continue;
        };
        let x = x.values(ALL, GO).unwrap();
        let (dims, d) = [([1, 1, n], 0), ([1, n, 1], 1), ([n, 1, 1], 2)][run % 3];
        let mut all = vec![0.0; if d == 2 { 3 } else { 2 } * n];
        all[d * n..][..n - 1].copy_from_slice(&l);
        assert_eq!(x, grid(&y, dims, Near::Faces, GridPenalty::Each(&all), Step::Exact, ALL, GO).unwrap().values(ALL, GO).unwrap());
    }
    assert!(skipped < 10, "{skipped}");
}

/// The second method: all orders of at most 7 samples on a line, 6 on a grid.
#[test]
fn all_orders() {
    let mut r = Rng(6);
    for run in 0..120 {
        let n = if run < 4 { 7 } else { 2 + r.below(4) as usize };
        let y: Vec<i64> = (0..n).map(|_| r.below(9) as i64).collect();
        let l: Vec<i64> = (1..n).map(|_| r.below(4) as i64).collect();
        let edges: Vec<_> = (1..n).map(|k| (k - 1, k, l[k - 1])).collect();
        let want: Vec<f64> = check::slow(&y, &edges).iter().map(|(p, q)| *p as f64 / *q as f64).collect();
        let (y, l): (Vec<f64>, Vec<f64>) = (y.iter().map(|v| *v as f64).collect(), l.iter().map(|v| *v as f64).collect());
        assert_eq!(want, line(&y, Penalty::Each(&l), Method::Condat, Step::Exact, ALL, GO).unwrap().values(ALL, GO).unwrap());
        assert_eq!(want, line(&y, Penalty::Each(&l), Method::String, Step::Exact, ALL, GO).unwrap().values(ALL, GO).unwrap());
    }
    for run in 0..90 {
        let (dims, near) = [([1, 2, 3], Near::Faces), ([1, 2, 3], Near::Corners), ([1, 3, 2], Near::Corners), ([2, 1, 3], Near::Faces), ([1, 2, 2], Near::Corners)][run % 5];
        let n = dims.iter().product::<usize>();
        let count = if near == Near::Corners { 4 } else if dims[0] > 1 { 3 } else { 2 };
        let y: Vec<i64> = (0..n).map(|_| r.below(12) as i64).collect();
        let l: Vec<i64> = (0..count * n).map(|_| r.below(4) as i64).collect();
        let edges: Vec<_> = numbered(dims, near == Near::Corners).iter().map(|(e, i, j)| (*i, *j, l[*e])).collect();
        let want: Vec<f64> = check::slow(&y, &edges).iter().map(|(p, q)| *p as f64 / *q as f64).collect();
        let (y, l): (Vec<f64>, Vec<f64>) = (y.iter().map(|v| *v as f64).collect(), l.iter().map(|v| *v as f64).collect());
        assert_eq!(want, grid(&y, dims, near, GridPenalty::Each(&l), Step::Exact, ALL, GO).unwrap().values(ALL, GO).unwrap());
    }
}

#[test]
fn planes() {
    let mut r = Rng(7);
    for run in 0..700 {
        let (rows, cols) = (1 + r.below(9) as usize, 1 + r.below(9) as usize);
        let kind = r.below(7);
        let scale = [1.0, 1e-100, 1e100, 1.0][run % 4];
        let y: Vec<f64> = (0..rows * cols).map(|k| r.sample(kind, k) * scale).collect();
        let l = [0.0, 0.1, 1.0, 1e-160, 1e30, 0.3, 4.0][r.below(7) as usize] * scale;
        let top = y.iter().fold(0.0, |a: f64, v| a.max(v.abs()));
        let tol = top * top * [1e-3, 1e-9, 0.0][run % 3];
        let a = isotropic(&y, rows, cols, l, tol, 300, ALL, GO).unwrap();
        assert_eq!(a.reached, a.gap <= tol);
        check::isotropic(&y, rows, cols, l, &a.x, &a.dual, a.gap, a.distance).unwrap_or_else(|e| panic!("{e}: {y:?} {rows} {cols} {l} {a:?}"));
        if rows == 1 || cols == 1 {
            // then it is a line, and the distance can be measured
            if let Ok(x) = line(&y, Penalty::Same(l), Method::String, Step::Exact, ALL, GO) {
                let far = a.x.iter().zip(x.values(ALL, GO).unwrap()).map(|(p, q)| ((p - q) / top.max(1e-300)).powi(2)).sum::<f64>().sqrt() * top.max(1e-300);
                assert!(far <= a.distance * (1.0 + 1e-12) + top * 1e-15, "{far} {}", a.distance);
            }
        }
    }
}

/// Where the flow ends just at its limit and the gradient vanishes: |p| <= l has to hold to the last bit.
#[test]
fn at_the_limit() {
    let mut r = Rng(12);
    for run in 0..3000 {
        let l = r.unit() + 0.01;
        let near = 1.0 + (r.below(200) as f64 - 100.0) * 2f64.powi(-52);
        let y = if run % 2 == 0 { vec![0.0, 2.0 * l * near] } else { vec![2.0 * 2f64.sqrt() * l * near, 0.0, 0.0, 0.0] };
        let a = isotropic(&y, y.len() / 2, 2, l, 0.0, 150, ALL, GO).unwrap();
        check::isotropic(&y, y.len() / 2, 2, l, &a.x, &a.dual, a.gap, a.distance).unwrap();
    }
}

/// Minimisers known in advance: choose x and a flow that fits it, then y = x - div p up to rounding.
#[test]
fn planes_known() {
    let mut r = Rng(8);
    for run in 0..60 {
        let (rows, cols, l) = (12, 10, [0.3, 2.0][run % 2]);
        let x: Vec<f64> = (0..rows * cols).map(|k| ((k / cols) / 5 + (k % cols) / 4 * 2) as f64 + if run % 3 == 0 { r.unit() } else { 0.0 }).collect();
        let mut p = vec![[0.0; 2]; rows * cols];
        for i in 0..rows {
            for j in 0..cols {
                let k = i * cols + j;
                let g = [if i + 1 < rows { x[k + cols] - x[k] } else { 0.0 }, if j + 1 < cols { x[k + 1] - x[k] } else { 0.0 }];
                let s = g[0].hypot(g[1]);
                p[k] = if s > 0.0 { [g[0] / s * l, g[1] / s * l] } else { [if i + 1 < rows { 0.5 * l * r.unit() } else { 0.0 }, if j + 1 < cols { -0.5 * l * r.unit() } else { 0.0 }] };
            }
        }
        let y: Vec<f64> = (0..rows * cols).map(|k| x[k] - (p[k][0] + p[k][1] - if k >= cols { p[k - cols][0] } else { 0.0 } - if k % cols > 0 { p[k - 1][1] } else { 0.0 })).collect();
        let a = isotropic(&y, rows, cols, l, 1e-10, 20000, ALL, GO).unwrap();
        let far = a.x.iter().zip(&x).map(|(p, q)| (p - q).powi(2)).sum::<f64>().sqrt();
        assert!(a.reached && far <= a.distance + 1e-13, "{far} {} {}", a.distance, a.rounds);
        assert!(a.distance <= 1.01e-5);
        check::isotropic(&y, rows, cols, l, &a.x, &a.dual, a.gap, a.distance).unwrap();
    }
}

/// Doubles made of any 64 bits, or powers of two and small numbers, in any function: an error or a right answer, never a panic.
#[test]
fn odd_numbers() {
    let mut r = Rng(10);
    let (mut right, mut errors) = (0, 0);
    for run in 0..20_000 {
        let kind = r.below(6);
        let near = (r.below(1900) + 60) << 52;
        let number = |r: &mut Rng| {
            let v = match kind {
                0 => f64::from_bits(r.next()),
                1 => f64::from_bits(near + (r.below(60) << 52)),
                2 => f64::from_bits(r.below(5)),
                3 => f64::MAX * (r.below(3) as f64 - 1.0),
                4 => r.below(1 << 53) as f64,
                _ => f64::from_bits(near + (r.next() >> 12)),
            };
            if r.next() >> 63 == 1 { -v } else { v }
        };
        let dims = [1 + r.below(3) as usize, 1 + r.below(4) as usize, 1 + r.below(4) as usize];
        let near = if dims[0] == 1 && r.next() >> 63 == 1 { Near::Corners } else { Near::Faces };
        let n = dims.iter().product::<usize>();
        let count = if near == Near::Corners { 4 } else if dims[0] > 1 { 3 } else { 2 };
        let y: Vec<f64> = (0..n).map(|_| number(&mut r)).collect();
        let all: Vec<f64> = (0..count * n).map(|_| number(&mut r)).map(|v| if v.is_nan() { v } else { v.abs() }).collect();
        let l = &all[..n - 1];
        let step = [Step::Exact, Step::Fit, Step::Power(r.below(2100) as i32 - 1100)][r.below(3) as usize];
        let a = line(&y, Penalty::Each(l), Method::String, step, ALL, GO);
        assert_eq!(a, line(&y, Penalty::Each(l), Method::Condat, step, ALL, GO));
        let g = grid(&y, dims, near, GridPenalty::Each(&all), step, ALL, GO);
        let p = path(&y, step, ALL, GO);
        // the check of this one is slow for numbers of very different sizes
        let (rows, size) = (dims[0] * dims[1], l.first().copied().unwrap_or(1.0));
        if let (Ok(a), true) = (isotropic(&y, rows, dims[2], size, 1e-9, 40, ALL, GO), run % 10 == 0) {
            check::isotropic(&y, rows, dims[2], size, &a.x, &a.dual, a.gap, a.distance).unwrap();
        }
        if let Ok(a) = &a {
            assert!(a.moved >= 0.0 && a.values(ALL, GO).unwrap().iter().all(|v| v.is_finite()));
        }
        // the certificate where nothing was rounded
        if let (Ok(a), true) = (&a, a.as_ref().is_ok_and(|a| a.moved == 0.0)) {
            check::line(&y, l, &pairs(a), a.exponent).unwrap();
            right += 1;
        }
        if let (Ok(g), true) = (&g, g.as_ref().is_ok_and(|g| g.moved == 0.0)) {
            check::graph(&y, &numbered(dims, near == Near::Corners), &all, &g.region, &g.num, &g.size, &g.flow, g.exponent).unwrap();
            right += 1;
        }
        if let (Ok(p), true) = (&p, p.as_ref().is_ok_and(|p| p.rounded == 0.0)) {
            check::path(&y, p.start, &joins(p), &p.joined, p.exponent).unwrap();
            right += 1;
        }
        errors += a.is_err() as u32 + g.is_err() as u32 + p.is_err() as u32;
    }
    println!("{right} right answers, {errors} errors");
    assert!(right > 10_000 && errors > 5_000, "{right} {errors}");
}

#[test]
fn refuses() {
    let mut count = 0;
    let mut bad = |v: Result<(), String>| {
        assert!(v.is_err());
        count += 1;
    };
    let mut r = Rng(9);
    for _ in 0..40 {
        let y: Vec<f64> = (0..30).map(|k| r.sample(3, k)).collect();
        let l = vec![0.5; 29];
        let a = line(&y, Penalty::Same(0.5), Method::String, Step::Exact, ALL, GO).unwrap();
        let (p, e) = (pairs(&a), a.exponent);
        for i in 0..p.len() {
            for change in [1, -1] {
                let mut q = p.clone();
                q[i].1 += change; // one piece shifted by the smallest step
                bad(check::line(&y, &l, &q, e));
            }
            if i + 1 < p.len() {
                let mut q = p.clone();
                q[i].0 += 1; // a jump one sample late
                bad(check::line(&y, &l, &q, e));
                q[i].0 = 31; // beyond the end, and then back
                bad(check::line(&y, &l, &q, e));
                let mut q = p.clone();
                q[i + 1].1 += q[i].1;
                q.remove(i); // two pieces joined
                bad(check::line(&y, &l, &q, e));
            }
        }
        let last = p[p.len() - 1];
        for more in [last, (31, last.1), (30, 0), (29, last.1), (0, 0)] {
            let mut q = p.clone();
            q.push(more); // a piece after the end, or going back
            bad(check::line(&y, &l, &q, e));
            q.push(last);
            bad(check::line(&y, &l, &q, e));
        }
        // the minimiser for another penalty
        bad(check::line(&y, &[0.625; 29], &p, e));
        bad(check::line(&y, &[0.375; 29], &p, e));

        let q = path(&y, Step::Exact, ALL, GO).unwrap();
        for i in 0..q.joins.len() {
            for up in [true, false] {
                let mut j = joins(&q);
                j[i].0 = if up { j[i].0 + 1 } else { j[i].0 - 1 };
                bad(check::path(&y, q.start, &j, &q.joined, q.exponent));
            }
            let mut j = joins(&q);
            j.remove(i);
            bad(check::path(&y, q.start, &j, &q.joined, q.exponent));
        }

        let y = &y[..25];
        let g = grid(y, [1, 5, 5], Near::Faces, GridPenalty::Same(0.5), Step::Exact, ALL, GO).unwrap();
        let (edges, all) = (numbered([1, 5, 5], false), spread([1, 5, 5], false, 2, &[0.5]));
        let run = |num: &[i128], region: &[u32], flow: &[i128]| check::graph(y, &edges, &all, region, num, &g.size, flow, g.exponent);
        run(&g.num, &g.region, &g.flow).unwrap();
        for i in 0..g.num.len() {
            let mut num = g.num.clone();
            num[i] += 1;
            bad(run(&num, &g.region, &g.flow));
        }
        for (e, i, j) in &edges {
            let mut flow = g.flow.clone();
            flow[*e] += 1;
            bad(run(&g.num, &g.region, &flow));
            // far over the penalty on one edge; its two samples don't add up either
            let unit = if g.region[*i] == g.region[*j] { g.size[g.region[*i] as usize] } else { 1 } as i128;
            flow[*e] = 10 * unit * (1i128 << -g.exponent.min(0));
            bad(run(&g.num, &g.region, &flow));
        }
        for k in 0..g.flow.len() {
            // to the right of the last column, below the last row: not an edge
            if edges.iter().all(|x| x.0 != k) {
                assert_eq!(g.flow[k], 0);
                let mut flow = g.flow.clone();
                flow[k] = 1;
                bad(run(&g.num, &g.region, &flow));
            }
        }
        // more flow around a square inside one region: every sample still adds up, so only the penalty limits it, to the last unit
        for (l, least) in [(0.5, 0), (8.0, 16)] {
            let g = grid(y, [1, 5, 5], Near::Faces, GridPenalty::Same(l), Step::Exact, ALL, GO).unwrap();
            let all = spread([1, 5, 5], false, 2, &[l]);
            let run = |flow: &[i128]| check::graph(y, &edges, &all, &g.region, &g.num, &g.size, flow, g.exponent);
            let mut squares = 0;
            for i in (0..20).filter(|i| i % 5 < 4) {
                if [i + 1, i + 5, i + 6].iter().any(|j| g.region[*j] != g.region[i]) {
                    continue;
                }
                squares += 1;
                let limit = (l * 2f64.powi(-g.exponent)) as i128 * g.size[g.region[i] as usize] as i128;
                for turn in [1, -1] {
                    // right along the top, down on the right, back along the bottom, up on the left
                    let way = [(i, turn), (25 + i + 1, turn), (i + 5, -turn), (25 + i, -turn)];
                    let room = way.iter().map(|(e, s)| limit - s * g.flow[*e]).min().unwrap();
                    let with = |k: i128| {
                        let mut flow = g.flow.clone();
                        way.iter().for_each(|(e, s)| flow[*e] += s * k);
                        flow
                    };
                    run(&with(room)).unwrap();
                    bad(run(&with(room + 1)));
                }
            }
            assert!(squares >= least, "{squares}");
        }
        let mut region = g.region.clone();
        if let Some(i) = (1..25).find(|i| region[*i] != region[0]) {
            region.swap(0, i);
            bad(run(&g.num, &region, &g.flow));
        }

        let a = isotropic(y, 5, 5, 0.5, 1e-9, 2000, ALL, GO).unwrap();
        let run = |x: &[f64], p: &[[f64; 2]], gap, far| check::isotropic(y, 5, 5, 0.5, x, p, gap, far);
        run(&a.x, &a.dual, a.gap, a.distance).unwrap();
        bad(run(&a.x, &a.dual, a.gap * 0.99, a.distance));
        bad(run(&a.x, &a.dual, a.gap, a.distance * 0.99));
        bad(run(&a.x, &a.dual, -a.gap, a.distance));
        for i in 0..25 {
            let mut x = a.x.clone();
            x[i] += 1e-3;
            bad(run(&x, &a.dual, a.gap, a.distance));
        }
        let mut p = a.dual.clone();
        p[0] = [0.5, 1e-9];
        bad(run(&a.x, &p, 1e9, 1e9));
        let mut p = a.dual.clone();
        p[24][0] = 1e-9;
        bad(run(&a.x, &p, 1e9, 1e9));
    }
    assert!(!check::nearest(0.1f64.next_up(), 1, 10, 0) && check::nearest(0.1, 1, 10, 0));
    // the right answer and an empty piece of the same value after it
    assert!(check::line(&[5.5; 2], &[0.0], &[(2, 22)], -1).is_ok());
    bad(check::line(&[5.5; 2], &[0.0], &[(2, 22), (2, 22)], -1));
    bad(check::line(&[5.5; 2], &[0.0], &[(3, 33), (2, 22)], -1));
    // 0 and 10 with penalty 5 have the answer 5, 5. With a flow of 2 or 4.5 they would be 2, 8 or 4.5, 5.5: it adds up, but isn't full
    for (y, sign) in [([0.0, 10.0], -1), ([10.0, 0.0], 1)] {
        let run = |l: f64, twice: i128| {
            let num = y.map(|v| 2 * v as i128 - if v == 0.0 { -twice } else { twice });
            check::graph(&y, &[(0, 0, 1)], &[l], &[0, 1], &num, &[1, 1], &[sign * twice], -1)
        };
        bad(run(5.0, 4));
        bad(run(5.0, 9));
        run(2.0, 4).unwrap();
        run(4.5, 9).unwrap();
    }
    println!("{count} wrong answers refused");
    assert!(count > 9000, "{count}");
}
