//! Sign-magnitude integers of at most `64 N` bits on the stack.  The callers choose `N` from a proved bound
//! (SPEC.md section 6), so nothing is ever cut off; debug builds assert it.

use std::cmp::Ordering;

#[derive(Clone, Copy)]
pub(crate) struct Int<const N: usize> {
    neg: bool,
    /// Limbs in use: `limb[len..]` is zero and `limb[len - 1]` is not.
    len: usize,
    limb: [u64; N],
}

impl<const N: usize> Int<N> {
    pub(crate) const ZERO: Self = Int { neg: false, len: 0, limb: [0; N] };

    fn trimmed(mut self, from: usize) -> Self {
        let mut n = from.min(N);
        while n > 0 && self.limb[n - 1] == 0 {
            n -= 1;
        }
        self.len = n;
        self
    }

    /// `(-1)^neg * m * 2^shift`
    pub(crate) fn shifted(neg: bool, m: u64, shift: usize) -> Self {
        let mut r = Self::ZERO;
        r.neg = neg;
        let (w, s) = (shift / 64, shift % 64);
        let v = u128::from(m) << s;
        for (k, part) in [v as u64, (v >> 64) as u64].into_iter().enumerate() {
            debug_assert!(part == 0 || w + k < N);
            if let Some(l) = r.limb.get_mut(w + k) {
                *l = part;
            }
        }
        r.trimmed(w + 2)
    }

    pub(crate) fn from_i128(v: i128) -> Self {
        let mut r = Self::ZERO;
        r.neg = v < 0;
        let u = v.unsigned_abs();
        for (l, part) in r.limb.iter_mut().zip([u as u64, (u >> 64) as u64]) {
            *l = part;
        }
        r.trimmed(2)
    }

    pub(crate) fn sign(&self) -> i8 {
        match (self.len, self.neg) {
            (0, _) => 0,
            (_, true) => -1,
            (_, false) => 1,
        }
    }

    pub(crate) fn neg(mut self) -> Self {
        self.neg = !self.neg;
        self
    }

    fn cmp_abs(&self, o: &Self) -> Ordering {
        self.len.cmp(&o.len).then_with(|| {
            let n = self.len.min(N);
            self.limb[..n].iter().rev().cmp(o.limb[..n].iter().rev())
        })
    }

    pub(crate) fn add(&self, o: &Self) -> Self {
        let mut r = Self::ZERO;
        if self.neg == o.neg {
            r.neg = self.neg;
            let n = (self.len.max(o.len) + 1).min(N);
            let mut carry = false;
            for ((l, &x), &y) in r.limb[..n].iter_mut().zip(&self.limb[..n]).zip(&o.limb[..n]) {
                let (s, c1) = x.overflowing_add(y);
                let (s, c2) = s.overflowing_add(u64::from(carry));
                *l = s;
                carry = c1 | c2;
            }
            debug_assert!(!carry);
            return r.trimmed(n);
        }
        let (big, small) = match self.cmp_abs(o) {
            Ordering::Equal => return Self::ZERO,
            Ordering::Greater => (self, o),
            Ordering::Less => (o, self),
        };
        r.neg = big.neg;
        let n = big.len.min(N);
        let mut borrow = false;
        for ((l, &x), &y) in r.limb[..n].iter_mut().zip(&big.limb[..n]).zip(&small.limb[..n]) {
            let (s, c1) = x.overflowing_sub(y);
            let (s, c2) = s.overflowing_sub(u64::from(borrow));
            *l = s;
            borrow = c1 | c2;
        }
        r.trimmed(n)
    }

    pub(crate) fn sub(&self, o: &Self) -> Self {
        self.add(&o.neg())
    }

    pub(crate) fn mul(&self, o: &Self) -> Self {
        let mut r = Self::ZERO;
        if self.len == 0 || o.len == 0 {
            return r;
        }
        r.neg = self.neg != o.neg;
        let b = &o.limb[..o.len.min(N)];
        for (i, &x) in self.limb.iter().enumerate().take(self.len) {
            let mut carry = 0u64;
            let row = &mut r.limb[i..];
            for (l, &y) in row.iter_mut().zip(b) {
                let t = u128::from(x) * u128::from(y) + u128::from(*l) + u128::from(carry);
                *l = t as u64;
                carry = (t >> 64) as u64;
            }
            debug_assert!(carry == 0 || b.len() < row.len());
            if let Some(l) = row.get_mut(b.len()) {
                *l = carry;
            }
        }
        r.trimmed(self.len + o.len)
    }
}

type Row2<const N: usize> = [Int<N>; 2];
type Row3<const N: usize> = [Int<N>; 3];

fn det2<const N: usize>(ax: &Int<N>, ay: &Int<N>, bx: &Int<N>, by: &Int<N>) -> Int<N> {
    ax.mul(by).sub(&ay.mul(bx))
}

/// det [a; b]
pub(crate) fn orient2d<const N: usize>([a, b]: &[Row2<N>; 2]) -> i8 {
    det2(&a[0], &a[1], &b[0], &b[1]).sign()
}

fn det3<const N: usize>(a: &Row3<N>, b: &Row3<N>, c: &Row3<N>) -> Int<N> {
    let bc = det2(&b[0], &b[1], &c[0], &c[1]);
    let ca = det2(&c[0], &c[1], &a[0], &a[1]);
    let ab = det2(&a[0], &a[1], &b[0], &b[1]);
    a[2].mul(&bc).add(&b[2].mul(&ca)).add(&c[2].mul(&ab))
}

/// det [a; b; c]
pub(crate) fn orient3d<const N: usize>([a, b, c]: &[Row3<N>; 3]) -> i8 {
    det3(a, b, c).sign()
}

/// det of the rows (p, |p|^2)
pub(crate) fn incircle<const N: usize>(p: &[Row2<N>; 3]) -> i8 {
    let [a, b, c] = p.map(|[x, y]| [x, y, x.mul(&x).add(&y.mul(&y))]);
    det3(&a, &b, &c).sign()
}

/// det of the rows (p, |p|^2)
pub(crate) fn insphere<const N: usize>([a, b, c, d]: &[Row3<N>; 4]) -> i8 {
    let lift = |p: &Row3<N>| p[0].mul(&p[0]).add(&p[1].mul(&p[1])).add(&p[2].mul(&p[2]));
    let s = lift(b).mul(&det3(a, c, d)).sub(&lift(a).mul(&det3(b, c, d)));
    let t = lift(d).mul(&det3(a, b, c)).sub(&lift(c).mul(&det3(a, b, d)));
    s.add(&t).sign()
}
