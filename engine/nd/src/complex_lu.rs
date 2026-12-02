//! Unblocked complex LU with partial pivoting (LAPACK ZGETRF/ZGESV).
//! Rows are contiguous and each element is stored as [real, imaginary].

type C = [f64; 2];

fn abs1([x, y]: C) -> f64 {
    x.abs() + y.abs()
}

fn mul([a, b]: C, [c, d]: C) -> C {
    [a * c - b * d, a * d + b * c]
}

// Smith's division, also used for the reciprocal in the triangular solve.
fn div([a, b]: C, [c, d]: C) -> C {
    if c.abs() >= d.abs() {
        let r = d / c;
        let den = c + d * r;
        [(a + b * r) / den, (b - a * r) / den]
    } else {
        let r = c / d;
        let den = d + c * r;
        [(a * r + b) / den, (b * r - a) / den]
    }
}

fn reciprocal([c, d]: C) -> C {
    if c.abs() >= d.abs() {
        let r = d / c;
        let inv = 1.0 / (c + d * r);
        [inv, -r * inv]
    } else {
        let r = c / d;
        let inv = 1.0 / (d + c * r);
        [r * inv, -inv]
    }
}

fn submul(x: &mut C, a: C, b: C) {
    let [r, i] = mul(a, b);
    x[0] -= r;
    x[1] -= i;
}

/// Factor A in place and solve for the columns of B, replacing B with X.
/// Return the permutation sign, or zero on a zero pivot; r=0 factors A only.
pub(crate) fn gesv(a: &mut [C], b: &mut [C], n: usize, r: usize) -> i32 {
    let mut sign = 1;
    for k in 0..n {
        let mut p = k;
        for i in k + 1..n {
            if abs1(a[i * n + k]) > abs1(a[p * n + k]) {
                p = i;
            }
        }
        if a[p * n + k] == [0.0, 0.0] {
            return 0;
        }
        if p != k {
            sign = -sign;
            for j in 0..n {
                a.swap(k * n + j, p * n + j);
            }
            for j in 0..r {
                b.swap(k * r + j, p * r + j);
            }
        }
        let pivot = a[k * n + k];
        let inv = reciprocal(pivot);
        for i in k + 1..n {
            let entry = a[i * n + k];
            let factor = if abs1(pivot) >= f64::MIN_POSITIVE {
                mul(entry, inv)
            } else {
                div(entry, pivot)
            };
            a[i * n + k] = factor;
            for j in k + 1..n {
                let u = a[k * n + j];
                submul(&mut a[i * n + j], factor, u);
            }
        }
    }
    if r == 0 {
        return sign;
    }
    for k in 0..n {
        for i in k + 1..n {
            for j in 0..r {
                let x = b[k * r + j];
                submul(&mut b[i * r + j], a[i * n + k], x);
            }
        }
    }
    for k in (0..n).rev() {
        let inv = reciprocal(a[k * n + k]);
        for j in 0..r {
            b[k * r + j] = mul(b[k * r + j], inv);
        }
        for i in 0..k {
            for j in 0..r {
                let x = b[k * r + j];
                submul(&mut b[i * r + j], a[i * n + k], x);
            }
        }
    }
    sign
}
