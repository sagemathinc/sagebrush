//! Sorting the diagonal blocks of a Schur form, and the functions the front ends call.
use crate::scalar::{add_product, adjoint, exponent, finite, frobenius, largest, plain, shift, shifted, Scalar};
use crate::small::{order, Blocks, Inside, Pair, UNIT};
use crate::Field;
use eig_dense::{Cancel, EigError, C64};

/// Why there is no result.
#[derive(Clone, Debug, PartialEq)]
pub enum Error {
    /// n^2 is beyond the range of an index, or la.eig-dense doesn't take the order.
    TooLarge,
    /// An array whose length doesn't fit the order.
    BadLength(&'static str),
    /// A NaN or an infinity in the input, or a cluster number that is NaN.
    NonFinite,
    /// T has a nonzero entry in this row and column (counted from 0), where a Schur form has none: below the diagonal of
    /// a complex T, below the first subdiagonal of a real one, or the second of two consecutive subdiagonal entries.
    NotSchur { row: usize, column: usize },
    /// ||Q^H Q - I||_F is above 100 n 2^-53, the limit for the result: for the Q given, or in `schur_sorted` for the Q of
    /// the Schur decomposition.
    NotUnitary(f64),
    /// The leading order m is above n or cuts a 2 x 2 block.
    CutsBlock,
    /// Two neighbouring blocks could not be exchanged with a small backward error; `row` is where the upper one starts
    /// after the exchanges made before, `left` the size of the entries that should vanish, relative to the blocks'
    /// largest entry. Nothing is returned: there would be no order to rely on.
    Refused { row: usize, left: f64 },
    /// The computed backward error, or the departure of Q from a unitary matrix, is above 100 n 2^-53.
    Inaccurate { backward_error: f64, orthogonality: f64 },
    /// After the reordering the eigenvalue at this position (counted from 0) is on the wrong side of the condition it
    /// was chosen by: it was so close to the border that rounding moved it across.
    ConditionLost(usize),
    /// The result has numbers beyond the range of doubles.
    Overflow,
    /// The Schur decomposition itself failed.
    Schur(EigError),
    /// The cancel check returned true.
    Cancelled,
}
impl core::fmt::Display for Error {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            Error::TooLarge => write!(f, "the matrix is too large"),
            Error::BadLength(what) => write!(f, "wrong length: {what}"),
            Error::NonFinite => write!(f, "the input must not contain infs or NaNs"),
            Error::NotSchur { row, column } => write!(f, "T is not a Schur form: nonzero entry in row {row}, column {column} (from 0)"),
            Error::NotUnitary(d) => write!(f, "the Schur vectors are not orthonormal: the norm of Q^H Q - I is {d:e} (without a Q given, they are those of the Schur decomposition)"),
            Error::CutsBlock => write!(f, "the leading part doesn't end between two diagonal blocks"),
            Error::Refused { row, .. } => write!(f, "the diagonal blocks at row {row} (from 0) can't be exchanged with a small backward error"),
            Error::Inaccurate { backward_error, orthogonality } => write!(f, "the reordered form is inaccurate: backward error {backward_error:e}, orthogonality {orthogonality:e} (which a Q given near its own limit can cause)"),
            Error::ConditionLost(i) => write!(f, "after reordering, the eigenvalue at position {i} (from 0) no longer agrees with the sort condition"),
            Error::Overflow => write!(f, "the result has numbers beyond the range of doubles"),
            Error::Schur(e) => write!(f, "{e}"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}
impl std::error::Error for Error {}

/// A reordered Schur form A = Q T Q^H. Matrices are stored by columns.
#[derive(Clone, Debug, PartialEq)]
pub struct Reordered<T> {
    pub n: usize,
    pub q: Vec<T>,
    pub t: Vec<T>,
    /// The eigenvalues along the diagonal of `t`, as [`ordeig`] gives them.
    pub w: Vec<C64>,
    /// The number of eigenvalues in the first cluster (the selected ones). The first m columns of Q are an orthonormal
    /// basis of its invariant subspace.
    pub m: usize,
    /// The eigenvalue now at position i was at position from[i].
    pub from: Vec<usize>,
    /// ||T0 W - W T||_F / ||T0||_F for the given T0 and the unitary W with Q = Q0 W; from [`schur_sorted`], which has
    /// the matrix, ||A Q - Q T||_F / ||A||_F. Computed from the returned T.
    pub backward_error: f64,
    /// ||Q^H Q - I||_F.
    pub orthogonality: f64,
    /// The largest |w[i] - w0[from[i]]| / ||T0||_F: how far an eigenvalue moved. Not small if the eigenvalues are
    /// ill-conditioned, whatever the backward error.
    pub moved: f64,
}

/// Regions of the complex plane by which eigenvalues are chosen.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Region {
    /// Re < 0: SciPy's and MATLAB's 'lhp'.
    LeftHalfPlane,
    /// Re >= 0: SciPy's and MATLAB's 'rhp'.
    RightHalfPlane,
    /// |z| <= 1: SciPy's 'iuc'.
    ClosedUnitDisk,
    /// |z| > 1: SciPy's 'ouc'.
    OutsideClosedUnitDisk,
    /// |z| < 1: MATLAB's 'udi'.
    OpenUnitDisk,
    /// |z| >= 1: MATLAB's 'udo'.
    OutsideOpenUnitDisk,
}
impl Region {
    /// Whether z lies in the region (its modulus rounded to a double).
    pub fn contains(self, z: C64) -> bool {
        match self {
            Region::LeftHalfPlane => z.re < 0.0,
            Region::RightHalfPlane => z.re >= 0.0,
            Region::ClosedUnitDisk => z.abs() <= 1.0,
            Region::OutsideClosedUnitDisk => z.abs() > 1.0,
            Region::OpenUnitDisk => z.abs() < 1.0,
            Region::OutsideOpenUnitDisk => z.abs() >= 1.0,
        }
    }
}

pub(crate) fn poll(cancel: Cancel) -> Result<(), Error> {
    if cancel() { Err(Error::Cancelled) } else { Ok(()) }
}

/// Whether t is a finite n x n Schur form.
pub(crate) fn check_form<T: Scalar>(t: &[T], n: usize) -> Result<(), Error> {
    if t.len() != n.checked_mul(n).ok_or(Error::TooLarge)? {
        return Err(Error::BadLength("T must have n^2 entries"));
    }
    if !finite(t) {
        return Err(Error::NonFinite);
    }
    let zero = T::default();
    for j in 0..n {
        let first = j + if T::COMPLEX { 1 } else { 2 };
        for i in first..n {
            if t[i + j * n] != zero {
                return Err(Error::NotSchur { row: i, column: j });
            }
        }
        if !T::COMPLEX && j + 2 < n && t[j + 1 + j * n] != zero && t[j + 2 + (j + 1) * n] != zero {
            return Err(Error::NotSchur { row: j + 2, column: j + 1 });
        }
    }
    Ok(())
}

fn eigenvalues<T: Blocks>(t: &[T], n: usize) -> Vec<C64> {
    let mut w = Vec::with_capacity(n);
    while w.len() < n {
        let j = w.len();
        w.extend_from_slice(&T::eigenvalues(t, n, j, Inside(()))[..order(t, n, j)]);
    }
    w
}

/// The eigenvalues of a Schur form in the order of its diagonal; of a pair the one with positive imaginary part first.
/// A 2 x 2 block with real eigenvalues gives them in the order of its standard form.
pub fn ordeig<T: Field>(t: &[T], n: usize) -> Result<Vec<C64>, Error> {
    check_form(t, n)?;
    let w = eigenvalues(t, n);
    if finite(&w) { Ok(w) } else { Err(Error::Overflow) }
}

/// Moves the eigenvalues at the positions with `select` (in the order of [`ordeig`]) to the front of the Schur form
/// A = Q T Q^H; without `q`, Q = I. Both groups keep their order. Of a complex pair of a real form both move if one is
/// selected.
pub fn ordschur<T: Field>(t: &[T], q: Option<&[T]>, n: usize, select: &[bool], cancel: Cancel) -> Result<Reordered<T>, Error> {
    if select.len() != n {
        return Err(Error::BadLength("one truth value per eigenvalue"));
    }
    run(t, q, n, select.iter().map(|s| !*s as u32).collect(), cancel)
}

/// Orders the clusters: `cluster` has a number for each eigenvalue (in the order of [`ordeig`]), and the eigenvalues with
/// the largest number come first, those with the smallest last. Within a cluster the order stays. A complex pair of a real
/// form belongs to the larger one of its two numbers.
pub fn ordschur_clusters<T: Field>(t: &[T], q: Option<&[T]>, n: usize, cluster: &[f64], cancel: Cancel) -> Result<Reordered<T>, Error> {
    if cluster.len() != n {
        return Err(Error::BadLength("one cluster number per eigenvalue"));
    }
    if cluster.iter().any(|c| c.is_nan()) {
        return Err(Error::NonFinite);
    }
    let mut kinds: Vec<f64> = cluster.to_vec();
    kinds.sort_by(|a, b| b.total_cmp(a));
    kinds.dedup_by(|a, b| a == b);
    let key = |c: &f64| kinds.partition_point(|k| k > c) as u32;
    run(t, q, n, cluster.iter().map(key).collect(), cancel)
}

/// The Schur form A = Q T Q^H of a full matrix with the eigenvalues that fulfil `condition` first; the condition holds
/// for a complex pair of a real matrix if it holds for one of the two.
pub fn schur_sorted<T: Field>(a: &[T], n: usize, condition: &dyn Fn(C64) -> bool, cancel: Cancel) -> Result<Reordered<T>, Error> {
    if a.len() != n.checked_mul(n).ok_or(Error::TooLarge)? {
        return Err(Error::BadLength("A must have n^2 entries"));
    }
    if !finite(a) {
        return Err(Error::NonFinite);
    }
    let (t, q) = T::schur(a, n, cancel).map_err(|e| match e {
        EigError::Cancelled => Error::Cancelled,
        EigError::TooLarge => Error::TooLarge,
        e => Error::Schur(e),
    })?;
    let select: Vec<bool> = ordeig(&t, n)?.into_iter().map(condition).collect();
    let mut r = ordschur(&t, Some(&q), n, &select, cancel)?;
    r.backward_error = residual(a, false, &r.q, &r.t, n, cancel)?;
    accept(&r)?;
    let mut j = 0;
    while j < n {
        let k = order(&r.t, n, j);
        if r.w[j..j + k].iter().any(|z| condition(*z)) != (j < r.m) {
            return Err(Error::ConditionLost(j));
        }
        j += k;
    }
    Ok(r)
}

/// The Schur decomposition of la.eig-dense for either type.
pub trait Decompose: Sized {
    /// (T, Q)
    fn schur(a: &[Self], n: usize, cancel: Cancel) -> Result<(Vec<Self>, Vec<Self>), EigError>;
}
impl Decompose for f64 {
    fn schur(a: &[f64], n: usize, cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>), EigError> {
        eig_dense::schur(a, n, true, cancel).map(|s| (s.t, s.z.unwrap_or_default()))
    }
}
impl Decompose for C64 {
    fn schur(a: &[C64], n: usize, cancel: Cancel) -> Result<(Vec<C64>, Vec<C64>), EigError> {
        eig_dense::zschur(a, n, true, cancel).map(|s| (s.t, s.z.unwrap_or_default()))
    }
}

/// ||A Q - Q T||_F / ||A||_F for a quasi-triangular T (and A, if `form`), 0 for A = 0 = T.
fn residual<T: Scalar>(a: &[T], form: bool, q: &[T], t: &[T], n: usize, cancel: Cancel) -> Result<f64, Error> {
    let size = largest(a);
    let e = exponent(size);
    let (a, t) = (shifted(a, -e), shifted(t, -e));
    if !finite(&t) {
        return Ok(f64::INFINITY);
    }
    let mut sum = 0.0f64;
    let mut r = Vec::new();
    for j in (0..n).step_by(BAND) {
        poll(cancel)?;
        let b = BAND.min(n - j);
        r.clear();
        r.resize(n * b, T::default());
        for k in (0..n).step_by(BAND) {
            let c = BAND.min(n - k);
            let rows = if form { n.min(k + c + 1) } else { n };
            add_product(rows, b, c, 1.0, plain(&a[k * n..], n), plain(&q[j * n + k..], n), &mut r, n, cancel)?;
        }
        add_product(n, b, n.min(j + b + 1), -1.0, plain(q, n), plain(&t[j * n..], n), &mut r, n, cancel)?;
        sum = sum.hypot(frobenius(&r));
    }
    Ok(if sum == 0.0 { 0.0 } else { sum / frobenius(&a) })
}

/// ||Q^H Q - I||_F; infinite if an entry of Q is above 2.
fn defect<T: Scalar>(q: &[T], n: usize, cancel: Cancel) -> Result<f64, Error> {
    if largest(q) > 2.0 {
        return Ok(f64::INFINITY);
    }
    let mut sum = 0.0f64;
    let mut r = Vec::new();
    for j in (0..n).step_by(BAND) {
        poll(cancel)?;
        let b = BAND.min(n - j);
        r.clear();
        // rows 0..j count twice, for the part below the diagonal; the block at the diagonal is whole
        let rows = j + b;
        r.resize(rows * b, T::default());
        (0..b).for_each(|i| r[j + i + i * rows] = T::of(-1.0));
        add_product(rows, b, n, 1.0, adjoint(q, n), plain(&q[j * n..], n), &mut r, rows, cancel)?;
        for c in r.chunks_exact(rows) {
            sum = sum.hypot(frobenius(&c[..j]) * std::f64::consts::SQRT_2).hypot(frobenius(&c[j..]));
        }
    }
    Ok(sum)
}

/// What the backward error and the departure from orthogonality may be.
fn limit(n: usize) -> f64 {
    100.0 * UNIT * n as f64
}
fn accept<T>(r: &Reordered<T>) -> Result<(), Error> {
    let most = limit(r.n);
    if r.backward_error <= most && r.orthogonality <= most {
        return Ok(());
    }
    Err(Error::Inaccurate { backward_error: r.backward_error, orthogonality: r.orthogonality })
}

/// Columns per block of a residual.
const BAND: usize = 256;
/// Rows that are sorted among themselves before they move up; windows have twice as many.
const CHUNK: usize = 32;

/// The matrix being sorted: T, the unitary W so far, the sort key and the old position of each row.
struct Sorting<T> {
    n: usize,
    t: Vec<T>,
    w: Vec<T>,
    keys: Vec<u32>,
    from: Vec<usize>,
}

/// Sorts the blocks of a small form by their keys, equal ones keeping their order, by exchanges of neighbours.
fn insertion<T: Blocks>(p: &mut Pair<T>, keys: &mut [u32], from: &mut [usize]) -> Result<(), (usize, f64)> {
    let n = p.n;
    let mut j = 0;
    while j < n {
        let (mut at, mut next) = (j, j + order(p.t, n, j));
        while at > 0 && keys[at - 1] > keys[at] {
            let above = if at > 1 { order(p.t, n, at - 2) } else { 1 };
            let mine = order(p.t, n, at);
            let to = at - above;
            T::swap(p, to, above, mine).map_err(|r| (to, r.0))?;
            keys[to..at + mine].rotate_left(above);
            from[to..at + mine].rotate_left(above);
            if mine == 2 && order(p.t, n, to) == 1 {
                // the pair has become two real eigenvalues; the second one, which follows the first, is next
                next = next.min(to + 1);
            }
            at = to;
        }
        j = next;
    }
    Ok(())
}

impl<T: Blocks> Sorting<T> {
    /// Sorts rows lo..hi, which cut no block, and updates the rest of T, and W.
    fn window(&mut self, lo: usize, hi: usize, cancel: Cancel) -> Result<(), Error> {
        let (n, k) = (self.n, hi - lo);
        let keys = &mut self.keys[lo..hi];
        if keys.windows(2).all(|k| k[0] <= k[1]) {
            return Ok(());
        }
        let refused = |(row, left)| Error::Refused { row: lo + row, left };
        if k == n {
            return insertion(&mut Pair { n, t: &mut self.t, u: &mut self.w }, keys, &mut self.from).map_err(refused);
        }
        let mut t: Vec<T> = (lo..hi).flat_map(|j| self.t[lo + j * n..hi + j * n].iter().copied()).collect();
        let mut u = identity(k);
        insertion(&mut Pair { n: k, t: &mut t, u: &mut u }, keys, &mut self.from[lo..hi]).map_err(refused)?;
        for (j, t) in t.chunks_exact(k).enumerate() {
            self.t[lo + (lo + j) * n..hi + (lo + j) * n].copy_from_slice(t);
        }
        // T(0..lo, window) U, W(:, window) U and U^H T(window, hi..)
        let mut old: Vec<T> = Vec::new();
        for (a, rows) in [(&mut self.t, lo), (&mut self.w, n)] {
            old.clear();
            for col in a[lo * n..hi * n].chunks_exact_mut(n) {
                old.extend_from_slice(&col[..rows]);
                col[..rows].fill(T::default());
            }
            add_product(rows, k, k, 1.0, plain(&old, rows.max(1)), plain(&u, k), &mut a[lo * n..], n, cancel)?;
        }
        if hi < n {
            old.clear();
            for col in self.t[hi * n..].chunks_exact_mut(n) {
                old.extend_from_slice(&col[lo..hi]);
                col[lo..hi].fill(T::default());
            }
            add_product(k, n - hi, k, 1.0, adjoint(&u, k), plain(&old, k), &mut self.t[hi * n + lo..], n, cancel)?;
        }
        Ok(())
    }

    /// Whether a block starts in row j.
    fn starts(&self, j: usize) -> bool {
        j == 0 || j >= self.n || self.t[j + (j - 1) * self.n] == T::default()
    }

    /// Insertion sort by chunks (SPEC.md, "Sorting in windows").
    fn sort(&mut self, cancel: Cancel) -> Result<(), Error> {
        let n = self.n;
        if n <= 2 * CHUNK {
            return self.window(0, n, cancel);
        }
        let mut done = 0;
        while done < n {
            let mut hi = n.min(done + CHUNK);
            hi += !self.starts(hi) as usize;
            let mut lo = done;
            done = hi;
            poll(cancel)?;
            self.window(lo, hi, cancel)?;
            // rows lo..hi and rows ..lo are sorted: merge them from below
            while lo > 0 {
                let ahead = self.keys[lo..hi].partition_point(|k| *k < self.keys[lo - 1]);
                if ahead == 0 {
                    break;
                }
                hi = lo + ahead;
                lo = lo.saturating_sub(CHUNK);
                lo -= !self.starts(lo) as usize;
                poll(cancel)?;
                self.window(lo, hi, cancel)?;
            }
        }
        Ok(())
    }
}

fn identity<T: Scalar>(n: usize) -> Vec<T> {
    let mut u = vec![T::default(); n * n];
    (0..n).for_each(|i| u[i + i * n] = T::of(1.0));
    u
}

/// The rows that no exchange concerns: no key before them is larger, and none after them smaller.
fn unmoved(keys: &[u32]) -> Vec<bool> {
    let mut most = 0;
    let mut still: Vec<bool> = keys.iter().map(|k| (*k >= most, most = most.max(*k)).0).collect();
    let mut least = u32::MAX;
    for (k, s) in keys.iter().zip(&mut still).rev() {
        *s &= *k <= least;
        least = least.min(*k);
    }
    still
}

/// The reordering by increasing keys; a pair gets the smaller one of its two keys.
fn run<T: Field>(t0: &[T], q0: Option<&[T]>, n: usize, keys: Vec<u32>, cancel: Cancel) -> Result<Reordered<T>, Error> {
    check_form(t0, n)?;
    if let Some(q) = q0 {
        if q.len() != n * n {
            return Err(Error::BadLength("Q must have n^2 entries"));
        }
        if !finite(q) {
            return Err(Error::NonFinite);
        }
        let d = defect(q, n, cancel)?;
        if !(d <= limit(n)) {
            return Err(Error::NotUnitary(d));
        }
    }
    // Away from both ends of the range, by a power of two. Going down loses the last bits of entries below 2^-992; those
    // that no exchange concerns are put back below.
    let e = match exponent(largest(t0)) {
        e if e > 990 => -30,
        e if e < -900 => -e,
        _ => 0,
    };
    let mut s = Sorting { n, t: shifted(t0, e), w: identity(n), keys, from: (0..n).collect() };
    let rows = T::prepare(&mut Pair { n, t: &mut s.t, u: &mut s.w }, t0, e);
    let before = eigenvalues(t0, n);
    for j in (0..n).filter(|j| rows[*j].pair && rows[*j].first) {
        let k = s.keys[j].min(s.keys[j + 1]);
        (s.keys[j], s.keys[j + 1]) = (k, k);
    }
    let still = unmoved(&s.keys);
    // (a pair may have lost an entry on the way down; the first exchange brings what is left into standard form)
    s.sort(cancel)?;
    let Sorting { t, mut w, keys, from, .. } = s;
    let mut t = shifted(&t, -e);
    // What no exchange concerned stays as it was: the entries of T between two such blocks, and the blocks themselves.
    let fixed: Vec<bool> = (0..n).map(|j| still[j] && rows[j].kept).collect();
    for j in (0..n).filter(|j| fixed[*j]) {
        for i in (0..n.min(j + 2)).filter(|i| fixed[*i]) {
            t[i + j * n] = t0[i + j * n];
        }
    }
    for j in 0..n {
        let r = rows[from[j]];
        if !r.pair {
            // eigenvalues of blocks of order 1 are carried along
            t[j + j * n] = r.on;
        } else if still[j] {
            t[j + j * n] = r.on;
            if r.first {
                (t[j + (j + 1) * n], t[j + 1 + j * n]) = (r.above, r.below);
            }
        }
    }
    if !finite(&t) {
        return Err(Error::Overflow);
    }
    // blocks that lost an entry to underflow
    T::tidy(&mut Pair { n, t: &mut t, u: &mut w }, 0, n);
    let after = eigenvalues(&t, n);
    if !finite(&before) || !finite(&after) {
        return Err(Error::Overflow);
    }
    let backward_error = residual(t0, true, &w, &t, n, cancel)?;
    let q = match q0 {
        None => w,
        Some(q0) if fixed.iter().all(|f| *f) => q0.to_vec(),
        Some(q0) => {
            let mut q = vec![T::default(); n * n];
            for j in (0..n).step_by(BAND) {
                poll(cancel)?;
                add_product(n, BAND.min(n - j), n, 1.0, plain(q0, n), plain(&w[j * n..], n), &mut q[j * n..], n, cancel)?;
            }
            q
        }
    };
    let orthogonality = defect(&q, n, cancel)?;
    let size = largest(t0);
    let norm = frobenius(&shifted(t0, -exponent(size)));
    let moved = (0..n).fold(0.0f64, |m, j| m.max((shift(after[j], -exponent(size)) - shift(before[from[j]], -exponent(size))).abs()));
    // key 0 is the first cluster, which a selection may have left empty
    let m = keys.iter().filter(|k| **k == 0).count();
    let r = Reordered { n, w: after, q, t, m, from, backward_error, orthogonality, moved: if moved == 0.0 { 0.0 } else { moved / norm } };
    accept(&r)?;
    Ok(r)
}
