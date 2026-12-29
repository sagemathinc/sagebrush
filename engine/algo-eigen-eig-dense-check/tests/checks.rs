//! Tests of eig-check: each checker accepts an output built independently here (with known
//! exact structure) and refuses deliberately broken ones. The helpers below are local to the tests.

use eig_check::*;

// ------------------------------------------------------------------------------------------------
// small helpers (test-only)
// ------------------------------------------------------------------------------------------------

struct Rng(u64);
impl Rng {
    fn new(seed: u64) -> Rng {
        Rng(seed ^ 0x2545_f491_4f6c_dd1d)
    }
    /// uniform in [-1, 1)
    fn u(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        ((self.0 >> 11) as f64) / ((1u64 << 52) as f64) - 1.0
    }
}

type Cx = (f64, f64);
fn cm(a: Cx, b: Cx) -> Cx {
    (a.0 * b.0 - a.1 * b.1, a.0 * b.1 + a.1 * b.0)
}
fn cconj(a: Cx) -> Cx {
    (a.0, -a.1)
}
fn cadd(a: Cx, b: Cx) -> Cx {
    (a.0 + b.0, a.1 + b.1)
}
fn cabs2(a: Cx) -> f64 {
    a.0 * a.0 + a.1 * a.1
}

fn matmul(n: usize, a: &[f64], b: &[f64]) -> Vec<f64> {
    let mut c = vec![0.0; n * n];
    for j in 0..n {
        for k in 0..n {
            let bkj = b[k + j * n];
            for i in 0..n {
                c[i + j * n] += a[i + k * n] * bkj;
            }
        }
    }
    c
}
fn transpose(n: usize, a: &[f64]) -> Vec<f64> {
    let mut t = vec![0.0; n * n];
    for j in 0..n {
        for i in 0..n {
            t[j + i * n] = a[i + j * n];
        }
    }
    t
}
fn cmatmul(n: usize, a: &[Cx], b: &[Cx]) -> Vec<Cx> {
    let mut c = vec![(0.0, 0.0); n * n];
    for j in 0..n {
        for k in 0..n {
            let bkj = b[k + j * n];
            for i in 0..n {
                c[i + j * n] = cadd(c[i + j * n], cm(a[i + k * n], bkj));
            }
        }
    }
    c
}
fn cadjoint(n: usize, a: &[Cx]) -> Vec<Cx> {
    let mut t = vec![(0.0, 0.0); n * n];
    for j in 0..n {
        for i in 0..n {
            t[j + i * n] = cconj(a[i + j * n]);
        }
    }
    t
}
fn interleave(a: &[Cx]) -> Vec<f64> {
    a.iter().flat_map(|z| [z.0, z.1]).collect()
}

/// A random orthogonal matrix: product of n Householder reflectors.
fn orthogonal(n: usize, rng: &mut Rng) -> Vec<f64> {
    let mut q = vec![0.0; n * n];
    for i in 0..n {
        q[i + i * n] = 1.0;
    }
    for _ in 0..n {
        let v: Vec<f64> = (0..n).map(|_| rng.u()).collect();
        let vv: f64 = v.iter().map(|x| x * x).sum();
        // q := q (I - 2 v v^T / v^T v)
        for i in 0..n {
            let s: f64 = (0..n).map(|k| q[i + k * n] * v[k]).sum();
            for k in 0..n {
                q[i + k * n] -= 2.0 * s * v[k] / vv;
            }
        }
    }
    q
}

/// A random unitary matrix: product of n complex Householder reflectors.
fn unitary(n: usize, rng: &mut Rng) -> Vec<Cx> {
    let mut q = vec![(0.0, 0.0); n * n];
    for i in 0..n {
        q[i + i * n] = (1.0, 0.0);
    }
    for _ in 0..n {
        let v: Vec<Cx> = (0..n).map(|_| (rng.u(), rng.u())).collect();
        let vv: f64 = v.iter().map(|z| cabs2(*z)).sum();
        // q := q (I - 2 v v^H / v^H v)
        for i in 0..n {
            let mut s = (0.0, 0.0);
            for k in 0..n {
                s = cadd(s, cm(q[i + k * n], v[k]));
            }
            for k in 0..n {
                let t = cm(s, cconj(v[k]));
                q[i + k * n].0 -= 2.0 * t.0 / vv;
                q[i + k * n].1 -= 2.0 * t.1 / vv;
            }
        }
    }
    q
}

/// Unit 2-norm, then rotate so that the component of largest modulus is real and >= 0 (its
/// imaginary part set exactly to 0).
fn normalize_rotate(v: &mut [Cx]) {
    let nr = v.iter().map(|z| cabs2(*z)).sum::<f64>().sqrt();
    for z in v.iter_mut() {
        *z = (z.0 / nr, z.1 / nr);
    }
    let mut k = 0;
    for i in 0..v.len() {
        if cabs2(v[i]) > cabs2(v[k]) {
            k = i;
        }
    }
    let m = cabs2(v[k]).sqrt();
    let ph = (v[k].0 / m, -v[k].1 / m);
    for z in v.iter_mut() {
        *z = cm(*z, ph);
    }
    v[k].1 = 0.0;
}

// ------------------------------------------------------------------------------------------------
// constructed problems
// ------------------------------------------------------------------------------------------------

/// A standardized quasi-triangular T with 2x2 blocks at the given starting positions.
fn quasi_t(n: usize, blocks: &[usize], rng: &mut Rng) -> Vec<f64> {
    let mut t = vec![0.0; n * n];
    for j in 0..n {
        for i in 0..=j {
            t[i + j * n] = rng.u();
        }
    }
    for &b in blocks {
        let a = t[b + b * n];
        t[b + 1 + (b + 1) * n] = a;
        t[b + (b + 1) * n] = 0.5 + rng.u().abs(); // > 0
        t[b + 1 + b * n] = -(0.3 + rng.u().abs()); // < 0
    }
    t
}

fn schur_problem(n: usize, blocks: &[usize], seed: u64) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
    let mut rng = Rng::new(seed);
    let t = quasi_t(n, blocks, &mut rng);
    let z = orthogonal(n, &mut rng);
    let a = matmul(n, &matmul(n, &z, &t), &transpose(n, &z));
    (a, t, z)
}

/// Eigenvalue spec for the packed real layout.
#[derive(Clone, Copy)]
enum Ev {
    R(f64),
    P(f64, f64), // a + i b with b > 0, then its conjugate
}

struct RealEig {
    n: usize,
    a: Vec<f64>,
    wr: Vec<f64>,
    wi: Vec<f64>,
    vr: Vec<f64>,
    vl: Vec<f64>,
    c: Vec<f64>,
}

/// A = X L X^{-1} with X = Z U (Z orthogonal, U unit upper triangular), L real block diagonal.
fn real_eig_problem(evs: &[Ev], seed: u64) -> RealEig {
    let n: usize = evs.iter().map(|e| if let Ev::P(..) = e { 2 } else { 1 }).sum();
    let mut rng = Rng::new(seed);
    let z = orthogonal(n, &mut rng);
    let mut u = vec![0.0; n * n];
    for j in 0..n {
        u[j + j * n] = 1.0;
        for i in 0..j {
            u[i + j * n] = 0.4 * rng.u();
        }
    }
    // U^{-1} by back substitution, column by column
    let mut ui = vec![0.0; n * n];
    for j in 0..n {
        ui[j + j * n] = 1.0;
        for i in (0..j).rev() {
            let s: f64 = (i + 1..=j).map(|k| u[i + k * n] * ui[k + j * n]).sum();
            ui[i + j * n] = -s;
        }
    }
    let x = matmul(n, &z, &u);
    let xi = matmul(n, &ui, &transpose(n, &z));
    let mut l = vec![0.0; n * n];
    let (mut wr, mut wi) = (vec![0.0; n], vec![0.0; n]);
    let mut j = 0;
    for e in evs {
        match *e {
            Ev::R(r) => {
                l[j + j * n] = r;
                wr[j] = r;
                j += 1;
            }
            Ev::P(a, b) => {
                l[j + j * n] = a;
                l[j + 1 + (j + 1) * n] = a;
                l[j + (j + 1) * n] = b;
                l[j + 1 + j * n] = -b;
                wr[j] = a;
                wr[j + 1] = a;
                wi[j] = b;
                wi[j + 1] = -b;
                j += 2;
            }
        }
    }
    let a = matmul(n, &matmul(n, &x, &l), &xi);
    let (mut vr, mut vl, mut c) = (vec![0.0; n * n], vec![0.0; n * n], vec![0.0; n]);
    let mut j = 0;
    while j < n {
        let row = |r: usize| -> Vec<f64> { (0..n).map(|k| xi[r + k * n]).collect() };
        if wi[j] == 0.0 {
            let xc: Vec<f64> = x[j * n..j * n + n].to_vec();
            let yc = row(j);
            let nx = xc.iter().map(|v| v * v).sum::<f64>().sqrt();
            let ny = yc.iter().map(|v| v * v).sum::<f64>().sqrt();
            for i in 0..n {
                vr[i + j * n] = xc[i] / nx;
                vl[i + j * n] = yc[i] / ny;
            }
            c[j] = nx * ny; // y^H x = 1
            j += 1;
        } else {
            let mut xv: Vec<Cx> = (0..n).map(|i| (x[i + j * n], x[i + (j + 1) * n])).collect();
            let (r1, r2) = (row(j), row(j + 1));
            let mut yv: Vec<Cx> = (0..n).map(|i| (r1[i], r2[i])).collect();
            let nx = xv.iter().map(|z| cabs2(*z)).sum::<f64>().sqrt();
            let ny = yv.iter().map(|z| cabs2(*z)).sum::<f64>().sqrt();
            c[j] = nx * ny / 2.0; // y^H x = 2
            c[j + 1] = c[j];
            normalize_rotate(&mut xv);
            normalize_rotate(&mut yv);
            for i in 0..n {
                vr[i + j * n] = xv[i].0;
                vr[i + (j + 1) * n] = xv[i].1;
                vl[i + j * n] = yv[i].0;
                vl[i + (j + 1) * n] = yv[i].1;
            }
            j += 2;
        }
    }
    RealEig { n, a, wr, wi, vr, vl, c }
}

fn default_real_eig() -> RealEig {
    real_eig_problem(&[Ev::R(1.5), Ev::P(0.5, 2.0), Ev::R(-1.0), Ev::P(-0.75, 0.6), Ev::R(3.0)], 11)
}

struct CplxEig {
    n: usize,
    a: Vec<f64>,
    w: Vec<f64>,
    vr: Vec<f64>,
    vl: Vec<f64>,
    c: Vec<f64>,
}

/// Complex A = X diag(w) X^{-1}, X = Q U (Q unitary, U unit upper triangular complex).
fn complex_eig_problem(w: &[Cx], seed: u64) -> CplxEig {
    let n = w.len();
    let mut rng = Rng::new(seed);
    let q = unitary(n, &mut rng);
    let mut u = vec![(0.0, 0.0); n * n];
    for j in 0..n {
        u[j + j * n] = (1.0, 0.0);
        for i in 0..j {
            u[i + j * n] = (0.4 * rng.u(), 0.4 * rng.u());
        }
    }
    let mut ui = vec![(0.0, 0.0); n * n];
    for j in 0..n {
        ui[j + j * n] = (1.0, 0.0);
        for i in (0..j).rev() {
            let mut s = (0.0, 0.0);
            for k in i + 1..=j {
                s = cadd(s, cm(u[i + k * n], ui[k + j * n]));
            }
            ui[i + j * n] = (-s.0, -s.1);
        }
    }
    let x = cmatmul(n, &q, &u);
    let xi = cmatmul(n, &ui, &cadjoint(n, &q));
    let mut l = vec![(0.0, 0.0); n * n];
    for i in 0..n {
        l[i + i * n] = w[i];
    }
    let a = cmatmul(n, &cmatmul(n, &x, &l), &xi);
    let (mut vr, mut vl, mut c) = (vec![(0.0, 0.0); n * n], vec![(0.0, 0.0); n * n], vec![0.0; n]);
    for j in 0..n {
        let mut xv: Vec<Cx> = x[j * n..j * n + n].to_vec();
        // y^H = row j of X^{-1}  =>  y = conj(row)
        let mut yv: Vec<Cx> = (0..n).map(|k| cconj(xi[j + k * n])).collect();
        let nx = xv.iter().map(|z| cabs2(*z)).sum::<f64>().sqrt();
        let ny = yv.iter().map(|z| cabs2(*z)).sum::<f64>().sqrt();
        c[j] = nx * ny;
        normalize_rotate(&mut xv);
        normalize_rotate(&mut yv);
        vr[j * n..j * n + n].copy_from_slice(&xv);
        vl[j * n..j * n + n].copy_from_slice(&yv);
    }
    CplxEig { n, a: interleave(&a), w: interleave(w), vr: interleave(&vr), vl: interleave(&vl), c }
}

fn default_complex_eig() -> CplxEig {
    complex_eig_problem(&[(1.0, 1.0), (-2.0, 0.5), (0.5, -1.5), (3.0, 0.0), (0.0, 2.5), (-1.0, -1.0)], 5)
}

/// Symmetric A = Q diag(w) Q^T, w ascending; A exactly symmetric.
fn sym_problem(w: &[f64], seed: u64) -> (Vec<f64>, Vec<f64>) {
    let n = w.len();
    let mut rng = Rng::new(seed);
    let q = orthogonal(n, &mut rng);
    let mut d = vec![0.0; n * n];
    for i in 0..n {
        d[i + i * n] = w[i];
    }
    let a0 = matmul(n, &matmul(n, &q, &d), &transpose(n, &q));
    let mut a = a0.clone();
    for j in 0..n {
        for i in 0..n {
            a[i + j * n] = 0.5 * (a0[i + j * n] + a0[j + i * n]);
        }
    }
    (a, q)
}

fn herm_problem(w: &[f64], seed: u64) -> (Vec<f64>, Vec<f64>) {
    let n = w.len();
    let mut rng = Rng::new(seed);
    let q = unitary(n, &mut rng);
    let mut d = vec![(0.0, 0.0); n * n];
    for i in 0..n {
        d[i + i * n] = (w[i], 0.0);
    }
    let a0 = cmatmul(n, &cmatmul(n, &q, &d), &cadjoint(n, &q));
    let mut a = a0.clone();
    for j in 0..n {
        for i in 0..n {
            let (p, r) = (a0[i + j * n], cconj(a0[j + i * n]));
            a[i + j * n] = (0.5 * (p.0 + r.0), 0.5 * (p.1 + r.1));
        }
    }
    (interleave(&a), interleave(&q))
}

const SYM_W: [f64; 7] = [-3.0, -1.25, -0.5, 0.0, 0.75, 2.0, 4.5];

fn assert_ok(r: Result<f64, String>) {
    match r {
        Ok(m) => assert!(m <= THRESH, "measure {m}"),
        Err(e) => panic!("expected Ok, got Err({e})"),
    }
}
fn assert_err(r: Result<f64, String>, needle: &str) {
    match r {
        Ok(m) => panic!("expected Err containing {needle:?}, got Ok({m})"),
        Err(e) => assert!(e.contains(needle), "error {e:?} does not contain {needle:?}"),
    }
}

// ------------------------------------------------------------------------------------------------
// real Schur
// ------------------------------------------------------------------------------------------------

#[test]
fn real_schur_accepts_constructed() {
    let (a, t, z) = schur_problem(8, &[1, 5], 1);
    assert_ok(real_schur(&a, 8, &t, &z));
    let (a, t, z) = schur_problem(30, &[0, 4, 10, 28], 2);
    assert_ok(real_schur(&a, 30, &t, &z));
}

#[test]
fn real_schur_trivial_sizes() {
    assert_eq!(real_schur(&[], 0, &[], &[]), Ok(0.0));
    assert_ok(real_schur(&[2.5], 1, &[2.5], &[1.0]));
    assert_ok(real_schur(&[0.0], 1, &[0.0], &[-1.0]));
}

#[test]
fn real_schur_refuses_non_orthogonal_z() {
    let (a, t, mut z) = schur_problem(8, &[1, 5], 1);
    z[3] += 1e-10;
    assert!(real_schur(&a, 8, &t, &z).is_err());
}

#[test]
fn real_schur_refuses_perturbed_t() {
    let (a, mut t, z) = schur_problem(8, &[1, 5], 1);
    t[0 + 4 * 8] += 1e-9;
    assert_err(real_schur(&a, 8, &t, &z), "Schur residual");
}

#[test]
fn real_schur_refuses_nonzero_below_subdiagonal() {
    let (a, mut t, z) = schur_problem(8, &[1, 5], 1);
    t[5 + 2 * 8] = 1e-300;
    assert_err(real_schur(&a, 8, &t, &z), "below the subdiagonal");
}

#[test]
fn real_schur_refuses_unequal_block_diagonal() {
    let (a, mut t, z) = schur_problem(8, &[1, 5], 1);
    t[2 + 2 * 8] = f64::from_bits(t[2 + 2 * 8].to_bits() + 1); // one ulp
    assert_err(real_schur(&a, 8, &t, &z), "unequal diagonal");
}

#[test]
fn real_schur_refuses_block_with_real_eigenvalues() {
    // [[1, 2], [3, 1]] has real eigenvalues 1 +- sqrt(6): must be split, even though A = T, Z = I.
    let t = [1.0, 3.0, 2.0, 1.0];
    let z = [1.0, 0.0, 0.0, 1.0];
    assert_err(real_schur(&t, 2, &t, &z), "real eigenvalues");
}

#[test]
fn real_schur_refuses_consecutive_subdiagonals() {
    // a 3x3 Hessenberg T with two nonzero subdiagonals is not quasi-triangular
    let t = [1.0, -1.0, 0.0, 1.0, 1.0, -1.0, 0.0, 1.0, 1.0];
    let z = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
    assert_err(real_schur(&t, 3, &t, &z), "consecutive");
}

#[test]
fn real_schur_refuses_bad_input_without_panic() {
    let (a, t, mut z) = schur_problem(4, &[], 3);
    assert_err(real_schur(&a[..15], 4, &t, &z), "length");
    assert_err(real_schur(&a, MAX_N + 1, &t, &z), "MAX_N");
    z[7] = f64::NAN;
    assert_err(real_schur(&a, 4, &t, &z), "non-finite");
}

#[test]
fn real_schur_handles_huge_and_tiny_scale() {
    let (mut a, mut t, z) = schur_problem(6, &[2], 4);
    for x in a.iter_mut().chain(t.iter_mut()) {
        *x *= 2f64.powi(1000);
    }
    assert_ok(real_schur(&a, 6, &t, &z));
    for x in a.iter_mut().chain(t.iter_mut()) {
        *x *= 2f64.powi(-2000);
    }
    assert_ok(real_schur(&a, 6, &t, &z));
}

// ------------------------------------------------------------------------------------------------
// complex Schur, Hessenberg
// ------------------------------------------------------------------------------------------------

fn complex_schur_problem(n: usize, seed: u64) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
    let mut rng = Rng::new(seed);
    let mut t = vec![(0.0, 0.0); n * n];
    for j in 0..n {
        for i in 0..=j {
            t[i + j * n] = (rng.u(), rng.u());
        }
    }
    let z = unitary(n, &mut rng);
    let a = cmatmul(n, &cmatmul(n, &z, &t), &cadjoint(n, &z));
    (interleave(&a), interleave(&t), interleave(&z))
}

#[test]
fn complex_schur_accepts_constructed() {
    let (a, t, z) = complex_schur_problem(9, 21);
    assert_ok(complex_schur(&a, 9, &t, &z));
}

#[test]
fn complex_schur_refuses_imaginary_below_diagonal() {
    let (a, mut t, z) = complex_schur_problem(9, 21);
    t[2 * (5 + 4 * 9) + 1] = 1e-310;
    assert_err(complex_schur(&a, 9, &t, &z), "below the diagonal");
}

#[test]
fn complex_schur_refuses_non_unitary_z() {
    let (a, t, mut z) = complex_schur_problem(9, 21);
    z[2 * 10 + 1] += 1e-11;
    assert!(complex_schur(&a, 9, &t, &z).is_err());
}

fn hess_problem(n: usize, seed: u64) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
    let mut rng = Rng::new(seed);
    let mut h = vec![0.0; n * n];
    for j in 0..n {
        for i in 0..(j + 2).min(n) {
            h[i + j * n] = rng.u();
        }
    }
    let q = orthogonal(n, &mut rng);
    let a = matmul(n, &matmul(n, &q, &h), &transpose(n, &q));
    (a, h, q)
}

#[test]
fn hessenberg_accepts_constructed() {
    let (a, h, q) = hess_problem(12, 31);
    assert_ok(hessenberg(&a, 12, &h, &q));
}

#[test]
fn hessenberg_refuses_below_subdiagonal() {
    let (a, mut h, q) = hess_problem(12, 31);
    h[11] = 1e-20;
    assert_err(hessenberg(&a, 12, &h, &q), "below the subdiagonal");
}

#[test]
fn hessenberg_refuses_wrong_h_and_non_orthogonal_q() {
    let (a, mut h, q) = hess_problem(12, 31);
    h[1 + 3 * 12] *= 1.0 + 1e-10;
    assert_err(hessenberg(&a, 12, &h, &q), "residual");
    let (a, h, mut q) = hess_problem(12, 31);
    for x in q.iter_mut() {
        *x *= 1.0 + 1e-12;
    }
    assert!(hessenberg(&a, 12, &h, &q).is_err());
}

// ------------------------------------------------------------------------------------------------
// real eigenvectors (packed layout)
// ------------------------------------------------------------------------------------------------

#[test]
fn real_eig_right_and_left_accept_constructed() {
    let p = default_real_eig();
    assert_ok(real_eig_right(&p.a, p.n, &p.wr, &p.wi, &p.vr));
    assert_ok(real_eig_left(&p.a, p.n, &p.wr, &p.wi, &p.vl));
}

#[test]
fn real_eig_right_accepts_sign_flips() {
    // no sign rule: -v is fine for a real eigenvector, and -v for a pair keeps the largest real
    let mut p = default_real_eig();
    for x in p.vr.iter_mut() {
        *x = -*x;
    }
    assert_ok(real_eig_right(&p.a, p.n, &p.wr, &p.wi, &p.vr));
}

#[test]
fn real_eig_right_refuses_perturbed_vector() {
    let mut p = default_real_eig();
    p.vr[2 + 0 * p.n] += 1e-9;
    p.vr[3 + 0 * p.n] -= 1e-9;
    assert!(real_eig_right(&p.a, p.n, &p.wr, &p.wi, &p.vr).is_err());
}

#[test]
fn real_eig_right_refuses_perturbed_eigenvalue() {
    let mut p = default_real_eig();
    p.wr[0] += 1e-10;
    assert_err(real_eig_right(&p.a, p.n, &p.wr, &p.wi, &p.vr), "residual");
    let mut p = default_real_eig();
    p.wi[1] *= 1.0 + 1e-11;
    p.wi[2] = -p.wi[1];
    assert_err(real_eig_right(&p.a, p.n, &p.wr, &p.wi, &p.vr), "residual");
}

#[test]
fn real_eig_refuses_wrong_pair_layout() {
    let p = default_real_eig();
    // pair stored as (-b, +b)
    let mut wi = p.wi.clone();
    wi.swap(1, 2);
    assert_err(real_eig_right(&p.a, p.n, &p.wr, &wi, &p.vr), "pair layout");
    // partner not the negation
    let mut wi = p.wi.clone();
    wi[2] = wi[1];
    assert_err(real_eig_right(&p.a, p.n, &p.wr, &wi, &p.vr), "pair layout");
    // unequal real parts
    let mut wr = p.wr.clone();
    wr[2] += 1e-15;
    assert_err(real_eig_left(&p.a, p.n, &wr, &p.wi, &p.vl), "pair layout");
    // pair in the last slot
    let wi = [0.0, 0.0, 1.0];
    assert_err(real_eig_right(&[0.0; 9], 3, &[0.0; 3], &wi, &[0.0; 9]), "pair layout");
}

#[test]
fn real_eig_refuses_non_normalized() {
    let mut p = default_real_eig();
    for i in 0..p.n {
        p.vr[i + 5 * p.n] *= 1.0 + 1e-12;
    }
    assert_err(real_eig_right(&p.a, p.n, &p.wr, &p.wi, &p.vr), "2-norm");
}

#[test]
fn real_eig_refuses_pair_whose_largest_component_is_not_real() {
    // multiply the complex vector by e^{0.3 i}: still a unit eigenvector, wrong normalization
    let mut p = default_real_eig();
    let (c, s) = (0.3f64.cos(), 0.3f64.sin());
    let n = p.n;
    for i in 0..n {
        let (re, im) = (p.vr[i + n], p.vr[i + 2 * n]);
        p.vr[i + n] = c * re - s * im;
        p.vr[i + 2 * n] = s * re + c * im;
    }
    assert_err(real_eig_right(&p.a, p.n, &p.wr, &p.wi, &p.vr), "largest component");
}

#[test]
fn real_eig_left_refuses_right_vectors() {
    let p = default_real_eig();
    assert!(real_eig_left(&p.a, p.n, &p.wr, &p.wi, &p.vr).is_err());
}

#[test]
fn real_eig_left_refuses_perturbed_vector() {
    let mut p = default_real_eig();
    p.vl[1 + 3 * p.n] += 1e-9;
    assert!(real_eig_left(&p.a, p.n, &p.wr, &p.wi, &p.vl).is_err());
}

// ------------------------------------------------------------------------------------------------
// complex eigenvectors
// ------------------------------------------------------------------------------------------------

#[test]
fn complex_eig_accepts_constructed() {
    let p = default_complex_eig();
    assert_ok(complex_eig_right(&p.a, p.n, &p.w, &p.vr));
    assert_ok(complex_eig_left(&p.a, p.n, &p.w, &p.vl));
}

#[test]
fn complex_eig_refuses_negative_largest_component() {
    let mut p = default_complex_eig();
    let n = p.n;
    for x in p.vr[2 * 3 * n..2 * 4 * n].iter_mut() {
        *x = -*x;
    }
    assert_err(complex_eig_right(&p.a, p.n, &p.w, &p.vr), "real and positive");
}

#[test]
fn complex_eig_refuses_rotated_phase() {
    let mut p = default_complex_eig();
    let n = p.n;
    let (c, s) = (0.1f64.cos(), 0.1f64.sin());
    for i in 0..n {
        let k = 2 * (i + 2 * n);
        let (re, im) = (p.vl[k], p.vl[k + 1]);
        p.vl[k] = c * re - s * im;
        p.vl[k + 1] = s * re + c * im;
    }
    assert_err(complex_eig_left(&p.a, p.n, &p.w, &p.vl), "real and positive");
}

#[test]
fn complex_eig_refuses_perturbed_eigenvalue_and_vector() {
    let mut p = default_complex_eig();
    p.w[3] += 1e-10;
    assert_err(complex_eig_right(&p.a, p.n, &p.w, &p.vr), "residual");
    let mut p = default_complex_eig();
    p.vl[2 * 7 + 1] += 1e-9;
    assert!(complex_eig_left(&p.a, p.n, &p.w, &p.vl).is_err());
}

// ------------------------------------------------------------------------------------------------
// symmetric / Hermitian
// ------------------------------------------------------------------------------------------------

#[test]
fn sym_eig_accepts_constructed_both_triangles() {
    let (a, q) = sym_problem(&SYM_W, 41);
    let n = SYM_W.len();
    assert_ok(sym_eig(&a, n, true, &SYM_W, Some(&q)));
    assert_ok(sym_eig(&a, n, false, &SYM_W, Some(&q)));
    assert_ok(sym_eig(&a, n, true, &SYM_W, None));
    assert_ok(sym_eig(&a, n, false, &SYM_W, None));
}

#[test]
fn sym_eig_ignores_nan_in_other_triangle() {
    let (mut a, q) = sym_problem(&SYM_W, 41);
    let n = SYM_W.len();
    for j in 0..n {
        for i in 0..j {
            a[i + j * n] = f64::NAN; // strict upper
        }
    }
    assert_ok(sym_eig(&a, n, true, &SYM_W, Some(&q)));
    assert_ok(sym_eig(&a, n, true, &SYM_W, None));
    assert_err(sym_eig(&a, n, false, &SYM_W, None), "not finite");
}

#[test]
fn sym_eig_refuses_unsorted() {
    let (a, q) = sym_problem(&SYM_W, 41);
    let mut w = SYM_W;
    w.swap(2, 3);
    let mut q2 = q.clone();
    let n = SYM_W.len();
    for i in 0..n {
        q2.swap(i + 2 * n, i + 3 * n);
    }
    // a correct eigendecomposition, but w not ascending
    assert_err(sym_eig(&a, n, true, &w, Some(&q2)), "ascending");
}

#[test]
fn sym_eig_refuses_perturbed_w_with_v() {
    let (a, q) = sym_problem(&SYM_W, 41);
    let mut w = SYM_W;
    w[4] += 1e-11;
    assert_err(sym_eig(&a, SYM_W.len(), true, &w, Some(&q)), "residual");
}

#[test]
fn sym_eig_refuses_perturbed_w_without_v() {
    let (a, _) = sym_problem(&SYM_W, 41);
    let mut w = SYM_W;
    w[4] += 1e-11;
    assert!(sym_eig(&a, SYM_W.len(), true, &w, None).is_err());
}

#[test]
fn sym_eig_sturm_catches_trace_and_sumsq_preserving_error() {
    // perturb (w1, w3, w5) along d = (1,1,1) x (w1,w3,w5): sum and sum of squares are unchanged
    // to first order, so only the Sturm count can catch it.
    let (a, _) = sym_problem(&SYM_W, 41);
    let (x, y, z) = (SYM_W[1], SYM_W[3], SYM_W[5]);
    let d = (z - y, x - z, y - x);
    let t = 1e-11;
    let mut w = SYM_W;
    w[1] += t * d.0;
    w[3] += t * d.1;
    w[5] += t * d.2;
    assert_err(sym_eig(&a, SYM_W.len(), true, &w, None), "Sturm");
}

#[test]
fn sym_eig_refuses_non_orthogonal_v() {
    let (a, mut q) = sym_problem(&SYM_W, 41);
    q[0] += 1e-11;
    assert!(sym_eig(&a, SYM_W.len(), true, &SYM_W, Some(&q)).is_err());
}

#[test]
fn herm_eig_accepts_constructed() {
    let (a, q) = herm_problem(&SYM_W, 51);
    let n = SYM_W.len();
    assert_ok(herm_eig(&a, n, true, &SYM_W, Some(&q)));
    assert_ok(herm_eig(&a, n, false, &SYM_W, Some(&q)));
    assert_ok(herm_eig(&a, n, true, &SYM_W, None));
}

#[test]
fn herm_eig_ignores_diagonal_imaginary_parts_and_other_triangle() {
    let (mut a, q) = herm_problem(&SYM_W, 51);
    let n = SYM_W.len();
    for i in 0..n {
        a[2 * (i + i * n) + 1] = 7.0;
        for j in i + 1..n {
            a[2 * (i + j * n)] = f64::NAN;
        }
    }
    assert_ok(herm_eig(&a, n, true, &SYM_W, Some(&q)));
}

#[test]
fn herm_eig_refuses_perturbed_and_non_unitary() {
    let (a, q) = herm_problem(&SYM_W, 51);
    let n = SYM_W.len();
    let mut w = SYM_W;
    w[0] -= 1e-11;
    assert!(herm_eig(&a, n, true, &w, None).is_err());
    assert!(herm_eig(&a, n, true, &w, Some(&q)).is_err());
    let mut q2 = q.clone();
    q2[5] += 1e-11;
    assert!(herm_eig(&a, n, true, &SYM_W, Some(&q2)).is_err());
}

#[test]
fn sym_eig_clustered_and_zero() {
    let w = [1.0, 1.0, 1.0, 2.0];
    let (a, q) = sym_problem(&w, 61);
    assert_ok(sym_eig(&a, 4, true, &w, Some(&q)));
    assert_ok(sym_eig(&a, 4, true, &w, None));
    assert_ok(sym_eig(&[0.0; 4], 2, true, &[0.0, 0.0], None));
    assert_ok(sym_eig(&[0.0; 4], 2, true, &[0.0, 0.0], Some(&[1.0, 0.0, 0.0, 1.0])));
    assert_err(sym_eig(&[0.0; 4], 2, true, &[0.0, 1e-300], None), "trace");
}

// ------------------------------------------------------------------------------------------------
// balance
// ------------------------------------------------------------------------------------------------

/// A, T = P D, B = T^{-1} A T (exact by construction).
fn balance_problem() -> (Vec<f64>, Vec<f64>, Vec<f64>) {
    let n = 5;
    let mut rng = Rng::new(71);
    let a: Vec<f64> = (0..n * n).map(|k| rng.u() * 2f64.powi((k % 7) as i32 * 3 - 9)).collect();
    let p = [2usize, 0, 4, 1, 3]; // column j of T has its nonzero in row p[j]
    let e = [3i32, -2, 0, 5, -7];
    let mut t = vec![0.0; n * n];
    for j in 0..n {
        t[p[j] + j * n] = 2f64.powi(e[j]);
    }
    let mut b = vec![0.0; n * n];
    for j in 0..n {
        for i in 0..n {
            b[i + j * n] = a[p[i] + p[j] * n] * 2f64.powi(e[j] - e[i]);
        }
    }
    (a, t, b)
}

#[test]
fn balance_accepts_constructed_and_identity() {
    let (a, t, b) = balance_problem();
    assert_eq!(balance(&a, 5, &t, &b), Ok(0.0));
    let i3 = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
    let a3 = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0];
    assert_eq!(balance(&a3, 3, &i3, &a3), Ok(0.0));
}

#[test]
fn balance_refuses_non_power_of_two() {
    let (a, mut t, b) = balance_problem();
    let k = t.iter().position(|x| *x != 0.0).unwrap_or(0);
    t[k] *= 1.5;
    assert_err(balance(&a, 5, &t, &b), "power of 2");
    let (a, mut t, b) = balance_problem();
    t[k] = -t[k];
    assert_err(balance(&a, 5, &t, &b), "power of 2");
}

#[test]
fn balance_refuses_non_permutation() {
    let (a, mut t, b) = balance_problem();
    // move column 1's nonzero to row 2 (already used by column 0)
    let n = 5;
    for i in 0..n {
        t[i + n] = 0.0;
    }
    t[2 + n] = 1.0;
    assert_err(balance(&a, 5, &t, &b), "row 2");
    let (a, mut t, b) = balance_problem();
    t[1] = 4.0; // a second nonzero in column 0
    assert_err(balance(&a, 5, &t, &b), "more than one");
}

#[test]
fn balance_refuses_wrong_b() {
    let (a, t, mut b) = balance_problem();
    b[7] *= 1.0 + 1e-13;
    assert_err(balance(&a, 5, &t, &b), "differs");
}

// ------------------------------------------------------------------------------------------------
// condeig
// ------------------------------------------------------------------------------------------------

#[test]
fn condeig_accepts_constructed() {
    let p = default_real_eig();
    assert_ok(condeig(&p.a, p.n, &p.wr, &p.wi, &p.c));
    let q = default_complex_eig();
    assert_ok(complex_condeig(&q.a, q.n, &q.w, &q.c));
}

#[test]
fn condeig_accepts_ill_conditioned_and_skips_clusters() {
    // [[1, 1e4], [0, 1 + 1e-3]]: c = sqrt(1 + (1e4/1e-3)^2)
    let a = [1.0, 0.0, 1e4, 1.001];
    let c0 = (1.0f64 + (1e4 / (1.001 - 1.0)) * (1e4 / (1.001 - 1.0))).sqrt();
    assert_ok(condeig(&a, 2, &[1.0, 1.001], &[0.0, 0.0], &[c0, c0]));
    // a double eigenvalue (Jordan block): skipped, so any c >= 1 (even inf) is accepted
    let j = [2.0, 0.0, 1.0, 2.0];
    assert_ok(condeig(&j, 2, &[2.0, 2.0], &[0.0, 0.0], &[123.0, f64::INFINITY]));
}

#[test]
fn condeig_refuses_wrong_c() {
    let p = default_real_eig();
    let mut c = p.c.clone();
    c[3] *= 1.01;
    assert_err(condeig(&p.a, p.n, &p.wr, &p.wi, &c), "inverse iteration gives");
    let mut c = p.c.clone();
    c[0] = 0.5;
    assert_err(condeig(&p.a, p.n, &p.wr, &p.wi, &c), "< 1");
    let q = default_complex_eig();
    let mut c = q.c.clone();
    c[5] = 1.0;
    assert!(complex_condeig(&q.a, q.n, &q.w, &c).is_err());
}

#[test]
fn condeig_refuses_value_that_is_not_an_eigenvalue() {
    let p = default_real_eig();
    let mut wr = p.wr.clone();
    wr[0] = 1.2; // true eigenvalue is 1.5
    assert_err(condeig(&p.a, p.n, &wr, &p.wi, &p.c), "not an eigenvalue");
}

// ------------------------------------------------------------------------------------------------
// robustness: never panic on bad lengths
// ------------------------------------------------------------------------------------------------

#[test]
fn short_buffers_are_errors_not_panics() {
    let z = [0.0f64; 3];
    assert!(complex_schur(&z, 2, &z, &z).is_err());
    assert!(hessenberg(&z, 2, &z, &z).is_err());
    assert!(real_eig_right(&[0.0; 4], 2, &z[..1], &z, &[0.0; 4]).is_err());
    assert!(real_eig_left(&[0.0; 4], 2, &z, &z, &z).is_err());
    assert!(complex_eig_right(&z, 2, &z, &z).is_err());
    assert!(complex_eig_left(&[0.0; 8], 2, &z, &[0.0; 8]).is_err());
    assert!(sym_eig(&z, 2, true, &z, None).is_err());
    assert!(sym_eig(&[0.0; 4], 2, true, &[0.0, 0.0], Some(&z)).is_err());
    assert!(herm_eig(&[0.0; 4], 2, true, &[0.0, 0.0], None).is_err());
    assert!(balance(&z, 2, &z, &z).is_err());
    assert!(condeig(&[0.0; 4], 2, &[0.0; 2], &[0.0; 2], &z[..1]).is_err());
    assert!(complex_condeig(&[0.0; 8], 2, &z, &[1.0; 2]).is_err());
    assert!(sym_eig(&[], usize::MAX, true, &[], None).is_err());
    // n = 0 everywhere is Ok
    assert_eq!(complex_eig_right(&[], 0, &[], &[]), Ok(0.0));
    assert_eq!(condeig(&[], 0, &[], &[], &[]), Ok(0.0));
    assert_eq!(balance(&[], 0, &[], &[]), Ok(0.0));
}

#[test]
fn zero_matrix_eigenpairs() {
    // A = 0: eigenvalue 0, any orthonormal V
    let i2 = [1.0, 0.0, 0.0, 1.0];
    assert_ok(real_eig_right(&[0.0; 4], 2, &[0.0; 2], &[0.0; 2], &i2));
    assert_ok(real_schur(&[0.0; 4], 2, &[0.0; 4], &i2));
    // a nonzero T for A = 0 is refused (infinite ratio)
    assert!(real_schur(&[0.0; 4], 2, &[0.0, 0.0, 1e-300, 0.0], &i2).is_err());
}

// ------------------------------------------------------------------------------------------------
// the eigenvalue-set test (sum lambda = tr A, sum lambda^2 = tr A^2 to a backward error)
// ------------------------------------------------------------------------------------------------

fn scaled(x: &[f64], s: f64) -> Vec<f64> {
    x.iter().map(|v| v * s).collect()
}

/// The eigenvalues of a standardized quasi-triangular T, block by block, in dgeev's layout.
fn t_eigs(n: usize, t: &[f64]) -> (Vec<f64>, Vec<f64>) {
    let (mut wr, mut wi) = (vec![0.0; n], vec![0.0; n]);
    let mut j = 0;
    while j < n {
        if j + 1 < n && t[j + 1 + j * n] != 0.0 {
            let w = t[j + (j + 1) * n].abs().sqrt() * t[j + 1 + j * n].abs().sqrt();
            wr[j] = t[j + j * n];
            wr[j + 1] = t[j + j * n];
            wi[j] = w;
            wi[j + 1] = -w;
            j += 2;
        } else {
            wr[j] = t[j + j * n];
            j += 1;
        }
    }
    (wr, wi)
}

const SCALES: [f64; 7] = [1.0, 1e-300, 1e300, 1e-150, 1e150, 9.5367431640625e-7, 3.7e-5];

#[test]
fn same_eigenpair_twice_is_refused() {
    // the reviewers' case: A = diag(1, 2), w = (1, 1), V = (e1, e1); residual 0, unit columns
    let a = [1.0, 0.0, 0.0, 2.0];
    let v = [1.0, 0.0, 1.0, 0.0];
    assert_err(real_eig_right(&a, 2, &[1.0, 1.0], &[0.0, 0.0], &v), "eigenvalue set");
    assert_err(real_eig_left(&a, 2, &[1.0, 1.0], &[0.0, 0.0], &v), "eigenvalue set");
    let ac = [1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 2.0, 0.0];
    let vc = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0];
    assert_err(complex_eig_right(&ac, 2, &[1.0, 0.0, 1.0, 0.0], &vc), "eigenvalue set");
    assert_err(complex_eig_left(&ac, 2, &[1.0, 0.0, 1.0, 0.0], &vc), "eigenvalue set");
    assert_err(real_eigvals(&a, 2, &[1.0, 1.0], &[0.0, 0.0]), "eigenvalue set");
    assert_err(complex_eigvals(&ac, 2, &[2.0, 0.0, 2.0, 0.0]), "eigenvalue set");
    // and the right answers pass
    let i2 = [1.0, 0.0, 0.0, 1.0];
    assert_ok(real_eig_right(&a, 2, &[1.0, 2.0], &[0.0, 0.0], &i2));
    assert_ok(real_eigvals(&a, 2, &[2.0, 1.0], &[0.0, 0.0]));
}

#[test]
fn duplicated_eigenpairs_in_random_problems_are_refused_at_every_scale() {
    let spectra: [&[Ev]; 3] = [
        &[Ev::R(1.5), Ev::P(0.5, 2.0), Ev::R(-1.0), Ev::P(-0.75, 0.6), Ev::R(3.0)],
        &[Ev::P(2.0, 1.0), Ev::R(0.25), Ev::R(-4.0), Ev::P(1.0, 3.0)],
        &[Ev::R(1.0), Ev::R(1.0 + 1e-3), Ev::P(-1.0, 1e-2), Ev::R(-2.0), Ev::P(0.0, 0.5)],
    ];
    for (k, evs) in spectra.iter().enumerate() {
        for seed in 0..3u64 {
            let p = real_eig_problem(evs, 100 + 10 * k as u64 + seed);
            let n = p.n;
            for &s in &SCALES {
                let (a, wr, wi) = (scaled(&p.a, s), scaled(&p.wr, s), scaled(&p.wi, s));
                assert_ok(real_eig_right(&a, n, &wr, &wi, &p.vr));
                assert_ok(real_eig_left(&a, n, &wr, &wi, &p.vl));
                assert_ok(real_eigvals(&a, n, &wr, &wi));
                // copy every real eigenpair over another real one, and a pair over another pair
                let real: Vec<usize> = (0..n).filter(|&j| wi[j] == 0.0).collect();
                let pairs: Vec<usize> = (0..n).filter(|&j| wi[j] > 0.0).collect();
                for (dst, src) in [(real[0], real[1]), (real[1], real[0])] {
                    let (mut wr2, mut vr2, mut vl2) = (wr.clone(), p.vr.clone(), p.vl.clone());
                    wr2[dst] = wr2[src];
                    vr2.copy_within(src * n..src * n + n, dst * n);
                    vl2.copy_within(src * n..src * n + n, dst * n);
                    assert_err(real_eig_right(&a, n, &wr2, &wi, &vr2), "eigenvalue set");
                    assert_err(real_eig_left(&a, n, &wr2, &wi, &vl2), "eigenvalue set");
                    assert_err(real_eigvals(&a, n, &wr2, &wi), "eigenvalue set");
                }
                let (d, sp) = (pairs[0], pairs[1]);
                let (mut wr2, mut wi2, mut vr2) = (wr.clone(), wi.clone(), p.vr.clone());
                for q in 0..2 {
                    wr2[d + q] = wr[sp + q];
                    wi2[d + q] = wi[sp + q];
                }
                vr2.copy_within(sp * n..sp * n + 2 * n, d * n);
                assert_err(real_eig_right(&a, n, &wr2, &wi2, &vr2), "eigenvalue set");
                assert_err(real_eigvals(&a, n, &wr2, &wi2), "eigenvalue set");
            }
        }
    }
}

#[test]
fn duplicated_complex_eigenpairs_are_refused_at_every_scale() {
    let ws: [&[Cx]; 2] = [
        &[(1.0, 1.0), (-2.0, 0.5), (0.5, -1.5), (3.0, 0.0), (0.0, 2.5), (-1.0, -1.0)],
        &[(1.0, 1.0), (1.0, -1.0), (0.25, 0.0), (-3.0, 2.0)],
    ];
    for (k, w) in ws.iter().enumerate() {
        let p = complex_eig_problem(w, 200 + k as u64);
        let n = p.n;
        for &s in &SCALES {
            let (a, ww) = (scaled(&p.a, s), scaled(&p.w, s));
            assert_ok(complex_eig_right(&a, n, &ww, &p.vr));
            assert_ok(complex_eig_left(&a, n, &ww, &p.vl));
            assert_ok(complex_eigvals(&a, n, &ww));
            for (dst, src) in [(0usize, 1usize), (n - 1, 0), (2, n - 1)] {
                let (mut w2, mut vr2, mut vl2) = (ww.clone(), p.vr.clone(), p.vl.clone());
                w2.copy_within(2 * src..2 * src + 2, 2 * dst);
                vr2.copy_within(2 * src * n..2 * (src + 1) * n, 2 * dst * n);
                vl2.copy_within(2 * src * n..2 * (src + 1) * n, 2 * dst * n);
                assert_err(complex_eig_right(&a, n, &w2, &vr2), "eigenvalue set");
                assert_err(complex_eig_left(&a, n, &w2, &vl2), "eigenvalue set");
                assert_err(complex_eigvals(&a, n, &w2), "eigenvalue set");
            }
        }
    }
}

#[test]
fn real_eigvals_accepts_schur_constructed_at_every_scale() {
    for (n, blocks, seed) in [(1usize, &[][..], 1u64), (2, &[0][..], 2), (5, &[1][..], 3), (8, &[1, 5][..], 4), (30, &[0, 4, 10, 28][..], 5)] {
        let (a, t, _) = schur_problem(n, blocks, seed);
        let (wr, wi) = t_eigs(n, &t);
        for &s in SCALES.iter().chain(&[2f64.powi(1000), 2f64.powi(-1000), 2f64.powi(-1060)]) {
            if s < 1e-305 && n > 1 {
                continue; // subnormal entries: only the scaling-commutes rule applies (SPEC section 5)
            }
            assert_ok(real_eigvals(&scaled(&a, s), n, &scaled(&wr, s), &scaled(&wi, s)));
        }
    }
    // subnormal scale: a 1x1 and a diagonal matrix are exact
    let tiny = f64::from_bits(3);
    assert_ok(real_eigvals(&[tiny], 1, &[tiny], &[0.0]));
    assert_ok(real_eigvals(&[tiny, 0.0, 0.0, -tiny], 2, &[-tiny, tiny], &[0.0, 0.0]));
}

#[test]
fn real_eigvals_refuses_wrong_values_and_layout() {
    let (a, t, _) = schur_problem(8, &[1, 5], 4);
    let (wr, wi) = t_eigs(8, &t);
    let na = a.iter().map(|x| x * x).sum::<f64>().sqrt();
    for &s in &SCALES {
        let (a, wr, wi) = (scaled(&a, s), scaled(&wr, s), scaled(&wi, s));
        // one real eigenvalue off by 1e-9 ||A||_F
        let mut w2 = wr.clone();
        w2[0] += 1e-9 * na * s;
        assert_err(real_eigvals(&a, 8, &w2, &wi), "eigenvalue set");
        // a pair's imaginary part off by 1e-6 relative (changes only sum lambda^2)
        let mut i2 = wi.clone();
        i2[1] *= 1.0 + 1e-6;
        i2[2] = -i2[1];
        assert_err(real_eigvals(&a, 8, &wr, &i2), "sum(lambda^2)");
        // a lost eigenvalue: the pair replaced by its real part twice
        let mut i3 = wi.clone();
        i3[1] = 0.0;
        i3[2] = 0.0;
        assert_err(real_eigvals(&a, 8, &wr, &i3), "eigenvalue set");
        // pair layout: negative first, not adjacent, unequal real parts
        let mut i4 = wi.clone();
        i4.swap(1, 2);
        assert_err(real_eigvals(&a, 8, &wr, &i4), "pair layout");
        let (mut r5, mut i5) = (wr.clone(), wi.clone());
        r5.swap(2, 3);
        i5.swap(2, 3);
        assert_err(real_eigvals(&a, 8, &r5, &i5), "pair layout");
        let mut r6 = wr.clone();
        r6[2] = f64::from_bits(r6[2].to_bits() + 1);
        assert_err(real_eigvals(&a, 8, &r6, &wi), "pair layout");
        // NaN and infinity anywhere
        let mut r7 = wr.clone();
        r7[4] = f64::NAN;
        assert_err(real_eigvals(&a, 8, &r7, &wi), "non-finite");
        let mut a8 = a.clone();
        a8[9] = f64::INFINITY;
        assert_err(real_eigvals(&a8, 8, &wr, &wi), "non-finite");
    }
    assert!(real_eigvals(&a, MAX_N + 1, &wr, &wi).is_err());
    assert!(real_eigvals(&a[..63], 8, &wr, &wi).is_err());
    assert!(real_eigvals(&a, 8, &wr[..7], &wi).is_err());
    assert_eq!(real_eigvals(&[], 0, &[], &[]), Ok(0.0));
}

/// M = Z T Z^T, and A = M - E for a chosen E: the eigenvalues of T are exact for A + E.
fn backward_error_problem(kappa: f64, trace_direction: bool) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
    let n = 10;
    let (m, t, _) = schur_problem(n, &[2, 6], 9);
    let nm = m.iter().map(|x| x * x).sum::<f64>().sqrt();
    let delta = kappa * n as f64 * EPS * nm;
    let mut a = m.clone();
    for j in 0..n {
        for i in 0..n {
            let e = if trace_direction {
                if i == j { delta / (n as f64).sqrt() } else { 0.0 }
            } else {
                delta * m[j + i * n] / nm // E = delta M^T/||M||_F maximizes tr(M E)
            };
            a[i + j * n] -= e;
        }
    }
    let (wr, wi) = t_eigs(n, &t);
    (a, wr, wi)
}

#[test]
fn eigenvalue_set_bounds_are_tight() {
    // ||E||_F = kappa n eps ||A||_F in the worst direction for each identity: a pass needs
    // kappa <= 2 THRESH = 20
    for (kappa, ok) in [(12.0, true), (30.0, false)] {
        let (a, wr, wi) = backward_error_problem(kappa, true);
        let r = real_eigvals(&a, 10, &wr, &wi);
        if ok { assert_ok(r) } else { assert_err(r, "sum(lambda) - tr A") }
        let (a, wr, wi) = backward_error_problem(kappa, false);
        let r = real_eigvals(&a, 10, &wr, &wi);
        if ok { assert_ok(r) } else { assert_err(r, "sum(lambda^2)") }
    }
}

#[test]
fn complex_eigvals_accepts_triangular_spectrum_and_refuses_errors() {
    for (n, seed) in [(1usize, 1u64), (3, 2), (9, 21), (25, 3)] {
        let (a, t, _) = complex_schur_problem(n, seed);
        let w: Vec<f64> = (0..n).flat_map(|j| [t[2 * (j + j * n)], t[2 * (j + j * n) + 1]]).collect();
        for &s in &SCALES {
            let (a, w) = (scaled(&a, s), scaled(&w, s));
            assert_ok(complex_eigvals(&a, n, &w));
            if n == 1 {
                continue;
            }
            let mut w2 = w.clone();
            w2[3] = -w2[3]; // one eigenvalue conjugated
            assert_err(complex_eigvals(&a, n, &w2), "eigenvalue set");
            let mut w3 = w.clone();
            w3[0] += 1e-9 * s;
            assert_err(complex_eigvals(&a, n, &w3), "eigenvalue set");
            let mut w4 = w.clone();
            w4[1] = f64::NAN;
            assert_err(complex_eigvals(&a, n, &w4), "non-finite");
        }
    }
    assert!(complex_eigvals(&[0.0; 7], 2, &[0.0; 4]).is_err());
    assert_eq!(complex_eigvals(&[], 0, &[]), Ok(0.0));
}

#[test]
fn condeig_notices_a_lost_eigenvalue() {
    // a repeated value is skipped by the c comparison, so only the set test can see it
    let a = [1.0, 0.0, 0.0, 2.0];
    assert_err(condeig(&a, 2, &[1.0, 1.0], &[0.0, 0.0], &[1.0, 1.0]), "eigenvalue set");
    let ac = [1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 2.0, 0.0];
    assert_err(complex_condeig(&ac, 2, &[2.0, 0.0, 2.0, 0.0], &[1.0, 1.0]), "eigenvalue set");
}

// ------------------------------------------------------------------------------------------------
// real_schur_eigs: (wr, wi) against T's diagonal blocks
// ------------------------------------------------------------------------------------------------

#[test]
fn real_schur_eigs_accepts_block_eigenvalues_at_every_scale() {
    for (n, blocks, seed) in [(1usize, &[][..], 1u64), (2, &[0][..], 2), (8, &[1, 5][..], 4), (30, &[0, 4, 10, 28][..], 5)] {
        let (_, t, _) = schur_problem(n, blocks, seed);
        for &s in SCALES.iter().chain(&[2f64.powi(1000), 2f64.powi(-1070)]) {
            let ts = scaled(&t, s);
            let (wr, wi) = t_eigs(n, &ts);
            assert_ok(real_schur_eigs(&ts, n, &wr, &wi));
            // the eigenvalue of the block a few ulps away is fine
            let wi2: Vec<f64> = wi.iter().map(|x| x * (1.0 + 2.0 * EPS)).collect();
            assert_ok(real_schur_eigs(&ts, n, &wr, &wi2));
        }
    }
    assert_eq!(real_schur_eigs(&[], 0, &[], &[]), Ok(0.0));
}

#[test]
fn real_schur_eigs_refuses_wrong_order_values_and_structure() {
    let n = 8;
    let (_, t, _) = schur_problem(n, &[1, 5], 4);
    for &s in &SCALES {
        let t = scaled(&t, s);
        let (wr, wi) = t_eigs(n, &t);
        // two real eigenvalues swapped (a right set, the wrong order)
        let mut r2 = wr.clone();
        r2.swap(0, 3);
        assert_err(real_schur_eigs(&t, n, &r2, &wi), "is not T[0,0]");
        // whole blocks swapped: a real one with a pair
        let (mut r3, mut i3) = (wr.clone(), wi.clone());
        r3[..3].rotate_left(1);
        i3[..3].rotate_left(1);
        assert_err(real_schur_eigs(&t, n, &r3, &i3), "block at 0");
        let bnorm = |j: usize| {
            [t[j + j * n], t[j + 1 + j * n], t[j + (j + 1) * n], t[j + 1 + (j + 1) * n]].iter().fold(0.0f64, |m, x| m.hypot(*x))
        };
        // a pair's imaginary part off by 20 ulps of the block norm
        let nb = bnorm(1);
        let mut i4 = wi.clone();
        i4[1] += 20.0 * EPS * nb;
        i4[2] = -i4[1];
        assert_err(real_schur_eigs(&t, n, &wr, &i4), "2x2 block at 1");
        // a pair's real part off
        let mut r5 = wr.clone();
        r5[5] += 20.0 * EPS * bnorm(5);
        r5[6] = r5[5];
        assert_err(real_schur_eigs(&t, n, &r5, &wi), "2x2 block at 5");
        // a real eigenvalue off by 8 ulps
        let mut r6 = wr.clone();
        r6[7] += 8.0 * EPS * r6[7].abs();
        assert_err(real_schur_eigs(&t, n, &r6, &wi), "is not T[7,7]");
        // T not standardized
        let mut t7 = t.clone();
        t7[2 + 2 * n] = -t7[2 + 2 * n];
        assert_err(real_schur_eigs(&t7, n, &wr, &wi), "not standardized");
        // NaN in T
        let mut t8 = t.clone();
        t8[3 + 4 * n] = f64::NAN;
        assert_err(real_schur_eigs(&t8, n, &wr, &wi), "non-finite");
    }
    assert!(real_schur_eigs(&t, n, &[0.0; 7], &[0.0; 8]).is_err());
    assert!(real_schur_eigs(&t, MAX_N + 1, &[0.0; 8], &[0.0; 8]).is_err());
}

// ------------------------------------------------------------------------------------------------
// condeig: complex A computes every c; the tolerance is first-order, not 1e-6 c^2
// ------------------------------------------------------------------------------------------------

#[test]
fn complex_condeig_computes_conjugate_eigenvalues_independently() {
    // the reviewers' case: A = [[i, 0, 0], [0, -i, 100], [0, 0, 3]], c = (1, sqrt(1001), sqrt(1001))
    let mut a = vec![0.0; 18];
    a[1] = 1.0; // (0,0) = i
    a[2 * 4 + 1] = -1.0; // (1,1) = -i
    a[2 * 7] = 100.0; // (1,2) = 100
    a[2 * 8] = 3.0; // (2,2) = 3
    let w = [0.0, 1.0, 0.0, -1.0, 3.0, 0.0];
    let c = 1001f64.sqrt();
    assert_ok(complex_condeig(&a, 3, &w, &[1.0, c, c]));
    assert_err(complex_condeig(&a, 3, &w, &[1.0, 1.0, c]), "inverse iteration gives");
    // random complex A with a conjugate pair of eigenvalues whose c differ
    for (k, ws) in [
        &[(1.0, 1.0), (1.0, -1.0), (-2.0, 0.5), (-2.0, -0.5), (3.0, 0.0)][..],
        &[(0.0, 2.0), (0.5, 0.0), (0.0, -2.0)][..],
    ]
    .iter()
    .enumerate()
    {
        let p = complex_eig_problem(ws, 300 + k as u64);
        assert_ok(complex_condeig(&p.a, p.n, &p.w, &p.c));
        let partner = (1..p.n).find(|&j| ws[j] == (ws[0].0, -ws[0].1)).unwrap_or(1);
        assert!((p.c[0] - p.c[partner]).abs() > 1e-3 * p.c[0], "c of the pair coincide");
        let mut c2 = p.c.clone();
        c2[partner] = c2[0];
        assert_err(complex_condeig(&p.a, p.n, &p.w, &c2), "inverse iteration gives");
    }
}

#[test]
fn condeig_tolerance_refuses_wrong_large_c() {
    // the reviewers' case: [[1, 1e4], [0, 2]], c = sqrt(1 + 1e8) for both
    let a = [1.0, 0.0, 1e4, 2.0];
    let c = (1.0f64 + 1e8).sqrt();
    assert_ok(condeig(&a, 2, &[1.0, 2.0], &[0.0, 0.0], &[c, c]));
    assert_err(condeig(&a, 2, &[1.0, 2.0], &[0.0, 0.0], &[1.0, 1.0]), "inverse iteration gives");
    assert_err(condeig(&a, 2, &[1.0, 2.0], &[0.0, 0.0], &[1.9e4, 1.9e4]), "inverse iteration gives");
    assert_err(condeig(&a, 2, &[1.0, 2.0], &[0.0, 0.0], &[c * 1.1, c]), "inverse iteration gives");
    // [[x, b], [0, x + g]]: c = sqrt(1 + (b/g)^2); 5% off is refused from c = 250 to 6700, real
    // and complex, at several scales; 1e-7 off is accepted
    for &(x, b, g) in &[(3.0, 500.0, 2.0), (1.0, 1e3, 1.0), (-2.0, 3e3, 0.7), (0.5, 2e4, 3.0)] {
        let c = (1.0f64 + (b / g) * (b / g)).sqrt();
        for &s in &[1.0, 1e-300, 1e300, 2f64.powi(-600)] {
            let a = [x * s, 0.0, b * s, (x + g) * s];
            let wr = [x * s, (x + g) * s];
            assert_ok(condeig(&a, 2, &wr, &[0.0, 0.0], &[c * (1.0 + 1e-7), c]));
            assert_err(condeig(&a, 2, &wr, &[0.0, 0.0], &[c * 1.05, c]), "inverse iteration gives");
            assert_err(condeig(&a, 2, &wr, &[0.0, 0.0], &[c, c / 1.05]), "inverse iteration gives");
            let ac = [x * s, 0.0, 0.0, 0.0, b * s, 0.0, (x + g) * s, s];
            let w = [x * s, 0.0, (x + g) * s, s];
            let cc = (1.0f64 + b * b / (g * g + 1.0)).sqrt();
            assert_ok(complex_condeig(&ac, 2, &w, &[cc, cc]));
            assert_err(complex_condeig(&ac, 2, &w, &[cc * 1.05, cc]), "inverse iteration gives");
        }
    }
}

// ------------------------------------------------------------------------------------------------
// symmetric values alone: tiny couplings must not underflow in the checker's tridiagonalization
// ------------------------------------------------------------------------------------------------

#[test]
fn sym_eig_values_alone_with_tiny_couplings() {
    // the reviewers' case: [[0, 0, t], [0, 0, 1], [t, 1, 0]], eigenvalues -1, 0, 1 (t^2 < eps)
    for &t in &[1e-170, 1e-160, 1e-200, 1e-300, 5e-324, 1e-9] {
        for &s in &[1.0, 1e-300, 1e300, 2f64.powi(-1000), 2f64.powi(1000)] {
            let ts = t * s;
            let a = [0.0, 0.0, ts, 0.0, 0.0, s, ts, s, 0.0];
            let r = (1.0 + t * t).sqrt() * s;
            assert_ok(sym_eig(&a, 3, true, &[-r, 0.0, r], None));
            assert_ok(sym_eig(&a, 3, false, &[-r, 0.0, r], None));
            assert!(sym_eig(&a, 3, true, &[-r, 1e-6 * s, r], None).is_err());
            // Hermitian: the coupling purely imaginary
            let mut h = vec![0.0; 18];
            h[2 * 2 + 1] = ts; // (2,0) = i t
            h[2 * 6 + 1] = -ts; // (0,2) = -i t
            h[2 * 5] = s; // (2,1)
            h[2 * 7] = s; // (1,2)
            assert_ok(herm_eig(&h, 3, true, &[-r, 0.0, r], None));
            assert_ok(herm_eig(&h, 3, false, &[-r, 0.0, r], None));
        }
    }
    // a 0 coupled to a random symmetric block only through a tiny first column
    let w5 = [-3.0, -1.25, 0.75, 2.0, 4.5];
    let (b, _) = sym_problem(&w5, 43);
    let mut rng = Rng::new(7);
    for &t in &[1e-170, 1e-250, 1e-300, 1e-320] {
        let n = 6;
        let mut a = vec![0.0; n * n];
        for j in 1..n {
            for i in 1..n {
                a[i + j * n] = b[(i - 1) + (j - 1) * 5];
            }
            let u = t * rng.u();
            a[j] = u;
            a[j * n] = u;
        }
        let w = [-3.0, -1.25, 0.0, 0.75, 2.0, 4.5];
        assert_ok(sym_eig(&a, n, true, &w, None));
        assert_ok(sym_eig(&a, n, false, &w, None));
        let mut w2 = w;
        w2[2] = 1e-6;
        assert!(sym_eig(&a, n, true, &w2, None).is_err());
    }
}

#[test]
fn sym_eig_values_alone_with_one_entry_near_max() {
    // hz_sym family 14: tridiagonal, one diagonal entry D = 0.4 * 1.7e308, couplings in [0, 1).
    // To working accuracy (10 n eps ||A||_F ~ 1e294) the eigenvalues are D and n - 1 zeros.
    let mut rng = Rng::new(14);
    let dbig = 1.7e308 * 0.4;
    for n in [3usize, 4, 10, 25, 59] {
        for pos in [0, n / 2, n - 1] {
            let mut a = vec![0.0; n * n];
            a[pos + pos * n] = dbig;
            let mut h = vec![0.0; 2 * n * n];
            h[2 * (pos + pos * n)] = dbig;
            for i in 0..n - 1 {
                let e = 0.5 * (rng.u() + 1.0);
                a[i + 1 + i * n] = e;
                a[i + (i + 1) * n] = e;
                let ph = 3.0 * rng.u();
                let (c, s) = (e * ph.cos(), e * ph.sin());
                h[2 * (i + 1 + i * n)] = c;
                h[2 * (i + 1 + i * n) + 1] = s;
                h[2 * (i + (i + 1) * n)] = c;
                h[2 * (i + (i + 1) * n) + 1] = -s;
            }
            let mut w = vec![0.0; n];
            w[n - 1] = dbig;
            assert_ok(sym_eig(&a, n, true, &w, None));
            assert_ok(sym_eig(&a, n, false, &w, None));
            assert_ok(herm_eig(&h, n, true, &w, None));
            w[n - 1] = dbig * (1.0 + 1e-8);
            assert!(sym_eig(&a, n, true, &w, None).is_err());
            assert!(herm_eig(&h, n, false, &w, None).is_err());
        }
    }
}

#[test]
fn condeig_accepts_backward_stable_values_of_ill_conditioned_eigenvalues() {
    // A = [[1, b, 0], [0, 2, b], [0, 0, 3]], b = 1e5: c ~ b^2/2. A + eps31 e3 e1^T has
    // det(A + E - x I) = (1-x)(2-x)(3-x) + b^2 eps31; with eps31 = 8e-11 (< n eps ||A||_F) its
    // eigenvalues are the roots of x^3 - 6x^2 + 11x - 6.8: one real near 3.27 and a complex pair
    // (and likewise for b^2 eps31 = 0.3 and -0.5).
    // They are a right answer (exact for A + E), though 0.4 from the eigenvalues 1 and 2 of A.
    let b = 1e5;
    let a = [1.0, 0.0, 0.0, b, 2.0, 0.0, 0.0, b, 3.0];
    for k in [0.8, 0.3, -0.5] {
        let f = |x: f64| ((x - 6.0) * x + 11.0) * x - 6.0 - k;
        let mut r = if k > 0.0 { 3.5 } else { 0.0 }; // monotone side of the real root
        for _ in 0..60 {
            let d = (3.0 * r - 12.0) * r + 11.0;
            r -= f(r) / d;
        }
        // remaining quadratic x^2 - (6 - r) x + (6 + k)/r
        let re = (6.0 - r) / 2.0;
        let disc = (6.0 + k) / r - re * re;
        let (wr, wi) = if disc > 0.0 {
            ([re, re, r], [disc.sqrt(), -disc.sqrt(), 0.0])
        } else {
            ([re - (-disc).sqrt(), re + (-disc).sqrt(), r], [0.0; 3])
        };
        let c = [5e9, 5e9, 5e9];
        assert_ok(real_eigvals(&a, 3, &wr, &wi));
        assert_ok(condeig(&a, 3, &wr, &wi, &c));
        // the same values moved by 0.05 more are no longer a right answer
        let wr2 = [wr[0] + 0.05, wr[1] + 0.05, wr[2]];
        assert!(condeig(&a, 3, &wr2, &wi, &c).is_err());
    }
    // but a value far from every eigenvalue of a well-conditioned matrix is still refused
    let p = default_real_eig();
    let mut wr = p.wr.clone();
    wr[0] = 1.5 + 1e-4;
    assert_err(condeig(&p.a, p.n, &wr, &p.wi, &p.c), "not an eigenvalue");
}
