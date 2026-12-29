//! Test helpers: matrix generators (deterministic) and residual measures written for the tests (the
//! independent checker is the `eig-check` crate in check/).
#![allow(dead_code)]

pub const EPS: f64 = f64::EPSILON;

/// splitmix64
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        z ^ (z >> 31)
    }
    /// uniform in [-1, 1)
    pub fn unif(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 52) as f64 - 1.0
    }
    /// standard normal (Box-Muller)
    pub fn normal(&mut self) -> f64 {
        let u1 = ((self.next() >> 11) as f64 + 0.5) / (1u64 << 53) as f64;
        let u2 = ((self.next() >> 11) as f64) / (1u64 << 53) as f64;
        (-2.0 * u1.ln()).sqrt() * (2.0 * std::f64::consts::PI * u2).cos()
    }
}

pub fn randn(n: usize, seed: u64) -> Vec<f64> {
    let mut r = Rng(seed);
    (0..n * n).map(|_| r.normal()).collect()
}

pub fn matmul(a: &[f64], b: &[f64], m: usize, k: usize, n: usize) -> Vec<f64> {
    let mut c = vec![0.0; m * n];
    for j in 0..n {
        for p in 0..k {
            let s = b[p + j * k];
            if s != 0.0 {
                for i in 0..m {
                    c[i + j * m] += a[i + p * m] * s;
                }
            }
        }
    }
    c
}

pub fn transpose(a: &[f64], n: usize) -> Vec<f64> {
    let mut t = vec![0.0; n * n];
    for j in 0..n {
        for i in 0..n {
            t[j + i * n] = a[i + j * n];
        }
    }
    t
}

/// Frobenius norm, scaled by the largest entry (no under- or overflow)
pub fn fro(a: &[f64]) -> f64 {
    let m = a.iter().fold(0.0f64, |m, x| m.max(x.abs()));
    if m == 0.0 || !m.is_finite() {
        return m;
    }
    m * a.iter().map(|x| (x / m) * (x / m)).sum::<f64>().sqrt()
}

/// ||A Z - Z T||_F / (||A||_F n eps) and ||Z^T Z - I||_F / (n eps)
pub fn schur_res(a: &[f64], n: usize, t: &[f64], z: &[f64]) -> (f64, f64) {
    let az = matmul(a, z, n, n, n);
    let zt = matmul(z, t, n, n, n);
    let r: Vec<f64> = az.iter().zip(&zt).map(|(p, q)| p - q).collect();
    let an = fro(a).max(f64::MIN_POSITIVE);
    let ztz = matmul(&transpose(z, n), z, n, n, n);
    let mut o = 0.0;
    for j in 0..n {
        for i in 0..n {
            let d = ztz[i + j * n] - if i == j { 1.0 } else { 0.0 };
            o += d * d;
        }
    }
    let nf = (n.max(1)) as f64 * EPS;
    (fro(&r) / (an * nf), o.sqrt() / nf)
}

/// quasi-triangular with standardized blocks?
pub fn quasi_ok(t: &[f64], n: usize) -> Result<(), String> {
    for j in 0..n {
        for i in j + 2..n {
            if t[i + j * n] != 0.0 {
                return Err(format!("T[{i},{j}] = {} below subdiagonal", t[i + j * n]));
            }
        }
    }
    for j in 0..n.saturating_sub(1) {
        if t[j + 1 + j * n] != 0.0 {
            if j + 2 < n && t[j + 2 + (j + 1) * n] != 0.0 {
                return Err(format!("consecutive subdiagonals at {j}"));
            }
            if t[j + j * n] != t[j + 1 + (j + 1) * n] {
                return Err(format!("block {j} diagonal unequal"));
            }
            if !(t[j + 1 + j * n] * t[j + (j + 1) * n] < 0.0) {
                return Err(format!("block {j} not complex"));
            }
        }
    }
    Ok(())
}

/// eigenpair residual ||A V - V Lambda||_F / (||A||_F ||V||_F n eps), dgeev layout; and max | ||v_j|| - 1 |
pub fn eig_res(a: &[f64], n: usize, wr: &[f64], wi: &[f64], v: &[f64]) -> (f64, f64) {
    let av = matmul(a, v, n, n, n);
    let mut r2 = 0.0;
    let mut normdev = 0.0f64;
    let mut j = 0;
    while j < n {
        if wi[j] == 0.0 {
            let mut nv = 0.0;
            for i in 0..n {
                let d = av[i + j * n] - wr[j] * v[i + j * n];
                r2 += d * d;
                nv += v[i + j * n] * v[i + j * n];
            }
            normdev = normdev.max((nv.sqrt() - 1.0).abs());
            j += 1;
        } else {
            let (a_, b_) = (wr[j], wi[j]);
            let mut nv = 0.0;
            for i in 0..n {
                let (xr, xi) = (v[i + j * n], v[i + (j + 1) * n]);
                let dr = av[i + j * n] - (a_ * xr - b_ * xi);
                let di = av[i + (j + 1) * n] - (a_ * xi + b_ * xr);
                r2 += 2.0 * (dr * dr + di * di);
                nv += xr * xr + xi * xi;
            }
            normdev = normdev.max((nv.sqrt() - 1.0).abs());
            j += 2;
        }
    }
    let an = fro(a).max(f64::MIN_POSITIVE);
    let vn = (n as f64).sqrt();
    (r2.sqrt() / (an * vn * n.max(1) as f64 * EPS), normdev)
}

/// left residual: ||V^H A - Lambda V^H||
pub fn eig_res_left(a: &[f64], n: usize, wr: &[f64], wi: &[f64], v: &[f64]) -> f64 {
    // u^H A = lambda u^H  <=>  A^T conj(u) = lambda conj(u): right residual of A^T with conj(u)
    let at = transpose(a, n);
    let mut vc = v.to_vec();
    let mut j = 0;
    while j < n {
        if wi[j] != 0.0 {
            for i in 0..n {
                vc[i + (j + 1) * n] = -vc[i + (j + 1) * n];
            }
            j += 2;
        } else {
            j += 1;
        }
    }
    eig_res(&at, n, wr, wi, &vc).0
}

// ---------- structured test matrices (definitions: MATLAB gallery documentation; Higham, Test Matrix Toolbox) ----------

/// Frank matrix: F[i][j] = n - max(i, j) (0-based) for j >= i - 1, else 0. Upper Hessenberg, det 1, small
/// eigenvalues ill-conditioned.
pub fn frank(n: usize) -> Vec<f64> {
    let mut a = vec![0.0; n * n];
    for j in 0..n {
        for i in 0..n {
            if j + 1 >= i {
                a[i + j * n] = (n - i.max(j)) as f64;
            }
        }
    }
    a
}

/// Kahan matrix (gallery('kahan', n, theta)): upper triangular, row i scaled by s^i, diag 1, above -c.
pub fn kahan(n: usize, theta: f64) -> Vec<f64> {
    let (s, c) = (theta.sin(), theta.cos());
    let mut a = vec![0.0; n * n];
    for i in 0..n {
        let si = s.powi(i as i32);
        a[i + i * n] = si;
        for j in i + 1..n {
            a[i + j * n] = -c * si;
        }
    }
    a
}

/// Grcar matrix (gallery('grcar', n, k)): -1 on the subdiagonal, 1 on the diagonal and k superdiagonals.
pub fn grcar(n: usize, k: usize) -> Vec<f64> {
    let mut a = vec![0.0; n * n];
    for i in 0..n {
        if i > 0 {
            a[i + (i - 1) * n] = -1.0;
        }
        for j in i..(i + k + 1).min(n) {
            a[i + j * n] = 1.0;
        }
    }
    a
}

/// Companion matrix of prod (x - r_i) (first row = -coefficients, ones on the subdiagonal).
pub fn companion(roots: &[f64]) -> Vec<f64> {
    let n = roots.len();
    // coefficients of the monic polynomial, c[0] = 1
    let mut c = vec![1.0];
    for &r in roots {
        let mut d = vec![0.0; c.len() + 1];
        for (k, &ck) in c.iter().enumerate() {
            d[k] += ck;
            d[k + 1] -= r * ck;
        }
        c = d;
    }
    let mut a = vec![0.0; n * n];
    for j in 0..n {
        a[j * n] = -c[j + 1];
    }
    for i in 1..n {
        a[i + (i - 1) * n] = 1.0;
    }
    a
}

/// Direct sum of Jordan blocks J_k(lambda) (sizes and eigenvalues given).
pub fn jordan(blocks: &[(usize, f64)]) -> Vec<f64> {
    let n: usize = blocks.iter().map(|b| b.0).sum();
    let mut a = vec![0.0; n * n];
    let mut o = 0;
    for &(k, l) in blocks {
        for i in 0..k {
            a[o + i + (o + i) * n] = l;
            if i + 1 < k {
                a[o + i + (o + i + 1) * n] = 1.0;
            }
        }
        o += k;
    }
    a
}

/// Random orthogonal matrix (product of up to 8 Householder reflectors from normal vectors).
pub fn rand_orth(n: usize, seed: u64) -> Vec<f64> {
    let mut r = Rng(seed);
    let mut q = vec![0.0; n * n];
    for i in 0..n {
        q[i + i * n] = 1.0;
    }
    for _ in 0..n.min(8).max(1) {
        let v: Vec<f64> = (0..n).map(|_| r.normal()).collect();
        let vv: f64 = v.iter().map(|x| x * x).sum();
        if vv == 0.0 {
            continue;
        }
        // Q := Q (I - 2 v v^T / v^T v)
        for i in 0..n {
            let s: f64 = (0..n).map(|k| q[i + k * n] * v[k]).sum::<f64>() * 2.0 / vv;
            for k in 0..n {
                q[i + k * n] -= s * v[k];
            }
        }
    }
    q
}

/// Q A Q^T
pub fn similar_orth(a: &[f64], n: usize, seed: u64) -> Vec<f64> {
    let q = rand_orth(n, seed);
    matmul(&matmul(&q, a, n, n, n), &transpose(&q, n), n, n, n)
}

/// D A D^-1 with D = diag(2^e_i)
pub fn diag_similar(a: &[f64], n: usize, e: &[i32]) -> Vec<f64> {
    let mut b = a.to_vec();
    for j in 0..n {
        for i in 0..n {
            b[i + j * n] *= 2f64.powi(e[i] - e[j]);
        }
    }
    b
}

/// Wilkinson W_n^+ (symmetric tridiagonal, diag |i - (n-1)/2|, off-diag 1)
pub fn wilkinson(n: usize) -> Vec<f64> {
    let mut a = vec![0.0; n * n];
    let m = (n as f64 - 1.0) / 2.0;
    for i in 0..n {
        a[i + i * n] = (i as f64 - m).abs();
        if i + 1 < n {
            a[i + (i + 1) * n] = 1.0;
            a[i + 1 + i * n] = 1.0;
        }
    }
    a
}
