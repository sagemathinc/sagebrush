//! The least value over a finite box, or for positive definite H, by all 3^n faces in fractions. On each face the stationary points are found
//! by elimination; a least point can be moved to a face where they are unique, so singular faces are left out.

type Q = (i128, i128);

fn gcd(a: i128, b: i128) -> i128 {
    if b == 0 { a.abs() } else { gcd(b, a % b) }
}
fn make(a: i128, b: i128) -> Option<Q> {
    let g = gcd(a, b);
    let s = if b < 0 { -1 } else { 1 };
    (g != 0).then(|| (s * a / g, s * b / g))
}
fn add(a: Q, b: Q) -> Option<Q> {
    make(a.0.checked_mul(b.1)?.checked_add(b.0.checked_mul(a.1)?)?, a.1.checked_mul(b.1)?)
}
fn mul(a: Q, b: Q) -> Option<Q> {
    let (g, h) = (gcd(a.0, b.1).max(1), gcd(b.0, a.1).max(1));
    make((a.0 / g).checked_mul(b.0 / h)?, (a.1 / h).checked_mul(b.1 / g)?)
}
fn less(a: Q, b: Q) -> Option<bool> {
    Some(a.0.checked_mul(b.1)? < b.0.checked_mul(a.1)?)
}

/// H dense by rows, whole numbers; None in a bound means infinite. Returns the least value and every point found with it.
/// None: numbers too large for i128, or no face gave a point.
pub fn least(h: &[Vec<i64>], g: &[i64], l: &[Option<i64>], u: &[Option<i64>]) -> Option<(Q, Vec<Vec<Q>>)> {
    let n = g.len();
    let mut best: Option<(Q, Vec<Vec<Q>>)> = None;
    'faces: for code in 0..3usize.pow(n as u32) {
        let mut x: Vec<Option<Q>> = Vec::new();
        let mut c = code;
        for j in 0..n {
            x.push(match c % 3 {
                0 => None,
                1 => match l[j] { Some(v) => Some((v as i128, 1)), None => continue 'faces },
                _ => match u[j] { Some(v) if l[j] != u[j] => Some((v as i128, 1)), _ => continue 'faces },
            });
            c /= 3;
        }
        let free: Vec<usize> = (0..n).filter(|&j| x[j].is_none()).collect();
        // H_FF x_F = -g_F - H_FA x_A
        let mut m: Vec<Vec<Q>> = Vec::new();
        for &i in &free {
            let mut row: Vec<Q> = free.iter().map(|&j| (h[i][j] as i128, 1)).collect();
            let mut b = (-(g[i] as i128), 1);
            for j in 0..n {
                if let Some(v) = x[j] {
                    b = add(b, mul((-(h[i][j] as i128), 1), v)?)?;
                }
            }
            row.push(b);
            m.push(row);
        }
        let k = free.len();
        for p in 0..k {
            let Some(t) = (p..k).find(|&t| m[t][p].0 != 0) else { continue 'faces };
            m.swap(p, t);
            let inv = make(m[p][p].1, m[p][p].0)?;
            for q in p..=k {
                m[p][q] = mul(m[p][q], inv)?;
            }
            for i in 0..k {
                if i != p && m[i][p].0 != 0 {
                    let f = (-m[i][p].0, m[i][p].1);
                    for q in p..=k {
                        m[i][q] = add(m[i][q], mul(f, m[p][q])?)?;
                    }
                }
            }
        }
        for (p, &j) in free.iter().enumerate() {
            let v = m[p][k];
            if l[j].map_or(Some(false), |b| less(v, (b as i128, 1)))? || u[j].map_or(Some(false), |b| less((b as i128, 1), v))? {
                continue 'faces;
            }
            x[j] = Some(v);
        }
        let x: Vec<Q> = x.into_iter().flatten().collect();
        // q = sum x_i (g_i + (Hx)_i / 2)
        let mut f = (0, 1);
        for i in 0..n {
            let mut s = (2 * g[i] as i128, 1);
            for j in 0..n {
                s = add(s, mul((h[i][j] as i128, 1), x[j])?)?;
            }
            f = add(f, mul(mul(s, x[i])?, (1, 2))?)?;
        }
        match &mut best {
            Some((b, _)) if less(*b, f)? => {}
            Some((b, all)) if *b == f => {
                if !all.contains(&x) {
                    all.push(x);
                }
            }
            _ => best = Some((f, vec![x])),
        }
    }
    best
}

pub fn float(q: Q) -> f64 {
    q.0 as f64 / q.1 as f64
}
