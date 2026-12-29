#![allow(dead_code)]
use cod_lstsq::{cod, Cod, Mat, Rank, RankRule, Scalar, C64};
use lstsq_check as ck;

pub fn never() -> bool {
    false
}
/// COD_FULL=1: the large sizes and long lists too, which take minutes. Without it all tests together take a few seconds.
pub fn full() -> bool {
    std::env::var_os("COD_FULL").is_some()
}
/// splitmix64
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    /// uniform in [-1, 1)
    pub fn f(&mut self) -> f64 {
        (self.next() >> 11) as f64 / 2f64.powi(52) - 1.0
    }
    pub fn int(&mut self, k: i64) -> f64 {
        ((self.next() % (2 * k as u64 + 1)) as i64 - k) as f64
    }
    pub fn below(&mut self, k: usize) -> usize {
        (self.next() % k as u64) as usize
    }
}
pub fn mat<T: Scalar>(m: usize, n: usize, mut f: impl FnMut(usize, usize) -> T) -> Mat<T> {
    let mut d = Vec::new();
    for j in 0..n {
        for i in 0..m {
            d.push(f(i, j));
        }
    }
    Mat::new(m, n, d).unwrap()
}
pub fn real(m: usize, n: usize, f: impl Fn(usize, usize) -> f64) -> Mat<f64> {
    mat(m, n, |i, j| f(i, j))
}
pub fn random<T: Scalar>(r: &mut Rng, m: usize, n: usize) -> Mat<T> {
    mat(m, n, |_, _| T::from_parts(r.f(), r.f()))
}
/// a product of integer matrices, of rank k at most (and surely k for the seeds used, as the tests see)
pub fn int_rank<T: Scalar>(r: &mut Rng, m: usize, n: usize, k: usize) -> Mat<T> {
    let (l, u): (Mat<T>, Mat<T>) = (mat(m, k, |_, _| T::from_parts(r.int(5), r.int(5))), mat(k, n, |_, _| T::from_parts(r.int(5), r.int(5))));
    mat(m, n, |i, j| (0..k).fold(T::default(), |s, p| s + l.get(i, p).unwrap() * u.get(p, j).unwrap()))
}
/// 2^e x
pub fn two(x: f64, e: i32) -> f64 {
    x * 2f64.powi(e / 2) * 2f64.powi(e - e / 2)
}
pub fn map<T: Scalar>(a: &Mat<T>, f: impl Fn(T) -> T) -> Mat<T> {
    Mat::new(a.rows(), a.cols(), a.data().iter().map(|x| f(*x)).collect()).unwrap()
}
pub fn scale_cols<T: Scalar>(a: &Mat<T>, f: impl Fn(usize) -> f64) -> Mat<T> {
    mat(a.rows(), a.cols(), |i, j| a.get(i, j).unwrap().scale(f(j)))
}
pub fn m<T: Scalar>(a: &Mat<T>) -> ck::M {
    let d: Vec<ck::Z> = a.data().iter().map(|x| (x.re(), x.im())).collect();
    ck::M::new(a.rows(), a.cols(), &d).unwrap()
}
/// Kahan's matrix diag(1, s, s^2, ...) (I - c N)
pub fn kahan(n: usize, c: f64) -> Mat<f64> {
    let s = (1.0 - c * c).sqrt();
    real(n, n, |i, j| s.powi(i as i32) * if i == j { 1.0 } else if i < j { -c } else { 0.0 })
}
pub fn vander(m: usize, n: usize) -> Mat<f64> {
    real(m, n, |i, j| ((i + 1) as f64 / m as f64).powi(j as i32))
}
pub fn tol(m: usize, n: usize) -> f64 {
    8.0 * (m.max(n) as f64 + 4.0) * f64::EPSILON
}

/// What the last rounding of R's entries does to the order of the pivots: every part of an entry is off by at most half a unit, twice (in the factorization and in
/// `r`), so |R_kk| by one and the rest of a column by sqrt(2 min(m, n)). The unit is 2^-1074, times the column's factor if its largest entry is 2^1001 or more (see SPEC.md).
pub fn last_rounding<T: Scalar>(a: &Mat<T>) -> f64 {
    let big = a.data().iter().fold(0.0f64, |b, x| b.max(x.re().abs()).max(x.im().abs()));
    let e = if big >= 2f64.powi(1001) { big.log2().floor() as i32 - 960 } else { 0 };
    (1.0 + (2.0 * a.rows().min(a.cols()) as f64).sqrt()) * two(1.0, e - 1074)
}

/// Are the rank and what it rests on, `smax` and `smin`, what `rule` says of R (min(m, n) rows)? For `Condition` against the singular values of R's leading parts: the estimates are
/// norms ||x^H R11||, |x| = 1, so smax <= sigma_1 and smin >= sigma_r, but for rounding; how far they may be off on the other side is a heuristic (8, and `loose` for the rank;
/// in the tests' families smax was seen down to 0.67 sigma_1 and smin up to 5.6 sigma_r). For the other rules: the number of diagonal entries kept, the largest and the least.
pub fn judge_rank<T: Scalar>(r: &Mat<T>, got: &Rank, rule: RankRule, loose: f64) -> Result<(), String> {
    let (k, z) = (r.rows().min(r.cols()), got.rank);
    let x = |v: f64| ck::Ext::new(v, 0);
    if z > k {
        return Err(format!("the rank {z} is over {k}"));
    }
    if z == 0 && (got.smax, got.smin) != (0.0, 0.0) {
        return Err(format!("rank 0, but {got:?}"));
    }
    let d: Vec<f64> = (0..k).map(|i| r.get(i, i).unwrap().re().abs()).collect();
    if let RankRule::Condition(tau) = rule {
        let top = |l: usize| m(&mat(l, l, |i, j| r.get(i, j).unwrap()));
        // (the estimates and R have rounding errors of a few u |R|: a theorem for sigma is one for sigma + this)
        let noise = |hi: ck::Ext| hi.times(x(4.0 * (k as f64 + 4.0) * f64::EPSILON)).plus(ck::Ext::new(1.0, -1070));
        if z > 0 {
            let s = ck::singular_values(&top(z));
            let (hi, lo, e) = (s[0], s[z - 1], noise(s[0]));
            // (over the range: infinite)
            let max_ok = if got.smax.is_infinite() { hi.plus(e) >= ck::Ext::new(1.0, 1023) } else { x(got.smax).at_most(hi.plus(e)) && hi.at_most(x(got.smax).times(x(8.0)).plus(e)) };
            let min_ok = if got.smin.is_infinite() { lo.times(x(8.0)) >= ck::Ext::new(1.0, 1023) } else { x(got.smin).at_most(lo.times(x(8.0)).plus(e)) && lo.at_most(x(got.smin).plus(e)) };
            if !max_ok || !min_ok {
                return Err(format!("{got:?}, but the singular values go from {hi:?} to {lo:?}"));
            }
            // not too large: sigma_1 tau <= loose sigma_r
            if !hi.times(x(tau)).at_most(lo.times(x(loose)).plus(e)) {
                return Err(format!("the rank {z} is too large at {tau:e}: from {hi:?} to {lo:?}"));
            }
        }
        // not too small
        if z < k {
            let s = ck::singular_values(&top(z + 1));
            if !s[z].at_most(s[0].times(x(tau)).plus(noise(s[0]))) {
                return Err(format!("the rank {z} is too small at {tau:e}: from {:?} to {:?}", s[0], s[z]));
            }
        }
        return Ok(());
    }
    let keep = |i: usize| {
        d[i] > 0.0 && match rule {
            RankRule::Diagonal(tau) => d[i] > tau * d[0],
            RankRule::Absolute(tol) => d[i] > tol,
            RankRule::Fixed(r) => i < r,
            RankRule::Condition(_) => unreachable!(),
        }
    };
    let want = (0..k).take_while(|i| keep(*i)).count();
    let ends = d[..want].iter().fold((0.0f64, f64::INFINITY), |(h, l), x| (h.max(*x), l.min(*x)));
    if z != want || (z > 0 && (got.smax, got.smin) != ends) {
        return Err(format!("{got:?}, but R's diagonal says {want} and {ends:?}"));
    }
    Ok(())
}

/// Every output of a factorization and its solutions, by the checker, with the rank by `rule`: Q and R (full and economic), P, T, Z, `dropped`, the rank with `smax` and `smin`, the four bases, x
/// and the residual norms of `solve`, `solve_basic` (at the rank) and `solve_adjoint`, and the pseudoinverse. (The adjoint's x below full rank and the pseudoinverse only if
/// A's entries are 0 or from 1e-150 to 1e150, since the products for them are formed here in doubles; `ordinary_matrices` has no others.) The pack's rank is returned with the decomposition.
pub fn everything<T: Scalar>(a: &Mat<T>, rule: RankRule, seed: u64) -> Cod<T> {
    let (mm, n) = (a.rows(), a.cols());
    let t = tol(mm, n);
    let c = cod(a, rule, &never).unwrap();
    let r = c.rank().rank;
    let am = m(a);
    let q = m(&c.qr().q(mm, &never).unwrap());
    let rr = m(&c.qr().r(mm).unwrap());
    let what = format!("{mm} x {n}, rank {r}");
    ck::qr(&am, &q, &rr, c.qr().perm(), t).unwrap_or_else(|e| panic!("{what}: {e}"));
    let k = mm.min(n);
    ck::qr(&am, &m(&c.qr().q(k, &never).unwrap()), &m(&c.qr().r(k).unwrap()), c.qr().perm(), t).unwrap_or_else(|e| panic!("{what}: {e}"));
    ck::pivots(&rr, 1e-6, last_rounding(a)).unwrap_or_else(|e| panic!("{what}: {e}"));
    let parts = ck::CodParts { q: &q, t: &m(&c.t().unwrap()), z: &m(&c.z(&never).unwrap()), p: c.qr().perm() };
    ck::cod(&am, &parts, ck::Ext::new(c.dropped(), 0), t).unwrap_or_else(|e| panic!("{what}: {e}"));
    judge_rank(&c.qr().r(k).unwrap(), &c.rank(), rule, 10.0).unwrap_or_else(|e| panic!("{what}, {rule:?}: {e}"));
    let mut g = Rng(seed);
    let (range, null) = (m(&c.range(&never).unwrap()), m(&c.null_space(&never).unwrap()));
    let (left, row) = (m(&c.left_null_space(&never).unwrap()), m(&c.row_space(&never).unwrap()));
    // what the rank decision kept, conj(A')^T for A' = Q1 Q1^H A; formed here in doubles, so only for entries of ordinary size
    let size = |x: &T| x.re().abs().max(x.im().abs());
    let ordinary = a.data().iter().all(|x| size(x) < 1e150 && (*x == T::default() || size(x) > 1e-150));
    let q1 = c.range(&never).unwrap();
    let sum = |k: usize, f: &dyn Fn(usize) -> T| (0..k).fold(T::default(), |s, l| s + f(l));
    let qa: Mat<T> = mat(r, n, |i, j| sum(mm, &|l| q1.get(l, i).unwrap().conj() * a.get(l, j).unwrap()));
    let kept: Mat<T> = mat(n, mm, |i, j| sum(r, &|l| q1.get(j, l).unwrap() * qa.get(l, i).unwrap()).conj());
    // the pseudoinverse: its column i is the solution of least norm for the unit vector e_i
    if ordinary {
        let p = c.pinv(&never).unwrap();
        // (a column that underflows is judged 2^600 higher, as below)
        let up: Vec<bool> = (0..mm).map(|j| (0..n).all(|i| size(&p.get(i, j).unwrap()) < 1e-290)).collect();
        let one: Mat<T> = mat(mm, mm, |i, j| if i == j { T::from_re(if up[j] { two(1.0, 600) } else { 1.0 }) } else { T::default() });
        let high = if up.contains(&true) { c.solve(&one, &never).unwrap().x } else { p.clone() };
        let judged: Mat<T> = mat(n, mm, |i, j| if up[j] { high.get(i, j).unwrap() } else { p.get(i, j).unwrap() });
        for (i, j) in (0..mm).filter(|j| up[*j]).flat_map(|j| (0..n).map(move |i| (i, j))) {
            let d = p.get(i, j).unwrap() - high.get(i, j).unwrap().scale(two(1.0, -600));
            // (the triangular solve and Z work on numbers that are under the range already. This allowance is enough for the small matrices of these tests; it is
            // no bound: SPEC.md, "Solutions under 2^-1022")
            let big = (0..n).fold(0.0f64, |b, i| b.max(size(&p.get(i, j).unwrap())));
            assert!(size(&d) <= 4e-323 + 4.0 * f64::EPSILON * big, "{what}, pseudoinverse: {d:?} at {i}, {j}");
        }
        ck::min_norm(&am, &m(&one), &m(&judged), &range, &null, t).unwrap_or_else(|e| panic!("{what}, pseudoinverse: {e}"));
    }
    for s in [0, 1, 5] {
        // (right-hand sides of very different sizes, one of them 0)
        let b: Mat<T> = mat(mm, s, |_, j| T::from_parts(g.f(), g.f()).scale([1.0, 1e-200, 0.0, 1e180, 3.0][j]));
        let x = c.solve(&b, &never).unwrap();
        // (the checks are about x before it is rounded to the doubles there are: a column that underflows is judged 2^600 higher, and must be that
        // answer brought down: so it is for the small matrices of these tests, but not in general, see SPEC.md, "Solutions under 2^-1022")
        let up: Vec<bool> = (0..s).map(|j| b.data()[j * mm..(j + 1) * mm].iter().all(|x| x.re().abs().max(x.im().abs()) < 1e100) && x.x.data()[j * n..(j + 1) * n].iter().all(|x| x.re().abs().max(x.im().abs()) < 1e-290)).collect();
        let high = |b: &Mat<T>| mat(mm, s, |i, j| b.get(i, j).unwrap().scale(if up[j] { two(1.0, 600) } else { 1.0 }));
        let b1 = high(&b);
        let x1 = c.solve(&b1, &never).unwrap().x;
        for j in 0..s {
            for i in 0..n {
                let (y, z) = (x.x.get(i, j).unwrap(), x1.get(i, j).unwrap());
                let z = if up[j] { z.scale(two(1.0, -600)) } else { z };
                assert!((y - z).re().abs() <= 1e-323 && (y - z).im().abs() <= 1e-323, "{what}: {y:?} {z:?}");
            }
        }
        ck::min_norm(&am, &m(&b1), &m(&x1), &range, &null, t).unwrap_or_else(|e| panic!("{what}: {e}"));
        ck::residual_norms(&m(&b), &range, &x.residual_norms, t).unwrap_or_else(|e| panic!("{what}: {e}"));
        if r == n {
            ck::solution(&am, &m(&b1), &m(&x1), t).unwrap_or_else(|e| panic!("{what}: {e}"));
            ck::solution_by_columns(&am, &m(&b1), &m(&x1), t).unwrap_or_else(|e| panic!("{what}: {e}"));
        }
        let y = c.qr().solve_basic(r, &b, &never).unwrap();
        for j in 0..s {
            assert!((0..n).filter(|i| y.x.get(*i, j).unwrap() != T::default()).count() <= r);
            // the same residual norm but for rounding, relative to ||A|| ||x|| + ||b||, by the tail of Q^H b
            assert_eq!(x.residual_norms[j], y.residual_norms[j]);
        }
        // the basic solution is the least-squares solution for the r columns taken, each at its own size, and the norms are its residual's
        let sub: Mat<T> = mat(mm, r, |i, j| a.get(i, c.qr().perm()[j]).unwrap());
        let y = c.qr().solve_basic(r, &b1, &never).unwrap();
        let taken: Mat<T> = mat(r, s, |i, j| y.x.get(c.qr().perm()[i], j).unwrap());
        for j in 0..s {
            assert!((r..n).all(|i| y.x.get(c.qr().perm()[i], j).unwrap() == T::default()), "{what}, basic: a column not taken");
        }
        ck::solution_by_columns(&m(&sub), &m(&b1), &m(&taken), t).unwrap_or_else(|e| panic!("{what}, basic: {e}"));
        ck::true_residuals(&m(&sub), &m(&b1), &m(&taken), &y.residual_norms, t).unwrap_or_else(|e| panic!("{what}, basic: {e}"));
        // A^H x = c: the same check on the conjugate transpose, whose range is A's row space
        let ah: Mat<T> = mat(n, mm, |i, j| a.get(j, i).unwrap().conj());
        let b: Mat<T> = mat(n, s, |_, _| T::from_parts(g.f(), g.f()));
        let x = c.solve_adjoint(&b, &never).unwrap();
        ck::residual_norms(&m(&b), &row, &x.residual_norms, t).unwrap_or_else(|e| panic!("{what}, adjoint: {e}"));
        if ordinary {
            // (4 t: `kept` has rounding errors of its own)
            ck::min_norm(&m(&kept), &m(&b), &m(&x.x), &row, &left, 4.0 * t).unwrap_or_else(|e| panic!("{what}, adjoint of what is kept: {e}"));
        }
        if c.dropped() == 0.0 || r == mm {
            ck::min_norm(&m(&ah), &m(&b), &m(&x.x), &row, &left, t).unwrap_or_else(|e| panic!("{what}, adjoint: {e}"));
        }
    }
    c
}
pub type Z = C64;
