//! Small numeric helpers: exact power-of-two scaling, unrolled dot products, double-double sums.

pub const EPS: f64 = f64::EPSILON;

/// x * 2^k (exact unless the result leaves the range of f64).
pub fn ldexp(mut x: f64, mut k: i32) -> f64 {
    let big = f64::from_bits((1023 + 1000) << 52);
    let small = f64::from_bits((1023 - 1000) << 52);
    while k > 1000 {
        x *= big;
        k -= 1000;
        if x == 0.0 || x.is_infinite() {
            return x;
        }
    }
    while k < -1000 {
        x *= small;
        k += 1000;
        if x == 0.0 || x.is_infinite() {
            return x;
        }
    }
    x * f64::from_bits(((1023 + k) as u64) << 52)
}

/// e with 2^e <= |x| < 2^(e+1), for finite nonzero x.
pub fn exponent(x: f64) -> i32 {
    let b = ((x.to_bits() >> 52) & 0x7ff) as i32;
    if b == 0 {
        exponent_normal(x * f64::from_bits((1023 + 100) << 52)) - 100
    } else {
        b - 1023
    }
}

fn exponent_normal(x: f64) -> i32 {
    ((x.to_bits() >> 52) & 0x7ff) as i32 - 1023
}

pub fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut s = [0.0f64; 8];
    let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8));
    let tail: f64 = ca.remainder().iter().zip(cb.remainder()).map(|(x, y)| x * y).sum();
    for (x, y) in ca.zip(cb) {
        for k in 0..8 {
            s[k] += x[k] * y[k];
        }
    }
    ((s[0] + s[4]) + (s[1] + s[5])) + ((s[2] + s[6]) + (s[3] + s[7])) + tail
}

pub fn axpy(alpha: f64, x: &[f64], y: &mut [f64]) {
    for (yi, xi) in y.iter_mut().zip(x) {
        *yi += alpha * xi;
    }
}

/// Rows handled at a time, so that the short vector stays in the first-level cache.
const ROWS: usize = 1024;

/// out[k] = cols[k]' y
pub fn dots(cols: &[&[f64]], y: &[f64]) -> Vec<f64> {
    let mut out = vec![0.0; cols.len()];
    for (b, y) in y.chunks(ROWS).enumerate() {
        let at = b * ROWS..b * ROWS + y.len();
        for (o, c) in out.chunks_mut(4).zip(cols.chunks(4)) {
            if let [c0, c1, c2, c3] = c {
                let mut s = [[0.0f64; 4]; 4];
                let (y4, yt) = y.split_at(y.len() / 4 * 4);
                let (c0, c1, c2, c3) = (&c0[at.clone()], &c1[at.clone()], &c2[at.clone()], &c3[at.clone()]);
                let four = c0.chunks_exact(4).zip(c1.chunks_exact(4)).zip(c2.chunks_exact(4).zip(c3.chunks_exact(4)));
                for (y, ((a, b), (c, d))) in y4.chunks_exact(4).zip(four) {
                    for k in 0..4 {
                        s[0][k] += a[k] * y[k];
                        s[1][k] += b[k] * y[k];
                        s[2][k] += c[k] * y[k];
                        s[3][k] += d[k] * y[k];
                    }
                }
                let t = y4.len();
                for (o, (s, c)) in o.iter_mut().zip(s.iter().zip([c0, c1, c2, c3])) {
                    *o += (s[0] + s[2]) + (s[1] + s[3]) + c[t..].iter().zip(yt).map(|(a, b)| a * b).sum::<f64>();
                }
            } else {
                for (o, c) in o.iter_mut().zip(c) {
                    *o += dot(&c[at.clone()], y);
                }
            }
        }
    }
    out
}

/// y += sum_k alpha[k] cols[k]
pub fn axpys(alpha: &[f64], cols: &[&[f64]], y: &mut [f64]) {
    for (b, y) in y.chunks_mut(ROWS).enumerate() {
        let at = b * ROWS..b * ROWS + y.len();
        for (t, c) in alpha.chunks(4).zip(cols.chunks(4)) {
            if let ([t0, t1, t2, t3], [c0, c1, c2, c3]) = (t, c) {
                let four = c0[at.clone()].iter().zip(&c1[at.clone()]).zip(c2[at.clone()].iter().zip(&c3[at.clone()]));
                for (y, ((a, b), (c, d))) in y.iter_mut().zip(four) {
                    *y += (t0 * a + t1 * b) + (t2 * c + t3 * d);
                }
            } else {
                for (t, c) in t.iter().zip(c) {
                    axpy(*t, &c[at.clone()], y);
                }
            }
        }
    }
}

/// Norm of a vector whose entries are of moderate size (the callers scale first).
pub fn norm(a: &[f64]) -> f64 {
    dot(a, a).sqrt()
}

/// (s, e) with norm(a) = s 2^e, for entries of any size: neither the squares nor the result under- or overflows.
pub fn norm_split(a: &[f64]) -> (f64, i32) {
    let top = a.iter().fold(0.0f64, |t, v| t.max(v.abs()));
    if top == 0.0 {
        return (0.0, 0);
    }
    let e = exponent(top);
    (a.iter().map(|&v| ldexp(v, -e)).map(|v| v * v).sum::<f64>().sqrt(), e)
}

/// norm(a) for entries of any size.
pub fn length(a: &[f64]) -> f64 {
    let (s, e) = norm_split(a);
    ldexp(s, e)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scaling() {
        for x in [1.0, -3.5, 1e300, 1e-300, 5e-324, 2.2e-310] {
            let e = exponent(x);
            let y = ldexp(x, -e).abs();
            assert!((1.0..2.0).contains(&y), "{x} {e} {y}");
            assert_eq!(ldexp(ldexp(x, -e), e), x);
        }
        assert_eq!(ldexp(1.0, 5000), f64::INFINITY);
        assert_eq!(ldexp(1.0, -5000), 0.0);
        assert_eq!(ldexp(0.0, i32::MAX), 0.0);
        assert_eq!(ldexp(f64::INFINITY, -1500), f64::INFINITY);
    }
    #[test]
    fn many_columns() {
        for m in [0, 1, 3, 4, 9, 1023, 1024, 1030, 2100] {
            for k in 0..10 {
                let a: Vec<f64> = (0..m * k).map(|i| (i * i % 17) as f64 - 8.0).collect();
                let y: Vec<f64> = (0..m).map(|i| (i % 5) as f64 - 2.0).collect();
                let cols: Vec<&[f64]> = (0..k).map(|j| &a[j * m..(j + 1) * m]).collect();
                let d = dots(&cols, &y);
                let (mut u, mut v) = (y.clone(), y.clone());
                axpys(&d, &cols, &mut u);
                for j in 0..k {
                    assert_eq!(d[j], cols[j].iter().zip(&y).map(|(a, b)| a * b).sum::<f64>());
                    (0..m).for_each(|i| v[i] += d[j] * cols[j][i]);
                }
                assert_eq!(u, v); // small integers: exact
            }
        }
    }
}
