//! Error-free transformations and the dot product in twice the working precision
//! (Ogita, Rump, Oishi 2005, Algorithms 3.1, 3.2, 3.3 and 5.3).

#[inline(always)]
pub(crate) fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let z = x - a;
    (x, (a - (x - z)) + (b - z))
}

#[inline(always)]
fn split(a: f64) -> (f64, f64) {
    let c = 134_217_729.0 * a; // 2^27 + 1
    let x = c - (c - a);
    (x, a - x)
}

#[inline(always)]
pub(crate) fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let x = a * b;
    let (a1, a2) = split(a);
    let (b1, b2) = split(b);
    (x, a2 * b2 - (((x - a1 * b1) - a2 * b1) - a1 * b2))
}

/// a + b for pairs (value = first + second) of the same sign: relative error a few u^2.
#[inline(always)]
pub(crate) fn dd_add(a: (f64, f64), b: (f64, f64)) -> (f64, f64) {
    let (s, e) = two_sum(a.0, b.0);
    two_sum(s, e + (a.1 + b.1))
}

/// a b for pairs: relative error a few u^2.
#[inline(always)]
pub(crate) fn dd_mul(a: (f64, f64), b: (f64, f64)) -> (f64, f64) {
    let (p, e) = two_prod(a.0, b.0);
    two_sum(p, e + (a.0 * b.1 + a.1 * b.0))
}

/// The square root of a pair >= 0: one Newton step from the f64 root, relative error a few u^2.
#[inline(always)]
pub(crate) fn dd_sqrt(a: (f64, f64)) -> (f64, f64) {
    if a.0 == 0.0 {
        return (0.0, 0.0);
    }
    let r = a.0.sqrt();
    let (p, e) = two_prod(r, r);
    two_sum(r, ((a.0 - p) - e + a.1) / (2.0 * r))
}

/// (hi, lo)[i] += v[i] * t, in twice the working precision.
pub(crate) fn axpy2(hi: &mut [f64], lo: &mut [f64], v: &[f64], t: f64) {
    for ((h, l), &v) in hi.iter_mut().zip(lo.iter_mut()).zip(v) {
        let (p, e) = two_prod(v, t);
        let (s, f) = two_sum(*h, p);
        *h = s;
        *l += e + f;
    }
}

const LANES: usize = 8;

/// sum_i a[i] b[i] as an unevaluated pair: eight interleaved copies of Dot2, added up at the end.
pub(crate) fn dot2(a: &[f64], b: &[f64]) -> (f64, f64) {
    let mut p = [0.0f64; LANES];
    let mut s = [0.0f64; LANES];
    let (ca, cb) = (a.chunks_exact(LANES), b.chunks_exact(LANES));
    let (mut hi, mut lo) = dot2_plain(ca.remainder(), cb.remainder());
    for (x, y) in ca.zip(cb) {
        for i in 0..LANES {
            let (h, r) = two_prod(x[i], y[i]);
            let (q, f) = two_sum(p[i], h);
            p[i] = q;
            s[i] += f + r;
        }
    }
    for i in 0..LANES {
        let (q, f) = two_sum(hi, p[i]);
        hi = q;
        lo += f + s[i];
    }
    (hi, lo)
}

fn dot2_plain(a: &[f64], b: &[f64]) -> (f64, f64) {
    let (mut p, mut s) = (0.0, 0.0);
    for (&x, &y) in a.iter().zip(b) {
        let (h, r) = two_prod(x, y);
        let (q, f) = two_sum(p, h);
        p = q;
        s += f + r;
    }
    (p, s)
}

/// The plain dot product, eight partial sums.
pub(crate) fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut p = [0.0f64; LANES];
    let (ca, cb) = (a.chunks_exact(LANES), b.chunks_exact(LANES));
    let mut t = 0.0;
    for (&x, &y) in ca.remainder().iter().zip(cb.remainder()) {
        t += x * y;
    }
    for (x, y) in ca.zip(cb) {
        for i in 0..LANES {
            p[i] += x[i] * y[i];
        }
    }
    t + ((p[0] + p[1]) + (p[2] + p[3])) + ((p[4] + p[5]) + (p[6] + p[7]))
}

/// y += t x
pub(crate) fn axpy(y: &mut [f64], t: f64, x: &[f64]) {
    for (y, &x) in y.iter_mut().zip(x) {
        *y += t * x;
    }
}
